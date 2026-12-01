import { beforeEach, expect, it, vi } from "vitest";
import { createStory, resetMemoryStateForTesting } from "../db";
import { ENV } from "../_core/env";
import { analyzeShotScene, bookSceneStaging, confirmShotScene, quoteSceneReading, readSceneForRender, sceneReadingBasis } from "./shotSceneReading";
import { prepareStoryBody } from "./storySync";
import { sceneLayoutText } from "../../shared/shotSceneDirection";
import { intentAnswer, textSceneIntent } from "../../shared/textSceneIntent";

const mocks = vi.hoisted(() => ({ infer: vi.fn(), material: vi.fn(), pixels: vi.fn(), price: vi.fn(), locate: vi.fn(), bytes: vi.fn() }));
vi.mock("./localFrameRegions", () => ({ locateLocalObjects: mocks.locate, localObjectModelVersion: () => ["test-weights"] }));
vi.mock("./editingTransitionWorkflow", () => ({ imageBytesForAsset: mocks.bytes }));
vi.mock("../_core/inferenceOrchestrator", async old => ({ ...await old<object>(), runInference: mocks.infer }));
vi.mock("./storyMaterials", () => ({ getStoryMaterialState: mocks.material }));
vi.mock("./imageAssets", async old => ({ ...await old<object>(), materializeImageInput: mocks.pixels }));
vi.mock("./visualEditUnderstanding", () => ({ visualReadingCandidates: () => [{ id: "openai-next", model: "qwen3-vl-plus" }] }));
vi.mock("../_core/textComputeProvider", async old => ({ ...await old<object>(), resolveComputeCandidates: () => [{ id: "302", model: "gpt-4o" }] }));
vi.mock("../_core/inferenceBilling", async old => ({ ...await old<object>(), estimateInferenceMaxCostMinor: () => 32000 }));
vi.mock("../../shared/textComputePricing", async old => ({ ...await old<object>(), resolveTextPrice: mocks.price }));
const layout = { observed: "A crowd below.", people: [{ role: "dancer", count: "one", position: "balcony",
  clothing: "striped coat", action: "waves", target: "cyclist", gaze: "down" }], objects: [{ name: "bike", position: "below" }],
  omit: ["extras"], uncertain: ["shoe color"] };
beforeEach(() => { ENV.databaseUrl = ""; resetMemoryStateForTesting(); vi.clearAllMocks();
  mocks.price.mockReturnValue({ priced: true, yuanPer1kTokens: .02 });
  mocks.pixels.mockResolvedValue("data:image/png;base64,synthetic");
  mocks.infer.mockResolvedValue({ result: { choices: [{ message: { content: JSON.stringify(layout) } }] } });
});
async function fixture(userId = 5) {
  const story = await createStory({ userId, title: "Stage", body: { shots: [
    { stableShotId: "stage", shotNo: 1, action: "Look up", wardrobeReference: "striped coat" },
    { stableShotId: "other", shotNo: 2, action: "a dog at the lake" }] } });
  const image = { id: 11, userId, storyId: story.id, imageUrl: "/source.png", status: "pending" };
  mocks.material.mockResolvedValue({ shots: [{ stableShotId: "stage", imageVersions: [image] }, { stableShotId: "other", imageVersions: [] }],
    warehouseImages: [image, { ...image, id: 12 }] });
  return { storyId: story.id, stableShotId: "stage", userId };
}
it("keeps the proposed picture sequence separate from the single-frame staging", async () => {
  const scope = await fixture();
  const picturePlan = ["城垛上的人举手", "城墙下的人和马"];
  mocks.infer.mockResolvedValueOnce({ result: { choices: [{ message: { content: JSON.stringify({ ...layout, people: [], objects: [], picturePlan,
    picturePlanReason: "两个视角分别交代。", observed: "" }) } }] } });
  const quote = await quoteSceneReading(scope);
  const reading = await analyzeShotScene({ ...scope, ...quote });
  expect(reading.picturePlan).toEqual(picturePlan);
  expect(reading.picturePlanReason).toBe("两个视角分别交代。");
  expect(sceneLayoutText(reading)).not.toContain(picturePlan[1]);
});
it("reads only selected pixels, separates observation and uncertainty, and renders only after confirmation", async () => {
  const scope = await fixture();
  const req = { ...scope, imageId: 11, adjustment: "omit the extras" };
  const before = await sceneReadingBasis(scope);
  const quote = await quoteSceneReading(req);
  expect(mocks.infer).not.toHaveBeenCalled(); expect(mocks.pixels).not.toHaveBeenCalled();
  await expect(analyzeShotScene({ ...req, ...quote, estimatedCny: 0 })).rejects.toThrow("报价");
  await expect(quoteSceneReading({ ...req, imageId: 12 })).rejects.toThrow("不属于");
  await expect(quoteSceneReading({ ...req, userId: 9 })).rejects.toThrow();
  const read = await analyzeShotScene({ ...req, ...quote });
  expect(mocks.pixels).toHaveBeenCalledWith("/source.png", 5);
  const payload = JSON.stringify(mocks.infer.mock.calls[0][0].messages);
  expect(payload).toContain("data:image/png;base64,synthetic"); expect(payload).toContain("striped coat");
  expect(payload).not.toContain("a dog at the lake");
  expect((await sceneReadingBasis(scope)).confirmed).toBe("");
  const again = await quoteSceneReading(req); expect(again.estimatedCny).toBe(0);
  await analyzeShotScene({ ...req, ...again }); expect(mocks.infer).toHaveBeenCalledTimes(1);
  const text = sceneLayoutText(read);
  expect(text).not.toMatch(/A crowd below|shoe color/);
  await confirmShotScene({ ...scope, basisKey: before.basisKey, text });
  expect((await sceneReadingBasis(scope)).confirmed).toContain("balcony");
  await expect(confirmShotScene({ ...scope, basisKey: before.basisKey, text: "stale" })).rejects.toThrow("变化");
  expect((await sceneReadingBasis({ ...scope, stableShotId: "other" })).confirmed).toBe("");
});
it("uses a text request when there is no source image and never calls it an observation", async () => {
  const scope = await fixture();
  const quote = await quoteSceneReading(scope);
  const result = await analyzeShotScene({ ...scope, ...quote });
  expect(result.observed).toBe(""); expect(mocks.pixels).not.toHaveBeenCalled();
  expect(mocks.infer.mock.calls[0][0].useCase).toBe("text");
  expect(JSON.stringify(mocks.infer.mock.calls[0][0].messages)).not.toContain("image_url");
});
it("reuses a manual text reply with the current shot and its free image observations", async () => {
  const scope = await fixture();
  const source = "A dancer stands on the balcony. A violinist waves.";
  const basis = await sceneReadingBasis(scope);
  const answer = intentAnswer(textSceneIntent(source).question, "toward the violinist");
  expect(answer).toContain("dancer");
  await confirmShotScene({ ...scope, basisKey: basis.basisKey, text: source + "\n" + answer });
  expect((await sceneReadingBasis(scope)).confirmed).toContain(answer);
  expect((await sceneReadingBasis({ ...scope, stableShotId: "other" })).confirmed).toBe("");
  await expect(sceneReadingBasis({ ...scope, userId: 321 })).rejects.toThrow();
  mocks.bytes.mockResolvedValue({ bytes: Buffer.from("synthetic stage") });
  mocks.locate.mockResolvedValue([[]]);
  const local = { ...scope, imageId: 11, localTargets: ["violin"] };
  expect(await readSceneForRender(scope, { ...local, ...await quoteSceneReading(local) })).toContain(answer);
  expect(mocks.infer).not.toHaveBeenCalled();
});
it("locates arbitrary objects once per source and retains direction across free reuse without inferring identities", async () => {
  const scope = await fixture();
  const local = { ...scope, imageId: 11, localTargets: ["violin", "cat"] };
  mocks.price.mockReturnValue({ priced: false });
  mocks.bytes.mockResolvedValue({ bytes: Buffer.from("first") });
  mocks.locate.mockResolvedValue([[[0, .7, .3, 1]], []]);
  const quote = await quoteSceneReading(local);
  expect(quote).toMatchObject({ cached: false, estimatedCny: 0 });
  await expect(quoteSceneReading({ ...local, userId: 999 })).rejects.toThrow();
  await expect(quoteSceneReading({ ...local, stableShotId: "other" })).rejects.toThrow();
  const [layout] = await Promise.all([analyzeShotScene({ ...local, ...quote }), analyzeShotScene({ ...local, ...quote })]);
  expect(layout).toMatchObject({ observed: "violin候选区域（左侧、下方）", people: [], uncertain: ["cat未能可靠定位"] });
  expect((await sceneReadingBasis(scope)).confirmed).toBe("");
  const changed = { ...local, adjustment: "raise the violin" };
  expect(await quoteSceneReading({ ...local, localTargets: ["cat", "violin"] })).toMatchObject({ cached: true, key: quote.key });
  const next = await quoteSceneReading(changed);
  expect(next).toMatchObject({ cached: true, estimatedCny: 0 });
  const prompt = await readSceneForRender(scope, { ...local, ...next }, changed.adjustment);
  expect(prompt).toContain("violin候选区域"); expect(prompt).toContain("striped coat"); expect(prompt).toContain(changed.adjustment);
  expect(prompt).not.toContain("cat"); expect(mocks.locate).toHaveBeenCalledTimes(1);
  await expect(readSceneForRender(scope, { ...local, ...quote, localTargets: ["dog"] })).rejects.toThrow("变化");
  mocks.bytes.mockResolvedValue({ bytes: Buffer.from("replaced in place") });
  await expect(analyzeShotScene({ ...local, ...quote })).rejects.toThrow("变化");
  mocks.locate.mockRejectedValueOnce(new Error("missing weights"));
  await expect(analyzeShotScene({ ...local, ...await quoteSceneReading(local) })).rejects.toThrow("手动");
  expect(mocks.infer).not.toHaveBeenCalled(); expect(mocks.price).not.toHaveBeenCalled();
});
it("gives different owners and projects independent zero-cost object readings even for identical bytes", async () => {
  mocks.bytes.mockResolvedValue({ bytes: Buffer.from("same image") });
  mocks.locate.mockResolvedValue([[]]);
  const keys = new Set(), scopes = new Set();
  for (const owner of [5, 5, 91]) {
    const scope = { ...await fixture(owner), imageId: 11, localTargets: ["telescope"] };
    const quote = await quoteSceneReading(scope);
    expect(quote).toMatchObject({ cached: false, estimatedCny: 0 });
    keys.add(quote.key);
    await analyzeShotScene({ ...scope, ...quote });
    scopes.add(mocks.locate.mock.lastCall?.[2]);
    expect((await quoteSceneReading(scope)).cached).toBe(true);
  }
  expect(keys.size).toBe(3); expect(scopes.size).toBe(3); expect(mocks.infer).not.toHaveBeenCalled();
});

it("reads the linked shot's picture field, skipping other headings, shots and old video context", async () => {
  const scope = await fixture();
  const {insertChapter} = await import("../repositories/chapters");
  const {updateStory} = await import("../repositories/stories");
  const lines = ["序章", "画面提示词", "第10秒，从合影直接切到城墙画面，缓缓推近。", "屏幕文字：九月", "音效提示词：风声", "另一镜", "画面提示词：雪山"];
  const rows = lines.map((_, i) => ({ id: "row"+i, format: i===0 || i===5 ? "shot" as const : "text" as const,
    lineCount:1, parentId: i===0 || i===5 ? null : i===6 ? "row5" : "row0", collapsed:false }));
  const chapter = await insertChapter({...scope,content:{title:"合成场景",layout:null,blocks:{body:lines.join("\n"),writingStyle:rows,blockIds:rows.map(r=>r.id),
    containsAiText:false, settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
  await updateStory(scope.storyId, scope.userId, {body:{shots:[{stableShotId:"stage",shotNo:1,subject:"旧码头",action:"旧船",wardrobeReference:"灰帽子",
    publishingVideo:{draftShotId:"book-shot-"+chapter.id+"-row0",sourceModuleIds:rows.slice(0,5).map(r=>chapter.id+":"+r.id)}}]}});
  expect(await sceneReadingBasis(scope)).toMatchObject({source:"城墙画面",shotText:"城墙画面",facts:"灰帽子"});
  const quote = await quoteSceneReading(scope);
  await analyzeShotScene({...scope,...quote});
  const messages = JSON.stringify(mocks.infer.mock.calls[0][0].messages.at(-1));
  expect(messages).toContain("城墙画面");
  expect(messages).not.toMatch(/合影|序章|雪山|九月|风声|旧船|旧码头|推近|提示词/);
});
it("keeps failed or malformed readings out of render inputs and rejects replay of a spent quote", async () => {
  const scope = await fixture(); const quote = await quoteSceneReading(scope);
  mocks.infer.mockResolvedValueOnce({ result: { choices: [] } });
  await expect(analyzeShotScene({ ...scope, ...quote })).rejects.toThrow("未完成");
  await expect(analyzeShotScene({ ...scope, ...quote })).rejects.toThrow("报价");
  expect(mocks.infer).toHaveBeenCalledTimes(1);
  expect((await sceneReadingBasis(scope)).confirmed).toBe("");
  expect(await quoteSceneReading(scope)).toMatchObject({ unfinished: true });
  const basis = await sceneReadingBasis(scope);
  await confirmShotScene({ ...scope, basisKey: basis.basisKey, text: "阳台上的舞者向下面的骑行者挥手。" });
  expect((await sceneReadingBasis(scope)).confirmed).toContain("舞者");
  expect(await quoteSceneReading(scope)).toMatchObject({ unfinished: false });
  expect(prepareStoryBody({ shotSceneDirections: ["forged"] }, 1, {})).not.toHaveProperty("shotSceneDirections");
});
it("routes text alone to the priced multimodal model if the text chain is unpriced", async () => {
  mocks.price.mockImplementation(({ model }) => ({ priced: model === "qwen3-vl-plus", yuanPer1kTokens: .02 }));
  const scope = await fixture();
  await analyzeShotScene({ ...scope, ...await quoteSceneReading(scope) });
  const request = mocks.infer.mock.calls[0][0];
  expect(request.explicitCandidates.map((c: { model: string }) => c.model)).toEqual(["qwen3-vl-plus"]);
  expect(request.messages[1].content).toEqual(expect.any(String));
  expect(mocks.pixels).not.toHaveBeenCalled();
});
it("allows only one inference for a quote used by two tabs", async () => {
  const scope = await fixture(); const quote = await quoteSceneReading(scope);
  const results = await Promise.allSettled([analyzeShotScene({ ...scope, ...quote }), analyzeShotScene({ ...scope, ...quote })]);
  expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
  expect(mocks.infer).toHaveBeenCalledTimes(1);
});
it("uses each source version once, including a re-opened image after a new direction or another source", async () => {
  const scope = await fixture();
  const source = { ...scope, imageId: 11 };
  const first = { ...source, ...await quoteSceneReading(source) };
  await expect(readSceneForRender(scope, first)).resolves.toContain("dancer");
  await expect(readSceneForRender(scope, first)).resolves.toContain("dancer");
  const revised = { ...source, adjustment: "one seated violinist" };
  const free = { ...revised, ...await quoteSceneReading(revised) };
  expect(free).toMatchObject({ estimatedCny: 0, cached: true, observed: layout.observed, layout: undefined });
  const prompt = await readSceneForRender(scope, free, revised.adjustment);
  expect(prompt).toContain("one seated violinist"); expect(prompt).toContain(layout.observed); expect(prompt).not.toContain("dancer");
  expect(await analyzeShotScene(free)).toMatchObject({ observed: layout.observed, people: [], uncertain: [] });
  const text = { ...scope, ...await quoteSceneReading(scope) };
  await readSceneForRender(scope, text);
  expect((await quoteSceneReading(source)).estimatedCny).toBe(0);
  expect(mocks.infer).toHaveBeenCalledTimes(2); expect(mocks.pixels).toHaveBeenCalledTimes(1);
  await expect(readSceneForRender({ ...scope, stableShotId: "other" }, first)).rejects.toThrow("镜头");
  const material = await mocks.material();
  material.warehouseImages[0].imageKey = "updated-pixels";
  await expect(readSceneForRender(scope, first)).rejects.toThrow("报价");
  const fresh = await quoteSceneReading(source);
  expect(fresh.estimatedCny).toBeGreaterThan(0);
  mocks.price.mockReturnValue({ priced: true, yuanPer1kTokens: .04 });
  await expect(readSceneForRender(scope, { ...source, ...fresh })).rejects.toThrow("报价");
  expect(mocks.infer).toHaveBeenCalledTimes(2);
});

it("parses a layout even when the model prefixes a JSON number", async () => {
  const scope = await fixture();
  const req = { ...scope, imageId: 11 };
  mocks.infer.mockResolvedValueOnce({ result: { choices: [{ message: { content:
    "```json\n2\n```\n" + JSON.stringify(layout) } }] } });
  const read = await analyzeShotScene({ ...req, ...await quoteSceneReading(req) });
  expect(read).toMatchObject({ observed: layout.observed, people: layout.people });
  expect(mocks.infer).toHaveBeenCalledTimes(1);
});

it("continues render from a confirmed schedule if analysis only returns a number", async () => {
  const scope = await fixture();
  mocks.infer.mockResolvedValueOnce({ result: { choices: [{ message: { content: "2" } }] } });
  const failed = await quoteSceneReading(scope);
  await expect(analyzeShotScene({ ...scope, ...failed })).rejects.toThrow("未完成");
  const basis = await sceneReadingBasis(scope);
  await confirmShotScene({ ...scope, basisKey: basis.basisKey, text: "阳台上的舞者向下面的骑行者挥手。" });
  const quote = await quoteSceneReading(scope);
  mocks.infer.mockResolvedValueOnce({ result: { choices: [{ message: { content: "2" } }] } });
  const prompt = await readSceneForRender(scope, { ...scope, ...quote });
  expect(prompt).toContain("舞者");
  expect(prompt).toContain("striped coat");
});
it("keeps an upstream failure out of automatic text fallback", async () => {
  const scope = await fixture();
  const quote = await quoteSceneReading(scope);
  mocks.infer.mockRejectedValueOnce(new Error("transport failure"));
  await expect(readSceneForRender(scope, { ...scope, ...quote })).rejects.toThrow("图片尚未提交生成");
});
it("continues render from shot source text if a first analysis is only a number", async () => {
  const scope = await fixture();
  mocks.infer.mockResolvedValueOnce({ result: { choices: [{ message: { content: "2" } }] } });
  const prompt = await readSceneForRender(scope, { ...scope, ...await quoteSceneReading(scope) });
  expect(prompt).toContain("striped coat");
});

it("continues with the shot text after an unusable composition and does not buy analysis again", async () => {
  const scope = await fixture();
  const quote = await quoteSceneReading(scope);
  mocks.infer.mockResolvedValueOnce({result:{choices:[{message:{content:"3"}}]}});
  const allowance = { stableShotId: scope.stableShotId, key: quote.key, estimatedCny: quote.estimatedCny };
  const first = await bookSceneStaging(scope, allowance);
  expect(first.fallback).toBe(true);
  expect(first.staging).toContain("striped coat");
  expect(first.reason).toMatch(/没有返回可用的构图/);
  expect(mocks.infer).toHaveBeenCalledTimes(1);
  await expect(bookSceneStaging(scope, allowance)).resolves.toMatchObject({ fallback: true, staging: "" });
  expect(mocks.infer).toHaveBeenCalledTimes(1);
});
it("uses the saved shot on vision authentication failure", async () => {
  const scope = await fixture();
  const quote = await quoteSceneReading(scope);
  mocks.infer.mockRejectedValueOnce(Object.assign(new Error("unauthorized"), { attempts: [{ status: 401, category: "auth" }] }));
  await expect(bookSceneStaging(scope, { stableShotId: scope.stableShotId, key: quote.key, estimatedCny: quote.estimatedCny }))
    .resolves.toMatchObject({ fallback: true, staging: "", reason: expect.stringContaining("鉴权失败") });
  expect(mocks.infer).toHaveBeenCalledTimes(1);
});
it("returns local staging fallback when the optional analysis does not return", async () => {
  const scope = await fixture();
  const { key, estimatedCny } = await quoteSceneReading(scope);
  mocks.infer.mockImplementationOnce(() => new Promise(() => {}));
  vi.useFakeTimers();
  try {
    const result = bookSceneStaging(scope, { stableShotId: scope.stableShotId, key, estimatedCny });
    await vi.advanceTimersByTimeAsync(7_001);
    await expect(result).resolves.toMatchObject({ fallback: true, staging: "", reason: expect.stringContaining("未完成") });
  } finally {
    vi.useRealTimers();
  }
});
