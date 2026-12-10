import { afterEach, expect, it, vi } from "vitest";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { IMAGE_RECEIPT_LOOKUP_UNAVAILABLE, IMAGE_RECEIPT_NOT_FOUND } from "../../shared/imageOrderAdmission";
const m = vi.hoisted(() => ({ save: vi.fn(), access: vi.fn(), download: vi.fn(), publicUrl: vi.fn(), imageDir: vi.fn() }));
vi.mock("./legnextImageDownload", async original => ({
  ...await original<typeof import("./legnextImageDownload")>(),
  downloadLegnextImage: m.download,
}));
vi.mock("./imageGen", () => ({ storeImageBytes: m.save, toPublicImageUrl: m.publicUrl, localImageDir: m.imageDir }));
vi.mock("./computeRequestAccess", () => ({ assertComputeRequestAccess: m.access }));
import { generateLegnextImage, legnextPrompt, legnextRetexturePrompt, isPlainAsciiPrompt, LEGNEXT_RETEXTURE_MAX_PROMPT_CHARS, resumeLegnextImage } from "./legnextImage";
const id = "12345678-1234-1234-1234-123456789abc";
const receipt = `legnext:${id}`;
it("keeps partial book downloads and uses the saved delivery URLs after the job lookup expires", async () => {
  const dir = await mkdtemp(path.join(tmpdir(),"legnext-interrupted-"));
  m.imageDir.mockReturnValue(dir);
  const urls = [0,1,2,3].map(i=>"https://oss.filenest.top/"+i+".png");
  const png = await sharp({create:{width:80,height:80,channels:3,background:"teal"}}).png().toBuffer();
  const lookup = vi.fn()
    .mockResolvedValueOnce(Response.json({status:"completed",output:{image_urls:urls}}))
    .mockResolvedValueOnce(Response.json({code:404,message:"Task not found"},{status:404}));
  vi.stubGlobal("fetch",lookup);
  let interrupted = true;
  m.download.mockImplementation(async (url: URL) => {
    if (interrupted && [urls[0],urls[2]].includes(url.href)) throw Error("transfer interrupted");
    return png;
  });
  m.save.mockImplementation(async (bytes,_mime,options) => {
    const name = path.basename(options.storageKey);
    await writeFile(path.join(dir,name),bytes);
    return {imageUrl:"/api/images/"+name,imageKey:options.storageKey};
  });
  try {
    const first = await resumeLegnextImage(receipt,"book-diffusion");
    expect(first.status).toBe("error");
    expect(first.partialCandidates?.map(c=>c.candidateIndex)).toEqual([1,3]);
    interrupted=false;
    m.download.mockClear();
    const recovered = await resumeLegnextImage(receipt,"book-diffusion");
    expect(recovered.status).toBe("ok");
    expect(recovered.candidates?.map(c=>c.candidateIndex)).toEqual([0,1,2,3]);
    expect(m.download.mock.calls.map(([url])=>url.href).sort()).toEqual([urls[0],urls[2]]);
    expect(m.save).toHaveBeenCalledTimes(4);
    expect(lookup.mock.calls.every(([,init])=>!init.method)).toBe(true);
  } finally {await rm(dir,{recursive:true,force:true});}
});
it("recovers verified book candidates from the exact missing provider job in their original order", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "legnext-book-candidates-"));
  m.imageDir.mockReturnValue(dir);
  const key = createHash("sha256").update(id).digest("hex");
  const name = (index: number) => `legnext-${key}-${index}.png`;
  const png = await sharp({create:{width:80,height:80,channels:3,background:"blue"}}).png().toBuffer();
  const lookup = vi.fn().mockImplementation(async () => Response.json({code:404,message:"Task not found"}, {status:404}));
  vi.stubGlobal("fetch", lookup);
  try {
    await writeFile(path.join(dir,name(3)), png);
    await writeFile(path.join(dir,name(0)), png.subarray(0,50));
    await writeFile(path.join(dir,name(1)), png);
    const result = await resumeLegnextImage(receipt,"book-diffusion");
    expect(result.status).toBe("ok");
    expect(result.candidates?.map(c=>c.imageUrl)).toEqual([1,3].map(index=>"/api/images/"+name(index)));
    expect(lookup).toHaveBeenCalledOnce();
    expect(lookup.mock.calls[0][1].method).toBeUndefined();
    expect(m.download).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
    const other = "legnext:22345678-1234-1234-1234-123456789abc";
    expect(await resumeLegnextImage(other,"book-diffusion")).toMatchObject({status:"error",message:IMAGE_RECEIPT_NOT_FOUND});
    lookup.mockImplementationOnce(async () => Response.json({code:404,message:"Task not found"},{status:503}));
    expect(await resumeLegnextImage(receipt,"book-diffusion")).toMatchObject({status:"error",message:IMAGE_RECEIPT_LOOKUP_UNAVAILABLE});
  } finally { await rm(dir,{recursive:true,force:true}); }
});
it("returns the existing receipt when a status body hangs without aborting", async () => {
  vi.useFakeTimers();
  try {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: () => new Promise(() => {}) });
    vi.stubGlobal("fetch", fetcher);
    const result = resumeLegnextImage(receipt);
    await vi.advanceTimersByTimeAsync(15_001);
    expect(await result).toMatchObject({ errorCode: "timeout_pending", providerTaskId: receipt });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][1].method).toBeUndefined();
  } finally { vi.useRealTimers(); }
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });
it("pins V7 Fast and strips switches that change price", () => {
  expect(legnextPrompt("boat --v 6 --turbo --draft --q 4 --ar 1:1")).toBe("boat --v 7 --fast --ar 3:4");
});
it("sends all uploaded book references to Legnext in exactly one paid request", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  m.publicUrl.mockImplementation(async (source: string) => `https://files.example.com/${source.split('/').pop()}`);
  const fetcher = vi.fn().mockResolvedValue({ok:true,json:async()=>({job_id:id})});
  vi.stubGlobal("fetch",fetcher);
  await generateLegnextImage("teapot",vi.fn(),{inlinePoll:false,referenceImageUrl:"/api/images/first.png",referenceContextImageUrls:["/api/images/second.png"],aspectRatio:"16:9"});
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe("https://api.legnext.ai/api/v1/diffusion");
  const prompt = JSON.parse(fetcher.mock.calls[0][1].body).text;
  expect(prompt).toContain("https://files.example.com/first.png https://files.example.com/second.png");
  expect(prompt).toContain("--v 7 --fast --ar 16:9");
});
it("passes an expiring signed image URL to the provider without removing its query", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  const signed = "https://example.test/api/chapter-media?key=fictional&e=9999999999999&token=fictional";
  m.publicUrl.mockImplementation(async (source: string) => source);
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ job_id: id }) });
  vi.stubGlobal("fetch", fetcher);
  await generateLegnextImage("paper boat", vi.fn(), { inlinePoll: false, referenceImageUrl: signed });
  expect(fetcher).toHaveBeenCalledOnce();
  expect(JSON.parse(fetcher.mock.calls[0][1].body).text).toContain(signed);
});
it("uses the exact byte-verified receipt URL without uploading or rewriting it a second time",async()=>{
  vi.stubEnv("LEGNEXT_API_KEY","test");
  const checked="https://file.302.ai/checked.jpg";
  const post=vi.fn().mockResolvedValue({ok:true,json:async()=>({job_id:id})});
  vi.stubGlobal("fetch",post);
  await generateLegnextImage("teapot",vi.fn(),{inlinePoll:false,styleRef:checked,verifiedReferenceUrls:[checked]});
  expect(m.publicUrl).not.toHaveBeenCalled();
  expect(post).toHaveBeenCalledOnce();
  expect(JSON.parse(post.mock.calls[0][1].body).text).toContain("--sref "+checked);
});
it("does not submit or silently drop references when one upload fails", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  m.publicUrl.mockResolvedValueOnce("https://files.example.com/first.png").mockResolvedValueOnce(undefined);
  const fetcher=vi.fn(); vi.stubGlobal("fetch",fetcher);
  const result=await generateLegnextImage("teapot",vi.fn(),{referenceImageUrl:"/api/images/first.png",referenceContextImageUrls:["/api/images/second.png"]});
  expect(result.message).toContain("本次没有提交图片任务");
  expect(result).toMatchObject({submissionNotStarted:true,errorCode:"reference_unavailable"});
  expect(result.message).not.toContain("先保存图片到仓库");
  expect(fetcher).not.toHaveBeenCalled();
});
it("fails closed without a key and does not call 302", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", ""); const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  expect((await generateLegnextImage("boat", vi.fn())).status).toBe("error");
  expect(fetcher).not.toHaveBeenCalled();
});
it("does not retry ambiguous paid submission", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test"); const fetcher = vi.fn().mockRejectedValue(new Error("secret")); vi.stubGlobal("fetch", fetcher);
  expect(await generateLegnextImage("boat", vi.fn())).toMatchObject({ status: "error", submissionUncertain: true });
  expect(fetcher).toHaveBeenCalledTimes(1); expect(m.access).toHaveBeenCalledOnce();
});
it.each([400, 429, 500, 502])("persists a receipt returned with HTTP %s instead of losing the accepted task", async status => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  const accepted = vi.fn();
  const fetcher = vi.fn().mockResolvedValue({ ok: false, status, json: async () => ({ job_id: id, status: "failed", error: { code: 400 } }) });
  vi.stubGlobal("fetch", fetcher);
  expect(await generateLegnextImage("boat", accepted, { inlinePoll: false }))
    .toMatchObject({ providerTaskId: receipt, errorCode: "timeout_pending" });
  expect(accepted).toHaveBeenCalledOnce();
  expect(accepted).toHaveBeenCalledWith(receipt);
  expect(fetcher).toHaveBeenCalledOnce();
});
it("keeps a refusal without a receipt definite, without inventing an accepted task", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  const accepted = vi.fn();
  const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 402, json: async () => ({ error: { code: 402, message: "Quota exhausted" } }) });
  vi.stubGlobal("fetch", fetcher);
  const result = await generateLegnextImage("boat", accepted);
  expect(result).toMatchObject({ status: "error", providerError: { httpStatus: 402 } });
  expect(result.submissionUncertain).not.toBe(true);
  expect(result.providerTaskId).toBeUndefined();
  expect(accepted).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledOnce();
});
it("keeps an HTTP 502 without a valid receipt uncertain and never repeats the paid POST", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  const accepted = vi.fn();
  const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 502, json: async () => ({ job_id: "invalid" }) });
  vi.stubGlobal("fetch", fetcher);
  expect(await generateLegnextImage("boat", accepted)).toMatchObject({ status: "error", submissionUncertain: true });
  expect(accepted).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledOnce();
});
it("preserves receipt if durable acceptance callback fails; no poll or second POST", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test"); const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ job_id: id }) }); vi.stubGlobal("fetch", fetcher);
  const accepted = vi.fn().mockRejectedValue(new Error("disk"));
  expect(await generateLegnextImage("boat", accepted)).toMatchObject({ providerTaskId: receipt });
  expect(accepted).toHaveBeenCalledWith(receipt); expect(fetcher).toHaveBeenCalledTimes(1);
});
it.each(["pending", "processing", "retry", "staged"])("resumes %s only by GET", async status => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status }) }); vi.stubGlobal("fetch", fetcher);
  expect(await resumeLegnextImage(receipt)).toMatchObject({ providerTaskId: receipt, errorCode: "timeout_pending" });
  expect(fetcher).toHaveBeenCalledOnce(); expect(fetcher.mock.calls[0][1].method).toBeUndefined();
});
it("distinguishes provider-confirmed failure from a retryable pending response", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: "failed" }) });
  vi.stubGlobal("fetch", fetcher);
  const result = await resumeLegnextImage(receipt);
  expect(result).toMatchObject({ status: "error", providerTaskId: receipt });
  expect(result.errorCode).not.toBe("timeout_pending");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("persists all four completed outputs with stable keys before success", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ status: "completed", output: { image_urls: [1,2,3,4].map(n => `https://images.sexapi.ai/${n}.png`) } }) })
    .mockResolvedValue({ ok: true, arrayBuffer: async () => Uint8Array.from([137,80,78,71]).buffer });
  vi.stubGlobal("fetch", fetcher); m.save.mockImplementation(async (_bytes, _mime, o) => ({ imageUrl: "/api/images/" + o.storageKey, imageKey: o.storageKey }));
  m.download.mockResolvedValue(Uint8Array.from([137,80,78,71]));
  const result = await resumeLegnextImage(receipt);
  expect(result.status).toBe("ok"); expect(result.candidates).toHaveLength(4); expect(m.save).toHaveBeenCalledTimes(4);
  expect(result.imageUrl).not.toContain(id);
});
it("takes four ordered candidates from one provider-confirmed diffusion grid", async () => {
  const url = "https://oss.filenest.top/grid.png";
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    status: "completed", task_type: "diffusion",
    output: { image_url: url, image_urls: [url], available_actions: { upscale: [0, 1, 2, 3] } },
  }) });
  vi.stubGlobal("fetch", fetcher);
  const shades = [24, 60, 120, 220];
  const tiles = await Promise.all(shades.map(async (value, index) => ({
    left: index % 2 * 256, top: Math.floor(index / 2) * 256,
    input: await sharp({ create: { width: 256, height: 256, channels: 3,
      background: { r: value, g: value, b: value } } }).png().toBuffer(),
  })));
  m.download.mockResolvedValue(await sharp({ create: { width: 512, height: 512, channels: 3,
    background: "white" } }).composite(tiles).png().toBuffer());
  m.save.mockImplementation(async (_bytes, _mime, o) => ({ imageUrl: o.storageKey, imageKey: o.storageKey }));
  expect(await resumeLegnextImage(receipt)).toMatchObject({
    status: "ok", providerTaskId: receipt,
    candidates: shades.map((_, index) => ({ imageKey: expect.stringMatching(new RegExp(`-${index}\\.png$`)) })),
  });
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0][1].method).toBeUndefined();
  expect(m.download).toHaveBeenCalledOnce();
  expect(String(m.download.mock.calls[0][0])).toBe(url);
  const saved = await Promise.all(m.save.mock.calls.map(async ([bytes]) => {
    const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    return [info.width, info.height, data[0]];
  }));
  expect(saved).toEqual(shades.map(value => [256, 256, value]));
});
it("keeps a single diffusion URL pending without four provider action indices", async () => {
  const url = "https://oss.filenest.top/one.png";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    status: "completed", task_type: "diffusion",
    output: { image_url: url, image_urls: [url], available_actions: { upscale: [0] } },
  }) }));
  expect(await resumeLegnextImage(receipt)).toMatchObject({ errorCode: "timeout_pending", providerTaskId: receipt });
  expect(m.download).not.toHaveBeenCalled();
});
it("refuses unexpected asset hosts without fetching them", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: "completed", output: { image_urls: Array(4).fill("http://127.0.0.1/private") } }) }); vi.stubGlobal("fetch", fetcher);
  expect(await resumeLegnextImage(receipt)).toMatchObject({ status: "error", providerTaskId: receipt }); expect(fetcher).toHaveBeenCalledTimes(1);
});
it("inlinePoll:false returns pending right after the durable receipt, without any GET", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test"); const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ job_id: id }) }); vi.stubGlobal("fetch", fetcher);
  const accepted = vi.fn().mockResolvedValue(undefined);
  expect(await generateLegnextImage("boat", accepted, { inlinePoll: false })).toMatchObject({ status: "error", providerTaskId: receipt });
  expect(accepted).toHaveBeenCalledWith(receipt); expect(fetcher).toHaveBeenCalledTimes(1);
});

it("uploads a shared composition/style/identity reference only once", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  m.publicUrl.mockResolvedValue("https://files.example.com/reference.png");
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ job_id: id }) });
  vi.stubGlobal("fetch", fetcher);
  await generateLegnextImage("teapot", vi.fn(), { inlinePoll: false, referenceImageUrl: "/ref.png", styleRef: "/ref.png", characterRef: "/ref.png", imageWeight: 2 });
  expect(m.publicUrl).toHaveBeenCalledTimes(1);
  const prompt = JSON.parse(fetcher.mock.calls[0][1].body).text;
  expect(prompt).toContain("--iw 2");
  expect(prompt).toContain("--sref https://files.example.com/reference.png");
  expect(prompt).toContain("--oref https://files.example.com/reference.png");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("keeps the two art references in one style flag, apart from the scene reference", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  m.publicUrl.mockImplementation(async url => "https://files.example.com" + url);
  const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>({job_id:id})});
  vi.stubGlobal("fetch",fetcher);
  await generateLegnextImage("a station",vi.fn(),{inlinePoll:false,aspectRatio:"1:1",referenceImageUrl:"/station",styleRef:"/ink",additionalStyleRefs:["/paper","/ink"]});
  const prompt=JSON.parse(fetcher.mock.calls[0][1].body).text;
  expect(prompt).toMatch(/^https:\/\/files.example.com\/station /);
  expect(prompt).toContain("--sref https://files.example.com/ink https://files.example.com/paper");
  expect(prompt.match(/--sref/g)).toHaveLength(1);
  expect(prompt).toContain("--ar 1:1");
  expect(m.publicUrl).toHaveBeenCalledTimes(3);
});

it("downloads all four candidates concurrently, retaining provider order despite completion order", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: "completed", output: { image_urls: [0,1,2,3].map(n => `https://images.sexapi.ai/${n}.png`) } }) }));
  const release: (() => void)[] = [];
  m.download.mockImplementation(() => new Promise(resolve => release.push(() => resolve(Uint8Array.from([137,80,78,71])))));
  m.save.mockImplementation(async (_bytes, _mime, options) => ({ imageUrl: options.storageKey, imageKey: options.storageKey }));
  const resultPromise = resumeLegnextImage(receipt);
  await vi.waitFor(() => expect(release).toHaveLength(4));
  for (const done of release.reverse()) done();
  const result = await resultPromise;
  expect(result.status).toBe("ok");
  expect(result.candidates?.map(candidate => candidate.imageKey?.slice(-5))).toEqual(["0.png", "1.png", "2.png", "3.png"]);
});

it("waits for other transfers after one fails and never reports partial success", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: "completed", output: { image_urls: [0,1,2,3].map(n => `https://images.sexapi.ai/${n}.png`) } }) }));
  let release!: () => void;
  m.download.mockRejectedValueOnce(new Error("CDN timeout"))
    .mockImplementation(() => new Promise(resolve => { release = () => resolve(Uint8Array.from([137,80,78,71])); }))
    .mockResolvedValueOnce(Uint8Array.from([137,80,78,71]))
    .mockResolvedValueOnce(Uint8Array.from([137,80,78,71]));
  m.save.mockResolvedValue({ imageUrl: "/saved.png", imageKey: "saved.png" });
  let settled = false;
  const result = resumeLegnextImage(receipt).then(value => { settled = true; return value; });
  await vi.waitFor(() => expect(m.download).toHaveBeenCalledTimes(4));
  expect(settled).toBe(false); release();
  expect(await result).toMatchObject({ status: "error", errorCode: "timeout_pending", providerTaskId: receipt });
});


it("edits the exact uploaded canvas through Retexture without diffusion references or a new aspect ratio", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  m.publicUrl.mockResolvedValue("https://files.example.com/original.png");
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ job_id: id }) });
  vi.stubGlobal("fetch", fetcher);
  const accepted = vi.fn();
  await generateLegnextImage("subtler colors --ar 16:9 --turbo --v 8.2", accepted, { editMode: "retexture", inlinePoll: false, referenceImageUrl: "/original.png" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe("https://api.legnext.ai/api/v1/retexture");
  const payload = JSON.parse(fetcher.mock.calls[0][1].body);
  expect(payload.imgUrl).toBe("https://files.example.com/original.png");
  expect(payload.remixPrompt).toContain("subtler colors");
  expect(payload.remixPrompt).toBe("subtler colors");
  expect(payload.remixPrompt).not.toContain("--");
  expect(payload.remixPrompt).not.toMatch(/--ar|--turbo|--fast|--iw|--sref/);
  expect(payload).not.toHaveProperty("text");
  expect(accepted).toHaveBeenCalledWith(receipt);
});
it("sends Retexture as one line without diffusion flags and refuses over-long text before submitting", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  m.publicUrl.mockResolvedValue("https://files.example.com/original.png");
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ job_id: id }) });
  vi.stubGlobal("fetch", fetcher);
  await generateLegnextImage("line one\nline two   line three", vi.fn(), { editMode: "retexture", inlinePoll: false, referenceImageUrl: "/original.png" });
  expect(JSON.parse(fetcher.mock.calls[0][1].body).remixPrompt).toBe("line one line two line three");
  expect(legnextRetexturePrompt("a\nb --v 8.2 --fast")).toBe("a b");
  fetcher.mockClear();
  const tooLong = await generateLegnextImage("a".repeat(LEGNEXT_RETEXTURE_MAX_PROMPT_CHARS + 1), vi.fn(), { editMode: "retexture", inlinePoll: false, referenceImageUrl: "/original.png" });
  expect(tooLong).toMatchObject({ status: "error" });
  expect(tooLong.message).toContain("本次未提交");
  expect(fetcher).not.toHaveBeenCalled();
  await generateLegnextImage("a".repeat(LEGNEXT_RETEXTURE_MAX_PROMPT_CHARS), vi.fn(), { editMode: "retexture", inlinePoll: false, referenceImageUrl: "/original.png" });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("refuses a Retexture prompt containing Chinese or full-width punctuation before submitting, without stripping it", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  m.publicUrl.mockResolvedValue("https://files.example.com/original.png");
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ job_id: id }) });
  vi.stubGlobal("fetch", fetcher);
  for (const text of ["只改颜色", "smoother colors，keep the rest", "smoother colors\u3002"]) {
    const refused = await generateLegnextImage(text, vi.fn(), { editMode: "retexture", inlinePoll: false, referenceImageUrl: "/original.png" });
    expect(refused).toMatchObject({ status: "error" });
    expect(refused.message).toContain("纯英文");
    expect(refused.message).toContain("本次未提交");
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect(isPlainAsciiPrompt("Refine only: smoother dots, keep text. --v 7")).toBe(true);
  expect(isPlainAsciiPrompt("keep\u00a0text")).toBe(false);
});
it("refuses Retexture without a unique base image before submitting", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  expect((await generateLegnextImage("edit", vi.fn(), { editMode: "retexture" })).status).toBe("error");
  expect((await generateLegnextImage("edit", vi.fn(), { editMode: "retexture", referenceImageUrl: "/base", styleRef: "/other" })).status).toBe("error");
  expect(fetcher).not.toHaveBeenCalled();
});
it.each([1, 2, 4])("recovers actual Retexture outputs (%i) without purchasing extra candidates", async count => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: "completed", output: { image_urls: Array.from({length:count}, (_,i)=>`https://images.sexapi.ai/${i}.png`) } }) }));
  m.download.mockResolvedValue(Uint8Array.from([137,80,78,71]));
  m.save.mockImplementation(async (_bytes, _mime, options) => ({imageUrl: options.storageKey, imageKey: options.storageKey}));
  const result = await resumeLegnextImage(receipt, "retexture");
  expect(result.status).toBe("ok"); expect(result.candidates).toHaveLength(count);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("keeps incomplete diffusion pending and supports a singular edit output", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok:true, json:async()=>({status:"completed",output:{image_url:"https://images.sexapi.ai/one.png"}}) }));
  m.download.mockResolvedValue(Uint8Array.from([137,80,78,71]));m.save.mockResolvedValue({imageUrl:"/one.png",imageKey:"one"});
  expect((await resumeLegnextImage(receipt)).errorCode).toBe("timeout_pending");
  expect((await resumeLegnextImage(receipt,"retexture")).candidates).toHaveLength(1);
});

it("reports invalid prompt rejection safely and never repeats the purchase", async () => {
  const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>({status:"failed",error:{raw_message:"Invalid_Prompt_Parameter secret-url"}})});
  vi.stubGlobal("fetch",fetcher);
  const result=await resumeLegnextImage(receipt,"retexture");
  expect(result.message).toContain("MJ 拒绝了精修参数");expect(result.message).not.toContain("secret-url");expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([
  ["provider did not acknowledge within grace period after submit timeout",0,"宽限期内仍未收到上游确认"],
  ["task timeout: fetch failed: internal task id is empty",undefined,"上游未返回内部任务编号"],
])("recognizes a terminal upstream timeout in a receipt (%s)", async (reason,consume,expected) => {
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:true,json:async()=>({status:"failed",error:{code:500,raw_message:reason},meta:{usage:{consume}}})}));
  const result = await resumeLegnextImage(receipt);
  expect(result).toMatchObject({providerConfirmedFailure:true,errorCode:"upstream_timeout",providerTaskId:receipt});
  expect(result.message).toContain(expected);
  expect(result.message?.includes("消耗 0 点")).toBe(consume===0);
});
it.each([0, undefined])("explains a terminal reference fetch failure without claiming an unverified refund (%s)", async consume => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ok:true,json:async()=>({status:"failed",error:{code:400,raw_message:"reference image could not be fetched: https://secret.test/?token=secret"},meta:{usage:{consume}}})}));
  const result=await resumeLegnextImage(receipt);
  expect(result.message).toContain("参考图片未能被供应商读取");
  expect(result.errorCode).not.toBe("timeout_pending");
  expect(result.message?.includes("回执显示未扣费")).toBe(consume===0);
  expect(result.providerError?.message).not.toContain("secret.test");
  expect(fetch).toHaveBeenCalledOnce();
});

it("returns a final reference failure immediately during inline polling", async () => {
  vi.useFakeTimers();
  try {
    vi.stubEnv("LEGNEXT_API_KEY", "test");
    const fetcher = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ job_id: id }) })
      .mockResolvedValue({ ok: true, json: async () => ({ status: "failed", error: { raw_message: "reference image could not be fetched" }, meta: { usage: { consume: 0 } } }) });
    vi.stubGlobal("fetch", fetcher);
    const pending = generateLegnextImage("paper boat", vi.fn());
    await vi.runAllTimersAsync();
    const result = await pending;
    expect(result.errorCode).not.toBe("timeout_pending");
    expect(result.message).toContain("参考图片未能被供应商读取");
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});

it("returns when a hanging paid POST ignores AbortSignal", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  const accepted = vi.fn();
  const fetcher = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetcher);
  const started = Date.now();
  const result = await generateLegnextImage("a quiet harbor at dusk", accepted, { submitTimeoutMs: 30, inlinePoll: false });
  expect(Date.now() - started).toBeLessThan(1_000);
  expect(result).toMatchObject({ status: "error", submissionUncertain: true });
  expect(accepted).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledOnce();
});
it("saves a late receipt to the same operation after reporting an uncertain submit", async () => {
  vi.stubEnv("LEGNEXT_API_KEY", "test");
  let complete!: (response: Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>(resolve => { complete = resolve; }));
  vi.stubGlobal("fetch", fetcher);
  const accepted = vi.fn();
  const result = await generateLegnextImage("harbor", accepted, { submitTimeoutMs: 20, inlinePoll: false });
  expect(result.submissionUncertain).toBe(true);
  complete(Response.json({ job_id: id }));
  await vi.waitFor(() => expect(accepted).toHaveBeenCalledWith(receipt));
  expect(fetcher).toHaveBeenCalledOnce();
});
