/**
 * Deterministic impact planning for a film update.
 *
 * The author edits one or more shot fields on the mini-program film page. This
 * module answers, without any model call, which parts of the finished film must
 * be rebuilt and which shots can keep their existing media. Natural-language
 * intent is parsed elsewhere; it must produce the same `FilmEdit` shape before
 * it may reach this planner.
 *
 * The rules mirror the product table:
 *   - 说明/文字             -> save the manuscript revision only
 *   - 字幕                  -> rebuild the affected subtitle cues
 *   - 台词/旁白             -> regenerate voice and its subtitles
 *   - 音效/配乐语义         -> remix the affected audio
 *   - 画面描述/运镜/主图    -> generate new media for the target shot only
 *   - 顺序/时长/全片调整    -> recompute the timeline and its transitions
 */
import type { FilmStoryboardPage } from "./storyFinishedFilm";

export const FILM_EDITABLE_FIELDS = [
  "scriptText",
  "videoPrompt",
  "promptDraft",
  "dialogue",
  "sound",
  "subtitle",
  "order",
  "durationMs",
] as const;

export type FilmEditableField = (typeof FILM_EDITABLE_FIELDS)[number];

/** Fields the mini-program may persist straight onto a story shot. */
export const FILM_SHOT_STORAGE_FIELDS = [
  "scriptText",
  "videoPrompt",
  "promptDraft",
  "dialogue",
  "sound",
] as const;

export type FilmShotStorageField = (typeof FILM_SHOT_STORAGE_FIELDS)[number];

export function isFilmShotStorageField(
  field: FilmEditableField
): field is FilmShotStorageField {
  return (FILM_SHOT_STORAGE_FIELDS as readonly string[]).includes(field);
}

export type FilmShotDraft = {
  shotId: string;
  shotNo: number;
  title: string;
  scriptText: string;
  videoPrompt: string;
  promptDraft: string;
  dialogue: string;
  sound: string;
  /** Frozen subtitle text, when the selected film carries storyboard pages. */
  subtitle?: string;
  /** Frozen playback range, when the selected film contains this shot. */
  startMs?: number;
  endMs?: number;
};

export type FilmEdit = {
  shotId: string;
  field: FilmEditableField;
  value: string | number;
};

export type FilmUpdateChange = {
  shotId: string;
  field: FilmEditableField;
  before: string | number;
  after: string | number;
};

export type FilmUpdateAction =
  | { kind: "manuscript"; shotIds: string[]; fields: FilmEditableField[] }
  | { kind: "subtitle"; shotIds: string[] }
  | { kind: "voice"; shotIds: string[]; includesSubtitle: true }
  | {
      kind: "picture";
      shotIds: string[];
      fields: FilmEditableField[];
      media: Array<"image" | "video">;
    }
  | { kind: "audio"; shotIds: string[] }
  | {
      kind: "timeline";
      shotIds: string[];
      fields: Array<"order" | "durationMs">;
    };

export type FilmUpdatePlan = {
  status: "empty" | "ready" | "clarify";
  actions: FilmUpdateAction[];
  changes: FilmUpdateChange[];
  changedShotIds: string[];
  reusedShotIds: string[];
  generatedMedia: Array<"image" | "video" | "voice">;
  renderRequired: boolean;
  requiresQuote: boolean;
  clarification?: string;
};

const MAX_TEXT = 8000;
const shotIdPattern = /^[A-Za-z0-9:_-]{1,96}$/;

function emptyPlan(
  status: FilmUpdatePlan["status"],
  clarification?: string
): FilmUpdatePlan {
  return {
    status,
    actions: [],
    changes: [],
    changedShotIds: [],
    reusedShotIds: [],
    generatedMedia: [],
    renderRequired: false,
    requiresQuote: false,
    ...(clarification ? { clarification } : {}),
  };
}

function currentValue(
  shot: FilmShotDraft,
  field: FilmEditableField
): string | number {
  if (field === "order") return shot.shotNo;
  if (field === "durationMs") {
    return shot.startMs !== undefined && shot.endMs !== undefined
      ? Math.max(0, shot.endMs - shot.startMs)
      : 0;
  }
  return shot[field] ?? "";
}

function normalizedValue(
  field: FilmEditableField,
  value: string | number
): string | number | null {
  if (field === "order") {
    return typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 1
      ? value
      : null;
  }
  if (field === "durationMs") {
    return typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 100
      ? value
      : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text.length > MAX_TEXT) return null;
  return text;
}

function sameValue(
  field: FilmEditableField,
  left: string | number,
  right: string | number
) {
  if (field === "order" || field === "durationMs")
    return Number(left) === Number(right);
  return String(left).trim() === String(right).trim();
}

function orderedShotIds(
  shots: readonly FilmShotDraft[],
  ids: Iterable<string>
) {
  const wanted = new Set(ids);
  return shots.filter(shot => wanted.has(shot.shotId)).map(shot => shot.shotId);
}

/**
 * A shot may be addressed by stable ID only. Accepting a shot number here would
 * silently target a different shot after the author reorders the film.
 */
export function planFilmUpdate(input: {
  shots: readonly FilmShotDraft[];
  edits: readonly FilmEdit[];
  pages?: readonly FilmStoryboardPage[];
}): FilmUpdatePlan {
  const { shots, edits } = input;
  if (!edits.length) return emptyPlan("empty");

  const byId = new Map(shots.map(shot => [shot.shotId, shot]));
  const unknown = [
    ...new Set(
      edits
        .map(edit => edit.shotId)
        .filter(id => !byId.has(id) || !shotIdPattern.test(id))
    ),
  ];
  if (unknown.length) {
    return emptyPlan(
      "clarify",
      `找不到对应镜头：${unknown.join("、")}。请重新打开分镜后再试。`
    );
  }

  const changes: FilmUpdateChange[] = [];
  for (const edit of edits) {
    if (!(FILM_EDITABLE_FIELDS as readonly string[]).includes(edit.field)) {
      return emptyPlan("clarify", `暂不支持修改 ${String(edit.field)}。`);
    }
    const shot = byId.get(edit.shotId)!;
    const after = normalizedValue(edit.field, edit.value);
    if (after === null) {
      return emptyPlan(
        "clarify",
        `第 ${shot.shotNo} 镜的「${edit.field}」取值无效。`
      );
    }
    const before = currentValue(shot, edit.field);
    if (sameValue(edit.field, before, after)) continue;
    changes.push({ shotId: edit.shotId, field: edit.field, before, after });
  }
  if (!changes.length) return emptyPlan("empty");

  const changedShotIds = orderedShotIds(
    shots,
    changes.map(change => change.shotId)
  );
  const changed = new Set(changedShotIds);
  const reusedShotIds = shots
    .filter(shot => !changed.has(shot.shotId))
    .map(shot => shot.shotId);

  const fieldsOf = (allowed: readonly FilmEditableField[]) =>
    allowed.filter(field => changes.some(change => change.field === field));
  const shotIdsOf = (allowed: readonly FilmEditableField[]) =>
    orderedShotIds(
      shots,
      changes
        .filter(change => allowed.includes(change.field))
        .map(change => change.shotId)
    );

  const actions: FilmUpdatePlan["actions"] = [];
  const manuscriptFields = fieldsOf(["scriptText"]);
  if (manuscriptFields.length) {
    actions.push({
      kind: "manuscript",
      shotIds: shotIdsOf(manuscriptFields),
      fields: manuscriptFields,
    });
  }
  {
    const shotIds = shotIdsOf(["subtitle"]);
    if (shotIds.length) actions.push({ kind: "subtitle", shotIds });
  }
  {
    const shotIds = shotIdsOf(["dialogue"]);
    if (shotIds.length)
      actions.push({ kind: "voice", shotIds, includesSubtitle: true });
  }
  {
    const fields = fieldsOf(["videoPrompt", "promptDraft"]);
    if (fields.length) {
      const media: Array<"image" | "video"> = [];
      if (fields.includes("promptDraft")) media.push("image");
      if (fields.includes("videoPrompt")) media.push("video");
      actions.push({
        kind: "picture",
        shotIds: shotIdsOf(fields),
        fields,
        media,
      });
    }
  }
  {
    const shotIds = shotIdsOf(["sound"]);
    if (shotIds.length) actions.push({ kind: "audio", shotIds });
  }
  {
    const fields = fieldsOf(["order", "durationMs"]) as Array<
      "order" | "durationMs"
    >;
    if (fields.length)
      actions.push({ kind: "timeline", shotIds: shotIdsOf(fields), fields });
  }

  const generatedMedia = new Set<"image" | "video" | "voice">();
  for (const action of actions) {
    if (action.kind === "picture")
      action.media.forEach(item => generatedMedia.add(item));
    // A changed line needs new speech before the subtitle can be rebuilt.
    if (action.kind === "voice") generatedMedia.add("voice");
  }
  const renderRequired = actions.some(action => action.kind !== "manuscript");

  return {
    status: "ready",
    actions,
    changes,
    changedShotIds,
    reusedShotIds,
    generatedMedia: [...generatedMedia],
    renderRequired,
    requiresQuote: generatedMedia.size > 0,
  };
}

/**
 * Validate a client edit batch before it reaches persistence. This is the same
 * shape the planner accepts; rejecting here keeps malformed input out of the
 * bridge response and out of any future paid generation step.
 */
export function readFilmEdits(value: unknown): FilmEdit[] | null {
  if (!Array.isArray(value) || value.length > 200) return null;
  const edits: FilmEdit[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const edit = raw as Record<string, unknown>;
    if (typeof edit.shotId !== "string" || !shotIdPattern.test(edit.shotId))
      return null;
    if (
      !(FILM_EDITABLE_FIELDS as readonly string[]).includes(String(edit.field))
    )
      return null;
    if (typeof edit.value !== "string" && typeof edit.value !== "number")
      return null;
    edits.push({
      shotId: edit.shotId,
      field: edit.field as FilmEditableField,
      value: edit.value,
    });
  }
  return edits;
}
