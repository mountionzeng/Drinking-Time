import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { archivedPreviewQuote } from "../../shared/archivedPreviewRetry";
import { ENV } from "../_core/env";
import {
  createStory,
  getStoryGeneratedImages,
  resetMemoryStateForTesting,
} from "../db";
import { retryArchivedPreview } from "./archivedPreviewRetry";
import { warehouseImageAttempts } from "./reviewedImageRetry";
import { readArtPreviews } from "./artPreview";
import { recoverStoryboardImageTask } from "./storyboardImageTask";

const m = vi.hoisted(() => ({
  mj: vi.fn(),
  gpt: vi.fn(),
  readMj: vi.fn(),
  readGpt: vi.fn(),
  leg: vi.fn(),
  reserve: vi.fn(),
  finish: vi.fn(),
}));
vi.mock("./bookMjRender", () => ({ submitBookMj: m.mj }));
vi.mock("./imageGen", async original => ({
  ...(await original<typeof import("./imageGen")>()),
  generateImage: m.gpt,
  resume302MidjourneyTask: m.readMj,
  resume302GptImageTask: m.readGpt,
}));
vi.mock("./legnextImage", async original => ({
  ...(await original<typeof import("./legnextImage")>()),
  resumeLegnextImage: m.leg,
}));
vi.mock("./mediaComputeBilling", async original => ({
  ...(await original<typeof import("./mediaComputeBilling")>()),
  mediaBillingEnabled: () => true,
}));
vi.mock("./publishingCoverBilling", async original => ({
  ...(await original<typeof import("./publishingCoverBilling")>()),
  reservePublishingCoverRender: m.reserve,
  finishPublishingCoverBilling: m.finish,
}));
beforeEach(() => {
  ENV.databaseUrl = "";
  resetMemoryStateForTesting();
  vi.resetAllMocks();
  m.reserve.mockResolvedValue({
    billed: true,
    operationId: "unit",
    replayed: false,
  });
});
async function fixture() {
  const failedId = randomUUID(),
    batchId = randomUUID();
  const shot = {
    shotNo: 2,
    stableShotId: "retired",
    requestId: failedId,
    label: "茶桌",
    brief: "茶桌上有一只白瓷杯",
    adaptation: "淡彩",
  };
  const batch = {
    id: batchId,
    version: 4,
    createdAt: 3,
    editorId: 1,
    editorName: "作者",
    instruction: "配图",
    sourceHash: "basis",
    baselineImageId: 44,
    adjustment: "照在桌沿的光",
    musicContext: "",
    estimatedCny: 0.68,
    shots: [shot],
  };
  const userId = 1;
  const story = await createStory({
    userId,
    title: "归档试图",
    body: {
      shots: [{ stableShotId: "replacement", shotNo: 2 }],
      artPreviewBatches: [batch],
      storyboardImageTasks: [
        {
          id: randomUUID(),
          shotIdentity: "preview:" + batchId + ":retired",
          requestId: failedId,
          status: "failed",
          result: { status: "error", error: "旧画风参考已更新" },
        },
      ],
    },
  });
  const [row] = await warehouseImageAttempts(story.id, userId);
  const [gallery] = await readArtPreviews(story.id,userId);
  expect(gallery.shots[0].archive?.action).toEqual(row.receiptAction);
  expect(row.receiptAction).toMatchObject({kind:"retry-archived",offer:{failedId}});
  expect(row.archivedPreviewRetry).toMatchObject({
    shotNo: 2,
    version: 4,
    brief: shot.brief,
    adjustments: [batch.adjustment],
  });
  return {
    storyId: story.id,
    userId,
    failedId,
    adjustment: "让杯子靠左",
    offer: row.archivedPreviewRetry!,
  };
}
it("keeps an uncertain submission closed to new orders and retains its billing reservation", async () => {
  const f = await fixture();
  m.mj.mockResolvedValueOnce({
    status: "error",
    submissionUncertain: true,
    message: "no response",
  });
  const input = {
    ...f,
    route: "302" as const,
    estimatedCny: archivedPreviewQuote(f.offer, f.adjustment, "302"),
  };
  await retryArchivedPreview(input);
  const [row] = await warehouseImageAttempts(f.storyId, f.userId);
  expect(row.status).toBe("unknown");
  expect(row.receiptAction).toEqual({kind:"check-archived",requestId:row.requestId});
  expect((await readArtPreviews(f.storyId,f.userId))[0].shots[0].archive?.action).toEqual(row.receiptAction);
  expect(row.archivedPreviewRetry).toBeUndefined();
  await expect(retryArchivedPreview(input)).rejects.toThrow("原任务状态已变化");
  expect(m.mj).toHaveBeenCalledTimes(1);
  expect(m.finish).toHaveBeenCalledWith(expect.any(String), "uncertain");
});

it("saves immediate output and its receipt without making it the live shot", async () => {
  const f = await fixture();
  m.gpt.mockResolvedValueOnce({ status: "ok", imageUrl: "/tea.png" });
  const input = {
    ...f,
    route: "gpt" as const,
    estimatedCny: archivedPreviewQuote(f.offer, f.adjustment, "gpt"),
  };
  expect(await retryArchivedPreview(input)).toMatchObject({
    status: "ok",
    candidates: [{ imageUrl: "/tea.png" }],
  });
  const [row] = await warehouseImageAttempts(f.storyId, f.userId);
  expect(row.status).toBe("succeeded");
  expect(await getStoryGeneratedImages(f.storyId, f.userId)).toMatchObject([
    { imageUrl: "/tea.png", isCurrent: false, shotNo: null },
  ]);
});

it.each(["302", "legnext", "gpt"] as const)(
  "restores the %s receipt and saves all candidates outside the replacement shot",
  async route => {
    const f = await fixture();
    const input = {
      ...f,
      route,
      estimatedCny: archivedPreviewQuote(f.offer, f.adjustment, route),
    };
    await expect(
      retryArchivedPreview({ ...input, estimatedCny: 0.01 })
    ).rejects.toThrow("报价");
    await expect(
      retryArchivedPreview({ ...input, userId: 300 })
    ).rejects.toThrow();
    const receipt =
      route === "legnext" ? "legnext:" + randomUUID() : randomUUID();
    const submit = route === "gpt" ? m.gpt : m.mj;
    submit.mockImplementation(
      async (prompt, options, onAccepted, selectedRoute) => {
        expect(prompt).toContain(f.offer.brief);
        expect(prompt).toContain("照在桌沿的光");
        expect(prompt).toContain(f.adjustment);
        if (route === "gpt") await options.onProviderTaskAccepted(receipt);
        else {
          expect(selectedRoute).toBe(route);
          expect(options.referenceImageUrl).toBeUndefined();
          await onAccepted(receipt);
        }
        return {
          status: "error",
          providerTaskId: receipt,
          errorCode: "timeout_pending",
        };
      }
    );
    const [a, b] = await Promise.all([
      retryArchivedPreview(input),
      retryArchivedPreview(input),
    ]);
    expect(a.requestId).toBe(b.requestId);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(m.reserve).toHaveBeenCalledTimes(1);
    expect(m.finish).not.toHaveBeenCalled();
    const [pending] = await warehouseImageAttempts(f.storyId, f.userId);
    expect(pending).toMatchObject({
      status: "accepted",
      requestId: a.requestId,
      archivedPreviewReceipt: true,
    });
    expect(pending.archivedPreviewRetry).toBeUndefined();
    const read =
      route === "gpt" ? m.readGpt : route === "302" ? m.readMj : m.leg;
    const candidates = Array.from(
      { length: route === "gpt" ? 1 : 4 },
      (_, i) => ({ imageUrl: "/frame-" + i + ".png", imageKey: "frame-" + i })
    );
    read.mockResolvedValueOnce({ status: "ok", candidates });
    expect(
      await recoverStoryboardImageTask(f.storyId, f.userId, a.requestId)
    ).toMatchObject({ status: "ok" });
    expect(read).toHaveBeenCalledTimes(1);
    await recoverStoryboardImageTask(f.storyId, f.userId, a.requestId);
    expect(read).toHaveBeenCalledTimes(1);
    expect((await readArtPreviews(f.storyId,f.userId))[0].shots[0].archive).toMatchObject({status:"succeeded",action:undefined});
    const saved = await getStoryGeneratedImages(f.storyId, f.userId);
    expect(saved).toHaveLength(candidates.length);
    expect(
      saved.every(
        image => !image.shotIdentity && !image.shotNo && !image.isCurrent
      )
    ).toBe(true);
    expect(m.finish).toHaveBeenCalledWith(expect.any(String), "succeeded");
    await expect(retryArchivedPreview(input)).rejects.toThrow(
      "原任务状态已变化"
    );
    expect(submit).toHaveBeenCalledTimes(1);
  }
);
