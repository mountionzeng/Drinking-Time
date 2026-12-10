import { beforeEach, expect, it, vi } from "vitest";
import { reviewBookFrameCandidates } from "./bookFrameCandidateReview";

const io = vi.hoisted(() => ({
  readTask: vi.fn(),
  source: vi.fn(),
  image: vi.fn(),
  bytes: vi.fn(),
  locate: vi.fn(),
}));
vi.mock("./bookModuleImageRecovery", () => ({
  readModuleImageTask: io.readTask,
}));
vi.mock("./bookModuleSource", () => ({ resolveBookModuleSource: io.source }));
vi.mock("../repositories/images", () => ({ getGeneratedImageById: io.image }));
vi.mock("./editingTransitionWorkflow", () => ({
  imageBytesForAsset: io.bytes,
}));
vi.mock("./localFrameRegions", () => ({ locateLocalObjects: io.locate }));

const scope = {
  storyId: 22,
  userId: 5,
  chapterId: 3,
  moduleId: "picture",
  taskId: "round",
};
const candidate = { imageId: 31, imageUrl: "/api/images/test.png" };
const task = {
  id: scope.taskId,
  sourceChanged: false,
  candidates: [candidate],
};
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
it.each([true,false])("checks the upper crop on the receipt without clearing a candidate on a miss (%s)",async found=>{
  const id="vacant-region-"+found;
  const prompt="等在墙脚。墙头只露出建筑本身，边缘轮廓完整清晰。";
  io.readTask.mockResolvedValue({...task,id,mjRecipe:{prompt,blockingPair:null}});
  const sharp=(await import("sharp")).default;
  const bytes=await sharp({create:{width:80,height:100,channels:3,background:"white"}}).png().toBuffer();
  io.bytes.mockResolvedValue({bytes});
  io.locate.mockResolvedValue([found ? [[0.3,0.2,0.4,0.5]] : [], []]);
  await vi.waitFor(async()=>{
    expect(await reviewBookFrameCandidates({...scope,taskId:id})).toMatchObject({
      vacantUpperPlace:"墙头",pending:false,images:[{id:31,verdict:found ? "upper-person" : "upper-unresolved"}],
    });
  });
  expect(await sharp(io.locate.mock.calls[0][0]).metadata()).toMatchObject({width:80,height:50});
});
it("reports measured pixels and detected subjects separately from the human handoff check", async () => {
  const id="ground-level-contact";
  const receiving={instrument:"吊带",cargo:"药箱",receiver:"护理员",atWallFoot:true,optionalPerson:true};
  io.readTask.mockResolvedValue({...task,id,mjRecipe:{receiving,canvas:{width:20,height:30}}});
  const sharp=(await import("sharp")).default;
  io.bytes.mockResolvedValue({bytes:await sharp({create:{width:20,height:22,channels:3,background:"white"}}).png().toBuffer()});
  io.locate.mockResolvedValue([[],[[0,0,1,1]],[],[],[[0,0,1,1]]]);
  await reviewBookFrameCandidates({...scope,taskId:id});
  await vi.waitFor(async()=>{
    expect((await reviewBookFrameCandidates({...scope,taskId:id})).images).toEqual([{
      id:31,verdict:"check-contact",handoffEvidence:"support-unseen",detected:["药箱","城墙"],size:{width:20,height:22},sizeMismatch:true
    }]);
  });
});
it("takes legacy evidence from the receipt for this exact beat", async () => {
  const id="older-descent";
  const prompt="人已离开，吊带承载送下的这一批药箱。吊带沿外墙向下，本张停在接触之前。";
  io.readTask.mockResolvedValue({...task,id,mjRecipe:{prompt,blockingPair:null}});
  expect(await reviewBookFrameCandidates({...scope,taskId:id})).toMatchObject({suspended:{instrument:"吊带",cargo:"药箱"}});
  await tick();
  io.readTask.mockResolvedValue({...task,id,mjRecipe:{prompt,adjustment:"只看窗口",blockingPair:null}});
  expect(await reviewBookFrameCandidates({...scope,taskId:id})).toEqual({pending:false,images:[]});
});
it("uses the older receipt's named two-handed action when one hand is located", async () => {
  const id = "legacy-two-hands";
  const receiving = {instrument:"吊带",cargo:"药箱",receiver:"护理员",atWallFoot:false,optionalPerson:false};
  io.readTask.mockResolvedValue({...task,id,mjRecipe:{receiving,prompt:"护理员伸出双手，托住药箱。"}});
  io.locate.mockResolvedValue([[[0.49,0,0.51,0.42]],[[0.3,0.4,0.7,0.6]],[],[[0.36,0.57,0.46,0.7]]]);
  await vi.waitFor(async()=>{
    expect(await reviewBookFrameCandidates({...scope,taskId:id})).toMatchObject({
      pending:false,images:[{handoffEvidence:"hands-unresolved",verdict:"check-contact"}],
    });
  });
});
it.each([
  ["instrument-low", [[[0.1,0.78,0.4,0.95]], []]],
  ["uncertain", [[], [[0.1,0.4,0.5,0.7]]]],
  ["check-contact", [[[0.1,0.05,0.4,0.6]], [[0.1,0.4,0.5,0.7]]]],
])("reviews suspended objects without treating detection as proof of contact: %s", async (verdict, boxes) => {
  const id="suspension-"+verdict;
  const suspended={instrument:"吊带",cargo:"药箱"};
  io.readTask.mockResolvedValue({...task,id,mjRecipe:{suspended}});
  io.locate.mockResolvedValue(boxes);
  await reviewBookFrameCandidates({...scope,taskId:id});
  await tick();
  expect(await reviewBookFrameCandidates({...scope,taskId:id})).toEqual({pending:false,suspended,images:[{id:31,verdict}]});
  expect(io.locate.mock.calls[0][1]).toEqual(["sling","medical case"]);
});
beforeEach(() => {
  vi.resetAllMocks();
  io.readTask.mockResolvedValue(task);
  io.image.mockResolvedValue({
    userId: 5,
    storyId: 22,
    imageUrl: candidate.imageUrl,
  });
  io.source.mockResolvedValue({
    source: "画面：桥上的女孩挥手。桥下只有一人一马。\n视频：沿河边移动。",
  });
  io.bytes.mockResolvedValue({ bytes: new Uint8Array([1]) });
  io.locate.mockResolvedValue([
    [[0.1, 0.6, 0.3, 0.9]],
    [[0.2, 0.03, 0.5, 0.4]],
  ]);
});
it("reviews the original batch once, from owned stored bytes, without blocking on the worker", async () => {
  expect(await reviewBookFrameCandidates(scope)).toMatchObject({
    pending: true,
  });
  expect(await reviewBookFrameCandidates(scope)).toMatchObject({
    pending: true,
  });
  await tick();
  expect(await reviewBookFrameCandidates(scope)).toEqual({
    pending: false,
    images: [{ id: 31, verdict: "reversed" }],
  });
  expect(io.locate).toHaveBeenCalledTimes(1);
  expect(io.locate.mock.calls[0][1]).toEqual(["standing person", "horse"]);
});
it("uses frozen roles for both orders and treats a missing target as unresolved", async () => {
  const other = { ...scope, taskId: "reverse" };
  io.readTask.mockResolvedValue({
    ...task,
    id: other.taskId,
    candidates: [],
    secondOrder: { candidates: [candidate] },
    mjRecipe: { blockingPair: ["horse", "standing person"] },
  });
  io.locate.mockResolvedValue([[], []]);
  expect((await reviewBookFrameCandidates(other)).pending).toBe(true);
  await tick();
  expect((await reviewBookFrameCandidates(other)).images).toEqual([
    { id: 31, verdict: "uncertain" },
  ]);
  expect(io.source).not.toHaveBeenCalled();
});
it("checks explicitly different coats on the horizontal axis frozen at purchase", async () => {
  const other = { ...scope, taskId: "two-coats" };
  io.readTask.mockResolvedValue({
    ...task,
    id: other.taskId,
    mjRecipe: {
      blockingPair: ["person wearing a red coat", "person wearing a blue coat"],
      blockingAxis: "horizontal",
    },
  });
  io.locate.mockResolvedValue([
    [[0.7, 0.05, 0.95, 0.4]],
    [[0.05, 0.6, 0.3, 0.98]],
  ]);
  await reviewBookFrameCandidates(other);
  await tick();
  expect(await reviewBookFrameCandidates(other)).toEqual({
    axis: "horizontal",
    pending: false,
    images: [{ id: 31, verdict: "reversed" }],
  });
  expect(io.source).not.toHaveBeenCalled();
});
it("does not attribute the old layout to a changed source, a different task or an adjusted round", async () => {
  for (const record of [
    null,
    { ...task, sourceChanged: true },
    { ...task, id: "another" },
    { ...task, mjRecipe: { blockingPair: null } },
    { ...task, mjRecipe: { adjustment: "换位" } },
  ]) {
    io.readTask.mockResolvedValue(record);
    expect(await reviewBookFrameCandidates(scope)).toEqual({
      pending: false,
      images: [],
    });
  }
  expect(io.source).not.toHaveBeenCalled();
  expect(io.bytes).not.toHaveBeenCalled();
});
it("does not inspect a candidate owned by another account or another story", async () => {
  for (const [index, record] of [
    { userId: 6, storyId: 22 },
    { userId: 5, storyId: 23 },
  ].entries()) {
    const other = { ...scope, taskId: "private-" + index };
    io.readTask.mockResolvedValue({ ...task, id: other.taskId });
    io.image.mockResolvedValue({ ...record, imageUrl: candidate.imageUrl });
    await reviewBookFrameCandidates(other);
    await tick();
    expect((await reviewBookFrameCandidates(other)).images[0].verdict).toBe(
      "uncertain"
    );
  }
  expect(io.bytes).not.toHaveBeenCalled();
});
