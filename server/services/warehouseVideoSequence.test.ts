import { beforeEach, afterAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { VideoTake } from "../../drizzle/schema";
const m = vi.hoisted(() => ({
  takes: [] as any[],
  story: vi.fn(),
  chapter: vi.fn(),
  assets: vi.fn(),
  read: vi.fn(),
  reserve: vi.fn(),
  settle: vi.fn(),
  record: vi.fn(),
  upload: vi.fn(),
  submit: vi.fn(),
  refresh: vi.fn(),
  probe: vi.fn(),
  dir: "",
  update: vi.fn(),
  reviewedPlan: vi.fn(),
  cues: vi.fn(),
  bookPictures: vi.fn(),
  tailFrame: vi.fn(),
}));
vi.mock("../repositories/stories", () => ({ getStoryById: m.story }));
vi.mock("../repositories/chapters", () => ({ getChapter: m.chapter }));
vi.mock("./bookShotPictures", () => ({ bookShotPictures:m.bookPictures }));
vi.mock("./videoEndpointFrames", () => ({ renderTransitionVideoFrame:m.tailFrame }));
vi.mock("./videoTimelineCues", async importOriginal=>({...await importOriginal<typeof import("./videoTimelineCues")>(),readVideoTimelineCues:m.cues}));
vi.mock("./frameReviewVideo", () => ({ prepareFrameReviewVideo: m.reviewedPlan }));
vi.mock("../repositories/videos", () => ({
  getVideoTakeById: async (id: number, userId: number) =>
    m.takes.find((t) => t.id === id && t.userId === userId) ?? null,
  findVideoTakeByIdempotencyKey: async (
    storyId: number,
    userId: number,
    key: string,
  ) =>
    m.takes.find(
      (t) =>
        t.storyId === storyId &&
        t.userId === userId &&
        t.idempotencyKey === key,
    ) ?? null,
  createVideoTakeIdempotently: async (data: any) => {
    const old = m.takes.find(
      (t) =>
        t.idempotencyKey === data.idempotencyKey && t.userId === data.userId,
    );
    if (old) return { take: old, created: false };
    const take = { ...data, id: m.takes.length + 1, createdAt: new Date() };
    m.takes.push(take);
    return { take, created: true };
  },
  updateVideoTake: m.update,
}));
vi.mock("./imageAssets", () => ({
  getStoryImageAssets: m.assets,
  materializeImageInput: m.read,
}));
vi.mock("./mediaComputeBilling", () => ({
  mediaBillingEnabled: () => true,
  mediaOperationId: (_k: string, _u: number, key: string) => key,
  reserveMedia: m.reserve,
  recordMediaResult: m.record,
  recoverVideoReceipt: async (take: VideoTake) => take,
}));
vi.mock("./computeLedger", () => ({ settleOperation: m.settle }));
vi.mock("./render/submitRender", () => ({
  submitRender: m.submit,
  renderRefusalReason: () => null,
}));
vi.mock("./videoTransition302", () => ({ uploadFileToVidu: m.upload }));
vi.mock("./startEndShotVideoWorkflow", () => ({
  refreshStartEndShotVideoTake: m.refresh,
}));
vi.mock("./videoMedia", () => ({ localVideoDir: () => m.dir }));
vi.mock("./videoConform", () => ({ probeVideoFileMetadata: m.probe }));
vi.mock("../_core/env", () => ({
  ENV: { api302BaseUrl: "https://example.invalid" },
}));
import {
  planBookVideoSelection,
  quoteWarehouseVideoSequence,
  submitWarehouseVideoSequence,
  refreshWarehouseVideoSequence,
  findWarehouseVideoSequence,
} from "./warehouseVideoSequence";
import {
  warehouseSequencePairs,
  warehouseVideoSequenceInput,
} from "../../shared/warehouseVideoSequence";
import { estimateViduQ2TransitionCny } from "../../shared/videoRenderCost";
const run = promisify(execFile);
const input = {
  storyId: 7,
  stableShotId: "shot-3",
  imageIds: [9, 3, 5],
  segmentSeconds: 1,
  prompt: "Preserve these images.",
};
const requestId = "60012f08-e62a-4f06-aa43-48f012477f2a";
const root = await fs.mkdtemp(
  path.join(os.tmpdir(), "warehouse-sequence-test-"),
);
const png = await sharp({
  create: { width: 64, height: 64, channels: 3, background: "green" },
})
  .png()
  .toBuffer();

it("orders selected revisions by book position and quotes the written cut time", async () => {
  const firstUrl = "/api/images/9.png";
  const secondUrl = "/api/images/3.png";
  m.assets.mockResolvedValue([[9, null], [3, null], [50, 9], [51, 3], [52, 9], [53, null]].map(([id, parentImageId]) => ({
    id, parentImageId, imageUrl: `/api/images/${id}.png`, storyId: 7, userId: 2,
    status: "accepted", availability: "available",
  })));
  m.bookPictures.mockResolvedValue([{
    chapterId: 21, moduleId: "shot", revision: 4, title: "城门",
    plan: [{ number: 1, url: firstUrl }, { number: 2, url: secondUrl }],
    placements: [{ imageId: 9, url: firstUrl }, { imageId: 3, url: secondUrl }],
    choices: [],
  }]);
  m.chapter.mockResolvedValue({ storyId: 7, version: 4, blocks: {
    body: "城门\n运镜提示词｜12秒：从肩后移到守军，守军抬手。第六秒，肩膀遮住画面，借遮挡切到门外，跟担架走两步。",
    writingStyle: [
      { id: "shot", format: "shot", parentId: null },
      { id: "motion", format: "text", parentId: "shot" },
    ],
  } });

  const plan = await planBookVideoSelection(7, [51, 50], 2);
  expect(plan.proposedTiming).toBe(false);
  expect(plan.frames.map(frame => frame.imageId)).toEqual([50, 51]);
  expect(plan.beats.map(beat => [beat.camera, beat.performance])).toEqual([
    ["从肩后移到守军", "守军抬手"],
    ["沿担架的行进方向同向跟拍，跟进两步", "建议让画面中带动担架的主体沿原方向走完两步"],
  ]);
  expect(plan.beats[0].ending).toContain("肩膀遮住画面");
  const quote = await quoteWarehouseVideoSequence(plan.input, 2);
  expect(quote.durations).toEqual([6, 6]);
  expect(quote.totalCny).toBe(1.22);
  await expect(planBookVideoSelection(7, [50, 52], 2)).rejects.toThrow("请选择同一镜");
  await expect(planBookVideoSelection(7, [50, 53], 2)).rejects.toThrow("请选择同一镜");
  expect(m.submit).not.toHaveBeenCalled();
  m.submit.mockImplementation(async () => ({
    status: "ok", taskId: `selected-${m.submit.mock.calls.length}`,
    submittedParameters: {images: ["data:image/png;base64,test"]},
  }));
  const take = await submitWarehouseVideoSequence({
    ...plan.input, requestId, fingerprint: quote.fingerprint, confirmedCny: quote.totalCny,
  }, 2);
  expect(take.status).toBe("processing");
  const renderInputs = m.submit.mock.calls.map(([, arg]) => arg.input);
  expect(renderInputs.map(arg => arg.durationSec)).toEqual([6, 6]);
  expect(renderInputs[0].prompt).toContain("摄影机路径：从肩后移到守军。人物动作：守军抬手");
  expect(renderInputs[0].prompt).not.toContain("走两步");
  expect(renderInputs[1].prompt).toContain("摄影机路径：沿担架的行进方向同向跟拍，跟进两步。人物动作：建议让画面中带动担架的主体沿原方向走完两步");
});

function mockSelectedBookShot() {
  const prompt = "先停在领队的侧脸。听见脚步，他转回头时切到第二张，保持步行远去的动作，脚步声接下一镜。";
  const shot = {chapterId:21,moduleId:"shot",revision:4,title:"队伍走过长廊",placements:[],
    plan:[{number:1,moduleId:"first"},{number:2,moduleId:"second"}],
    choices:[{id:9,sourceModuleIds:["first"]},{id:3,sourceModuleIds:["second"]}]};
  m.bookPictures.mockResolvedValue([{...shot,chapterId:49},shot]);
  m.assets.mockResolvedValue([9,3].map(id=>({id,imageUrl:`/api/images/${id}.png`,storyId:7,userId:2})));
  m.chapter.mockResolvedValue({storyId:7,version:4,blocks:{
    body:"队伍走过长廊\n运镜提示词｜8秒："+prompt,
    writingStyle:[{id:"shot",parentId:null,format:"shot"},{id:"motion",parentId:"shot",format:"text"}],
  }});
  const target = "book:21:"+createHash("sha256").update("shot").digest("hex").slice(0,32);
  return target;
}

it("keeps each picture's movement, the destination and the final hold with the correct segment", async () => {
  const target = mockSelectedBookShot();
  const lines = [
    ["shot","搬运","shot"],["first","画面｜第1张：人群转过墙角，最后一个人的衣摆消失。","text"],
    ["second","画面｜第2张：两人抬着担架。","text"],["motion","运镜提示词｜11秒：低机位固定。等墙角空下来，再切第二张。镜头留在屋外，目送战士把担架抬进屋。最后一截木柄过了门槛，再停两秒。","text"],
  ];
  m.chapter.mockResolvedValue({storyId:7,version:4,blocks:{body:lines.map(line=>line[1]).join("\n"),
    writingStyle:lines.map(([id,,format])=>({id,format,parentId:id==="shot" ? null : "shot"}))}});
  const plan = await planBookVideoSelection(7,[9,3],2,{stableShotId:target});
  expect(plan.beats[0].performance).toContain("转过墙角");
  expect(plan.beats[0].direction).not.toMatch(/再$/u);
  expect(plan.beats[1]).toMatchObject({camera:"镜头留在屋外",performance:expect.stringContaining("把担架抬进屋"),ending:"最后一截木柄过了门槛，再停两秒"});
  expect(m.submit).not.toHaveBeenCalled();
});

it("uses the clicked shot's two unplaced candidates and splits the written action at its untimed cut", async () => {
  const target = mockSelectedBookShot();
  await expect(planBookVideoSelection(7,[9,3],2)).rejects.toThrow("唯一");
  const plan = await planBookVideoSelection(7,[9,3],2,{stableShotId:target});
  expect(plan.input.bookCut?.chapterId).toBe(21);
  expect(plan.proposedTiming).toBe(true);
  expect(plan.beats[0].camera).toContain("侧脸");
  expect(plan.beats[0].performance).toContain("转回头");
  expect(plan.beats[0].direction).not.toContain("步行远去");
  expect(plan.beats[1].performance).toContain("保持步行远去的动作");
  expect((await quoteWarehouseVideoSequence(plan.input,2)).durations).toEqual([4,4]);
});

it.each([1, 2] as const)("quotes and buys only selected book segment %s", async onlySegment => {
  const stableShotId = mockSelectedBookShot();
  const plan = await planBookVideoSelection(7, [9, 3], 2, { stableShotId });
  const input = { ...plan.input, motionProfile: "video.wan-fast" as const, bookCut: { ...plan.input.bookCut!, onlySegment } };
  const imageId = plan.input.imageIds[onlySegment - 1];
  const quote = await quoteWarehouseVideoSequence(input, 2);
  expect(quote.images.map(i => i.id)).toEqual([imageId]);
  expect(quote.segmentCosts).toEqual([0.34]);
  expect([quote.totalSeconds, quote.totalCny]).toEqual([4, 0.34]);
  m.submit.mockResolvedValueOnce({ status: "ok", taskId: "single-book-motion" });
  const order = { ...input, requestId, fingerprint: quote.fingerprint, confirmedCny: quote.totalCny };
  const parent = await submitWarehouseVideoSequence(order, 2);
  await submitWarehouseVideoSequence(order, 2);
  expect(parent).toMatchObject({sourceImageId: imageId, status: "processing",
    parameterSnapshot: {imageIds: [imageId], segmentDurations: [4], appliedToTimeline: false}});
  expect(m.reserve).toHaveBeenCalledTimes(1);
  expect(m.submit).toHaveBeenCalledTimes(1);
  const prompt = m.submit.mock.calls[0][1].input.prompt;
  expect(prompt).toContain(plan.beats[onlySegment - 1].direction);
  expect(prompt).not.toContain(plan.beats[2 - onlySegment].direction);
});

it.each([1,2] as const)("replaces book segment %s and keeps the other span from the original movie", async onlySegment => {
  const stableShotId=mockSelectedBookShot();
  const plan=await planBookVideoSelection(7,[9,3],2,{stableShotId});
  const originalFile=path.join(root,"red-blue.mp4");
  const replacementFile=path.join(root,"replacement.mp4");
  await run("ffmpeg",["-y","-f","lavfi","-i","color=red:s=64x64:d=4:r=30","-f","lavfi","-i","color=blue:s=64x64:d=4:r=30",
    "-filter_complex","[0:v][1:v]concat=n=2:v=1:a=0","-c:v","libx264",originalFile]);
  await run("ffmpeg",["-y","-f","lavfi","-i","color=lime:s=64x64:d=4:r=30","-c:v","libx264",replacementFile]);
  const original={id:88,userId:2,storyId:7,stableShotId,status:"available",durationSec:8,videoKey:path.basename(originalFile),
    parameterSnapshot:{kind:"warehouse-image-sequence",imageIds:onlySegment===1 ? [55,3] : [9,55],segmentSeconds:4,bookCut:{chapterId:21,moduleId:"shot"}}};
  m.takes.push(original);
  const inputFor=(direction:string)=>{
    const directions:[string|null,string|null]=[null,null];
    directions[onlySegment-1]=direction;
    return {...plan.input,motionProfile:"video.wan-fast" as const,bookCut:{...plan.input.bookCut!,onlySegment,
      edit:{turnId:requestId,directions,keepFromTakeId:88}}};
  };
  const oldQuote=await quoteWarehouseVideoSequence(inputFor("人物从屋里走出"),2);
  const input=inputFor("两名战士抬着担架走进屋内");
  const quote=await quoteWarehouseVideoSequence(input,2);
  expect([quote.totalSeconds,quote.totalCny]).toEqual([4,0.34]);
  expect(quote.images.map(frame=>frame.id)).toEqual([input.imageIds[onlySegment-1]]);
  expect(quote.fingerprint).not.toBe(oldQuote.fingerprint);
  const planRoot="afa7272b-eac0-44b5-8640-6b3caa60fdd5";
  const order={...input,requestId,planRoot,fingerprint:quote.fingerprint,confirmedCny:quote.totalCny};
  const setLatest=(id:string)=>m.story.mockResolvedValue({id:7,body:{messages:[{who:"s",id:"book-video-edit:"+planRoot+":2:2:88:"+id}]}});
  setLatest(requestId);
  await expect(submitWarehouseVideoSequence({...order,fingerprint:oldQuote.fingerprint},2)).rejects.toThrow("重新确认");
  setLatest("592b8790-a256-40d9-96a8-93b7ee69f022");
  await expect(submitWarehouseVideoSequence(order,2)).rejects.toThrow("最新");
  expect(m.reserve).not.toHaveBeenCalled();
  expect(m.submit).not.toHaveBeenCalled();
  setLatest(requestId);
  original.parameterSnapshot.segmentSeconds=3;
  await expect(quoteWarehouseVideoSequence(input,2)).rejects.toThrow("切点");
  original.parameterSnapshot.segmentSeconds=4;
  const retainedIndex=2-onlySegment;
  original.parameterSnapshot.imageIds[retainedIndex]=99;
  await expect(quoteWarehouseVideoSequence(input,2)).rejects.toThrow("切点");
  original.parameterSnapshot.imageIds[retainedIndex]=input.imageIds[retainedIndex];
  m.submit.mockResolvedValue({status:"ok",taskId:"replacement"});
  const parent=await submitWarehouseVideoSequence(order,2);
  setLatest("592b8790-a256-40d9-96a8-93b7ee69f022");
  expect((await submitWarehouseVideoSequence(order,2)).id).toBe(parent.id);
  expect(m.reserve).toHaveBeenCalledTimes(1);
  expect(m.submit).toHaveBeenCalledTimes(1);
  const prompt=m.submit.mock.calls[0][1].input.prompt;
  expect(prompt).toContain("两名战士抬着担架走进屋内");
  expect(prompt).not.toContain("人物从屋里走出");
  const child=m.takes.find(row=>row.parameterSnapshot.sequenceParentTakeId===parent.id);
  Object.assign(child,{status:"available",videoKey:path.basename(replacementFile)});
  const {take}=await refreshWarehouseVideoSequence(parent,2);
  expect(take).toMatchObject({status:"available",durationSec:8});
  for (const [index,second] of [1,6].entries()) {
    const {stdout}=await run("ffmpeg",["-v","error","-ss",String(second),"-i",path.join(root,take.videoKey!),
      "-frames:v","1","-vf","scale=1:1","-pix_fmt","rgb24","-f","rawvideo","pipe:1"],{encoding:"buffer"});
    const channel=onlySegment===index+1 ? 1 : index===0 ? 0 : 2;
    expect(Array.from(stdout).map(value=>value>180)).toEqual([0,1,2].map(value=>value===channel));
  }
});

it("only sends an explicitly unsent segment once when the first 302 receipt is unknown", async () => {
  const stableShotId = mockSelectedBookShot();
  const plan = await planBookVideoSelection(7, [9, 3], 2, { stableShotId });
  const input = { ...plan.input, motionProfile: "video.wan-fast" as const };
  const quote = await quoteWarehouseVideoSequence(input, 2);
  const order = { ...input, requestId, fingerprint: quote.fingerprint, confirmedCny: quote.totalCny };
  m.submit.mockResolvedValueOnce({ status: "error", submissionState: "unknown", message: "回执超时" });
  const parent = await submitWarehouseVideoSequence(order, 2);
  const [first, second] = m.takes.filter(t => t.parameterSnapshot.sequenceParentTakeId === parent.id);
  expect(first.parameterSnapshot.submissionState).toBe("unknown");
  expect(second.parameterSnapshot.submissionState).toBe("not_submitted");
  await submitWarehouseVideoSequence({ ...order, onlyUnsentTakeId: first.id }, 2);
  expect(m.submit).toHaveBeenCalledTimes(1);
  expect(m.reserve).toHaveBeenCalledTimes(2);

  m.submit.mockResolvedValueOnce({ status: "ok", taskId: "second-original-task" });
  const remaining = { ...order, onlyUnsentTakeId: second.id };
  await Promise.all([submitWarehouseVideoSequence(remaining, 2), submitWarehouseVideoSequence(remaining, 2)]);
  await submitWarehouseVideoSequence(remaining, 2);
  expect(m.submit).toHaveBeenCalledTimes(2);
  expect(m.submit).toHaveBeenLastCalledWith("video.wan-fast", { input: expect.objectContaining({ prompt: second.prompt }) });
  expect(m.reserve).toHaveBeenCalledTimes(3);
  expect(m.takes.find(t => t.id === second.id)).toMatchObject({ status: "processing", taskId: "second-original-task" });
});

it("quotes and submits the two book sections separately instead of interpolating across a hard cut", async () => {
  const prompt = "前三秒定在那只手上。手一收就切远景，机位留在原地。";
  const stableShotId = "book:21:" + createHash("sha256").update("frame-a").digest("hex").slice(0,32);
  m.chapter.mockResolvedValue({storyId:7,version:4,blocks:{
    body:"城头的手\n画面｜第 1 张：守军收手。\n![图片](/api/images/9.png)\n画面｜第 2 张：骑手转身离开。\n![图片](/api/images/3.png)",
    writingStyle:[
      {id:"shot",format:"shot",parentId:null},
      {id:"first",format:"text",parentId:"shot"},
      {id:"frame-a",format:"text",parentId:"shot"},
      {id:"second",format:"text",parentId:"shot"},
      {id:"frame-b",format:"text",parentId:"shot"},
    ],
  }});
  m.assets.mockResolvedValue([9,3].map(id=>({id,imageUrl:`/api/images/${id}.png`,storyId:7,userId:2,status:"accepted",availability:"available"})));
  m.takes.push({id:99,storyId:7,userId:2,stableShotId,durationSec:8,status:"available",prompt,
    parameterSnapshot:{kind:"book-picture-cut-preview",atSec:3,sourceImageIds:[9,3]}});
  const target = {storyId:7,stableShotId,imageIds:[9,3],segmentSeconds:3,prompt,
    bookCut:{chapterId:21,moduleId:"frame-a",durationSec:8,sourceTakeId:99}};
  const quote = await quoteWarehouseVideoSequence(target,2);
  expect(quote.durations).toEqual([3,5]);
  const previousTail = {takeId:101,endSec:10};
  const join = {...target,bookCut:{...target.bookCut,previousTail}};
  m.bookPictures.mockResolvedValue([
    {chapterId:21,placements:[],confirmedVideo:previousTail},
    {chapterId:21,placements:[{blockId:"frame-a"}]},
  ]);
  const framePath = path.join(root,"previous-tail.png");
  await fs.writeFile(framePath,png);
  m.tailFrame.mockResolvedValue({path:framePath});
  const joinedQuote = await quoteWarehouseVideoSequence(join,2);
  expect(joinedQuote.fingerprint).not.toBe(quote.fingerprint);
  expect(joinedQuote.totalCny).toBe(quote.totalCny);
  expect(m.tailFrame).toHaveBeenCalledWith(expect.objectContaining({takeId:101,atSec:10,lastFrameBefore:true}));
  await expect(quoteWarehouseVideoSequence({...join,bookCut:{...join.bookCut,previousTail:{...previousTail,endSec:9}}},2))
    .rejects.toThrow("播放终点已变化");
  expect(m.submit).not.toHaveBeenCalled();
  const take = await submitWarehouseVideoSequence({...target,requestId,fingerprint:quote.fingerprint,confirmedCny:quote.totalCny},2);
  expect(take.status).toBe("processing");
  const children = m.takes.filter(t=>t.parameterSnapshot?.sequenceParentTakeId===take.id);
  expect(children.map(t=>[t.durationSec,t.parameterSnapshot.firstFrameImageId,t.parameterSnapshot.lastFrameImageId]))
    .toEqual([[3,9,9],[5,3,3]]);
  const revision = {...join,bookCut:{...join.bookCut,revision:{
    request:"先推进再叠化。城头抬手摆两下，切换后马和骑手往远处多走几步。",pushBeforeDissolve:true,
  }}};
  const revisedQuote = await quoteWarehouseVideoSequence(revision,2);
  expect(revisedQuote.fingerprint).not.toBe(joinedQuote.fingerprint);
  expect(revisedQuote.totalCny).toBe(0.95);
  m.submit.mockClear();
  m.upload.mockClear();
  m.submit.mockImplementation(async () => ({
    status:"ok",taskId:`revised-${m.submit.mock.calls.length}`,submitUrl:"https://example.invalid/vidu/ent/v2/img2video",
    submittedParameters:{images:["data:image/png;base64,test"]},
  }));
  const revised = await submitWarehouseVideoSequence({...revision,requestId:"f1920118-4715-478e-ad3c-a1957a4d2955",
    fingerprint:revisedQuote.fingerprint,confirmedCny:revisedQuote.totalCny},2);
  expect(revised.status).toBe("processing");
  expect(m.upload).not.toHaveBeenCalled();
  expect(m.submit.mock.calls.map(([profile, arg])=>[profile,arg.input.durationSec])).toEqual([
    ["video.vidu-q2-pro-fast",3],["video.vidu-q2-pro-fast",5],
  ]);
  const parts = m.takes.filter(t=>t.parameterSnapshot?.sequenceParentTakeId===revised.id);
  expect(parts.every(t=>!t.parameterSnapshot.lastFrameImageId)).toBe(true);
  expect(parts[0].parameterSnapshot.submittedParameters.images).toEqual(["[inline-image]"]);

});
beforeEach(() => {
  vi.clearAllMocks();
  m.cues.mockImplementation(async (_s,_u,_id,durations:number[])=>durations.map(()=>null));
  m.takes = [];
  m.dir = root;
  m.story.mockResolvedValue({
    id: 7,
    body: { shots: [{ stableShotId: "shot-3", shotNo: 3 }] },
  });
  m.assets.mockResolvedValue(
    [9, 3, 5, 6, 8].map((id) => ({
      id,
      imageUrl: `/images/${id}.png`,
      status: "accepted",
      availability: "available",
    })),
  );
  m.read.mockResolvedValue(`data:image/png;base64,${png.toString("base64")}`);
  m.reserve.mockReset().mockResolvedValue({ outcome: "reserved" });
  m.settle.mockResolvedValue({});
  m.record.mockReset().mockResolvedValue({});
  m.upload
    .mockReset()
    .mockImplementation(
      async () => `https://example.invalid/${m.upload.mock.calls.length}.png`,
    );
  m.submit
    .mockReset()
    .mockImplementation(async () => ({
      taskId: `task-${m.submit.mock.calls.length}`,
      submitUrl: "https://example.invalid/submit",
      submittedParameters: {},
    }));
  m.update
    .mockReset()
    .mockImplementation(async (id: number, userId: number, data: any) => {
      const i = m.takes.findIndex((t) => t.id === id && t.userId === userId);
      if (i < 0) return null;
      m.takes[i] = { ...m.takes[i], ...data };
      return m.takes[i];
    });
  m.refresh.mockImplementation(async (take: VideoTake) => ({
    status: "ok",
    take,
  }));
  m.probe.mockImplementation(async (file: string) => {
    const { stdout } = await run("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=width,height:format=duration",
      "-of",
      "json",
      file,
    ]);
    const data = JSON.parse(stdout);
    return {
      width: data.streams[0].width,
      height: data.streams[0].height,
      durationSec: Number(data.format.duration),
    };
  });
});
afterAll(() => fs.rm(root, { recursive: true, force: true }));
async function submit() {
  const q = await quoteWarehouseVideoSequence(input, 1);
  return submitWarehouseVideoSequence(
    {
      ...input,
      requestId,
      fingerprint: q.fingerprint,
      confirmedCny: q.totalCny,
    },
    1,
  );
}
describe("ordered warehouse video", () => {
  it("quotes the reviewed seconds without submitting, then sends only each segment's own cues", async () => {
    const plan = { ...input, segmentSeconds: 3, secondCues: [["城市", "向前", "越过屋顶"], ["进入树林", "停在小屋"]] };
    const quote = await quoteWarehouseVideoSequence(plan, 1);
    expect(quote.totalSeconds).toBe(5);
    expect(m.submit).not.toHaveBeenCalled();
    const edited = { ...plan, secondCues: [["换一个开场", "向前", "越过屋顶"], plan.secondCues[1]] };
    await expect(submitWarehouseVideoSequence({ ...edited, requestId, fingerprint: quote.fingerprint, confirmedCny: quote.totalCny }, 1)).rejects.toThrow("重新确认");
    expect(m.reserve).not.toHaveBeenCalled();
    await submitWarehouseVideoSequence({ ...plan, requestId, fingerprint: quote.fingerprint, confirmedCny: quote.totalCny }, 1);
    expect(m.submit.mock.calls.map(call => call[1].spec.durationSec)).toEqual([3,2]);
    expect(m.submit.mock.calls[0][1].spec.prompt).toContain("2–3秒：越过屋顶");
    expect(m.submit.mock.calls[0][1].spec.prompt).not.toContain("停在小屋");
    expect(m.submit.mock.calls[1][1].spec.prompt).toContain("1–2秒：停在小屋");
    expect(m.takes[0].durationSec).toBe(5);
  });
  it("rechecks the current edit and sends only each segment's cues", async () => {
    const first={startFrame:30,endFrame:60,text:[{from:0,to:1,text:"长成音乐"}],audio:[]};
    const second={...first,startFrame:60,endFrame:90,text:[{from:0,to:1,text:"长成电影"}]};
    m.cues.mockResolvedValue([first,second]);
    const initial=await quoteWarehouseVideoSequence(input,1);
    m.cues.mockResolvedValue([first,{...second,text:[{from:0,to:1,text:"属于你"}]}]);
    await expect(submitWarehouseVideoSequence({...input,requestId,fingerprint:initial.fingerprint,confirmedCny:initial.totalCny},1)).rejects.toThrow("重新确认");
    expect(m.reserve).not.toHaveBeenCalled();expect(m.submit).not.toHaveBeenCalled();
    const current=await quoteWarehouseVideoSequence(input,1);
    await submitWarehouseVideoSequence({...input,requestId,fingerprint:current.fingerprint,confirmedCny:current.totalCny},1);
    expect(m.submit.mock.calls[0][1].spec.prompt).toContain("长成音乐");
    expect(m.submit.mock.calls[0][1].spec.prompt).not.toContain("属于你");
    expect(m.submit.mock.calls[1][1].spec.prompt).toContain("属于你");
  });
  it("refuses ambiguous transforms before purchase and binds the actual region to the first segment and quote", async () => {
    const plan={...input,prompt:"发送按钮变成纸飞机",segmentSeconds:1,secondCues:[["从按钮原位飞出"],["继续向前"]]};
    const objectOrigin={imageId:9,label:"右边粉色圆形发送键",rect:{x:.8,y:.55,w:.12,h:.12}};
    await expect(quoteWarehouseVideoSequence(plan,1)).rejects.toThrow("圈出");
    await expect(quoteWarehouseVideoSequence({...plan,objectOrigin:{...objectOrigin,imageId:3}},1)).rejects.toThrow("首帧已改变");
    const q=await quoteWarehouseVideoSequence({...plan,objectOrigin},1);
    await expect(submitWarehouseVideoSequence({...plan,objectOrigin:{...objectOrigin,rect:{...objectOrigin.rect,x:.7}},requestId,fingerprint:q.fingerprint,confirmedCny:q.totalCny},1)).rejects.toThrow("重新确认");
    expect(m.submit).not.toHaveBeenCalled();
    expect(m.reserve).not.toHaveBeenCalled();
    await submitWarehouseVideoSequence({...plan,objectOrigin,requestId,fingerprint:q.fingerprint,confirmedCny:q.totalCny},1);
    expect(m.submit.mock.calls[0][1].spec.prompt).toContain("右边粉色圆形发送键");
    expect(m.submit.mock.calls[0][1].spec.prompt).toContain("原位不留下副本");
    expect(m.submit.mock.calls[1][1].spec.prompt).toContain("延续首段变形后的同一主体");
  });
  it.each([
    [9, 3],
    [9, 3, 5],
    [9, 3, 5, 6, 8],
  ])("uses every adjacent frame in order %j", (...ids) => {
    expect(warehouseSequencePairs(ids)).toEqual(
      ids.slice(1).map((id, i) => [ids[i], id]),
    );
  });
  it("quotes all segments without an upload, reservation or model call", async () => {
    const q = await quoteWarehouseVideoSequence(input, 1);
    expect(q.images.map((i) => i.id)).toEqual([9, 3, 5]);
    expect(q.totalCny).toBe(
      2 *
        estimateViduQ2TransitionCny({
          durationSec: 1,
          resolution: "720p",
          uploadCount: 2,
        }).estimatedCny,
    );
    expect(q.totalSeconds).toBe(2);
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.reserve).not.toHaveBeenCalled();
    expect(m.submit).not.toHaveBeenCalled();
  });
  it("rejects duplicates and missing, foreign or rectangular images before billing", async () => {
    expect(
      warehouseVideoSequenceInput.safeParse({ ...input, imageIds: [3, 3] })
        .success,
    ).toBe(false);
    m.story.mockResolvedValueOnce(null);
    await expect(quoteWarehouseVideoSequence(input, 1)).rejects.toThrow("无权");
    await expect(
      quoteWarehouseVideoSequence({ ...input, imageIds: [9, 999] }, 1),
    ).rejects.toThrow("不可用");
    m.assets.mockResolvedValueOnce([
      { id: 9, imageUrl: "a", status: "rejected" },
    ]);
    await expect(
      quoteWarehouseVideoSequence({ ...input, imageIds: [9, 3] }, 1),
    ).rejects.toThrow("不可用");
    const wide = await sharp({
      create: { width: 64, height: 32, channels: 3, background: "red" },
    })
      .png()
      .toBuffer();
    m.read.mockResolvedValue(
      `data:image/png;base64,${wide.toString("base64")}`,
    );
    await expect(quoteWarehouseVideoSequence(input, 1)).rejects.toThrow("方形");
    expect(m.submit).not.toHaveBeenCalled();
    expect(m.reserve).not.toHaveBeenCalled();
  });
  it("rejects changed price, order and pixels before billing", async () => {
    const q = await quoteWarehouseVideoSequence(input, 1);
    const args = {
      ...input,
      requestId,
      fingerprint: q.fingerprint,
      confirmedCny: q.totalCny,
    };
    await expect(
      submitWarehouseVideoSequence({ ...args, confirmedCny: 0 }, 1),
    ).rejects.toThrow("报价");
    await expect(
      submitWarehouseVideoSequence({ ...args, imageIds: [3, 9, 5] }, 1),
    ).rejects.toThrow("报价");
    const changed = await sharp(png).negate().png().toBuffer();
    m.read.mockResolvedValue(
      `data:image/png;base64,${changed.toString("base64")}`,
    );
    await expect(submitWarehouseVideoSequence(args, 1)).rejects.toThrow("报价");
    expect(m.upload).not.toHaveBeenCalled();
  });
  it("submits each ordered pair once and recovers the same receipt after a repeated confirmation", async () => {
    const q = await quoteWarehouseVideoSequence(input, 1);
    const args = {
      ...input,
      requestId,
      fingerprint: q.fingerprint,
      confirmedCny: q.totalCny,
    };
    const [a, b] = await Promise.all([
      submitWarehouseVideoSequence(args, 1),
      submitWarehouseVideoSequence(args, 1),
    ]);
    expect(a.id).toBe(b.id);
    expect(m.submit).toHaveBeenCalledTimes(2);
    expect(m.upload).toHaveBeenCalledTimes(4);
    expect(m.reserve).toHaveBeenCalledTimes(2);
    expect(
      m.takes
        .slice(1)
        .map((t) => [
          t.parameterSnapshot.firstFrameImageId,
          t.parameterSnapshot.lastFrameImageId,
        ]),
    ).toEqual([
      [9, 3],
      [3, 5],
    ]);
    expect(await findWarehouseVideoSequence(7, requestId, 1)).toMatchObject({
      id: a.id,
      status: "processing",
    });
    expect(await findWarehouseVideoSequence(7, requestId, 2)).toBeNull();
    await submitWarehouseVideoSequence(args, 1);
    expect(m.submit).toHaveBeenCalledTimes(2);
  });
  it("insufficient funds releases holds before any external calls", async () => {
    m.reserve
      .mockResolvedValueOnce({ outcome: "reserved" })
      .mockRejectedValueOnce(new Error("insufficient funds"));
    const take = await submit();
    expect(take.status).toBe("unfollowable");
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.submit).not.toHaveBeenCalled();
    expect(
      m.settle.mock.calls.every(
        ([x]) => x.outcome.kind === "not_charged_failure",
      ),
    ).toBe(true);
  });
  it("keeps a partial success, marks unknown submissions, and never submits again on refresh", async () => {
    m.submit
      .mockResolvedValueOnce({
        taskId: "first",
        submitUrl: "https://example.invalid/submit",
      })
      .mockRejectedValueOnce(new Error("connection lost"));
    const take = await submit();
    expect(take.status).toBe("unfollowable");
    expect(m.takes[1].taskId).toBe("first");
    expect(m.takes[2].status).toBe("unfollowable");
    expect(m.settle).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: { kind: "submission_unknown" } }),
    );
    await refreshWarehouseVideoSequence(take, 1);
    await submit();
    expect(m.submit).toHaveBeenCalledTimes(2);
    expect(m.probe).not.toHaveBeenCalled();
  });
  it("persists a provider receipt even when its first database save fails", async () => {
    const update = m.update.getMockImplementation()!;
    let failed = false;
    m.update.mockImplementation(async (...args: any[]) => {
      if (args[2].taskId && !failed) {
        failed = true;
        throw new Error("disk busy");
      }
      return update(...args);
    });
    const take = await submit();
    expect(take.status).toBe("unfollowable");
    expect(m.takes[1]).toMatchObject({
      taskId: "task-1",
      status: "processing",
    });
    expect(m.record).toHaveBeenCalled();
    await submit();
    expect(m.submit).toHaveBeenCalledTimes(1);
  });
  it.each(["sequence","book cut","book cut with tail","book cut with tail push"])("assembles real clips into one ordered, silent candidate (%s)", async type => {
    const bookCut = type !== "sequence";
    const joined = type.startsWith("book cut with tail");
    const pushed = type.endsWith("push");
    const take = await submit();
    const imageIds = bookCut ? [9,3] : [9,3,5];
    if (bookCut) Object.assign(take.parameterSnapshot!, {bookCut:{chapterId:1},imageIds,segmentDurations:[1,1]});
    if (joined) {
      const tail = await sharp({create:{width:64,height:32,channels:3,background:"#00ff00"}}).png().toBuffer();
      const tailPath = path.join(root,"join.png");
      await fs.writeFile(tailPath,tail);
      m.tailFrame.mockResolvedValue({path:tailPath});
      Object.assign(take.parameterSnapshot!, {
        bookCut:{chapterId:1,previousTail:{takeId:101,endSec:10},...(pushed ? {revision:{pushBeforeDissolve:true}} : {})},
        previousTailChecksum:createHash("sha256").update(tail).digest("hex"),
      });
    }
    const providerDuration = bookCut ? 1.25 : 1;
    for (const [i, child] of m.takes.slice(1).entries()) {
      const videoKey = `segment-${i}.mp4`;
      await run("ffmpeg", [
        "-y",
        "-f",
        "lavfi",
        "-i",
        `color=c=${i ? "blue" : "red"}:s=64x64:r=24:d=${providerDuration}`,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        path.join(root, videoKey),
      ]);
      Object.assign(child, {
        status: "available",
        videoKey,
        videoUrl: `/api/videos/${videoKey}`,
        durationSec: providerDuration,
      });
    }
    const result = await refreshWarehouseVideoSequence(take, 1);
    expect(result.take).toMatchObject({
      status: "available",
      durationSec: 2,
      stableShotId: "shot-3",
      parameterSnapshot: { imageIds, appliedToTimeline: false },
    });
    const output = path.join(root, result.take.videoKey!);
    for (const [time, channel] of [
      ...(joined ? [[0,1]] : []),
      [pushed ? 0.966 : 0.8, 0],
      [1.05, 2],
    ]) {
      const { stdout } = await run(
        "ffmpeg",
        [
          "-v",
          "error",
          "-ss",
          String(time),
          "-i",
          output,
          "-frames:v",
          "1",
          "-vf",
          "crop=2:2,scale=1:1",
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgb24",
          "pipe:1",
        ],
        { encoding: "buffer" },
      );
      expect(stdout[channel]).toBeGreaterThan(200);
    }
    expect(m.submit).toHaveBeenCalledTimes(2);
  }, 30_000);
  it("does not assemble a failed or incomplete sequence or another account's take", async () => {
    const take = await submit();
    Object.assign(m.takes[1], {status:"failed", errorMessage:"第一张图未通过审核"});
    const pending = (await refreshWarehouseVideoSequence(take, 1)).take;
    expect(pending.status).toBe("processing");
    expect(pending.errorMessage).toContain("其余分段仍在处理中");
    Object.assign(m.takes[2], {status:"failed", errorMessage:"第二个任务失败"});
    const finished = (await refreshWarehouseVideoSequence(pending, 1)).take;
    expect(finished.status).toBe("failed");
    expect(finished.errorMessage).toBe("第 1 段（#9 → #3）：第一张图未通过审核\n第 2 段（#3 → #5）：第二个任务失败");
    await expect(refreshWarehouseVideoSequence(take, 2)).rejects.toThrow(
      "无权",
    );
    expect(m.probe).not.toHaveBeenCalled();
  });
  it("recovers old generic failures from their original segments only once", async () => {
    const take = await submit();
    Object.assign(take, {status:"failed", errorMessage:"部分分段未完成；已生成素材保留，请核对原任务。"});
    const reason = "第 1 张输入图未通过 Vidu 审核（AuditSubmitIllegal）";
    for (const child of m.takes.slice(1)) {
      Object.assign(child, {status:"failed", errorMessage:"Vidu 视频生成失败"});
      child.parameterSnapshot.generationState = "task_failed";
    }
    m.submit.mockClear();
    m.reserve.mockClear();
    // A transient GET failure preserves eligibility to look up the same receipts.
    expect((await refreshWarehouseVideoSequence(take, 1)).take.errorMessage).toBe(take.errorMessage);
    m.refresh.mockClear();
    m.refresh.mockImplementation(async child => ({status:"ok",take:{...child,errorMessage:reason}}));
    const result = (await refreshWarehouseVideoSequence(take, 1)).take;
    expect(result.status).toBe("failed");
    expect(result.errorMessage).toBe(`第 1 段（#9 → #3）：${reason}\n第 2 段（#3 → #5）：${reason}`);
    await refreshWarehouseVideoSequence(result, 1);
    expect(m.refresh).toHaveBeenCalledTimes(2);
    expect(m.submit).not.toHaveBeenCalled();
    expect(m.reserve).not.toHaveBeenCalled();
  });
  it("retains successful segments if the local assembly file is unavailable", async () => {
    const take = await submit();
    for (const child of m.takes.slice(1))
      Object.assign(child, {
        status: "available",
        videoKey: "absent.mp4",
        durationSec: 1,
      });
    const result = await refreshWarehouseVideoSequence(take, 1);
    expect(result.take.status).toBe("failed");
    expect(result.take.parameterSnapshot).toMatchObject({
      assemblyFailed: true,
    });
    expect(m.takes[1].status).toBe("available");
  });
});

it("binds reviewed frames to the quote and refuses changed frames or duration before purchase", async () => {
  const review = { reviewId: "a7b27f0e-933e-4b6d-82d4-3b6d3def94c1", reviewRevision: 2, timelineVersion: 9 };
  const plan = { images: input.imageIds.map(id => ({ id })), segmentSeconds: 1, sourceTakeId: 10, sourceDurationSec: 2, review };
  m.reviewedPlan.mockResolvedValue(plan);
  const quote = await quoteWarehouseVideoSequence({ ...input, review }, 1);
  expect(quote.reviewedSource).toEqual({ takeId: 10, durationSec: 2, review });
  expect(m.reserve).not.toHaveBeenCalled();
  await expect(quoteWarehouseVideoSequence({ ...input, review, segmentSeconds: 2 }, 1)).rejects.toThrow("原时长");
  m.reviewedPlan.mockRejectedValue(new Error("review changed"));
  await expect(submitWarehouseVideoSequence({ ...input, review, requestId, fingerprint: quote.fingerprint, confirmedCny: quote.totalCny }, 1)).rejects.toThrow("review changed");
  expect(m.reserve).not.toHaveBeenCalled();
  expect(m.submit).not.toHaveBeenCalled();
});
