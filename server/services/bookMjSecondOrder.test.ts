import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENV } from "../_core/env";
import { createStory } from "../repositories/stories";
import { resetMemoryStateForTesting } from "../repositories/runtime";
import { resetImageTaskMemoryStoreForTesting } from "../repositories/imageGenerationTasks";
import { getStoryGeneratedImages } from "../repositories/images";
import {
  readModuleImageTask,
  recoverModuleImageTask,
  runModuleImageTask,
} from "./bookModuleImageRecovery";
import { confirmBookMjSecondOrder } from "./bookMjSecondOrder";
import * as mediaBilling from "./mediaComputeBilling";
import { fromYuan } from "../../shared/computeMoney";
import { getAccountBalance, grantCredit } from "./computeLedger";

const f = vi.hoisted(() => ({
  chapter: null as any,
  submit: vi.fn(),
  first: vi.fn(),
  second: vi.fn(),
  style: vi.fn(),
  reserve: vi.fn(),
}));
vi.mock("../repositories/chapters", async original => ({
  ...(await original<typeof import("../repositories/chapters")>()),
  getChapter: async (id: number, user: number) =>
    user === 122 && id === 11 ? f.chapter : null,
}));
vi.mock("./legnextImage", async original => ({
  ...(await original<typeof import("./legnextImage")>()),
  resumeLegnextImage: f.first,
}));
vi.mock("./imageGen", async original => ({
  ...(await original<typeof import("./imageGen")>()),
  resume302MidjourneyTask: f.second,
}));
vi.mock("./bookMjRender", async original => ({
  ...(await original<typeof import("./bookMjRender")>()),
  submitBookMj: f.submit,
}));
vi.mock("./bookModuleVisualBasis", () => ({ bookModuleRenderStyle: f.style }));
vi.mock("./publishingCoverBilling", async original => ({
  ...(await original<typeof import("./publishingCoverBilling")>()),
  reservePublishingCoverRender: f.reserve,
}));

// This suite exercises a pair of simulated order-capable channels.
vi.mock("./render/imageOrderAdmission", () => ({ imageOrderUnavailable: () => null }));
const savedKey = ENV.api302Key;
const start = new Date("2026-01-01T00:00:00Z").getTime();
const owner = { userId: 122, chapterId: 11, moduleId: "text-1" };
let scope: typeof owner & { storyId: number };
async function parent(amount = 0.68) {
  const receipt = "legnext:test-receipt";
  await runModuleImageTask(
    {
      ...scope,
      provider: "midjourney",
      expectedText: "纸船",
      requestId: randomUUID(),
    },
    async hooks => {
      await hooks.onPrepared?.({ prompt: "compiled boat", promptBillings: [] });
      await hooks.onBookMjAccepted!(receipt, {
        prompt: "compiled boat",
        estimatedCny: amount,
        copyImageId: 19,
        styleImageId: 19,
        basisHash: "approved",
      });
      return { status: "error", providerTaskId: receipt };
    }
  );
  const task = await readModuleImageTask(scope);
  return {
    ...scope,
    originalTaskId: task!.id,
    gateway: "302" as const,
    accepted: true as const,
    estimatedCny: 0.68,
    totalCny: 1.36,
  };
}
const pictures = (prefix: string) =>
  Array.from({ length: 4 }, (_, i) => ({
    imageUrl: "/api/images/" + prefix + i + ".png",
  }));

describe.each(["0", "1"])("second MJ order with table mode %s", table => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(start);
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("IMAGE_TASK_WORKER_ENABLED", table);
    vi.stubEnv("IMAGE_TASK_ASYNC_SUBMIT", table);
    ENV.api302Key = "test-302";
    vi.stubEnv("LEGNEXT_API_KEY", "test-legnext");
    vi.clearAllMocks();
    resetMemoryStateForTesting();
    resetImageTaskMemoryStoreForTesting();
    const story = await createStory({
      userId: 122,
      title: "两单分别取图",
      body: { shots: [] },
    });
    scope = { ...owner, storyId: story.id };
    f.chapter = {
      storyId: story.id,
      blocks: {
        body: "纸船",
        writingStyle: [{ id: "text-1", format: "text", lineCount: 1 }],
      },
    };
    f.style.mockResolvedValue({
      related: [],
      styleRef: "https://ref.test/thumbnail",
      styleImageId: 19,
      aspectRatio: "1:1",
    });
    f.reserve.mockResolvedValue({ billed: false });
    f.submit.mockImplementation(async (_p, _o, accepted) => {
      await accepted("302-receipt");
      return {
        status: "error",
        providerTaskId: "302-receipt",
        errorCode: "timeout_pending",
      };
    });
    f.first.mockResolvedValue({
      status: "error",
      errorCode: "timeout_pending",
    });
    f.second.mockResolvedValue({
      status: "error",
      errorCode: "timeout_pending",
    });
  });
  afterEach(() => {
    ENV.api302Key = savedKey;
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("quotes at 120 seconds, two simultaneous confirmations buy once and both orders finish independently", async () => {
    const input = await parent();
    vi.setSystemTime(start + 119_999);
    expect((await readModuleImageTask(scope))?.secondQuote).toBeUndefined();
    await expect(confirmBookMjSecondOrder(input)).rejects.toThrow("报价");
    vi.setSystemTime(start + 120_000);
    expect((await readModuleImageTask(scope))?.secondQuote).toEqual({
      gateway: "302",
      estimatedCny: 0.68,
      totalCny: 1.36,
      imageIds: [19],
    });
    await expect(
      confirmBookMjSecondOrder({ ...input, totalCny: 1 })
    ).rejects.toThrow("报价");
    await expect(
      confirmBookMjSecondOrder({ ...input, gateway: "legnext" })
    ).rejects.toThrow("报价");
    await expect(
      confirmBookMjSecondOrder({ ...input, userId: 321 })
    ).rejects.toThrow();
    expect(f.reserve).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
    await Promise.all([
      confirmBookMjSecondOrder(input),
      confirmBookMjSecondOrder(input),
    ]);
    expect(f.reserve).toHaveBeenCalledTimes(1);
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.submit).toHaveBeenCalledWith(
      "compiled boat",
      expect.objectContaining({
        styleRef: "https://ref.test/thumbnail",
        aspectRatio: "1:1",
        inlinePoll: false,
      }),
      expect.any(Function),
      true,
      "302"
    );
    const both = await readModuleImageTask(scope);
    expect(both).toMatchObject({
      id: input.originalTaskId,
      status: "accepted",
      secondOrder: { status: "accepted", gateway: "302" },
    });
    expect(both?.secondQuote).toBeUndefined();
    f.second.mockResolvedValue({
      status: "ok",
      candidates: pictures("second"),
    });
    await recoverModuleImageTask(scope);
    expect(await readModuleImageTask(scope)).toMatchObject({
      status: "accepted",
      secondOrder: { status: "succeeded", candidates: pictures("second") },
    });
    f.first.mockResolvedValue({ status: "ok", candidates: pictures("first") });
    await recoverModuleImageTask(scope);
    await recoverModuleImageTask(scope);
    expect(await readModuleImageTask(scope)).toMatchObject({
      status: "succeeded",
      candidates: pictures("first"),
      secondOrder: { status: "succeeded", candidates: pictures("second") },
    });
    expect(await getStoryGeneratedImages(scope.storyId, 122)).toHaveLength(8);
    await confirmBookMjSecondOrder(input);
    expect(f.submit).toHaveBeenCalledTimes(1);
  });
  it("withdraws a stale quote and rejects an altered source or charges over the confirmed cap", async () => {
    const input = await parent(0.75);
    vi.setSystemTime(start + 121_000);
    expect((await readModuleImageTask(scope))?.secondQuote).toBeUndefined();
    await expect(confirmBookMjSecondOrder(input)).rejects.toThrow();
    expect(f.reserve).not.toHaveBeenCalled();
  });
  it("disallows an alternate if the original returned first, and rechecks approved source text", async () => {
    const input = await parent();
    vi.setSystemTime(start + 122_000);
    f.chapter.blocks.body = "风筝";
    await expect(confirmBookMjSecondOrder(input)).rejects.toThrow();
    f.chapter.blocks.body = "纸船";
    f.first.mockResolvedValue({ status: "ok", candidates: pictures("first") });
    await recoverModuleImageTask(scope);
    await expect(confirmBookMjSecondOrder(input)).rejects.toThrow();
    expect(f.submit).not.toHaveBeenCalled();
  });
  it.each([true, false])(
    "holds only the confirmed second quote, still settles after original finishes (delivered %s)",
    async delivered => {
      const real = await vi.importActual<
        typeof import("./publishingCoverBilling")
      >("./publishingCoverBilling");
      const billing = vi
        .spyOn(mediaBilling, "mediaBillingEnabled")
        .mockReturnValue(true);
      try {
        f.reserve.mockImplementation(real.reservePublishingCoverRender);
        await grantCredit({
          userId: 122,
          amountMinor: fromYuan(1),
          idempotencyKey: "simulated-credit",
        });
        const input = await parent();
        vi.setSystemTime(start + 125_000);
        expect((await getAccountBalance(122)).reservedMinor).toBe(0);
        await confirmBookMjSecondOrder(input);
        await confirmBookMjSecondOrder(input);
        expect((await getAccountBalance(122)).reservedMinor).toBe(
          fromYuan(0.68)
        );
        f.first.mockResolvedValue({
          status: "ok",
          candidates: pictures("first"),
        });
        await recoverModuleImageTask(scope);
        expect(await readModuleImageTask(scope)).toMatchObject({
          status: "succeeded",
          secondOrder: { status: "accepted" },
        });
        f.second.mockResolvedValue(
          delivered
            ? { status: "ok", candidates: pictures("second") }
            : {
                status: "error",
                providerConfirmedFailure: true,
                message: "upstream failed",
              }
        );
        await recoverModuleImageTask(scope);
        await recoverModuleImageTask(scope);
        const balance = await getAccountBalance(122);
        expect(balance.reservedMinor).toBe(0);
        expect(balance.availableMinor).toBe(fromYuan(delivered ? 0.32 : 1));
        expect(f.submit).toHaveBeenCalledTimes(1);
      } finally {
        billing.mockRestore();
      }
    }
  );
});
