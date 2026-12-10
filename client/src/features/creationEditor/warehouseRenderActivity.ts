import type { Mutation, QueryClient } from "@tanstack/react-query";
import { archivedReceiptAction, compositionReceiptAction, type ImageReceiptAction } from "@shared/imageReceiptAction";
import type { ImageRetryOffer, warehouseImageAttempts } from "../../../../server/services/reviewedImageRetry";

export type WarehouseRenderJob = {
  id: string;
  storyId: number;
  shotId?: string;
  kind: "image" | "audio" | "video";
  state: "rendering" | "unknown" | "failed" | "ready";
  startedAt: number;
  requestId?: string;
  bookChatEdit?: boolean;
  bookPicture?: { chapterId: number; moduleId: string; previousTaskId?: string; receiptHeading?: string };
  imageTaskId?: string;
  compositionId?: string;
  compositionVersion?: number;
  mediaTaskId?: string;
  takeId?: number;
  videoRetry?: boolean;
  sequence?: boolean;
  assetId?: number;
  url?: string;
  retry?: ImageRetryOffer;
  previewRetry?: Awaited<ReturnType<typeof warehouseImageAttempts>>[number]["previewRetry"];
  archivedPreviewRetry?: Awaited<ReturnType<typeof warehouseImageAttempts>>[number]["archivedPreviewRetry"];
  archivedPreviewReceipt?: boolean;
  archivedSource?: {rootId:string;version:number;shotNo:number};
  receiptAction?: ImageReceiptAction;
  failureCount?: number;
  error?: string;
};

// Older browser receipts predate server-projected actions. Interpret only their recorded origin.
export function warehouseReceiptAction(job: WarehouseRenderJob): ImageReceiptAction | undefined {
  if (job.kind !== "image" || job.state === "ready") return;
  if (job.receiptAction && (job.state === "failed" || job.receiptAction.kind.startsWith("check-"))) return job.receiptAction;
  const status = job.state === "rendering" ? "accepted" : job.state;
  if (job.archivedPreviewRetry || job.archivedPreviewReceipt) {
    const id = job.requestId ?? job.archivedPreviewRetry?.failedId;
    if (id) return archivedReceiptAction(status,id,job.archivedPreviewRetry);
  }
  if (job.compositionId) return compositionReceiptAction({id:job.compositionId,status});
}

/** Replace the entire local attempt chain with its latest persisted receipt. */
export function mergeImageAttempts(jobs: readonly WarehouseRenderJob[], attempts: Awaited<ReturnType<typeof warehouseImageAttempts>>) {
  // Pending or rejected client submissions have no authoritative child receipt yet.
  // Keep the same failure card mounted so it can report submission progress or errors.
  const replaced = new Set(attempts.flatMap(attempt =>
    (attempt.offer ? [...attempt.requestIds, attempt.offer.nextId] : attempt.requestIds).map(id => attempt.storyId + ":" + id)));
  const merged = jobs.filter(job => !(job.kind === "image" && job.requestId && replaced.has(job.storyId + ":" + job.requestId)));
  for (const attempt of attempts) {
    if (attempt.status === "succeeded") continue;
    const state = attempt.status === "failed" ? "failed" : attempt.status === "unknown" ? "unknown" : "rendering";
    merged.push({ id: attempt.requestId, requestId: attempt.requestId, startedAt: attempt.startedAt, storyId: attempt.storyId,
      shotId: attempt.shotId, kind: "image", state, error: attempt.error, retry: attempt.offer,
      previewRetry: attempt.previewRetry, archivedPreviewRetry:attempt.archivedPreviewRetry, archivedPreviewReceipt:attempt.archivedPreviewReceipt,
      archivedSource:attempt.archivedSource, receiptAction:attempt.receiptAction, failureCount: attempt.failureCount });
  }
  return merged.sort((a, b) => b.startedAt - a.startedAt);
}

// Only production mutations. Quotes, chat, imports, adoption and polling are not renders.
const producers: Record<string, WarehouseRenderJob["kind"]> = {
  "artSystems.retryArchivedPreview": "image",
  "storyAgent.generateForMobile": "image",
  "storyAgent.gradeVideoLuminance": "video",
  "storyAgent.gradeVideoRegion": "video",
  "creationAgent.inpaint": "image",
  "creationAgent.frameReview.generateCloud": "image",
  "bookMedia.generateComposition": "image",
  "creationAgent.generateShotVideo": "video",
  "creationAgent.submitStartEndShotVideo": "video",
  "bookMedia.video": "video",
  "bookMedia.submitVideoRetry": "video",
  "warehouseVideoSequence.submit": "video",
  "timelineMedia.generateSceneAudio": "audio",
  "timelineMedia.generateNarrationCandidate": "audio",
  "storyAgent.generateStoryShotVoice": "audio",
};
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? v as Record<string, unknown> : {};
const positive = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : undefined;
const string = (v: unknown) => typeof v === "string" && v.length > 0 ? v : undefined;

export function renderJobFromMutation(mutation: Pick<Mutation, "mutationId" | "options" | "state">): WarehouseRenderJob | null {
  const path = mutation.options.mutationKey?.[0];
  const kind = producers[Array.isArray(path) ? path.join(".") : String(path)];
  const input = record(mutation.state.variables);
  if (input.recoverOnly === true) return null;
  const storyId = positive(input.storyId);
  if (!kind || !storyId || mutation.state.status === "idle") return null;
  const chatPicture = record(input.bookChatPicture);
  const target = input.bookChatPicture ? chatPicture : record(input.moduleTarget);
  const chapterId = positive(target.chapterId), moduleId = string(target.moduleId);
  const job: WarehouseRenderJob = {
    id: `render:${mutation.state.submittedAt}:${mutation.mutationId}`,
    sequence: Array.isArray(path) && path.join(".") === "warehouseVideoSequence.submit" ? true : undefined,
    ...(Array.isArray(path) && path.join(".") === "bookMedia.submitVideoRetry" ? { videoRetry: true } : {}),
    storyId, kind, state: "rendering", startedAt: mutation.state.submittedAt,
    archivedPreviewReceipt: Array.isArray(path) && path.join(".") === "artSystems.retryArchivedPreview" || undefined,
    ...(kind === "image" && (target.naturalFrame === true || input.bookChatPicture) && chapterId && moduleId
      ? {bookPicture:{chapterId, moduleId, previousTaskId:string(target.previousTaskId)},
        ...(input.bookChatPicture ? {bookChatEdit:true} : {})} : {}),
    shotId: string(input.conversationShotId) ?? string(input.stableShotId) ?? string(input.shotIdentity),
    requestId: string(input.shotImageRequestId) ?? string(input.requestId) ?? string(record(input.moduleTarget).requestId),
  };
  // A network failure does not prove the provider stopped. Never offer an automatic retry.
  if (mutation.state.status === "error") return { ...job, state: "unknown" };
  return mutation.state.status === "success" ? renderJobResult(job, mutation.state.data) : job;
}

export function renderJobResult(job: WarehouseRenderJob, value: unknown): WarehouseRenderJob {
  const result = record(value);
  const take = record(result.take);
  const candidate = record(result.candidate);
  const asset = record(result.asset);
  const first = record(Array.isArray(result.candidates) ? result.candidates[0] : undefined);
  const state = take.status ?? result.status;
  const next = {
    ...job,
    requestId: job.requestId ?? (job.archivedPreviewReceipt ? string(result.requestId) : undefined),
    mediaTaskId: string(result.mediaTaskId) ?? job.mediaTaskId,
    imageTaskId: string(result.imageTaskId) ?? job.imageTaskId,
    compositionId: result.composition ? string(result.id) : job.compositionId,
    takeId: positive(take.id) ?? positive(result.takeId) ?? job.takeId,
    assetId: positive(result.imageId) ?? positive(result.assetId) ?? positive(candidate.assetId) ?? positive(asset.id) ?? positive(first.imageId) ?? job.assetId,
    url: string(take.videoUrl) ?? string(result.videoUrl) ?? string(result.imageUrl) ?? string(result.audioUrl) ?? string(candidate.audioUrl) ?? string(asset.audioUrl) ?? string(first.imageUrl) ?? job.url,
  };
  // Some legacy image APIs return HTTP success + status:error for accepted work.
  if (result.pending === true || result.recoveryPending === true || (result.providerTaskId && ["error", "accepted"].includes(String(state)))) {
    return { ...next, state: next.imageTaskId || next.requestId || next.compositionId ? "rendering" : "unknown" };
  }
  if (result.submissionUncertain === true || (typeof result.error === "string" && result.error.startsWith("配音结果待确认"))) return { ...next, state: "unknown" };
  if (["error", "failed", "timeout"].includes(String(state))) return { ...next, state: "failed", error: string(take.errorMessage) ?? string(take.error) ?? string(result.error) ?? job.error };
  if (["submission-unknown", "submission_unknown", "unknown", "missing", "unfollowable"].includes(String(state))) return { ...next, state: "unknown" };
  if (["submitted", "submitting", "processing", "pending", "accepted", "preparing"].includes(String(state))) return { ...next, state: "rendering" };
  if (next.takeId && result.videoUrl) return { ...next, state: "ready" };
  if (["ok", "ready", "candidate-ready", "succeeded", "available", "recovered"].includes(String(state))) return { ...next, state: "ready" };
  return { ...next, state: "unknown" };
}

export function restoreRenderJobs(raw: string | null, now = Date.now()): WarehouseRenderJob[] {
  try {
    const values: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(values)) return [];
    return values.filter((j): j is WarehouseRenderJob => {
      const r = record(j);
      return typeof r.id === "string" && Boolean(positive(r.storyId)) &&
        ["image", "audio", "video"].includes(String(r.kind)) &&
        ["rendering", "unknown", "failed", "ready"].includes(String(r.state)) &&
        typeof r.startedAt === "number" && now - r.startedAt < 24 * 60 * 60_000;
    }).slice(-50).map(j => ({ ...j, state: j.state === "rendering" ? "unknown" : j.state }));
  } catch { return []; }
}

/** Observe existing requests; this never submits, retries, adopts, or changes a timeline. */
export function watchWarehouseRenders(
  client: QueryClient,
  onJob: (job: WarehouseRenderJob, started: boolean) => void,
) {
  const observed = new Set<number>();
  return client.getMutationCache().subscribe(event => {
    if (event.type !== "updated" || !["pending", "success", "error"].includes(event.action.type)) return;
    if (event.action.type === "pending") observed.add(event.mutation.mutationId);
    // A previous account's late response must not enter a newly subscribed account.
    if (!observed.has(event.mutation.mutationId)) return;
    const job = renderJobFromMutation(event.mutation);
    if (job) onJob(job, event.action.type === "pending");
    if (event.action.type !== "pending") observed.delete(event.mutation.mutationId);
  });
}
