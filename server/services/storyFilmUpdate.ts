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
import { applyStoryShotFieldPatch } from "./storyShotFieldPatch";
import { getStoryRevision } from "./storySync";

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
  const editable = Boolean(film && versionOf(film).editable);
  const capabilities = filmCapabilities({
    canPlay: Boolean(film),
    canEdit: editable,
    canGenerate: editable,
    canShare: Boolean(film),
  });
  if (!film) return { film: null, versions, draft: null, capabilities };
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
