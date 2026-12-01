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
