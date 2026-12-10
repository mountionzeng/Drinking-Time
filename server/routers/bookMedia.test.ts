import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { TrpcContext } from "../_core/context";
const mocks = vi.hoisted(() => ({
  current: vi.fn(),
  start: vi.fn(),
  local: vi.fn(),
  takes: vi.fn(),
  story: vi.fn(), images: vi.fn(), chapter:vi.fn(), chapters:vi.fn(), assets:vi.fn(), material:vi.fn(),
}));
vi.mock("../repositories/chapters",async orig=>({...await orig<typeof import("../repositories/chapters")>(),getChapter:mocks.chapter,listChapters:mocks.chapters}));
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
import { buildChatImageRemixManifest } from "../../shared/chatImageRefs";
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
    { id: "shot", text: "城头的手", format: "shot", parentId: null, collapsed: false },
    { id: "picture-1", text: "画面｜第 1 张：守军收手。", format: "text", parentId: "shot", collapsed: false },
    { id: input.moduleId, text: "![图片](/api/images/frame.jpg)", format: "text", parentId: "shot", collapsed: false },
  ];
  if (secondPicture) rows.push({ id: "picture-2", text: "画面｜第 2 张：远处骑手转身离开。", format: "text", parentId: "shot", collapsed: false });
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
it("recovers a playable local cut for a legacy book reply without selecting paid or unrelated takes", async () => {
  const stableShotId = `book:2:${createHash("sha256").update(input.moduleId).digest("hex").slice(0,32)}`;
  const take = {id:18,stableShotId,sourceImageId:3,model:"ffmpeg-book-picture-cut-v1", status:"available",videoUrl:"/api/videos/take-18.mp4"};
  mocks.takes.mockResolvedValue([
    {...take,id:22,sourceImageId:4},
    {...take,id:21,model:"paid"},
    {...take,id:20,status:"processing",videoUrl:null},
    take,
  ]);
  await expect(caller.latestVideo({...input,localCutHistory:true})).resolves.toEqual(take);
  mocks.current.mockResolvedValue(false);
  await expect(caller.latestVideo({...input,localCutHistory:true})).resolves.toBeNull();
});
it("reads historical feedback only from the owner's story and exact saved user instructions",async()=>{
  mocks.story.mockResolvedValue(null);
  await expect(caller.feedbackHistory({storyId:1})).rejects.toThrow();
  expect(mocks.images).not.toHaveBeenCalled();
  mocks.story.mockResolvedValue({id:1});
  const content="裁掉左边",prompt="Compose one new image from the supplied reference images.\n图1 is the base: its aspect ratio and overall composition carry over unless the user asks otherwise.\nTake from each reference only what the user names below; do not borrow anything else from them.\n\n"+content+"\nCharacter continuity across all generated shots:\n【用户持续要求】"+content+"。这些要求必须完整落实。";
  const image={id:8,createdAt:new Date(1234),userId:7,shotNo:null,generationType:"inpaint",prompt};
  mocks.images.mockResolvedValue([image,{...image,userId:9},{...image,prompt:"普通图片"}]);
  expect(await caller.feedbackHistory({storyId:1})).toEqual({storyId:1,accountId:7,messages:[{id:"book-image-history:8",role:"user",timestamp:1234,content}],results:[]});
  expect(mocks.images).toHaveBeenCalledWith(1,7);
  mocks.images.mockResolvedValue([
    {...image,id:6,storyId:1,prompt:"",imageUrl:"/img/6"},
    {...image,storyId:1,imageUrl:"/img/8",parentImageId:6},
    {...image,id:9,storyId:1,imageUrl:"/img/9",parentImageId:99},
  ]);
  const restored = await caller.feedbackHistory({storyId:1});
  expect(restored.results.map(r=>r.images)).toEqual([[{imageId:8,imageUrl:"/img/8"}]]);
});
it("restores a failed frame receipt from the owned book even when there is no result image", async () => {
  mocks.story.mockResolvedValue({body:{bookModuleImageTasks:[{id:"t",requestId:"req",createdAt:1701,status:"failed",provider:"midjourney",
    creation:{description:"窗前的杯子",adjustment:"保留杯沿"},error:"供应商返回 500"}]}});
  mocks.images.mockResolvedValue([]);
  const history = await caller.feedbackHistory({storyId:1});
  expect(history.messages).toEqual([{id:"book-frame-failure:t",liveId:"book-render:1:req",role:"assistant",timestamp:1701,
    content:"Midjourney 分镜出图失败\n窗前的杯子\n修改要求：保留杯沿\n供应商返回 500"}]);
  expect(history.results).toEqual([]);
});
it("keeps module receipts and candidates in the requested manuscript edition",async()=>{
  mocks.chapters.mockResolvedValue([{id:3}]);
  const image=(id:number)=>({id,storyId:1,userId:7,imageUrl:'/api/images/'+id,createdAt:new Date(1000)});
  mocks.images.mockResolvedValue([image(8),image(9)]);
  const tasks=[2,3].flatMap(chapterId=>[{chapterId,id:'failed'+chapterId,status:'failed',createdAt:1000,creation:{description:'描述'}},
    {chapterId,id:'ok'+chapterId,status:'succeeded',candidates:[{imageId:chapterId+6}]}]);
  mocks.story.mockResolvedValue({body:{bookModuleImageTasks:tasks}});
  const history=await caller.feedbackHistory({storyId:1,manuscriptKind:'text'});
  expect(mocks.chapters).toHaveBeenCalledWith(1,7,'text');
  expect(history.messages.map(m=>m.id)).toEqual(['book-frame-failure:failed3']);
  expect(history.results.map(r=>r.id)).toEqual(['book-result:9']);
});
it("returns a completed book chat image after reopening the chat, without its source or failed attempts", async () => {
  const receipt = (id: number, status: string, prefix = "book-chat:") => ({
    requestId: String(id), shotIdentity: prefix + id, status, meta: { detached: true },
    result: { status: "ok", candidates: [{ imageId: id }] },
  });
  mocks.story.mockResolvedValue({ body: { storyboardImageTasks: [
    receipt(12, "succeeded"), receipt(13, "failed"), receipt(14, "succeeded", "preview:"),
    receipt(15, "succeeded"),
  ] } });
  mocks.images.mockResolvedValue([11, 12, 13, 14, 15].map(id => ({
    id, storyId: 1, userId: id === 15 ? 9 : 7, createdAt: new Date(2000), imageUrl: "/img/" + id,
  })));
  const history = await caller.feedbackHistory({storyId: 1});
  expect(history.results).toEqual([{id: "book-result:12", timestamp: 2000, images: [{imageId: 12, imageUrl: "/img/12"}]}]);
});
it("quotes an unplaced candidate as the only start frame and binds confirmation to that quote", async () => {
  mockStoryboardCutSource({secondPicture: true, secondImage: true});
  mocks.assets.mockResolvedValue([{id: 12, imageUrl: "/img/12", userId: 7, storyId: 1}]);
  const request = {...input, imageId: 12, candidateClip: true as const, durationSec: 4};
  const quote = await caller.resolve({...request, candidateImageId: 12, videoPrompt: request.prompt});
  if (!quote.image) throw Error("missing candidate");
  expect(quote.image.id).toBe(12);
  expect(quote.videoCutPreview).toBeUndefined();
  const order = {...request, quoteFingerprint: quote.videoQuoteFingerprint, estimatedCny: quote.videoCost!};
  await expect(caller.video(order)).rejects.toThrow("请重新核对");
  expect(mocks.start).not.toHaveBeenCalled();
  await caller.video({...order, operationToken: "book-clip:" + quote.videoQuoteFingerprint});
  expect(mocks.start.mock.calls[0][0]).toMatchObject({imageId: 12, durationSec: 4, bookTarget: {candidateClip: true}});
});
it("shows recovered edit instructions along the selected image lineage while excluding sibling edits and foreign rows", async () => {
  mocks.story.mockResolvedValue({ id: 1, body:{storyboardImageTasks:[{
    status:"succeeded",meta:{detached:true,localGrade:{mode:"luminance",sourceImageId:1}},
    result:{status:"ok",candidates:[{imageId:8}]},
  }]} });
  const image = (id: number, prompt: string | null = null, parentImageId: number | null = null) => ({
    id, imageUrl: `/api/images/${id}.png`, prompt, parentImageId,
    generationType: prompt ? "inpaint" : "initial", createdAt: new Date(id), storyId: 1, userId: 7,
  });
  const remix = (id: number, instruction: string) => buildChatImageRemixManifest({
    refs: [{ imageId: id, imageUrl: "/source.png", label: "仓库图片" }], instruction,
  });
  mocks.images.mockResolvedValue([
    image(1), image(2, remix(1, "把背景换成室内")), image(3, remix(2, "阴影偏蓝")),
    image(4, remix(1, "换成另一种画风")), image(5, "普通提示词，不得当成用户原话", 2),
    image(8, "本地调色", 2),
    { ...image(6, remix(2, "其他账号")), userId: 9 },
    { ...image(7, remix(2, "其他故事")), storyId: 9 },
  ]);
  expect(await caller.imageEditHistory({ storyId: 1, imageId: 2, accountId: 7 })).toMatchObject([
    { imageId: 8, sourceImageId: 2, instruction: "本地调色，整体明暗参考图片 #1。" },
    { imageId: 5, sourceImageId: 2, instruction: null },
    { imageId: 3, sourceImageId: 2, instruction: "阴影偏蓝" },
    { imageId: 2, sourceImageId: 1, instruction: "把背景换成室内" },
  ]);
  expect((await caller.imageEditHistory({ storyId: 1, imageId: 1, accountId: 7 })).map(edit => edit.imageId)).toEqual([8, 5, 4, 3, 2]);
  await expect(caller.imageEditHistory({ storyId: 1, imageId: 6, accountId: 7 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(caller.imageEditHistory({ storyId: 1, imageId: 1, accountId: 9 })).rejects.toMatchObject({ code: "NOT_FOUND" });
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
    const prompt = "前四秒贴着马肩向前。蹄声突然停下，顺着骑手抬头的动作切第二张。镜头停在两人之间，等上面的人先动。";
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
    { secondPicture: true, secondImage: true, prompt: "前三秒定在那只手上。手一收就切远景，机位留在原地，让人和马自己走远。" },
    { secondPicture: true, secondImage: false, prompt: "众人起身，借这一遮切到门外，跟担架走两步。" },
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
    { secondPicture: false, secondImage: true, nearbyShot: true, prompt: "手一收就切远景。" },
  ])("keeps a valid single-image quote ($prompt)", async ({ prompt, ...source }) => {
    mockStoryboardCutSource(source);
    const quote = await caller.resolve({ ...input, videoPrompt: prompt, durationSec: 8 });
    expect(quote).toMatchObject({ videoQuoteFingerprint: expect.any(String), videoIssue: undefined });
  });
  it.each([
    { durationSec: 10, atSec: 4, firstCamera: "push", prompt: "前四秒贴着马肩向前。蹄声突然停下，顺着骑手抬头的动作切第 2 张。镜头停在两人之间。" },
    { durationSec: 8, atSec: 3, firstCamera: "hold", prompt: "前三秒定在那只手上。手一收就切远景，机位留在原地。" },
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
