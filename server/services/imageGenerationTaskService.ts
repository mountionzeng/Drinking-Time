import { recordGenerationResolved, recordGenerationSubmitted } from "../repositories/activityJourney";
import { MEDIA_STALE_MS } from "../../shared/computeStaleRelease";
import { randomUUID } from "node:crypto";
import type { ImageGenerationTaskRow } from "../../drizzle/schema";
import {
  canTransition, decideExpiry, decidePoll, dedupeAcceptedPrefix, legacyBookModuleTaskToRow,
  SUBMITTING_STALE_MS, type ImageTaskScope, type ImageTaskStatus, type UpstreamPollResult,
} from "../../shared/imageGenerationTask";
import type { BookModuleImageTask } from "../../shared/bookModuleImageTask";
import { clearBookDelivery } from "./legnextBookDelivery";
import { isImageReceiptRecoveryNotice } from "../../shared/imageOrderAdmission";
import type { ImageTaskPatch, ImageTaskStore } from "../repositories/imageGenerationTasks";
import type { ImageGenCandidate, ImageGenResult } from "./imageGen";
import type { MediaKind } from "../../shared/mediaTask";

export type SettleOutcome = { kind: "succeeded_at_quote" } | { kind: "not_charged_failure" } | { kind: "submission_unknown" };
export type ImageTaskDeps = {
  store: ImageTaskStore;
  /** Query only. Must never POST a new generation. */
  resume: (task: ImageGenerationTaskRow) => Promise<ImageGenResult>;
  /** Refund prompt-preparation charges once when the provider confirms failure (imagePromptRefund). */
  refundPrompt?: (task: ImageGenerationTaskRow, reason: string) => Promise<void>;
  /** Ledger settlement; idempotent per operationId (terminal statuses are noop). */
  settle: (operationId: string, outcome: SettleOutcome) => Promise<void>;
  /**
   * Non-image kinds (video/music/narration/tts). Each handler owns its own ledger
   * settlement (media rows carry no billingOperationId, so settleTask never double-settles).
   */
  media?: Partial<Record<Exclude<MediaKind, "image">, (row: ImageGenerationTaskRow) => Promise<void>>>;
  now?: () => Date;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
  /** COMPUTE_STALE_RELEASE_ENABLED: release stale no-receipt unknown tasks + refund prompt. */
  staleRelease?: boolean;
};

const nowOf = (deps: Pick<ImageTaskDeps, "now">) => (deps.now ?? (() => new Date()))();

export type RegisterInput = {
  userId: number; requestId: string; scope: ImageTaskScope; provider: string; model?: string | null;
  storyId?: number | null; chapterId?: number | null; moduleId?: string | null; sourceHash?: string | null;
  billingOperationId?: string | null;
  prompt?: string | null; promptCompilationId?: number | null;
  promptBillings?: { operationId: string; chargeMinor: number }[] | null;
  mediaKind?: MediaKind; targetRef?: string | null; resultPayload?: ImageGenerationTaskRow["resultPayload"];
};

/** Durable claim before any provider call. Replays of the same requestId return the existing row. */
export async function registerImageTask(store: ImageTaskStore, input: RegisterInput, now = new Date()) {
  const row: ImageGenerationTaskRow = {
    id: randomUUID(), userId: input.userId, storyId: input.storyId ?? null, chapterId: input.chapterId ?? null,
    moduleId: input.moduleId ?? null, scope: input.scope, mediaKind: input.mediaKind ?? "image",
    targetRef: input.targetRef ?? null, resultPayload: input.resultPayload ?? null, requestId: input.requestId, sourceHash: input.sourceHash ?? null,
    provider: input.provider, model: input.model ?? null, providerTaskId: null, status: "submitting", candidates: [],
    error: null, billingOperationId: input.billingOperationId ?? null, prompt: input.prompt ?? null,
    promptCompilationId: input.promptCompilationId ?? null, promptBillings: input.promptBillings ?? null, settlement: null, version: 0, pollCount: 0,
    nextPollAt: null, leaseOwner: null, leaseUntil: null, requestSentAt: null, submittedAt: null, completedAt: null,
    createdAt: now, updatedAt: now,
  };
  const claim = await store.insert(row);
  if (!claim.replayed && claim.row.mediaKind === "image") {
    await recordGenerationSubmitted(claim.row.userId, "image", claim.row.id);
  }
  return claim;
}

async function transition(store: ImageTaskStore, row: ImageGenerationTaskRow, to: ImageTaskStatus, patch: ImageTaskPatch, now: Date) {
  const from = row.status as ImageTaskStatus;
  if (from !== to && !canTransition(from, to)) throw new Error(`非法的出图任务状态流转 ${from} → ${to}`);
  return store.update(row.id, { version: row.version, status: from }, { ...patch, status: to }, now);
}

/** Call immediately before the provider POST. After this, failure without receipt = submission_unknown. */
export async function markRequestSent(store: ImageTaskStore, id: string, now = new Date(),
  meta: Pick<ImageTaskPatch, "prompt" | "promptCompilationId" | "promptBillings" | "resultPayload"> = {}) {
  const row = await store.get(id);
  if (!row || row.status !== "submitting" || row.requestSentAt) throw new Error("出图任务不可提交（已提交过或状态已变化）");
  const next = await transition(store, row, "submitting", { ...meta,
    ...(meta.resultPayload && {resultPayload:{...row.resultPayload,...meta.resultPayload}}), requestSentAt: now }, now);
  if (!next) throw new Error("出图任务已被其他请求占用");
  return next;
}

export async function markAccepted(store: ImageTaskStore, id: string, providerTaskId: string, now = new Date(), resultPayload?: ImageTaskPatch["resultPayload"]) {
  const row = await store.get(id);
  if (!row) throw new Error("出图任务不存在");
  if (row.providerTaskId) {
    if (row.providerTaskId !== providerTaskId) throw new Error("任务回执不匹配");
    return row;
  }
  return transition(store, row, "accepted", { providerTaskId, submittedAt: now, nextPollAt: now, ...(resultPayload ? {resultPayload: {...row.resultPayload, ...resultPayload}} : {}) }, now);
}

/** Provider answered with a definite rejection and no receipt. */
export async function markRejected(deps: ImageTaskDeps, id: string, message: string, evidence: "failed" | "timeout" = "failed") {
  const now = nowOf(deps);
  const row = await deps.store.get(id);
  if (!row || row.providerTaskId || row.status !== "submitting") return row; // never fail a task that has a receipt
  const next = await transition(deps.store, row, "failed", { error: message, completedAt: now }, now);
  if (next) {
    if (next.mediaKind === "image") await recordGenerationResolved(next.userId, "image", next.id, evidence);
    await settleTask(deps, next);
  }
  return next;
}

/** Request left the process, no receipt came back. Keep the hold; never resubmit. */
export async function markSubmissionUnknown(deps: ImageTaskDeps, id: string, message: string) {
  const now = nowOf(deps);
  const row = await deps.store.get(id);
  if (!row || row.providerTaskId || row.status !== "submitting") return row;
  const next = await transition(deps.store, row, "submission_unknown", { error: message }, now);
  if (next?.mediaKind === "image") await recordGenerationResolved(next.userId, "image", next.id, "unknown");
  if (next?.billingOperationId) await deps.settle(next.billingOperationId, { kind: "submission_unknown" });
  return next;
}

/**
 * Stale-release fallback (deps.staleRelease): an unknown submission with no receipt past
 * 30 min has no output we could ever fetch. Fail it, refund the prompt fee once, release.
 */
export const STALE_UNKNOWN_RELEASE = "提交结果未知超过 30 分钟且无任务号，已退回预占和提示词费用。";

export async function releaseStaleUnknownTask(deps: ImageTaskDeps, row: ImageGenerationTaskRow) {
  if (!deps.staleRelease || row.providerTaskId || row.status !== "submission_unknown") return row;
  const now = nowOf(deps);
  if (now.getTime() - new Date(row.updatedAt).getTime() < MEDIA_STALE_MS) return row;
  const message = STALE_UNKNOWN_RELEASE;
  const next = await transition(deps.store, row, "failed", { error: message, completedAt: now }, now);
  if (!next) return row;
  await refundPromptOnce(deps, next, message);
  deps.log?.("[stale-release] image unknown released", { id: row.id, billingOperationId: row.billingOperationId });
  return settleTask(deps, next);
}

/** Final ledger step, once per task: `settlement` CAS + ledger terminal-status idempotency. */
export async function settleTask(deps: ImageTaskDeps, row: ImageGenerationTaskRow) {
  if (!row.billingOperationId || row.settlement) return row;
  const status = row.status as ImageTaskStatus;
  if (status !== "succeeded" && status !== "failed") return row;
  const settlement = status === "succeeded" ? "charged" : "released";
  await deps.settle(row.billingOperationId, status === "succeeded" ? { kind: "succeeded_at_quote" } : { kind: "not_charged_failure" });
  return (await deps.store.update(row.id, { version: row.version, status }, { settlement }, nowOf(deps))) ?? row;
}

function toPollResult(result: ImageGenResult): UpstreamPollResult {
  if (result.status === "ok") {
    const n = result.candidates?.length ?? (result.imageUrl ? 1 : 0);
    return { kind: "completed", candidateCount: n };
  }
  if (result.providerConfirmedFailure || result.message?.includes("供应商确认")) return { kind: "failed" };
  return { kind: "pending" };
}

/** Process one accepted task: query provider, store images, settle. Caller holds the lease. */
export async function pollImageTask(deps: ImageTaskDeps, row: ImageGenerationTaskRow) {
  const now = nowOf(deps);
  let result: ImageGenResult;
  try { result = await deps.resume(row); } catch { result = { status: "error", message: "暂时无法查询任务" }; }
  if (row.scope === "book_module" && result.partialCandidates?.length && result.status !== "ok") {
    const saved = await completeTask(deps, row.id, result.partialCandidates, true);
    if (!saved || saved.status !== "accepted") return saved;
    row = saved;
  }
  const decision = decidePoll({ ...row, status: row.status as ImageTaskStatus }, toPollResult(result), now);
  const notice = isImageReceiptRecoveryNotice(result.message) ? result.message! : null;
  const recoveryError = row.scope === "book_module" && (notice || isImageReceiptRecoveryNotice(row.error))
    ? { error: notice } : {};
  if (decision.action === "reschedule") {
    return deps.store.update(row.id, { version: row.version, status: row.status as ImageTaskStatus },
      { ...recoveryError, pollCount: row.pollCount + 1, nextPollAt: new Date(now.getTime() + decision.delayMs) }, now);
  }
  if (decision.action === "manual") {
    deps.log?.("[image-task] accepted task exceeded poll window; kept hold for reconciliation", { id: row.id });
    const next = await deps.store.update(row.id, { version: row.version, status: row.status as ImageTaskStatus },
      { ...recoveryError, pollCount: row.pollCount + 1, nextPollAt: new Date(now.getTime() + 60 * 60_000) }, now);
    if (next?.mediaKind === "image") await recordGenerationResolved(next.userId, "image", next.id, "timeout");
    return next;
  }
  if (decision.action === "fail") {
    const message = dedupeAcceptedPrefix(result.message ?? "供应商确认生成失败");
    const next = await transition(deps.store, row, "failed", { error: message, completedAt: now }, now);
    if (next) {
      if (next.mediaKind === "image") await recordGenerationResolved(next.userId, "image", next.id, "failed");
      await refundPromptOnce(deps, next, message);
    }
    return next ? settleTask(deps, next) : null;
  }
  const raw = result.candidates ?? (result.imageUrl ? [{ imageUrl: result.imageUrl, imageKey: result.imageKey }] : []);
  return completeTask(deps, row.id, raw as ImageGenCandidate[]);
}

/**
 * Store images and mark succeeded in ONE transaction; a second caller (worker, user
 * recovery, or the original request) gets the existing candidates and inserts nothing.
 */
export async function completeTask(deps: ImageTaskDeps, id: string, candidates: ImageGenCandidate[], partial = false) {
  if (!candidates.length || candidates.length > 4) throw new Error("图片候选数量无效");
  const current = await deps.store.get(id);
  candidates = candidates.filter(c => c.candidateIndex === undefined || !current?.candidates.some(saved => saved.candidateIndex === c.candidateIndex));
  if (partial && !candidates.length) return current;
  const grades = current?.scope === "book_module" && ((current.resultPayload?.mjRecipe as BookModuleImageTask["mjRecipe"])?.grades ??
    (current.resultPayload?.creation as BookModuleImageTask["creation"])?.rendering?.grades);
  if (candidates.length && grades && grades.length && current?.storyId && current.status !== "succeeded") {
    const {applyBookGrades} = await import("./bookInheritedGrades");
    candidates = await applyBookGrades({userId:current.userId,storyId:current.storyId},id,grades,candidates);
  }
  const done = await deps.store.succeedWithImages(id, candidates, nowOf(deps), partial);
  if (!done) return null;
  // Only the writer that actually stored the images settles; a duplicate completion is a no-op
  // (a crash in between leaves settlement=null for reconciliation, never a double charge).
  if (!done.inserted || partial) return done.row;
  if (done.row.scope === "book_module") await clearBookDelivery(done.row.providerTaskId);
  if (done.row.mediaKind === "image") {
    const available = done.row.candidates.filter(candidate => candidate.imageId > 0 && candidate.imageUrl.trim());
    await recordGenerationResolved(done.row.userId, "image", done.row.id, "succeeded", available.map(candidate => candidate.imageId));
  }
  return settleTask(deps, done.row);
}

async function refundPromptOnce(deps: ImageTaskDeps, row: ImageGenerationTaskRow, reason: string) {
  if (!row.promptBillings?.length || !deps.refundPrompt) return;
  try { await deps.refundPrompt(row, reason); } // ledger refund itself is idempotent per operationId
  catch (error) { deps.log?.("[image-task] prompt refund failed", { id: row.id, error: error instanceof Error ? error.message : "unknown" }); }
}

/** Handle a stale `submitting` row by the expiry rule. Never resubmits. */
export async function expireSubmittingTask(deps: ImageTaskDeps, row: ImageGenerationTaskRow) {
  const decision = decideExpiry({ status: row.status as ImageTaskStatus, providerTaskId: row.providerTaskId, updatedAt: row.updatedAt, requestSent: !!row.requestSentAt }, nowOf(deps));
  if (decision.action === "release") return markRejected(deps, row.id, "任务未提交到供应商即中断，已退回预占。", "timeout");
  if (decision.action === "mark_unknown") return markSubmissionUnknown(deps, row.id, "提交结果未知，已保留预占待对账，不会重新提交。");
  return row;
}

/** One sweep. Each row is leased first so concurrent workers/instances process it once. */
export async function sweepImageTasks(deps: ImageTaskDeps, owner: string, limit = 20) {
  const now = nowOf(deps);
  const due = await deps.store.listDue(now, new Date(now.getTime() - SUBMITTING_STALE_MS), limit,
    deps.staleRelease ? new Date(now.getTime() - MEDIA_STALE_MS) : undefined);
  let processed = 0;
  for (const candidate of due) {
    if (!await deps.store.claim(candidate.id, owner, now, new Date(now.getTime() + 120_000))) continue;
    try {
      const row = await deps.store.get(candidate.id);
      if (!row) continue;
      const kind = (row.mediaKind ?? "image") as MediaKind;
      if (kind !== "image") {
        const handler = deps.media?.[kind];
        if (handler) { await handler(row); processed++; }
        continue;
      }
      if (row.status === "accepted") await pollImageTask(deps, row);
      else if (row.status === "submitting") await expireSubmittingTask(deps, row);
      else if (row.status === "submission_unknown") await releaseStaleUnknownTask(deps, row);
      else await settleTask(deps, row);
      processed++;
    } catch (error) {
      deps.log?.("[image-task] sweep item failed", { id: candidate.id, error: error instanceof Error ? error.message : "unknown" });
    } finally {
      await deps.store.releaseLease(candidate.id, owner);
    }
  }
  return processed;
}

/** Read-compat: find a task in the table first, then fall back to the legacy story-body record. */
export function pickTaskForModule(
  tableRows: ImageGenerationTaskRow[], legacy: BookModuleImageTask[], storyId: number,
  target: { chapterId: number; moduleId: string },
) {
  const fromTable = tableRows.filter(r => r.storyId === storyId && r.chapterId === target.chapterId && r.moduleId === target.moduleId)
    .sort((a, b) => +a.createdAt - +b.createdAt).at(-1);
  if (fromTable) return { source: "table" as const, row: fromTable };
  const old = legacy.filter(t => t.chapterId === target.chapterId && t.moduleId === target.moduleId).at(-1);
  return old ? { source: "legacy" as const, row: legacyBookModuleTaskToRow(storyId, old) } : null;
}

/** Copy one legacy story-body record into the table (idempotent by (userId, requestId)). */
export async function importLegacyModuleTask(store: ImageTaskStore, userId: number, storyId: number, legacy: BookModuleImageTask, now = new Date()) {
  const m = legacyBookModuleTaskToRow(storyId, legacy);
  const row: ImageGenerationTaskRow = {
    id: m.id, userId, storyId, chapterId: m.chapterId, moduleId: m.moduleId, scope: m.scope, mediaKind: "image", targetRef: legacy.shotModuleId ?? null,
    resultPayload: legacy.mjRecipe || legacy.creation ? {mjRecipe: legacy.mjRecipe, creation: legacy.creation} : null, requestId: m.requestId,
    sourceHash: m.sourceHash, provider: m.provider, model: null, providerTaskId: m.providerTaskId, status: m.status,
    candidates: m.candidates, error: m.error, billingOperationId: legacy.billingOperationId ?? null, prompt: null, promptCompilationId: null,
    promptBillings: null, settlement: null, version: 0, pollCount: 0, nextPollAt: m.status === "accepted" ? now : null,
    leaseOwner: null, leaseUntil: null,
    // Legacy rows cannot prove "nothing was sent": mark as sent so expiry never releases them.
    requestSentAt: now, submittedAt: m.providerTaskId ? new Date(legacy.acceptedAt ?? now) : null,
    completedAt: m.status === "succeeded" || m.status === "failed" ? now : null, createdAt: new Date(legacy.createdAt ?? now), updatedAt: now,
  };
  return store.insert(row);
}
