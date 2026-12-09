/**
 * Author-side film state and deterministic field updates.
 *
 * The mini-program never writes story storage directly. It sends the frozen
 * film version it was looking at plus the fields the author changed; this
 * service re-reads both the stored shot table and the export receipts, checks
 * revisions, and reuses the one canonical story-shot write path
 * (`applyStoryShotFieldPatch`) so storyboard field versions stay consistent
 * with the web editor.
 */
import { getStoryById } from "../repositories/stories";
import { finishedExports } from "../repositories/storyMailboxBookFilm";
import { shotIdentityFromShot } from "../../shared/shotIdentity";
import type {
  FilmCapabilities,
  StoryFinishedFilm,
} from "../../shared/storyFinishedFilm";
import { filmCapabilities } from "../../shared/storyFinishedFilm";
import {
  isFilmShotStorageField,
  planFilmUpdate,
  type FilmEdit,
  type FilmShotDraft,
  type FilmUpdatePlan,
} from "../../shared/storyFilmUpdate";
import { getStoryTimeline } from "../repositories/timelines";
import { applyStoryShotFieldPatch } from "./storyShotFieldPatch";
import { getStoryRevision } from "./storySync";
import { exportStoryTimeline } from "./videoExport";
import {
  readStoryFilmUpdateJob,
  retryStoryFilmUpdateJob,
  startStoryFilmUpdateJob,
  type StoryFilmUpdateExecutor,
  type StoryFilmUpdateJob,
} from "./storyFilmUpdateJobs";

type Data = Record<string, unknown>;

function record(value: unknown): Data {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Data)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export type StoryFilmVersion = {
  createdAt: number;
  durationSec: number;
  shotCount: number;
  /** The version carries stable shot ids, so it can be targeted by an update. */
  editable: boolean;
};

export type StoryFilmDraft = {
  storyId: number;
  filmCreatedAt: number;
  storyRevision: number;
  shots: FilmShotDraft[];
};

export type StoryFilmState = {
  film: StoryFinishedFilm | null;
  versions: StoryFilmVersion[];
  draft: StoryFilmDraft | null;
  capabilities: FilmCapabilities;
};

function versionOf(film: StoryFinishedFilm): StoryFilmVersion {
  return {
    createdAt: film.createdAt,
    durationSec: film.durationSec,
    shotCount: film.shotRanges?.length ?? 0,
    editable:
      Boolean(film.shotRanges?.length) &&
      film.shotRanges!.every(range => Boolean(range.shotId)),
  };
}

export function readStoryShotDrafts(body: unknown): FilmShotDraft[] {
  const shots = Array.isArray(record(body).shots)
    ? (record(body).shots as unknown[])
    : [];
  const drafts: FilmShotDraft[] = [];
  shots.forEach((raw, index) => {
    const shot = record(raw);
    const shotId = shotIdentityFromShot(shot, index);
    if (!shotId) return;
    const shotNo =
      Number.isSafeInteger(shot.shotNo) && (shot.shotNo as number) > 0
        ? (shot.shotNo as number)
        : index + 1;
    drafts.push({
      shotId,
      shotNo,
      title: text(shot.title),
      scriptText: text(shot.scriptText),
      videoPrompt: text(shot.videoPrompt),
      promptDraft: text(shot.promptDraft),
      dialogue: text(shot.dialogue),
      sound: text(shot.sound),
    });
  });
  return drafts;
}

/** Scope the editable draft to the shots that actually appear in the film. */
export function scopeFilmDraft(
  shots: readonly FilmShotDraft[],
  film: StoryFinishedFilm | null
): FilmShotDraft[] {
  if (!film?.shotRanges?.length) return [...shots];
  const ranges = film.shotRanges.filter(range => range.shotId);
  if (!ranges.length) return [...shots];
  const byId = new Map(shots.map(shot => [shot.shotId, shot]));
  const seen = new Set<string>();
  const scoped: FilmShotDraft[] = [];
  for (const range of ranges) {
    // A shot can own several ranges (gaps, composited frames). The editor still
    // edits one shot once, keyed by the stable id.
    if (!range.shotId || seen.has(range.shotId)) continue;
    const shot = byId.get(range.shotId);
    if (!shot) continue;
    seen.add(range.shotId);
    scoped.push({ ...shot, startMs: range.startMs, endMs: range.endMs });
  }
  return scoped;
}

export async function readStoryFilmState(input: {
  userId: number;
  storyId: number;
  filmCreatedAt?: number;
}): Promise<StoryFilmState | null> {
  const story = await getStoryById(input.storyId, input.userId);
  if (!story) return null;
  const body = record(story.body);
  const films = finishedExports(body, input.storyId)
    .slice()
    .sort((left, right) => right.createdAt - left.createdAt);
  const film =
    input.filmCreatedAt === undefined
      ? (films[0] ?? null)
      : (films.find(candidate => candidate.createdAt === input.filmCreatedAt) ??
        null);
  const versions = films.map(versionOf);
  if (!film) {
    const shots = readStoryShotDrafts(story.body);
    const timeline = await getStoryTimeline(input.storyId, input.userId);
    const hasTimeline = Array.isArray(timeline?.items) && timeline.items.length > 0;
    const canGenerate = shots.length > 0 && hasTimeline;
    return {
      film: null,
      versions,
      draft: shots.length
        ? { storyId: input.storyId, filmCreatedAt: 0, storyRevision: getStoryRevision(story.body), shots }
        : null,
      capabilities: filmCapabilities({ canPlay: false, canEdit: false, canGenerate, canShare: false }),
    };
  }
  const editable = versionOf(film).editable;
  const capabilities = filmCapabilities({
    canPlay: true,
    canEdit: editable,
    canGenerate: editable,
    canShare: true,
  });
  return {
    film,
    versions,
    draft: {
      storyId: input.storyId,
      filmCreatedAt: film.createdAt,
      storyRevision: getStoryRevision(story.body),
      shots: scopeFilmDraft(readStoryShotDrafts(story.body), film),
    },
    capabilities,
  };
}

export type StoryFilmEditResult =
  | { status: "ok"; storyRevision: number; plan: FilmUpdatePlan }
  | { status: "empty"; storyRevision: number; plan: FilmUpdatePlan }
  | { status: "clarify"; storyRevision: number; plan: FilmUpdatePlan }
  | { status: "conflict"; storyRevision: number; error: string }
  | { status: "not_found" };

export async function saveStoryFilmEdits(input: {
  userId: number;
  storyId: number;
  expectedStoryRevision: number;
  filmCreatedAt: number;
  edits: readonly FilmEdit[];
}): Promise<StoryFilmEditResult> {
  const state = await readStoryFilmState({
    userId: input.userId,
    storyId: input.storyId,
    filmCreatedAt: input.filmCreatedAt,
  });
  if (!state) return { status: "not_found" };
  const revision = state.draft?.storyRevision ?? 0;
  if (!state.film || state.film.createdAt !== input.filmCreatedAt) {
    return {
      status: "conflict",
      storyRevision: revision,
      error: "成片版本已经变化，请刷新后重试。",
    };
  }
  if (!state.capabilities.canEdit || !state.draft) {
    return {
      status: "conflict",
      storyRevision: revision,
      error: "这版成片没有可编辑的镜头绑定。",
    };
  }
  if (revision !== input.expectedStoryRevision) {
    return {
      status: "conflict",
      storyRevision: revision,
      error: "分镜已在别处更新，请刷新后重试。",
    };
  }

  const plan = planFilmUpdate({ shots: state.draft.shots, edits: input.edits });
  if (plan.status === "empty")
    return { status: "empty", storyRevision: revision, plan };
  if (plan.status === "clarify")
    return { status: "clarify", storyRevision: revision, plan };

  const unsupported = plan.changes.filter(
    change => !isFilmShotStorageField(change.field)
  );
  if (unsupported.length) {
    return {
      status: "clarify",
      storyRevision: revision,
      plan: {
        ...plan,
        status: "clarify",
        clarification:
          "当前入口只能保存说明、台词、画面、运镜和声音文字；字幕与顺序改动请到网页编辑器处理。",
      },
    };
  }

  const patches = new Map<string, Record<string, string>>();
  for (const change of plan.changes) {
    if (!isFilmShotStorageField(change.field)) continue;
    const patch = patches.get(change.shotId) ?? {};
    patch[change.field] = String(change.after);
    patches.set(change.shotId, patch);
  }

  let currentRevision = revision;
  for (const [stableShotId, patch] of patches) {
    const result = await applyStoryShotFieldPatch({
      storyId: input.storyId,
      userId: input.userId,
      stableShotId,
      patch,
      expectedStoryRevision: currentRevision,
    });
    if (result.status !== "ok") {
      return {
        status: "conflict",
        storyRevision: currentRevision,
        error: result.error,
      };
    }
    currentRevision = getStoryRevision(result.story.body);
  }
  return { status: "ok", storyRevision: currentRevision, plan };
}

export type StoryFilmUpdateStartResult =
  | StoryFilmEditResult
  | { status: "saved"; storyRevision: number; plan: FilmUpdatePlan }
  | { status: "quote_required"; storyRevision: number; plan: FilmUpdatePlan; job: StoryFilmUpdateJob }
  | { status: "queued"; storyRevision: number; plan: FilmUpdatePlan; job: StoryFilmUpdateJob };

/**
 * Re-export the current timeline after a checked save. Paid generation is not
 * started here: `requiresQuote` plans stop at `awaiting_confirmation` so the
 * existing quote flow stays the only way to spend the author's budget.
 */
const exportStoryFilmUpdate: StoryFilmUpdateExecutor = async (job, onStage) => {
  const result = await exportStoryTimeline({ storyId: job.storyId, userId: job.userId, onStage });
  if (result.status !== "ok") return { ok: false, error: result.error };
  if (result.mailboxRecorded === false) return { ok: false, error: "成片已生成但未能登记，请重试。" };
  const state = await readStoryFilmState({ userId: job.userId, storyId: job.storyId });
  const filmCreatedAt = state?.film?.createdAt;
  return filmCreatedAt ? { ok: true, filmCreatedAt } : { ok: false, error: "成片登记缺失，请重试。" };
};

export async function startStoryFilmUpdate(
  input: {
    userId: number;
    storyId: number;
    expectedStoryRevision: number;
    filmCreatedAt: number;
    edits: readonly FilmEdit[];
  },
  executor: StoryFilmUpdateExecutor = exportStoryFilmUpdate
): Promise<StoryFilmUpdateStartResult> {
  const saved = await saveStoryFilmEdits(input);
  if (saved.status !== "ok") return saved;
  if (!saved.plan.renderRequired) {
    return { status: "saved", storyRevision: saved.storyRevision, plan: saved.plan };
  }
  const job = await startStoryFilmUpdateJob({
    userId: input.userId,
    storyId: input.storyId,
    baseFilmCreatedAt: input.filmCreatedAt,
    storyRevision: saved.storyRevision,
    plan: saved.plan,
    edits: input.edits,
  }, executor);
  return {
    status: job.status === "awaiting_confirmation" ? "quote_required" : "queued",
    storyRevision: saved.storyRevision,
    plan: saved.plan,
    job,
  };
}

export async function readStoryFilmUpdateStatus(input: {
  userId: number;
  storyId: number;
  jobId: string;
}): Promise<StoryFilmUpdateJob | null> {
  return readStoryFilmUpdateJob(input);
}

export async function retryStoryFilmUpdate(
  input: { userId: number; storyId: number; jobId: string },
  executor: StoryFilmUpdateExecutor = exportStoryFilmUpdate
): Promise<StoryFilmUpdateJob | null> {
  const job = await readStoryFilmUpdateJob(input);
  if (!job) return null;
  // A retry must still describe the draft the author confirmed. If the story
  // moved on, the page asks them to choose the shot again instead of rendering
  // an older plan over newer text.
  const state = await readStoryFilmState({ userId: input.userId, storyId: input.storyId });
  if (!state?.draft || state.draft.storyRevision !== job.storyRevision) return null;
  return retryStoryFilmUpdateJob(input, executor);
}

export type StoryFilmExportStartResult =
  | { status: "queued"; storyRevision: number; plan: FilmUpdatePlan; job: StoryFilmUpdateJob }
  | { status: "conflict"; storyRevision?: number; error: string }
  | { status: "empty"; error: string };

/** First render for a story that has a confirmed storyboard and timeline. */
export async function startStoryFilmExport(
  input: { userId: number; storyId: number; expectedStoryRevision: number },
  executor: StoryFilmUpdateExecutor = exportStoryFilmUpdate
): Promise<StoryFilmExportStartResult> {
  const state = await readStoryFilmState({ userId: input.userId, storyId: input.storyId });
  if (!state) return { status: "conflict", error: "这本书暂时无法读取。" };
  if (state.film) {
    return { status: "conflict", storyRevision: state.draft?.storyRevision, error: "这本书已经有成片，请用更新。" };
  }
  if (!state.draft || !state.capabilities.canGenerate) {
    return { status: "empty", error: "还没有已确认的分镜或时间轴，暂时无法生成成片。" };
  }
  if (state.draft.storyRevision !== input.expectedStoryRevision) {
    return { status: "conflict", storyRevision: state.draft.storyRevision, error: "分镜已在别处更新，请刷新后重试。" };
  }
  const shotIds = state.draft.shots.map(shot => shot.shotId);
  const plan: FilmUpdatePlan = {
    status: "ready",
    actions: [{ kind: "timeline", shotIds, fields: [] }],
    changes: [],
    changedShotIds: shotIds,
    reusedShotIds: [],
    generatedMedia: [],
    renderRequired: true,
    requiresQuote: false,
  };
  const job = await startStoryFilmUpdateJob({
    userId: input.userId,
    storyId: input.storyId,
    baseFilmCreatedAt: 0,
    storyRevision: state.draft.storyRevision,
    plan,
    edits: [],
  }, executor);
  return { status: "queued", storyRevision: state.draft.storyRevision, plan, job };
}
