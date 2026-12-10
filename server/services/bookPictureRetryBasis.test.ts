import { beforeEach, expect, it, vi } from "vitest";
import { bookPictureRetryBasis } from "./bookPictureRetryBasis";

const reads = vi.hoisted(() => ({ task: vi.fn(), source: vi.fn(), basis: vi.fn() }));
vi.mock("./bookModuleImageRecovery", () => ({ readModuleImageTask: reads.task }));
vi.mock("./bookModuleSource", () => ({ resolveBookModuleSource: reads.source }));
vi.mock("./bookModuleVisualBasis", () => ({ bookModuleVisualBasis: reads.basis }));
const scope = { userId: 8, storyId: 1, chapterId: 2, moduleId: "frame" };
const attempt = { requestId: "clicked", previousTaskId: "preceding" };
beforeEach(() => {
  vi.resetAllMocks();
  reads.source.mockResolvedValue({ source: "original paragraph" });
  reads.basis.mockResolvedValue({
    shotPicture: "current picture",
    styleImageId: 9,
    characterPicture: { imageId: 7 },
  });
});
it("restores the clicked frame's original inputs while linking the next purchase to the latest receipt", async () => {
  reads.task.mockImplementation(async (_scope, order) =>
    order
      ? {
          id: "old",
          status: "failed",
          providerTaskId: "legnext:old",
          mjRecipe: { sceneReferenceImageId: 3, characterImageId: 4 },
        }
      : { id: "new", status: "succeeded" }
  );
  const basis = await bookPictureRetryBasis({ ...scope, attempt });
  expect(reads.task.mock.calls).toEqual([[scope, attempt, true], [scope]]);
  expect(basis).toMatchObject({
    previousRoute: "legnext",
    previousTaskId: "new",
    latestSucceeded: true,
    blocked: false,
    description: "current picture",
    expectedText: "original paragraph",
    hasOriginalReferences: true,
    styleImageId: null,
    references: { sceneReferenceImageIds: [3], characterImageId: 4 },
  });
});
it.each(["unknown", "preparing", "accepted"])(
  "blocks a new order while a different supplier receipt is %s",
  async status => {
    reads.task.mockImplementation(async (_scope, order) =>
      order ? { status: "failed" } : { id: "new", status: "failed", secondOrder: { status } }
    );
    expect((await bookPictureRetryBasis({ ...scope, attempt })).blocked).toBe(true);
  }
);
it("retains explicit inputs even when the provider never accepted the order", async () => {
  reads.task.mockResolvedValue({
    status: "failed",
    creation: { references: { gptCharacterImageIds: [4, 5], sceneReferenceImageIds: [6] } },
  });
  expect(await bookPictureRetryBasis({ ...scope, attempt })).toMatchObject({
    blocked: false,
    hasOriginalReferences: true,
    references: { gptCharacterImageIds: [4, 5], sceneReferenceImageIds: [6] },
  });
});
it("requires the recorded shot even when the chapter and picture module still exist", async () => {
  reads.source.mockResolvedValue({ source:"茶杯", shotModuleId:"moved-shot" });
  reads.task.mockResolvedValue({ id:"receipt", status:"failed", shotModuleId:"original-shot" });
  await expect(bookPictureRetryBasis({...scope,attempt})).rejects.toThrow("原单图位所属镜头已变化");
});
it("distinguishes an old upload failure with no reference list from an explicit empty list", async () => {
  reads.task.mockResolvedValue(null);
  expect(await bookPictureRetryBasis({ ...scope, attempt })).toMatchObject({
    hasOriginalReferences: false,
    references: { characterImageId: 7 },
  });
  reads.task.mockResolvedValue({ status: "failed", creation: { references: {} } });
  expect((await bookPictureRetryBasis({ ...scope, attempt })).references).toEqual({});
});
