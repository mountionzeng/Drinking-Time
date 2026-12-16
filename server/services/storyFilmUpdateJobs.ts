/**
 * Durable receipts for a film update export.
 *
 * A render can outlive the request (and the process). The receipt is written to
 * the same local media volume as the exported files, so a restarted server can
 * tell an interrupted job apart from a fresh one instead of silently losing it.
 * The actual renderer is injected: this module owns identity, de-duplication,
 * stage reporting and restart recovery, not ffmpeg.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FilmEdit, FilmUpdatePlan } from "../../shared/storyFilmUpdate";
import { localVideoDir } from "./videoMedia";

export type StoryFilmUpdateJobStatus =
  | "awaiting_confirmation"
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "interrupted";

export type StoryFilmUpdateStage =
  | "queued"
  | "generating"
  | "preparing"
  | "picture"
  | "media"
  | "file";

export type StoryFilmUpdateQuote = {
  currency: "CNY";
  estimatedCny: number;
  shotIds: string[];
  media: string[];
};

export type StoryFilmUpdateJobRecord = {
  id: string;
  userId: number;
  storyId: number;
  baseFilmCreatedAt: number;
  storyRevision: number;
  fingerprint: string;
  plan: FilmUpdatePlan;
  quote?: StoryFilmUpdateQuote;
  status: StoryFilmUpdateJobStatus;
  stage?: StoryFilmUpdateStage;
  filmCreatedAt?: number;
  error?: string;
  attempt: number;
  createdAt: number;
  updatedAt: number;
};

/** The bridge-facing shape; the owner is implied by the verified request. */
export type StoryFilmUpdateJob = Omit<StoryFilmUpdateJobRecord, "userId">;

export type StoryFilmUpdateExecution =
  | { ok: true; filmCreatedAt: number }
  | { ok: false; error: string };

export type StoryFilmUpdateExecutor = (
  job: StoryFilmUpdateJobRecord,
  onStage: (stage: StoryFilmUpdateStage) => void
) => Promise<StoryFilmUpdateExecution>;

const jobs = new Map<string, StoryFilmUpdateJobRecord>();
const dedup = new Map<string, string>();
const running = new Map<string, Promise<void>>();
let loaded = false;
let loadPromise: Promise<void> | null = null;

export function storyFilmUpdateFingerprint(input: {
  baseFilmCreatedAt: number;
  storyRevision: number;
  edits: readonly FilmEdit[];
}): string {
  const edits = [...input.edits]
    .map(edit => `${edit.shotId}:${edit.field}:${String(edit.value)}`)
    .sort();
  return createHash("sha256")
    .update(JSON.stringify([input.baseFilmCreatedAt, input.storyRevision, edits]))
    .digest("hex");
}

function jobsFile(): string {
  return process.env.STORY_FILM_UPDATE_JOBS_FILE ||
    path.join(localVideoDir(), "film-update-jobs.json");
}

function dedupKey(job: Pick<StoryFilmUpdateJobRecord, "storyId" | "baseFilmCreatedAt" | "fingerprint">) {
  return `${job.storyId}:${job.baseFilmCreatedAt}:${job.fingerprint}`;
}

export function publicStoryFilmUpdateJob(job: StoryFilmUpdateJobRecord): StoryFilmUpdateJob {
  const { userId: _userId, ...rest } = job;
  return rest;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isJob(value: unknown): value is StoryFilmUpdateJobRecord {
  if (!isRecord(value)) return false;
  return typeof value.id === "string" && value.id.length > 0 &&
    Number.isSafeInteger(value.userId) && (value.userId as number) > 0 &&
    Number.isSafeInteger(value.storyId) && (value.storyId as number) > 0 &&
    Number.isSafeInteger(value.baseFilmCreatedAt) && (value.baseFilmCreatedAt as number) >= 0 &&
    Number.isSafeInteger(value.storyRevision) && (value.storyRevision as number) >= 0 &&
    typeof value.fingerprint === "string" && /^[a-f0-9]{64}$/.test(value.fingerprint) &&
    isRecord(value.plan) && typeof value.plan.status === "string" &&
    (value.quote === undefined || (
      isRecord(value.quote) && value.quote.currency === "CNY" &&
      typeof value.quote.estimatedCny === "number" && Number.isFinite(value.quote.estimatedCny) &&
      value.quote.estimatedCny >= 0 &&
      Array.isArray(value.quote.shotIds) && value.quote.shotIds.every(id => typeof id === "string") &&
      Array.isArray(value.quote.media) && value.quote.media.every(media => typeof media === "string")
    )) &&
    typeof value.status === "string" &&
    ["awaiting_confirmation", "queued", "running", "succeeded", "failed", "interrupted"].includes(value.status) &&
    Number.isSafeInteger(value.attempt) && (value.attempt as number) > 0 &&
    Number.isSafeInteger(value.createdAt) && Number.isSafeInteger(value.updatedAt);
}

async function persist() {
  const file = jobsFile();
  try {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify([...jobs.values()]), "utf8");
    await rename(tmp, file);
  } catch {
    // A receipt write failure must not lose an in-flight render. The job stays
    // in memory and the caller still gets its id; restart recovery degrades to
    // "unknown", which is safer than reporting success.
  }
}

async function ensureLoaded(): Promise<void> {
  if (loaded) return;
  if (!loadPromise) {
    loadPromise = (async () => {
      let changed = false;
      try {
        const raw = JSON.parse(await readFile(jobsFile(), "utf8"));
        for (const value of Array.isArray(raw) ? raw : []) {
          if (!isJob(value)) continue;
          if (value.status === "queued" || value.status === "running") {
            // The process that owned this render is gone. Never show it as
            // still running; let the author retry the same plan.
            value.status = "interrupted";
            value.error = "服务重启，任务已中断，可重试。";
            value.updatedAt = Date.now();
            changed = true;
          }
          jobs.set(value.id, value);
          dedup.set(dedupKey(value), value.id);
        }
      } catch {
        // No receipt file yet, or an unreadable one: start clean.
      }
      loaded = true;
      loadPromise = null;
      if (changed) await persist();
    })();
  }
  return loadPromise;
}

function recordStage(job: StoryFilmUpdateJobRecord, stage: StoryFilmUpdateStage) {
  job.status = "running";
  job.stage = stage;
  job.updatedAt = Date.now();
  void persist();
}

async function runJob(job: StoryFilmUpdateJobRecord, executor: StoryFilmUpdateExecutor) {
  job.status = "running";
  job.stage = "preparing";
  job.updatedAt = Date.now();
  await persist();
  try {
    const result = await executor(job, stage => recordStage(job, stage));
    if (result.ok) {
      job.status = "succeeded";
      job.stage = undefined;
      job.filmCreatedAt = result.filmCreatedAt;
      job.error = undefined;
    } else {
      job.status = "failed";
      job.error = result.error;
    }
  } catch (error) {
    job.status = "failed";
    job.error = error instanceof Error ? error.message : "成片更新失败";
  }
  job.updatedAt = Date.now();
  await persist();
}

function launch(job: StoryFilmUpdateJobRecord, executor: StoryFilmUpdateExecutor) {
  if (running.has(job.id)) return;
  const task = Promise.resolve()
    .then(() => runJob(job, executor))
    .finally(() => running.delete(job.id));
  running.set(job.id, task);
}

export async function startStoryFilmUpdateJob(input: {
  userId: number;
  storyId: number;
  baseFilmCreatedAt: number;
  storyRevision: number;
  plan: FilmUpdatePlan;
  quote?: StoryFilmUpdateQuote;
  edits: readonly FilmEdit[];
}, executor: StoryFilmUpdateExecutor): Promise<StoryFilmUpdateJob> {
  await ensureLoaded();
  const fingerprint = storyFilmUpdateFingerprint(input);
  const key = `${input.storyId}:${input.baseFilmCreatedAt}:${fingerprint}`;
  const existingId = dedup.get(key);
  const existing = existingId ? jobs.get(existingId) : undefined;
  if (existing && existing.status !== "failed" && existing.status !== "interrupted") {
    return publicStoryFilmUpdateJob(existing);
  }

  const now = Date.now();
  const job: StoryFilmUpdateJobRecord = {
    id: existing?.id ?? randomUUID(),
    userId: input.userId,
    storyId: input.storyId,
    baseFilmCreatedAt: input.baseFilmCreatedAt,
    storyRevision: input.storyRevision,
    fingerprint,
    plan: input.plan,
    ...(input.quote ? { quote: input.quote } : {}),
    status: input.plan.requiresQuote ? "awaiting_confirmation" : "queued",
    stage: input.plan.requiresQuote ? undefined : "queued",
    attempt: (existing?.attempt ?? 0) + 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  jobs.set(job.id, job);
  dedup.set(key, job.id);
  await persist();
  if (job.status === "queued") launch(job, executor);
  return publicStoryFilmUpdateJob(job);
}

export async function readStoryFilmUpdateJob(input: {
  storyId: number;
  jobId: string;
  userId?: number;
}): Promise<StoryFilmUpdateJob | null> {
  await ensureLoaded();
  const job = jobs.get(input.jobId);
  if (!job || job.storyId !== input.storyId) return null;
  if (input.userId !== undefined && job.userId !== input.userId) return null;
  return publicStoryFilmUpdateJob(job);
}

/**
 * Move an awaiting job into generation after the author explicitly accepted
 * the server-issued quote. A mismatched or missing acceptance never reaches a
 * paid provider.
 */
export async function confirmStoryFilmUpdateJob(input: {
  storyId: number;
  jobId: string;
  userId?: number;
  accepted: true;
  maxCny: number;
}, executor: StoryFilmUpdateExecutor): Promise<StoryFilmUpdateJob | null> {
  await ensureLoaded();
  const job = jobs.get(input.jobId);
  if (!job || job.storyId !== input.storyId) return null;
  if (input.userId !== undefined && job.userId !== input.userId) return null;
  if (job.status !== "awaiting_confirmation") return publicStoryFilmUpdateJob(job);
  if (input.accepted !== true || !job.quote || job.quote.estimatedCny > input.maxCny + 1e-9) return null;
  job.status = "queued";
  job.stage = "queued";
  job.error = undefined;
  job.attempt += 1;
  job.updatedAt = Date.now();
  await persist();
  launch(job, executor);
  return publicStoryFilmUpdateJob(job);
}

export async function retryStoryFilmUpdateJob(input: {
  storyId: number;
  jobId: string;
  userId?: number;
}, executor: StoryFilmUpdateExecutor): Promise<StoryFilmUpdateJob | null> {
  await ensureLoaded();
  const job = jobs.get(input.jobId);
  if (!job || job.storyId !== input.storyId) return null;
  if (input.userId !== undefined && job.userId !== input.userId) return null;
  if (job.status !== "failed" && job.status !== "interrupted") return publicStoryFilmUpdateJob(job);
  job.status = "queued";
  job.stage = "queued";
  job.error = undefined;
  job.attempt += 1;
  job.updatedAt = Date.now();
  await persist();
  launch(job, executor);
  return publicStoryFilmUpdateJob(job);
}

/** Tests and the status endpoint can wait for the injected executor to settle. */
export async function waitForStoryFilmUpdateJob(jobId: string): Promise<void> {
  await running.get(jobId);
}

export function resetStoryFilmUpdateJobsForTesting(): void {
  jobs.clear();
  dedup.clear();
  running.clear();
  loaded = false;
  loadPromise = null;
}

/** Re-read the receipt file as a restarted process would. */
export async function reloadStoryFilmUpdateJobsForTesting(): Promise<void> {
  loaded = false;
  loadPromise = null;
  await ensureLoaded();
}
