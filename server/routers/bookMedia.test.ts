import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
const mocks = vi.hoisted(() => ({
  current: vi.fn(),
  start: vi.fn(),
  local: vi.fn(),
  takes: vi.fn(),
  story: vi.fn(), images: vi.fn(), chapter:vi.fn(), assets:vi.fn(), material:vi.fn(),
}));
vi.mock("../repositories/chapters",async orig=>({...await orig<typeof import("../repositories/chapters")>(),getChapter:mocks.chapter}));
vi.mock("../services/imageAssets",async orig=>({...await orig<typeof import("../services/imageAssets")>(),getStoryImageAssets:mocks.assets}));
vi.mock("../services/storyMaterials",async orig=>({...await orig<typeof import("../services/storyMaterials")>(),getStoryMaterialState:mocks.material}));
vi.mock("../repositories/stories", async original => ({...await original<typeof import("../repositories/stories")>(),getStoryById:mocks.story}));
vi.mock("../repositories/images", async original => ({...await original<typeof import("../repositories/images")>(),getStoryGeneratedImages:mocks.images}));
vi.mock("../services/bookMediaTarget", () => ({
  bookMediaTargetIsCurrent: mocks.current,
}));
vi.mock("../services/videoJobs", () => ({ startShotVideoJob: mocks.start }));
vi.mock("../services/localMotionVideo", () => ({ createLocalMotionVideoTake: mocks.local }));
vi.mock("../repositories/videos", () => ({ getStoryVideoTakes: mocks.takes }));
vi.mock("../services/videoGen", () => ({
  getShotVideoProviderStatus: () => ({ motion: "low" }),
}));
import { bookMediaRouter } from "./bookMedia";
import { estimateShotVideoCost } from "../../shared/shotDirector";
import type { BookWritingStyle } from "../../shared/bookWritingStyle";
const caller = bookMediaRouter.createCaller({
  user: { id: 7 },
  req: {},
  res: {},
} as TrpcContext);
const input = {
  storyId: 1,
  chapterId: 2,
  moduleId: "image-block",
  imageId: 3,
  prompt: "水面轻轻流动",
  operationToken: "request-123",
  estimatedCny: estimateShotVideoCost({ durationSec: 5, motion: "low" })
    .estimatedCny,
};
function mockStoryboardCutSource({ secondPicture, secondImage, nearbyShot = false }: {
  secondPicture: boolean; secondImage: boolean; nearbyShot?: boolean;
}) {
  const rows: Array<BookWritingStyle[number] & { text: string }> = [
    { id: "shot", text: "展台上的书", format: "shot", parentId: null, collapsed: false },
    { id: "picture-1", text: "画面｜第 1 张：讲解员合上书。", format: "text", parentId: "shot", collapsed: false },
    { id: input.moduleId, text: "![图片](/api/images/frame.jpg)", format: "text", parentId: "shot", collapsed: false },
  ];
  if (secondPicture) rows.push({ id: "picture-2", text: "画面｜第 2 张：隔壁展厅的灯亮起。", format: "text", parentId: "shot", collapsed: false });
  if (nearbyShot) rows.push({ id: "nearby-shot", text: "旁边的一镜", format: "shot", parentId: null, collapsed: false });
  if (secondImage) rows.push({ id: "image-2", text: "![图片](/api/images/frame-2.jpg)", format: "text", parentId: nearbyShot ? "nearby-shot" : "shot", collapsed: false });
  mocks.chapter.mockResolvedValue({ storyId: 1, version: 2, blocks: {
    body: rows.map(row => row.text).join("\n"),
    writingStyle: rows.map(({ text, ...style }) => style),
  }});
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.current.mockResolvedValue(true);
  mocks.chapter.mockResolvedValue({storyId:1,version:2,blocks:{body:"![图片](/api/images/frame.jpg)",writingStyle:[{id:"image-block",format:"text",parentId:null}]}});
  mocks.assets.mockResolvedValue([{id:3,imageUrl:"/api/images/frame.jpg",userId:7,storyId:1}]);
  mocks.material.mockResolvedValue({timeline:{extensions:{chatCutMigration:{canvas:{width:900,height:1600}}}},shots:[]});
  mocks.start.mockResolvedValue({ status: "ok" });
  mocks.local.mockResolvedValue({ status: "ok", take: { videoUrl: "/api/videos/take-1.mp4" } });
});
it("reads historical feedback only from the owner's story and exact saved user instructions",async()=>{
  mocks.story.mockResolvedValue(null);
  await expect(caller.feedbackHistory({storyId:1})).rejects.toThrow();
  expect(mocks.images).not.toHaveBeenCalled();
  mocks.story.mockResolvedValue({id:1});
  const content="裁掉左边",prompt="Compose one new image from the supplied reference images.\n图1 is the base: its aspect ratio and overall composition carry over unless the user asks otherwise.\nTake from each reference only what the user names below; do not borrow anything else from them.\n\n"+content+"\nCharacter continuity across all generated shots:\n【用户持续要求】"+content+"。这些要求必须完整落实。";
  const image={id:8,createdAt:new Date(1234),userId:7,shotNo:null,generationType:"inpaint",prompt};
  mocks.images.mockResolvedValue([image,{...image,userId:9},{...image,prompt:"普通图片"}]);
  expect(await caller.feedbackHistory({storyId:1})).toEqual({storyId:1,accountId:7,messages:[{id:"book-image-history:8",role:"user",timestamp:1234,content}]});
  expect(mocks.images).toHaveBeenCalledWith(1,7);
});
describe("book media video boundary", () => {
  it("rejects a replaced or foreign module before paid submission", async () => {
    mocks.current.mockResolvedValue(false);
    await expect(caller.video(input)).rejects.toThrow("图片已变化");
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("rejects a stale quote before paid submission", async () => {
    await expect(
      caller.video({ ...input, estimatedCny: input.estimatedCny + 1 })
    ).rejects.toThrow("费用已变化");
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("passes the quoted ten seconds through to the video job and refuses a five-second price",async()=>{
    const estimatedCny=estimateShotVideoCost({durationSec:10,motion:"low",priceProfile:"vidu-economy"}).estimatedCny;
    const five=await caller.resolve({...input,videoPrompt:input.prompt,durationSec:5});
    const ten=await caller.resolve({...input,videoPrompt:input.prompt,durationSec:10});
    if (!five.image || !ten.image) throw Error("missing image");
    expect(ten).toMatchObject({videoCost:estimatedCny,videoDurationSec:10,videoAspectRatio:"9:16"});
    await expect(caller.video({...input,durationSec:10,estimatedCny,quoteFingerprint:five.videoQuoteFingerprint})).rejects.toThrow("报价已变化");
    expect(mocks.start).not.toHaveBeenCalled();
    await caller.video({...input,durationSec:10,estimatedCny,quoteFingerprint:ten.videoQuoteFingerprint});
    expect(mocks.start.mock.calls[0][0]).toMatchObject({durationSec:10,renderMode:"economy",aspectRatio:"9:16"});
    await expect(caller.video({...input,durationSec:11})).rejects.toThrow();
  });
  it("quotes and sends a ten-second static zoom for zero compute",async()=>{
    const quote=await caller.resolve({...input,videoPrompt:"缓缓推近",durationSec:10});
    if (!quote.image) throw Error("missing image");
    expect(quote.videoCost).toBe(0);
    await caller.video({...input,prompt:"缓缓推近",durationSec:10,estimatedCny:0,quoteFingerprint:quote.videoQuoteFingerprint});
    expect(mocks.start.mock.calls[0][0]).toMatchObject({durationSec:10,prompt:"缓缓推近"});
  });
  it("does not quote or submit a one-image video for an explicit cut to another storyboard image", async () => {
    const prompt = "前四秒推近展品。工作人员合上书时切第二张。镜头在展厅后方短暂停留。";
    const quote = await caller.resolve({ ...input, videoPrompt: prompt, durationSec: 10 });
    expect(quote).toMatchObject({
      image: { id: 3 },
      videoCost: null,
      videoIssue: expect.stringContaining("两张已放入本镜的图片"),
    });
    expect(quote).toHaveProperty("videoQuoteFingerprint", undefined);
    await expect(caller.video({ ...input, prompt, durationSec: 10 })).rejects.toThrow("两张已放入本镜的图片");
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("still quotes if the author explicitly keeps the current picture", async () => {
    const quote = await caller.resolve({ ...input, videoPrompt: "不切到第二张，留在起始画面。", durationSec: 10 });
    expect(quote).toMatchObject({ videoQuoteFingerprint: expect.any(String) });
  });
  it.each([
    { secondPicture: true, secondImage: true, prompt: "前三秒定在展品标签上。灯一亮就切远景，机位留在原地，让观众慢慢走远。" },
    { secondPicture: true, secondImage: false, prompt: "工作人员走过镜头，借这一遮切到门外，停在展厅招牌上。" },
    { secondPicture: false, secondImage: true, prompt: "脚步声起时切换到远处的画面。" },
  ])("blocks a cut inferred from the other pictures of the same shot ($prompt)", async ({ prompt, ...source }) => {
    mockStoryboardCutSource(source);
    const quote = await caller.resolve({ ...input, videoPrompt: prompt, durationSec: 8 });
    expect(quote).toMatchObject({ image: { id: 3 }, videoCost: null, videoIssue: expect.any(String), videoQuoteFingerprint: undefined });
    await expect(caller.video({ ...input, prompt, durationSec: 8 })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(caller.video({ ...input, prompt })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it.each([
    { secondPicture: true, secondImage: true, prompt: "前半段缓缓拉到远景。" },
    { secondPicture: true, secondImage: true, prompt: "不切远景，留在起始画面。" },
    { secondPicture: true, secondImage: true, prompt: "声尾切到下一镜。" },
    { secondPicture: false, secondImage: true, nearbyShot: true, prompt: "灯一亮就切远景。" },
  ])("keeps a valid single-image quote ($prompt)", async ({ prompt, ...source }) => {
    mockStoryboardCutSource(source);
    const quote = await caller.resolve({ ...input, videoPrompt: prompt, durationSec: 8 });
    expect(quote).toMatchObject({ videoQuoteFingerprint: expect.any(String), videoIssue: undefined });
  });
  it.each([
    { durationSec: 10, atSec: 4, firstCamera: "push", prompt: "前四秒推近展品。工作人员合上书时切第 2 张。镜头在展厅后方短暂停留。" },
    { durationSec: 8, atSec: 3, firstCamera: "hold", prompt: "前三秒定在展品标签上。灯一亮就切远景，机位留在原地。" },
    { durationSec: 8, atSec: 3, firstCamera: "hold", prompt: "机位固定。第 3 秒切到第 2 张。" },
  ])("quotes a free local cut and binds both authorized stills and the cut at $atSec seconds", async ({ prompt, durationSec, atSec, firstCamera }) => {
    mockStoryboardCutSource({ secondPicture: true, secondImage: true });
    const first = { id: 3, imageUrl: "/api/images/frame.jpg", userId: 7, storyId: 1 };
    const second = { ...first, id: 4, imageUrl: "/api/images/frame-2.jpg" };
    mocks.assets.mockResolvedValue([first, second]);
    const quote = await caller.resolve({ ...input, durationSec, videoPrompt: prompt });
    expect(quote).toMatchObject({ videoCost: 0, videoCutPreview: { atSec, secondImageId: 4 }, videoQuoteFingerprint: expect.any(String) });
    if (!quote.image) throw Error("missing image");
    const request = { ...input, durationSec, prompt, estimatedCny: 0, quoteFingerprint: quote.videoQuoteFingerprint };
    await expect(caller.video(request)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(caller.video({ ...request, pictureCutPreview: true })).resolves.toMatchObject({ status: "ok" });
    expect(mocks.local).toHaveBeenCalledWith(expect.objectContaining({ sourceImage: { id: 3, imageUrl: first.imageUrl },
      pictureCut: expect.objectContaining({ atSec, firstCamera, secondImage: { id: 4, imageUrl: second.imageUrl } }) }));
    expect(mocks.start).not.toHaveBeenCalled();
    mocks.assets.mockResolvedValue([first, { ...second, id: 5 }]);
    await expect(caller.video({ ...request, pictureCutPreview: true })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(mocks.local).toHaveBeenCalledTimes(1);
  });
  it("preserves request identity for retries and binds to this book module", async () => {
    await caller.video(input);
    await caller.video(input);
    const [job, userId] = mocks.start.mock.calls[0];
    expect(userId).toBe(7);
    expect(job).toMatchObject({
      bookTarget: { chapterId: 2, moduleId: "image-block" },
      imageId: 3,
      durationSec: 5,
      prompt: input.prompt,
      rerenderRequestId: input.operationToken,
    });
    expect(job.stableShotId).toMatch(/^book:2:/);
    expect(mocks.start.mock.calls[1][0]).toEqual(job);
    await caller.video({ ...input, moduleId: "other-block" });
    expect(mocks.start.mock.calls[2][0].stableShotId).not.toBe(
      job.stableShotId
    );
  });
});
