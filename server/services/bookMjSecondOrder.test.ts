import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStory } from "../repositories/stories";
import { insertChapter } from "../repositories/chapters";
import { mutateModuleImageTasks } from "../repositories/bookModuleImageTasks";
import { resetMemoryStateForTesting } from "../repositories/runtime";
import { resetImageTaskMemoryStoreForTesting } from "../repositories/imageGenerationTasks";
import { confirmBookMjSecondOrder } from "./bookMjSecondOrder";
import { secondMjRequestId } from "./bookMjOrderQuote";
import { readModuleImageTask, recoverModuleImageTask, runModuleImageTask } from "./bookModuleImageRecovery";

const providers = vi.hoisted(() => ({
  submit: vi.fn(), first: vi.fn(), second: vi.fn(),
}));
vi.mock("./legnextImage", async original => ({
  ...await original<typeof import("./legnextImage")>(), resumeLegnextImage: providers.first,
}));
vi.mock("./imageGen", async original => ({
  ...await original<typeof import("./imageGen")>(), resume302MidjourneyTask: providers.second,
}));
vi.mock("./bookMjRender", async original => ({
  ...await original<typeof import("./bookMjRender")>(), submitBookMj: providers.submit,
}));

async function fixture() {
  const userId = 122;
  const story = await createStory({ userId, title: "找回纸船", body: {} });
  const chapter = await insertChapter({ userId, storyId: story.id, content: { title: "竹篮", layout: null,
    blocks: { body: "纸船", writingStyle: [{ id: "text-1", format: "text", lineCount: 1, parentId: null, collapsed: false }],
      blockIds: [], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] } } });
  return { userId, storyId: story.id, chapterId: chapter.id, moduleId: "text-1" };
}

describe.each(["0", "1"])("accepted book image recovery with table mode %s", table => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("IMAGE_TASK_WORKER_ENABLED", table);
    vi.stubEnv("IMAGE_TASK_ASYNC_SUBMIT", table);
    vi.resetAllMocks();
    resetMemoryStateForTesting();
    resetImageTaskMemoryStoreForTesting();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("keeps a slow accepted order on its original receipt and refuses a purchase from a stale client", async () => {
    const scope = await fixture();
    const receipt = "legnext:original";
    await runModuleImageTask({ ...scope, provider: "midjourney", expectedText: "纸船", requestId: randomUUID() },
      async hooks => {
        await hooks.onPrepared?.({ prompt: "paper boat", promptBillings: [] });
        await hooks.onBookMjAccepted!(receipt, { prompt: "paper boat", estimatedCny: 0.68,
          ...(table === "1" ? {sceneReferenceImageIds:[31,29]} : {sceneReferenceImageId:31}) });
        return { status: "error", providerTaskId: receipt };
      });
    const original = (await readModuleImageTask(scope))!;
    expect(original.referenceImageIds).toEqual(table === "1" ? [31,29] : [31]);
    vi.setSystemTime((original.createdAt ?? Date.now()) + 125_000);
    expect((await readModuleImageTask(scope))?.secondQuote).toBeUndefined();
    await expect(confirmBookMjSecondOrder({ ...scope, originalTaskId: original.id })).rejects.toThrow("原回执");
    const duplicate = vi.fn(async () => ({ status: "ok" }));
    await runModuleImageTask({ ...scope, provider: "midjourney", expectedText: "纸船", requestId: randomUUID() }, duplicate);
    expect(duplicate).not.toHaveBeenCalled();

    providers.first.mockResolvedValue({ status: "ok", candidates: [{ imageUrl: "/api/images/recovered-original.png" }] });
    await recoverModuleImageTask(scope);
    expect(await readModuleImageTask(scope)).toMatchObject({ status: "succeeded", providerTaskId: receipt });
    expect(providers.first).toHaveBeenCalledWith(receipt, "book-diffusion");
    expect(providers.second).not.toHaveBeenCalled();
    expect(providers.submit).not.toHaveBeenCalled();
  });

  it("can still recover an alternate receipt paid before the policy changed", async () => {
    const scope = await fixture();
    const id = randomUUID();
    const now = Date.now();
    const common = { chapterId: scope.chapterId, moduleId: scope.moduleId, sourceHash: "archived",
      createdAt: now, acceptedAt: now, provider: "midjourney" as const, status: "accepted" as const, candidates: [] };
    await mutateModuleImageTasks(scope, tasks => {
      tasks.push({ ...common, id, requestId: randomUUID(), providerTaskId: "legnext:original" });
      tasks.push({ ...common, id: randomUUID(), requestId: secondMjRequestId(id), providerTaskId: "302-archived" });
    });
    providers.first.mockResolvedValue({ status: "error", errorCode: "timeout_pending" });
    providers.second.mockResolvedValue({ status: "ok", candidates: [{ imageUrl: "/api/images/archived.png" }] });
    await expect(confirmBookMjSecondOrder({ ...scope, originalTaskId: id })).resolves.toEqual({ status: "accepted" });
    await recoverModuleImageTask(scope);
    expect(await readModuleImageTask(scope)).toMatchObject({ status: "accepted", secondOrder: { status: "succeeded", gateway: "302" } });
    expect(providers.submit).not.toHaveBeenCalled();
  });
});
