import { recordGenerationResolved, recordGenerationSubmitted } from "../repositories/activityJourney";
import { IMAGE_ORDER_RECEIPT_MISSING, IMAGE_RECEIPT_NOT_FOUND, isImageReceiptRecoveryNotice } from "../../shared/imageOrderAdmission";
import { imageFailureDescription } from "../../shared/imageFailureDescription";
import { isLegnextReceipt, resumeLegnextImage } from "./legnextImage";
import { bookMjLatency } from "./bookMjLatency";
import { isSecondMjOrder, otherMjGateway, secondMjRequestId } from "./bookMjOrderQuote";
import { finishPublishingCoverBilling } from "./publishingCoverBilling";
import { createHash, randomUUID } from "node:crypto";
import { bookImageText } from "../../shared/bookImageBlock";
import { readBookShotChapter } from "../../shared/bookShotDocument";
import type { BookMjRecipe, BookModuleImageTask, BookModuleImageTarget, BookModuleImageTaskView } from "../../shared/bookModuleImageTask";
import { getStoryById } from "../repositories/stories";
import { getChapter } from "../repositories/chapters";
import { getStoryGeneratedImages } from "../repositories/images";
import { moduleImageTasks, mutateModuleImageTasks, type ModuleImageOwner } from "../repositories/bookModuleImageTasks";
import { resolveBookModuleSource } from "./bookModuleSource";
import type { ImageGenerationTaskRow } from "../../drizzle/schema";
import { getImageTaskStore } from "../repositories/imageGenerationTasks";
import { storeCandidateBatch } from "../repositories/bookCandidateBatch";
import { clearBookDelivery } from "./legnextBookDelivery";
import { completeTask, importLegacyModuleTask, markAccepted, markRejected, markRequestSent, markSubmissionUnknown, pollImageTask, registerImageTask, STALE_UNKNOWN_RELEASE } from "./imageGenerationTaskService";
import { defaultImageTaskDeps, imageTaskAsyncSubmitEnabled } from "./imageGenerationTaskWorker";
import { bookMjReceiptLookup, resume302MidjourneyTask, resume302GptImageTask, type ImageGenCandidate } from "./imageGen";

type Scope = ModuleImageOwner & BookModuleImageTarget;
const matches = (task: BookModuleImageTask, scope: BookModuleImageTarget) => task.chapterId === scope.chapterId && task.moduleId === scope.moduleId;
type ModuleAttempt = { requestId: string; previousTaskId?: string };
type RunScope = Scope & { creation?: BookModuleImageTask["creation"]; previousTaskId?: string; requestId: string; expectedText: string; provider: "midjourney" | "gpt-image"; secondOf?: string; billingOperationId?: string | null };

const fastFollowMs = 10 * 60_000;
function followDeadline(receipt: string, acceptedAt: number) {
  return acceptedAt + (isLegnextReceipt(receipt) ? 24 * 60 * 60_000 : fastFollowMs);
}

export function bookImageReferenceIds(task: Pick<BookModuleImageTask, "mjRecipe" | "creation">) {
  const recipe = task.mjRecipe;
  const continuity = recipe?.continuityImageIds ?? task.creation?.references?.continuityImageIds ?? [];
  return [...new Set([recipe?.sourceImageId, ...(recipe?.sceneReferenceImageIds ?? []), recipe?.sceneReferenceImageId, recipe?.styleImageId, recipe?.copyImageId, recipe?.characterImageId, recipe?.reference?.imageId, ...(recipe?.relatedImageIds ?? []), ...continuity].filter((id): id is number => typeof id === "number"))];
}

function moduleRequestId(scope: Scope, attempt: ModuleAttempt) {
  if (!attempt.previousTaskId) return attempt.requestId;
  const hash = createHash("sha256").update(JSON.stringify([scope.userId, scope.storyId, scope.chapterId, scope.moduleId, attempt.previousTaskId])).digest("hex");
  return [hash.slice(0, 8), hash.slice(8, 12), "5" + hash.slice(13, 16), "a" + hash.slice(17, 20), hash.slice(20, 32)].join("-");
}

export async function readModuleImageTask(scope: Scope, attempt?: ModuleAttempt, verifyRetryTarget = false): Promise<BookModuleImageTaskView | null> {
  const story = await getStoryById(scope.storyId, scope.userId);
  if (!story) throw new Error("故事不存在或无权访问");
  const requestId = attempt && moduleRequestId(scope, attempt);
  const tasks = imageTaskAsyncSubmitEnabled() ? await readTableModuleTasks(scope, story.body)
    : moduleImageTasks(story.body).filter(t => matches(t, scope));
  const task = tasks.filter(t => requestId ? t.requestId === requestId : !isSecondMjOrder(t)).at(-1);
  if (!task) {
    // An upload can fail before recording a receipt. A known receipt for a different slot
    // must never be interpreted as one of those legacy upload failures.
    if (verifyRetryTarget && attempt) {
      const mismatch = "原单与当前图位不一致，请重新打开对应的失败记录。";
      const legacy = moduleImageTasks(story.body);
      if (legacy.some(t => (t.requestId === attempt.requestId || t.id === attempt.previousTaskId) && !matches(t, scope))) {
        throw new Error(mismatch);
      }
      if (imageTaskAsyncSubmitEnabled()) {
        const store = await getImageTaskStore();
        const receipts = await Promise.all([
          store.getByRequest(scope.userId, attempt.requestId),
          attempt.previousTaskId ? store.get(attempt.previousTaskId) : null,
        ]);
        if (receipts.some(r => r && r.userId === scope.userId && (r.scope !== "book_module" ||
          r.storyId !== scope.storyId || r.chapterId !== scope.chapterId || r.moduleId !== scope.moduleId))) throw new Error(mismatch);
      }
    }
    return null;
  }
  const chapter = await getChapter(scope.chapterId, scope.userId);
  const inserted = chapter?.storyId === scope.storyId && task.candidates.some(c => chapter.blocks.body.includes(bookImageText(c.imageUrl)));
  let sourceChanged = true;
  try { sourceChanged = (await resolveBookModuleSource(scope)).fingerprint !== task.sourceHash; } catch { /* Results remain in the warehouse after source removal. */ }
  const second = tasks.find(t => t.requestId === secondMjRequestId(task.id));
  return { ...task, inserted: Boolean(inserted), sourceChanged, ...(bookImageReferenceIds(task).length ? {referenceImageIds: bookImageReferenceIds(task)} : {}),
    ...(second && task.providerTaskId ? {secondOrder: {id:second.id, status:second.status, error:second.error, candidates:second.candidates, gateway:otherMjGateway(task.providerTaskId)}} : {}) };
}
const response = (task: BookModuleImageTask) => {
  const image = task.candidates[0];
  if (task.status === "succeeded" && image) return {
    status: "ok" as const, imageUrl: image.imageUrl, imageId: image.imageId,
    candidates: task.candidates, prompt: "", intent: "", rationale: "", mode: "final" as const,
  };
  return { status: "error" as const,
    pending: task.status === "accepted" || task.status === "preparing",
    error: task.status === "unknown" && !task.providerTaskId ? IMAGE_ORDER_RECEIPT_MISSING : task.error || "任务已保存，请查看进度或恢复同一任务，不会重新提交生成。",
    ...(task.providerTaskId ? { providerTaskId: task.providerTaskId } : {}),
    submissionUncertain: task.status !== "failed" && !task.providerTaskId,
  };
};
export { response as moduleImageTaskResponse };

async function accept(scope: Scope, id: string, providerTaskId: string, recipe?: BookMjRecipe) {
  await mutateModuleImageTasks(scope, tasks => {
    const task = tasks.find(t => t.id === id && matches(t, scope));
    if (!task) throw new Error("任务记录不存在");
    if (task.providerTaskId && task.providerTaskId !== providerTaskId) throw new Error("任务回执不匹配");
    task.providerTaskId = providerTaskId;
    task.acceptedAt ??= Date.now();
    if (recipe) task.mjRecipe = recipe;
    if (task.status !== "succeeded") task.status = "accepted";
  });
}
async function finish(scope: Scope, id: string, candidates: ImageGenCandidate[], meta?: { prompt?: string; promptCompilationId?: number | null }, partial = false) {
  const story = await getStoryById(scope.storyId,scope.userId);
  const prior = moduleImageTasks(story?.body).find(task=>task.id === id && matches(task,scope));
  candidates = candidates.filter(c => c.candidateIndex === undefined || !prior?.candidates.some(saved => saved.candidateIndex === c.candidateIndex));
  if (partial && !candidates.length && prior) return prior.candidates.map(c => ({id:c.imageId, imageUrl:c.imageUrl}));
  const grades = prior?.mjRecipe?.grades ?? prior?.creation?.rendering?.grades;
  if (candidates.length && grades?.length && prior?.status !== "succeeded") {
    const {applyBookGrades} = await import("./bookInheritedGrades");
    candidates = await applyBookGrades(scope,id,grades,candidates);
  }
  const stored = await mutateModuleImageTasks(scope, async (tasks, store) => {
    const task = tasks.find(t => t.id === id && matches(t, scope));
    if (!task) throw new Error("任务记录不存在");
    const inserted = partial ? task.status === "accepted" : task.status !== "succeeded";
    if (inserted) {
      task.candidates = await storeCandidateBatch(task.candidates, candidates, missing =>
        store(missing.map(c => ({ imageUrl:c.imageUrl, imageKey:c.imageKey, ...meta }))));
      if (!partial) {
        task.status = "succeeded";
        delete task.error;
      }
    }
    return { inserted, candidates: task.candidates.map(c => ({ id: c.imageId, imageUrl: c.imageUrl })) };
  });
  if (stored.inserted && !partial) {
    const usableIds = stored.candidates.filter(candidate => candidate.id > 0 && candidate.imageUrl.trim()).map(candidate => candidate.id);
    await recordGenerationResolved(scope.userId, "image", id, "succeeded", usableIds);
  }
  return stored.candidates;
}
export type ModuleImageHooks = {
  /** Table mode only: return immediately after the provider accepts; the worker fetches the result. */
  asyncSubmit?: boolean;
  /** Called immediately before the provider request (prompt fully prepared). */
  onPrepared?: (meta: { prompt: string; promptCompilationId?: number | null; promptBillings: PromptBillingEntry[];
    rendering?: NonNullable<BookModuleImageTask["creation"]>["rendering"] }) => Promise<void>;
  /** The provider definitely rejected the request with no receipt. */
  onDefiniteFailure?: () => void;
  onMidjourneyTaskAccepted: (id: string) => Promise<void>;
  onBookMjAccepted?: (id: string, recipe: BookMjRecipe) => Promise<void>;
  onProviderTaskAccepted: (id: string) => Promise<void>;
  storeCandidates: (candidates: ImageGenCandidate[], meta: { prompt: string; promptCompilationId?: number | null }) => Promise<{ id: number; imageUrl: string }[]>;
};

/** Claim before prompt preparation. A lost request never grants permission to buy again. */
export async function runModuleImageTask<T extends { status: string; error?: string; providerTaskId?: string; submissionUncertain?: boolean }>(
  scope: RunScope,
  generate: (hooks: ModuleImageHooks) => Promise<T>,
) {
  // Concurrent explicit replacements of the same completed round share a purchase identity in both stores.
  scope = { ...scope, requestId: moduleRequestId(scope, scope) };
  if (imageTaskAsyncSubmitEnabled()) return runModuleImageTaskAsync(scope, generate);
  const source = await resolveBookModuleSource(scope);
  if (source.image || source.source !== scope.expectedText) throw new Error("原文字模块已变化，请重新打开生成窗口");
  const previous = await readModuleImageTask(scope);
  const id = randomUUID();
  const claimed = await mutateModuleImageTasks(scope, tasks => {
    const replay = tasks.find(t => matches(t, scope) && t.requestId === scope.requestId);
    if (replay) return replay;
    const existing = tasks.filter(t => matches(t, scope) && !isSecondMjOrder(t)).at(-1);
    const second = existing && tasks.find(t => t.requestId === secondMjRequestId(existing.id));
    if (scope.secondOf) {
      throw new Error("原单已有回执，请恢复原单。");
    } else {
      if (existing && second && !["failed", "succeeded"].includes(second.status)) return existing;
      if (scope.previousTaskId && existing?.id !== scope.previousTaskId) throw new Error("候选图片已更新，请重新打开窗口");
      if (existing && existing.status !== "failed" && !(existing.status === "succeeded" && previous?.id === existing.id && (previous.inserted || scope.previousTaskId === existing.id))) return existing;
    }
    const task: BookModuleImageTask = { id, createdAt: Date.now(), requestId: scope.requestId, chapterId: scope.chapterId, moduleId: scope.moduleId, sourceHash: source.fingerprint, provider: scope.provider, status: "preparing", candidates: [] };
    if (scope.creation) task.creation = scope.creation;
    if (source.shotModuleId) task.shotModuleId = source.shotModuleId;
    if (scope.billingOperationId) task.billingOperationId = scope.billingOperationId;
    tasks.push(task);
    return task;
  });
  if (claimed.id !== id) return response(claimed);
  let acceptedId: string | undefined;
  let returned = false;
  let settlementStarted = false;
  let definiteFailure = false;
  const onAccepted = async (taskId: string, recipe?: BookMjRecipe) => {
    acceptedId = taskId;
    await accept(scope, id, taskId, recipe);
    const acceptedAt = Date.now();
    bookMjLatency.rememberFollow({ storyId: scope.storyId, userId: scope.userId, chapterId: scope.chapterId, moduleId: scope.moduleId, requestId: scope.requestId, receipt: taskId, acceptedAt, followUntil:followDeadline(taskId,acceptedAt) });
    if (returned && scope.provider === "midjourney") followAcceptedBookImage(scope, scope.requestId, acceptedAt, followDeadline(taskId,acceptedAt));
  };
  try {
    await recordGenerationSubmitted(scope.userId, "image", id);
    const result = await generate({ onMidjourneyTaskAccepted: onAccepted, onBookMjAccepted: onAccepted, onProviderTaskAccepted: onAccepted,
      onPrepared: async ({rendering}) => {
        if (!rendering || !scope.creation) return;
        await mutateModuleImageTasks(scope, tasks => {
          const task = tasks.find(t => t.id === id);
          if (task?.creation) task.creation.rendering = rendering;
        });
      },
      onDefiniteFailure: () => { definiteFailure = true; },
      storeCandidates: (candidates, meta) => { settlementStarted = true; return finish(scope, id, candidates, meta); } });
    if (result.status !== "ok") {
      const outcome = await mutateModuleImageTasks(scope, tasks => {
        const task = tasks.find(t => t.id === id)!;
        if (task.status === "succeeded") return;
        task.providerTaskId ||= result.providerTaskId || acceptedId;
        task.status = task.providerTaskId ? "accepted" : result.submissionUncertain || settlementStarted ? "unknown" : "failed";
        task.error = result.error;
        return task.status;
      });
      if (outcome === "accepted" && scope.provider === "midjourney") {
        const at = Date.now();
        followAcceptedBookImage(scope, scope.requestId, at, followDeadline(acceptedId ?? result.providerTaskId ?? "",at));
      }
      if (outcome === "failed" || outcome === "unknown") {
        await recordGenerationResolved(scope.userId, "image", id, outcome === "failed" && definiteFailure ? "failed" : "unknown");
      }
      if (scope.billingOperationId && (outcome === "unknown" || outcome === "failed"))
        await finishPublishingCoverBilling(scope.billingOperationId, outcome === "unknown" ? "uncertain" : "definite_failure");
    }
    if (result.status === "ok" && scope.billingOperationId) await finishPublishingCoverBilling(scope.billingOperationId, "succeeded");
    return result;
  } catch (error) {
    // Keep the durable claim even when saving a receipt or final response fails.
    await mutateModuleImageTasks(scope, tasks => {
      const task = tasks.find(t => t.id === id);
      if (!task || task.status !== "preparing") return;
      if (acceptedId) {
        task.providerTaskId = acceptedId;
        task.status = "accepted";
      } else {
        task.status = "unknown";
        task.error = "订单待核对。尚未收到供应商回执，拾光不会自动重买。";
      }
    }).catch(() => console.warn("[book-image] task state persistence unavailable"));
    if (acceptedId && scope.provider === "midjourney") {
      const at = Date.now();
      followAcceptedBookImage(scope, scope.requestId, at, followDeadline(acceptedId,at));
    }
    // No lease expiry or browser retry is allowed to turn it into another POST.
    return { status: "error" as const, error: error instanceof Error ? error.message : "任务状态保存失败",
      ...(acceptedId ? { providerTaskId: acceptedId } : {}), submissionUncertain: !acceptedId };
  } finally {
    returned = true;
  }
}

async function readExistingResult(scope: Scope, task: BookModuleImageTask, receipt: string) {
  // Never compile a new prompt, submit a new task, or change the saved provider.
  const result = isLegnextReceipt(receipt)
    ? await resumeLegnextImage(receipt, "book-diffusion")
    : task.provider === "midjourney"
    ? await resume302MidjourneyTask(receipt, bookMjReceiptLookup)
    : await resume302GptImageTask(receipt, { gptImageModel: "gpt-image-2", gptTimeoutMs: 8_000, gptPollIntervalMs: 1_000 });
  if (result.status === "ok") {
    const stored = await finish(scope, task.id, result.candidates ?? (result.imageUrl ? [{ imageUrl: result.imageUrl, imageKey: result.imageKey }] : []));
    await clearBookDelivery(receipt);
    if (task.provider === "midjourney") bookMjLatency.observed(receipt, result);
    if (task.billingOperationId) await finishPublishingCoverBilling(task.billingOperationId, "succeeded");
    return response({ ...task, status: "succeeded", candidates: stored.map(c => ({ imageId: c.id, imageUrl: c.imageUrl })) });
  }
  // Transient fetch errors must never clear the previously accepted receipt.
  if (result.partialCandidates?.length) await finish(scope, task.id, result.partialCandidates, undefined, true);
  if (result.providerConfirmedFailure) {
    const changed = await mutateModuleImageTasks(scope, tasks => {
      const current = tasks.find(t => t.id === task.id && matches(t, scope));
      if (current?.status !== "accepted" || current.providerTaskId !== receipt) return false;
      current.status = "failed";
      current.error = result.message || "图片服务确认生成失败。";
      return true;
    });
    if (changed) {
      if (task.provider === "midjourney") bookMjLatency.observed(receipt, result);
      await recordGenerationResolved(scope.userId, "image", task.id, "failed");
    }
    const saved = await getStoryById(scope.storyId, scope.userId);
    const exact = moduleImageTasks(saved?.body).find(t => t.id === task.id && matches(t, scope));
    if (task.billingOperationId && exact?.status === "failed") await finishPublishingCoverBilling(task.billingOperationId, "definite_failure");
    return response(exact ?? task);
  }
  const notice = isImageReceiptRecoveryNotice(result.message) ? result.message : undefined;
  if (notice !== task.error && (notice || isImageReceiptRecoveryNotice(task.error))) {
    await mutateModuleImageTasks(scope, tasks => {
      const current = tasks.find(t => t.id === task.id && matches(t, scope));
      if (current?.status === "accepted" && current.providerTaskId === receipt) current.error = notice;
    });
  }
  return { status: "error" as const, pending: true, error: result.message ?? "暂时无法查询原任务，请稍后恢复", providerTaskId: receipt };
}

const activeReads = new Map<string, ReturnType<typeof readExistingResult>>();
async function recoverSaved(scope: Scope, task: BookModuleImageTask) {
  if (task.status === "failed" && task.providerTaskId && isLegnextReceipt(task.providerTaskId) &&
      task.error === "供应商确认本次图片生成失败（500），请联系支持核对费用。") {
    const detail = await resumeLegnextImage(task.providerTaskId);
    if (detail.providerConfirmedFailure && detail.errorCode === "upstream_timeout" && detail.message) {
      const message = detail.message;
      await mutateModuleImageTasks(scope, tasks=>{
        const saved = tasks.find(t=>matches(t,scope) && t.id === task.id && t.status === "failed" && t.providerTaskId === task.providerTaskId);
        if (saved) saved.error = message;
      });
      task = {...task,error:message};
    }
  }
  if (task.status !== "accepted" || !task.providerTaskId) {
    if (task.billingOperationId && (task.status === "succeeded" || task.status === "failed"))
      await finishPublishingCoverBilling(task.billingOperationId, task.status === "succeeded" ? "succeeded" : "definite_failure");
    return response(task);
  }
  const key = JSON.stringify([scope.userId, scope.storyId, scope.chapterId, scope.moduleId, task.id]);
  const existing = activeReads.get(key);
  if (existing) return existing;
  const read = readExistingResult(scope, task, task.providerTaskId).finally(() => activeReads.delete(key));
  activeReads.set(key, read);
  return read;
}

// The legacy store has no task worker. Follow fast MJ receipts while this
// process is running, including when the browser dialog has been closed.
function followAcceptedBookImage(scope: Scope, requestId: string, acceptedAt: number, followUntil: number) {
  async function poll() {
    try {
      const task = await readModuleImageTask(scope, {requestId});
      if (!task) return;
      if (task.status !== "accepted") {
        if (task.providerTaskId) bookMjLatency.dropFollow(task.providerTaskId);
        if (task.billingOperationId) await recoverSaved(scope, task);
        return;
      }
      const result = imageTaskAsyncSubmitEnabled()
        ? await recoverModuleImageTaskAsync(scope, requestId)
        : await recoverSaved(scope, task);
      if (result.status === "ok") {
        if (task.providerTaskId) bookMjLatency.dropFollow(task.providerTaskId);
        return;
      }
      if (result.error === IMAGE_RECEIPT_NOT_FOUND && Date.now() - acceptedAt >= fastFollowMs) {
        if (task.providerTaskId) bookMjLatency.dropFollow(task.providerTaskId);
        return;
      }
    } catch { /* The persisted receipt can be checked on the next tick or on reopen. */ }
    const now = Date.now();
    if (now < followUntil) setTimeout(poll, now - acceptedAt < fastFollowMs ? 10_000 : 2 * 60_000).unref();
  }
  setTimeout(poll, 6_000).unref();
}

/** Resume query-only follow for receipts that survived a process restart. Never POSTs a new order. */
export async function resumePersistedBookImageFollows() {
  const seen = new Set<string>();
  for (const follow of bookMjLatency.activeFollows()) {
    const key = `${follow.userId}:${follow.storyId}:${follow.chapterId}:${follow.moduleId}:${follow.requestId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    followAcceptedBookImage(follow, follow.requestId, follow.acceptedAt, Math.max(follow.followUntil,followDeadline(follow.receipt,follow.acceptedAt)));
  }
  try {
    const { ensureMemoryLoaded, memoryState } = await import("../repositories/runtime");
    if (imageTaskAsyncSubmitEnabled()) return;
    await ensureMemoryLoaded();
    for (const story of memoryState.stories) {
      for (const task of moduleImageTasks(story.body)) {
        if (task.provider !== "midjourney" || task.status !== "accepted" || !task.providerTaskId) continue;
        const key = `${story.userId}:${story.id}:${task.chapterId}:${task.moduleId}:${task.requestId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const acceptedAt = task.acceptedAt ?? task.createdAt;
        if (!acceptedAt) continue;
        const until = followDeadline(task.providerTaskId,acceptedAt);
        // Even after a long shutdown, check a saved Legnext receipt once for recoverable pixels.
        if (until <= Date.now()) {
          if (isLegnextReceipt(task.providerTaskId)) followAcceptedBookImage({userId:story.userId,storyId:story.id,chapterId:task.chapterId,moduleId:task.moduleId},task.requestId,acceptedAt,until);
          continue;
        }
        bookMjLatency.rememberFollow({
          userId: story.userId, storyId: story.id, chapterId: task.chapterId, moduleId: task.moduleId,
          requestId: task.requestId, receipt: task.providerTaskId, acceptedAt,
          followUntil: until,
        });
        const existing = bookMjLatency.activeFollows().find(f => f.receipt === task.providerTaskId);
        if (!existing) continue;
        followAcceptedBookImage(
          { userId: story.userId, storyId: story.id, chapterId: task.chapterId, moduleId: task.moduleId },
          task.requestId, acceptedAt, existing.followUntil,
        );
      }
    }
  } catch (error) {
    console.warn("[book-image] resume follow skipped", error instanceof Error ? error.message : error);
  }
}


export async function recoverModuleImageTask(scope: Scope) {
  if (imageTaskAsyncSubmitEnabled()) return recoverModuleImageTaskAsync(scope);
  const task = await readModuleImageTask(scope);
  if (!task) throw new Error("没有可恢复的模块图片任务");
  const second = task.secondOrder && await readModuleImageTask(scope, {requestId:secondMjRequestId(task.id)});
  const [result] = await Promise.all([recoverSaved(scope, task), second && recoverSaved(scope, second)]);
  return result;
}

// ---------------------------------------------------------------------------
// Table mode (IMAGE_TASK_ASYNC_SUBMIT=1 && IMAGE_TASK_WORKER_ENABLED=1).
// Tasks live in image_generation_tasks; stories.body is never written. Legacy body
// records are read as a fallback and copied into the table (the body copy stays).
// ---------------------------------------------------------------------------
type PromptBillingEntry = { operationId: string; chargeMinor: number };
const STILL_RUNNING = "图片仍在生成中，后台会自动取回并保存到仓库，请稍后查看，不会重复购买。";

export function rowToModuleTask(row: ImageGenerationTaskRow): BookModuleImageTask {
  const status: BookModuleImageTask["status"] = row.status === "submitting" ? "preparing"
    : row.status === "submission_unknown" || (row.status === "failed" && row.provider === "midjourney" && !row.providerTaskId && row.error === STALE_UNKNOWN_RELEASE) ? "unknown"
    : row.status === "accepted" ? "accepted" : row.status === "succeeded" ? "succeeded" : "failed";
  return {
    id: row.id, requestId: row.requestId, chapterId: row.chapterId ?? 0, moduleId: row.moduleId ?? "",
    shotModuleId: row.targetRef ?? undefined,
    createdAt: +row.createdAt, acceptedAt: row.submittedAt ? +row.submittedAt : undefined,
    mjRecipe: row.resultPayload?.mjRecipe as BookMjRecipe | undefined,
    creation: row.resultPayload?.creation as BookModuleImageTask["creation"],
    sourceHash: row.sourceHash ?? "", provider: row.provider === "gpt-image" ? "gpt-image" : "midjourney", status,
    ...(row.providerTaskId ? { providerTaskId: row.providerTaskId } : {}),
    ...(row.error ? { error: row.error } : row.status === "accepted" ? { error: STILL_RUNNING } : {}),
    candidates: Array.isArray(row.candidates) ? row.candidates : [],
  };
}

/** History is read-only, including when the active submission store has changed. */
export async function shotPictureHistory(scope: Scope) {
  const [story, chapter] = await Promise.all([getStoryById(scope.storyId, scope.userId), getChapter(scope.chapterId, scope.userId)]);
  if (!story || !chapter || chapter.storyId !== scope.storyId) throw Error("无法读取本镜。");
  const shot = readBookShotChapter(chapter).shots.find(s => s.moduleId === scope.moduleId);
  if (!shot) throw Error("无法读取本镜。");
  const rows = await (await getImageTaskStore()).listBookChapter(scope.userId, scope.storyId, scope.chapterId);
  const ids = new Set(shot.sourceModuleIds);
  const tasks = [...moduleImageTasks(story.body), ...rows.map(rowToModuleTask)].filter(t => !t.composition && t.chapterId === scope.chapterId &&
    (t.shotModuleId ? t.shotModuleId === shot.moduleId : ids.has(scope.chapterId + ":" + t.moduleId)));
  const rounds = [...new Map(tasks.map(t => [t.requestId, t])).values()].sort((a,b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const roundNumbers = new Map(rounds.map((t,i)=>[t.id,i+1]));
  const needsStoredPrompt = rounds.some(t=>!t.creation?.description && !t.mjRecipe?.prompt && t.candidates.length);
  const storedPrompts = new Map((needsStoredPrompt ? await getStoryGeneratedImages(scope.storyId,scope.userId) : []).map(i=>[i.id,i.prompt]));
  const publicText = (s?:string | null) => s?.replace(/https?:\/\/[^\s<>）)]+/giu,"[参考链接]").trim();
  return rounds.map((t,i)=>({ id:t.id, moduleId:t.moduleId, round:i+1, date:t.createdAt, provider:t.provider, status:t.status,
    failureReason:t.status === "failed" ? imageFailureDescription(t.error, { referenceImageIds: bookImageReferenceIds(t) }) : undefined,
    description:publicText(t.creation?.description || t.mjRecipe?.prompt || t.candidates.map(c=>storedPrompts.get(c.imageId)).find(Boolean)),
    adjustment:publicText(t.creation?.adjustment ?? t.mjRecipe?.adjustment),
    previous:roundNumbers.get(t.creation?.previousTaskId ?? (isSecondMjOrder(t) ? t.requestId.slice("book-mj-second:".length) : "")),
    references:bookImageReferenceIds(t),
    candidates:t.candidates.map(c=>c.imageId) }));
}

async function readTableModuleTasks(scope: Scope, body: unknown) {
  const store = await getImageTaskStore();
  let rows = await store.listForModule(scope.userId, scope.storyId, scope.chapterId, scope.moduleId);
  const legacy = moduleImageTasks(body).filter(t => matches(t, scope));
  if (!rows.length) {
    const primary = legacy.filter(t => !isSecondMjOrder(t)).at(-1);
    if (!primary) return [];
    await importLegacyModuleTask(store, scope.userId, scope.storyId, primary);
    const second = legacy.find(t => t.requestId === secondMjRequestId(primary.id));
    if (second) await importLegacyModuleTask(store, scope.userId, scope.storyId, second);
    rows = await store.listForModule(scope.userId, scope.storyId, scope.chapterId, scope.moduleId);
  }
  const ids = new Set(rows.map(row => row.requestId));
  return [...legacy.filter(t => !ids.has(t.requestId)), ...rows.map(rowToModuleTask)];
}

export async function runModuleImageTaskAsync<T extends { status: string; error?: string; providerTaskId?: string; submissionUncertain?: boolean }>(
  scope: RunScope,
  generate: (hooks: ModuleImageHooks) => Promise<T>,
): Promise<T | ReturnType<typeof response>> {
  const source = await resolveBookModuleSource(scope);
  if (source.image || source.source !== scope.expectedText) throw new Error("原文字模块已变化，请重新打开生成窗口");
  const previous = await readModuleImageTask(scope);
  if (scope.previousTaskId && previous?.id !== scope.previousTaskId && previous?.requestId !== scope.requestId)
    throw new Error("候选图片已更新，请重新打开窗口");
  if (scope.secondOf) {
    throw new Error("原单已有回执，请恢复原单。");
  } else if (previous && previous.requestId !== scope.requestId && ((previous.secondOrder && !["failed","succeeded"].includes(previous.secondOrder.status)) || previous.status !== "failed" && !(previous.status === "succeeded" && (previous.inserted || scope.previousTaskId === previous.id)))) {
    return response(previous);
  }
  const deps = await defaultImageTaskDeps();
  const { row: claimed, replayed } = await registerImageTask(deps.store, {
    userId: scope.userId, requestId: scope.requestId, scope: "book_module", provider: scope.provider,
    storyId: scope.storyId, chapterId: scope.chapterId, moduleId: scope.moduleId, sourceHash: source.fingerprint,
    targetRef: source.shotModuleId, resultPayload: scope.creation ? {creation:scope.creation} : undefined,
    billingOperationId: scope.billingOperationId,
  });
  if (replayed) return response(rowToModuleTask(claimed));
  const id = claimed.id;
  let acceptedId: string | undefined, requestSent = false, definite = false, completing = false;
  const onAccepted = async (taskId: string, recipe?: BookMjRecipe) => {
    acceptedId = taskId;
    await markAccepted(deps.store, id, taskId, new Date(), recipe ? {mjRecipe: recipe} : undefined);
    bookMjLatency.rememberFollow({ storyId: scope.storyId, userId: scope.userId, chapterId: scope.chapterId, moduleId: scope.moduleId, requestId: scope.requestId, receipt: taskId, acceptedAt: Date.now() });
  };
  try {
    const result = await generate({
      asyncSubmit: true,
      onPrepared: async meta => {
        await markRequestSent(deps.store, id, new Date(), { prompt: meta.prompt, promptCompilationId: meta.promptCompilationId ?? null, promptBillings: meta.promptBillings,
          ...(meta.rendering && scope.creation && {resultPayload:{creation:{...scope.creation,rendering:meta.rendering}}}) });
        requestSent = true;
      },
      onDefiniteFailure: () => { definite = true; },
      onMidjourneyTaskAccepted: onAccepted, onBookMjAccepted: onAccepted, onProviderTaskAccepted: onAccepted,
      storeCandidates: async candidates => {
        completing = true;
        const done = await completeTask(deps, id, candidates);
        const row = done ?? await deps.store.get(id);
        if (!row || row.status !== "succeeded") throw new Error("任务状态已变化，图片未重复入库");
        return row.candidates.map(c => ({ id: c.imageId, imageUrl: c.imageUrl }));
      },
    });
    if (result.status === "ok") return result;
    const receipt = result.providerTaskId || acceptedId;
    // Backward-compatible shape: existing clients already treat error+providerTaskId as an
    // accepted task (never retry). `pending`/`imageTaskId` let new clients poll instead.
    if (receipt) return { ...result, status: "error", error: STILL_RUNNING, providerTaskId: receipt, pending: true, imageTaskId: id, submissionUncertain: false } as T;
    if (completing) return result; // images may be stored; never mark failed here
    if (!result.submissionUncertain && (!requestSent || definite)) await markRejected(deps, id, result.error ?? "图片生成失败");
    else await markSubmissionUnknown(deps, id, result.error ?? "图片提交结果未知，不会重新提交。");
    return result;
  } catch (error) {
    if (requestSent && !acceptedId && !completing) await markSubmissionUnknown(deps, id, IMAGE_ORDER_RECEIPT_MISSING);
    return { status: "error" as const, error: error instanceof Error ? error.message : "任务状态保存失败",
      ...(acceptedId ? { providerTaskId: acceptedId } : {}), submissionUncertain: !acceptedId } as unknown as T;
  }
}

export async function recoverModuleImageTaskAsync(scope: Scope, requestId?: string) {
  const attempt = requestId ? { requestId } : undefined;
  const view = await readModuleImageTask(scope, attempt);
  if (!view) throw new Error("没有可恢复的模块图片任务");
  const pending = [view, requestId ? undefined : view.secondOrder].filter(t => t?.status === "accepted");
  if (!pending.length) return response(view);
  const deps = await defaultImageTaskDeps();
  const owner = `user-${randomUUID().slice(0, 8)}`;
  const now = new Date();
  await Promise.all(pending.map(async task => {
    if (!task || !await deps.store.claim(task.id, owner, now, new Date(now.getTime() + 60_000))) return;
    try {
      const row = await deps.store.get(task.id);
      if (row?.status === "accepted") await pollImageTask(deps, row); // query only, never a new POST
    } finally { await deps.store.releaseLease(task.id, owner); }
  }));
  return response((await readModuleImageTask(scope, attempt))!);
}
