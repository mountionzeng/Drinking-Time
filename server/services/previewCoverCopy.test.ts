import { createHash, randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import sharp from "sharp";
import { COOKIE_NAME } from "../../shared/const";
import { createContext } from "../_core/context";
import { ENV } from "../_core/env";
import { sdk } from "../_core/sdk";
import { putChapterMedia } from "../chapterMediaStore";
import { upsertUser, createStory, createGeneratedImage, getStoryById, updateStory } from "../db";
import { assignStoryImageToShot } from "../repositories/images";
import { insertChapter } from "../repositories/chapters";
import { artSystemsRouter } from "../routers/artSystems";
import { appRouter } from "../routers";
import { openPreviewCoverCopy, preparePreviewCoverCopy, prepareBookSupportSketchUrl } from "./previewCoverCopy";
import { bookSupportSketchSvg, type BookSupportSketch } from "../../shared/bookSupportSketch";
import * as referenceHost from "./publicReferenceHost";
import * as cropper from "./bookAppearanceCrop";

const upload = vi.hoisted(() => vi.fn());
vi.mock("./videoTransition302", async original => ({ ...await original<typeof import("./videoTransition302")>(), uploadFileTo302: upload }));
const saved = { appOrigin: ENV.appOrigin, cookieSecret: ENV.cookieSecret, databaseUrl: ENV.databaseUrl, api302BaseUrl: ENV.api302BaseUrl };
afterEach(() => { Object.assign(ENV, saved); upload.mockReset(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("uploads the exact JPEG shown in the book composition preview and checks its pixels before reuse", async () => {
  const sketch: BookSupportSketch = {version:1,focus:"hands",shape:"box",ratio:"3:4"};
  const expected = await sharp(Buffer.from(bookSupportSketchSvg(sketch))).jpeg({quality:88}).toBuffer();
  const scope = {storyId:Date.now(),userId:4};
  upload.mockImplementation(async ({bytes}) => {
    expect(bytes.equals(expected)).toBe(true);
    return "https://file.302.ai/test-pose.jpg";
  });
  const get = vi.fn(async () => new Response(new Uint8Array(expected), {headers:{"content-type":"image/jpeg"}}));
  vi.stubGlobal("fetch",get);
  const url=await prepareBookSupportSketchUrl(scope,sketch);
  await expect(prepareBookSupportSketchUrl(scope,sketch)).resolves.toBe(url);
  expect(upload).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(2);
});

it("falls back after an unreadable OSS thumbnail and verifies the same reduced bytes on 302", async () => {
  vi.stubEnv("DISABLE_AUTH", "false");
  Object.assign(ENV, { databaseUrl: "", cookieSecret: randomUUID() });
  const author = await account("thumbnail-fallback");
  const story = await createStory({ userId: author.id, title: "Fixture", body: {} });
  const bytes = await sharp({ create: { width: 120, height: 80, channels: 3, background: "red" } }).png().toBuffer();
  const source = "data:image/png;base64," + bytes.toString("base64");
  const image = await createGeneratedImage({ storyId: story.id, userId: author.id, imageUrl: source });
  const scope = { storyId: story.id, userId: author.id, imageId: image.id, roundId: randomUUID() };
  const config = vi.spyOn(referenceHost, "ossConfigFromEnv").mockReturnValue({ bucket: "test", region: "test", accessKeyId: "fixture", accessKeySecret: "fixture" });
  const put = vi.spyOn(referenceHost, "putPublicReference").mockResolvedValue("https://objects.example.test/thumbnail.jpg");
  try {
    let thumbnail: Buffer | undefined;
    upload.mockImplementation(async input => { thumbnail = input.bytes; return "https://file.302.ai/test.jpg"; });
    const get = vi.fn(async () => new Response(new Uint8Array(thumbnail ?? [0]), { headers: { "content-type": "image/jpeg" } }));
    vi.stubGlobal("fetch", get);
    await preparePreviewCoverCopy(scope);
    expect(put).not.toHaveBeenCalled();
    get.mockClear();
    thumbnail = undefined;
    const receipt = await preparePreviewCoverCopy({ ...scope, allowPublicHosting: true });
    expect((await openPreviewCoverCopy(receipt, scope)).url).toMatch(/^https:\/\/file\.302/);
    expect(get).toHaveBeenCalledTimes(2);
    expect(put.mock.calls[0][0].bytes).toEqual(thumbnail);
    expect((await sharp(thumbnail).metadata()).width).toBe(60);
    get.mockImplementation(async () => new Response(null, { status: 503 }));
    await expect(preparePreviewCoverCopy(scope)).rejects.toThrow("本次没有提交生成");
  } finally { config.mockRestore(); put.mockRestore(); upload.mockReset(); }
});

async function account(name: string) {
  const openId = `email:${name}@example.invalid`;
  await upsertUser({ openId, name, role: "user", loginMethod: "email" });
  const token = await sdk.createSessionToken(openId, { name });
  const ctx = await createContext({ req: { headers: { cookie: `${COOKIE_NAME}=${token}` } }, res: {} } as Parameters<typeof createContext>[0]);
  expect(ctx.user?.role).toBe("user");
  return { id: ctx.user!.id, caller: artSystemsRouter.createCaller(ctx), ctx };
}

it("skips an unmatched material without publishing the full frame", async () => {
  Object.assign(ENV, {databaseUrl:"", cookieSecret:randomUUID()});
  const author = await account("surface-" + randomUUID());
  const story = await createStory({userId:author.id, title:"Surface",body:{}});
  const bytes = await sharp({create:{width:50,height:50,channels:3,background:"red"}}).png().toBuffer();
  const source = "data:image/png;base64," + bytes.toString("base64");
  const image = await createGeneratedImage({storyId:story.id,userId:author.id,imageUrl:source});
  const scope = {storyId:story.id,userId:author.id,imageId:image.id,roundId:randomUUID(),appearance:"clothing" as const};
  const crop = vi.spyOn(cropper,"bookAppearanceCrop").mockResolvedValue(undefined);
  try {
    await expect(preparePreviewCoverCopy(scope,source)).resolves.toBeUndefined();
    await expect(preparePreviewCoverCopy({...scope,userId:author.id+1},source)).rejects.toThrow("封面已更换");
    expect(upload).not.toHaveBeenCalled();
  } finally { crop.mockRestore(); }
});

it("rechecks the current book's thumbnail with GET before reusing it in a newly authorized round", async () => {
  vi.stubEnv("DISABLE_AUTH", "false");
  Object.assign(ENV, { databaseUrl: "", cookieSecret: randomUUID() });
  const author = await account("book-" + randomUUID());
  const story = await createStory({ userId: author.id, title: "Book", body: {} });
  const background = "#" + randomUUID().slice(0, 6);
  const original = await sharp({ create: { width: 60, height: 40, channels: 3, background } }).png().toBuffer();
  const source = "data:image/png;base64," + original.toString("base64");
  const image = await createGeneratedImage({ storyId: story.id, userId: author.id, imageUrl: source });
  const scope = { userId: author.id, storyId: story.id, imageId: image.id, reuseHostedThumbnail: true, roundId: randomUUID() };
  let thumbnail: Uint8Array = new Uint8Array();
  upload.mockReset().mockImplementation(async input => { thumbnail = input.bytes; return "https://file.302.ai/copy.jpg"; });
  const get = vi.fn(async () => new Response(Buffer.from(thumbnail), { headers: { "content-type": "image/jpeg" } }));
  vi.stubGlobal("fetch", get);
  const first = await preparePreviewCoverCopy(scope, source);
  const next = { ...scope, roundId: randomUUID() };
  const second = await preparePreviewCoverCopy(next, source);
  expect(upload).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(2);
  await expect(openPreviewCoverCopy(first, next)).rejects.toThrow();
  expect((await openPreviewCoverCopy(second, next)).url).toContain("/copy.jpg");
  await expect(preparePreviewCoverCopy({ ...next, userId: author.id + 1 })).rejects.toThrow();
  expect(get).toHaveBeenCalledTimes(2);
  get.mockResolvedValueOnce(new Response("replaced", { headers: { "content-type": "image/jpeg" } }));
  await preparePreviewCoverCopy({ ...scope, roundId: randomUUID() }, source);
  expect(upload).toHaveBeenCalledTimes(2);
  expect(get).toHaveBeenCalledTimes(4);
});

it("recovers a domestic mirror outage with the original byte-verified thumbnail and one upload across rounds", async () => {
  Object.assign(ENV, { databaseUrl: "", cookieSecret: randomUUID(), api302BaseUrl: "https://api.302ai.cn" });
  const author = await account("mirror-" + randomUUID());
  const story = await createStory({userId:author.id,title:"Mirror test",body:{}});
  const bytes = await sharp({create:{width:50,height:40,channels:3,background:"#fafafa"}}).png().toBuffer();
  const source = "data:image/png;base64," + bytes.toString("base64");
  const image = await createGeneratedImage({storyId:story.id,userId:author.id,imageUrl:source});
  const scope = {storyId:story.id,userId:author.id,imageId:image.id,roundId:randomUUID(),reuseHostedThumbnail:true};
  let copy = Buffer.alloc(0);
  upload.mockImplementation(async input=>{copy=Buffer.from(input.bytes);return "https://file.302.ai/mirror.jpg";});
  vi.stubGlobal("fetch",vi.fn(async (url:URL)=>url.hostname==="file.302ai.cn" ? new Response(null,{status:503})
    : new Response(new Uint8Array(copy),{headers:{"content-type":"image/jpeg"}})));
  for (const round of [scope,{...scope,roundId:randomUUID()}]) {
    const receipt=await preparePreviewCoverCopy(round,source);
    expect((await openPreviewCoverCopy(receipt,round)).url).toBe("https://file.302.ai/mirror.jpg");
  }
  expect(upload).toHaveBeenCalledTimes(1);
});

it("uses separate signed-in authors' books and prepares only the explicitly authorized reduced cover", async () => {
  vi.stubEnv("DISABLE_AUTH", "false");
  Object.assign(ENV, { databaseUrl: "", appOrigin: "http://localhost:3000", cookieSecret: randomUUID() });
  const a = await account("author-a"), b = await account("author-b");
  expect(a.id).not.toBe(b.id);
  const shot = { stableShotId: "scene", shotNo: 1, promptDraft: "海边的云。画面为海岸的黑白照片。" };
  const alice = await createStory({ userId: a.id, title: "Harbour", body: { shots: [shot] } });
  const bob = await createStory({ userId: b.id, title: "Meadow", body: { shots: [shot] } });
  const original = await sharp({ create: { width: 80, height: 60, channels: 3, background: "blue" } }).jpeg().withMetadata().toBuffer();
  const digest = createHash("sha256").update(original).digest("hex");
  const key = `chapters/${a.id}/${digest}.jpg`, source = `/api/wechat-import/media/${digest}.jpg`;
  await putChapterMedia(key, original);
  await insertChapter({ storyId: alice.id, userId: a.id, content: { title: "Harbour", layout: null, blocks: {
    body: "Sea", images: { [key]: { sha256: digest, mime: "image/jpeg", width: 80, height: 60, bytes: original.length, aiGenerated: false } },
    wechatImport: { storyId: "fixture", revisionId: "1", version: 1, importedAt: new Date().toISOString(), modules: [], warnings: [] },
    blockIds: [], containsAiText: false, settings: null, coverKey: key, bodyTextureKey: null, illustrations: [],
  } } });
  const image = await createGeneratedImage({ storyId: alice.id, userId: a.id, imageKey: key, imageUrl: source, prompt: "paper", isCurrent: false });
  await updateStory(alice.id, a.id, { body: { shots: [shot], publishing: { cover: { assetId: image.id, createdAt: 1, sourceCoreRevision: 1 } },
    artDirection: { recipe: { version: 1, system: { name: "Gouache", confirmedAt: 1, filmStyleImageId: image.id } } } } });
  expect(await a.caller.previewArtBasis({ storyId: alice.id })).toMatchObject({ source: "Harbour", coverImageId: image.id, needsCoverCopy: true });
  expect(await b.caller.previewArtBasis({ storyId: bob.id })).toMatchObject({ source: "Meadow", coverImageId: null, needsCoverCopy: false });
  const plan = { storyId: alice.id, sampleShotIds: ["scene"], instruction: "试图", operationToken: randomUUID() };
  await expect(a.caller.previewPlan(plan)).rejects.toThrow("勾选");
  await expect(b.caller.previewPlan({ ...plan, storyId: bob.id, coverCopyImageId: image.id })).rejects.toThrow("封面已更换");
  await expect(b.caller.previewArtBasis({ storyId: alice.id })).rejects.toThrow();
  expect(upload).not.toHaveBeenCalled();
  const plain = await b.caller.previewPlan({ ...plan, storyId: bob.id });
  expect(plain.baselineImageId).toBeNull();
  expect(plain.coverCopy).toBeUndefined();

  let copy = Buffer.alloc(0);
  upload.mockImplementation(async ({ bytes }) => { copy = Buffer.from(bytes); return "https://file.302.ai/synth.jpg"; });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(copy), { headers: { "content-type": "image/jpeg" } })));
  const batch = await a.caller.previewPlan({ ...plan, coverCopyImageId: image.id });
  expect((await a.caller.previewPlan({ ...plan, coverCopyImageId: image.id })).id).toBe(batch.id);
  expect(upload).toHaveBeenCalledTimes(1);
  const metadata = await sharp(copy).metadata();
  expect([metadata.width, metadata.height, metadata.exif, metadata.icc]).toEqual([40,30,undefined,undefined]);
  expect(copy.equals(original)).toBe(false);
  expect(JSON.stringify(batch)).not.toContain("synth.jpg");
  const scope = { userId: a.id, storyId: alice.id, imageId: image.id, roundId: batch.id };
  const receipt = batch.coverCopy!.receipt;
  expect(await openPreviewCoverCopy(receipt, scope)).toMatchObject({ source, url: expect.stringContaining("synth.jpg") });
  for (const change of [{ userId: b.id }, { storyId: bob.id }, { roundId: randomUUID() }])
    await expect(openPreviewCoverCopy(receipt, { ...scope, ...change })).rejects.toThrow("失效");
  await expect(b.caller.previewRead({ storyId: alice.id })).rejects.toThrow();
  expect((await a.caller.previewRead({ storyId: alice.id }))[0].shots[0].status).toBe("planned");
  expect((await b.caller.previewRead({ storyId: bob.id }))[0].coverCopy).toBeUndefined();
  const other = await createGeneratedImage({ storyId: bob.id, userId: b.id, imageUrl: "https://example.invalid/meadow.jpg", prompt: "pastel", isCurrent: false });
  await updateStory(bob.id, b.id, { body: { shots: [shot], publishing: { cover: { assetId: other.id, createdAt: 1, sourceCoreRevision: 1 } } } });
  expect(await b.caller.previewArtBasis({ storyId: bob.id })).toMatchObject({ coverImageId: other.id, needsCoverCopy: false });
  expect((await b.caller.previewPlan({ ...plan, storyId: bob.id, operationToken: randomUUID() })).baselineImageId).toBe(other.id);
  const generator = await import("./legnextImage");
  const render = vi.spyOn(generator, "generateLegnextImage").mockResolvedValue({ status: "error", message: "simulated supplier refusal" });
  try {
    await appRouter.createCaller(a.ctx).storyAgent.generateForMobile({ storyId: alice.id, previewBatchId: batch.id,
      shotNo: 1, costConfirmation: { accepted: true, estimatedCny: 0.68 } });
    expect(render).toHaveBeenCalledTimes(1);
    const options = render.mock.calls[0][2];
    expect(options?.referenceImageUrl).toBeUndefined();
    expect(options?.styleRef).toContain("synth.jpg");
    expect(render.mock.calls[0][0]).toMatch(/--no [^\n]*, color/);
    expect(JSON.stringify(options)).not.toMatch(/wechat-import|data:image/);
    // A different confirmed film style supersedes the book cover and does not enter the prompt-image slot.
    const styleUrl = "data:image/jpeg;base64," + copy.toString("base64");
    const style = await createGeneratedImage({ storyId: alice.id, userId: a.id, imageUrl: styleUrl, isCurrent: false });
    const current = await getStoryById(alice.id, a.id);
    await updateStory(alice.id, a.id, { body: { ...(current!.body as object),
      artDirection: { recipe: { version: 2, system: { name: "Film", confirmedAt: 1, filmStyleImageId: style.id } } } } });
    expect(await a.caller.previewArtBasis({ storyId: alice.id })).toMatchObject({
      coverImageId: image.id, filmStyleImageId: style.id, needsCoverCopy: true, styleCopyImageId: style.id });
    await expect(a.caller.previewPlan({ ...plan, operationToken: randomUUID() })).rejects.toThrow("画风参考");
    upload.mockImplementation(async ({ bytes }) => { copy = Buffer.from(bytes); return "https://file.302.ai/style-copy.jpg"; });
    async function checkRequest(explicitId?: number) {
      const before = render.mock.calls.length;
      const next = await a.caller.previewPlan({ ...plan, imageId: explicitId, coverCopyImageId: style.id, operationToken: randomUUID() });
      expect(next.coverRole).toBe(explicitId ? undefined : "source-only");
      await appRouter.createCaller(a.ctx).storyAgent.generateForMobile({ storyId: alice.id, previewBatchId: next.id,
        shotNo: 1, costConfirmation: { accepted: true, estimatedCny: 0.68 } });
      expect(render).toHaveBeenCalledTimes(before + 1);
      const args = render.mock.lastCall![2];
      expect(args?.referenceImageUrl).toBeUndefined();
      expect(args?.styleRef).toContain("style-copy.jpg");
      expect(args?.styleRef).not.toMatch(/wechat-import|data:image|synth\.jpg/);
    }
    await checkRequest();
    const frameUrl = "data:image/jpeg;base64," + original.toString("base64");
    const frame = await createGeneratedImage({ storyId: alice.id, userId: a.id, imageUrl: frameUrl, isCurrent: false });
    await assignStoryImageToShot({ storyId: alice.id, userId: a.id, imageId: frame.id, shotNo: "SH01", shotIdentity: shot.stableShotId });
    await checkRequest();
    await checkRequest(style.id);
    expect(upload.mock.calls.length).toBeGreaterThan(1);
  } finally { render.mockRestore(); }
});
