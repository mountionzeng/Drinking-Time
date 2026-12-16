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
import { randomUUID } from "node:crypto";
import { getVideoWorkflow, saveVideoWorkVersion, exportVideoWorkVersion } from "./videoWorkflow";
import { getStoryMaterialState } from "./storyMaterials";
import { generateImage } from "./imageGen";
import { assignStoryImageToShot, createGeneratedImage } from "../repositories/images";
import { estimateStoryboardImageCost } from "../../shared/imageRenderCost";
import { startShotVideoJob, refreshVideoTakeStatus } from "./videoJobs";
import { setVideoTimelineSelection } from "../repositories/videos";
import { estimateShotVideoCost } from "../../shared/shotDirector";
import { estimateStoryNarrationCostMinor } from "../../shared/narrationCost";
import { toYuan } from "../../shared/computeMoney";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import { editSubtitleTextForStory } from "./timelineSubtitleEditing";
import {
  adoptStoryNarrationCandidate,
  generateStoryNarrationCandidate,
  quoteStoryNarration,
} from "./storyNarration";
import {
  confirmStoryFilmUpdateJob,
  readStoryFilmUpdateJob,
  retryStoryFilmUpdateJob,
  startStoryFilmUpdateJob,
  type StoryFilmUpdateExecutor,
  type StoryFilmUpdateJob,
  type StoryFilmUpdateQuote,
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
  /** Author of this exported cut; absent on legacy latest-only exports. */
  authorName?: string;
  /** Export timestamp of the version this one was edited from. */
  parentCreatedAt?: number;
  source?: "local" | "peer";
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

function versionOf(
  film: StoryFinishedFilm,
  meta?: { authorName?: string; parentCreatedAt?: number }
): StoryFilmVersion {
  return {
    createdAt: film.createdAt,
    durationSec: film.durationSec,
    shotCount: film.shotRanges?.length ?? 0,
    editable:
      Boolean(film.shotRanges?.length) &&
      film.shotRanges!.every(range => Boolean(range.shotId)),
    ...(meta?.authorName ? { authorName: meta.authorName } : {}),
    ...(meta?.parentCreatedAt ? { parentCreatedAt: meta.parentCreatedAt } : {}),
    source: "local",
  };
}

/** Version exports already carry their author and parent chain in videoWorkflow. */
function versionMetadata(body: unknown) {
  const workflow = record(record(body).videoWorkflow);
  const versions = Array.isArray(workflow.versions)
    ? workflow.versions.map(record)
    : [];
  const meta = new Map<
    string,
    { authorName?: string; parentCreatedAt?: number }
  >();
  versions.forEach((version, index) => {
    const author = record(version.author);
    const authorName = typeof author.name === "string" ? author.name : undefined;
    const previous = index > 0 ? versions[index - 1] : undefined;
    const previousExport =
      previous && Array.isArray(previous.exports)
        ? previous.exports
            .map(record)
            .find(
              item =>
                item.status === "ready" && typeof item.videoUrl === "string"
            )
        : undefined;
    const parentCreatedAt = previousExport
      ? Number(/-(\d+)\.mp4$/.exec(String(previousExport.videoUrl))?.[1]) ||
        undefined
      : undefined;
    if (!Array.isArray(version.exports)) return;
    for (const exported of version.exports.map(record)) {
      if (exported.status !== "ready" || typeof exported.videoUrl !== "string")
        continue;
      meta.set(exported.videoUrl, {
        ...(authorName ? { authorName } : {}),
        ...(parentCreatedAt ? { parentCreatedAt } : {}),
      });
    }
  });
  return meta;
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
  const metadata = versionMetadata(story.body);
  const versions = films.map(film => versionOf(film, metadata.get(film.videoUrl)));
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

async function quoteFilmUpdate(input: {
  userId: number;
  storyId: number;
  plan: FilmUpdatePlan;
}): Promise<{ quote?: StoryFilmUpdateQuote; error?: string }> {
  const material = await getStoryMaterialState(input.storyId, input.userId);
  if (!material) return { error: "无法读取这一版的素材。" };
  let estimatedCny = 0;
  const shotIds: string[] = [];
  const media: string[] = [];
  for (const action of input.plan.actions) {
    if (action.kind === "voice") {
      for (const shotId of action.shotIds) {
        const text = input.plan.changes.find(change => change.shotId === shotId && change.field === "dialogue")?.after;
        if (typeof text !== "string" || !text.trim()) return { error: "改后的台词为空，无法生成语音。" };
        estimatedCny += toYuan(estimateStoryNarrationCostMinor(text));
      }
      action.shotIds.forEach(shotId => { if (!shotIds.includes(shotId)) shotIds.push(shotId); });
      if (!media.includes("voice")) media.push("voice");
      continue;
    }
    if (action.kind !== "picture") continue;
    const redraw = action.fields.includes("promptDraft");
    for (const shotId of action.shotIds) {
      const shot = material.shots.find(candidate => candidate.stableShotId === shotId);
      if (!shot?.currentImage?.id) return { error: `第 ${shot?.shotNo ?? "?"} 镜缺少主图，无法生成视频。` };
      if (redraw) estimatedCny += estimateStoryboardImageCost().estimatedCny;
      const durationSec = Math.max(1, Math.min(10, Math.round((shot.timelineItem?.plannedDurationMs ?? 5000) / 1000)));
      const quote = estimateShotVideoCost({ durationSec, motion: "low", priceProfile: "vidu-economy" });
      estimatedCny += quote.estimatedCny;
      if (!shotIds.includes(shotId)) shotIds.push(shotId);
    }
    if (redraw && !media.includes("image")) media.push("image");
    if (!media.includes("video")) media.push("video");
  }
  return { quote: {
    currency: "CNY",
    estimatedCny: Math.round(estimatedCny * 100) / 100,
    shotIds,
    media,
  } };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Confirmed paid path: regenerate one video per affected shot, adopt the new
 * take into the timeline, then export a new version. Refuses before spending
 * when the plan is outside the supported generation scope.
 */
const generateAndExportFilmUpdate: StoryFilmUpdateExecutor = async (job, onStage) => {

  const material = await getStoryMaterialState(job.storyId, job.userId);
  const story = await getStoryById(job.storyId, job.userId);
  if (!material || !story) return { ok: false, error: "故事或素材已经不可读。" };
  const body = record(story.body);
  const rawShots = Array.isArray(body.shots) ? body.shots.map(record) : [];
  onStage("generating");
  for (const action of job.plan.actions) {
    if (action.kind !== "voice") continue;
    const subtitleState = normalizeSubtitleState(material.timeline.extensions?.subtitleTracks);
    const cues = subtitleState.tracks.flatMap(track => track.cues);
    for (const shotId of action.shotIds) {
      const text = job.plan.changes.find(change => change.shotId === shotId && change.field === "dialogue")?.after;
      if (typeof text !== "string" || !text.trim()) return { ok: false, error: "改后的台词为空，未提交语音。" };
      const cue = cues.find(candidate => candidate.provenance.kind === "shot-dialogue" && candidate.provenance.stableShotId === shotId);
      if (!cue) return { ok: false, error: "这一镜还没有字幕块，请先在网页生成字幕后重试。" };
      const edited = await editSubtitleTextForStory({
        storyId: job.storyId,
        userId: job.userId,
        cueId: cue.id,
        text,
        expectedTextRevision: cue.textRevision,
        operation: { editorSessionEpoch: randomUUID(), operationId: `film-voice:${job.id}:${shotId}:text` },
      });
      if (edited.status !== "ok") return { ok: false, error: edited.error };
      const quote = await quoteStoryNarration({
        storyId: job.storyId,
        userId: job.userId,
        subtitleCueId: cue.id,
      });
      const generated = await generateStoryNarrationCandidate({
        storyId: job.storyId,
        userId: job.userId,
        subtitleCueId: cue.id,
        operationId: `film-voice:${job.id}:${shotId}`,
        quoteToken: quote.quoteToken,
      });
      if (generated.status !== "candidate-ready") {
        return { ok: false, error: generated.status === "error" ? generated.message : "语音生成未完成，请稍后重试。" };
      }
      const candidate = generated.candidate;
      const adopted = await adoptStoryNarrationCandidate({
        storyId: job.storyId,
        userId: job.userId,
        subtitleCueId: cue.id,
        candidateAssetId: candidate.assetId,
        expectedTextRevision: candidate.textRevision,
        operation: { editorSessionEpoch: randomUUID(), operationId: `film-voice:${job.id}:${shotId}:adopt` },
      });
      if (adopted.status !== "ok") return { ok: false, error: adopted.error };
    }
  }
  for (const action of job.plan.actions) {
    if (action.kind !== "picture") continue;
    for (const shotId of action.shotIds) {
      const shot = material.shots.find(candidate => candidate.stableShotId === shotId);
      let imageId = shot?.currentImage?.id;
      if (!shot || !imageId) return { ok: false, error: `第 ${shot?.shotNo ?? "?"} 镜缺少主图，未提交付费任务。` };
      const source = rawShots.find(candidate => shotIdentityFromShot(candidate) === shotId);
      if (action.fields.includes("promptDraft")) {
        const promptText = text(source?.promptDraft).trim();
        if (!promptText) return { ok: false, error: "主图描述为空，未提交图片任务。" };
        const drawn = await generateImage(promptText, { aspectRatio: "1:1" });
        const drawnUrl = drawn.imageUrl ?? drawn.candidates?.[0]?.imageUrl;
        if (drawn.status !== "ok" || !drawnUrl) {
          return { ok: false, error: drawn.message ?? "主图生成失败，未提交视频任务。" };
        }
        const created = await createGeneratedImage({
          storyId: job.storyId,
          userId: job.userId,
          shotNo: String(shot.shotNo),
          shotIdentity: shotId,
          imageKey: drawn.imageKey ?? null,
          imageUrl: drawnUrl,
          prompt: promptText,
          isCurrent: true,
        });
        await assignStoryImageToShot({
          imageId: created.id,
          storyId: job.storyId,
          userId: job.userId,
          shotNo: String(shot.shotNo),
          shotIdentity: shotId,
          metadata: { source: "film-update", jobId: job.id },
        });
        imageId = created.id;
      }
      const prompt = text(source?.videoPrompt).trim() || shot.currentImage?.prompt || "按当前画面缓慢运镜";
      const durationSec = Math.max(1, Math.min(10, Math.round((shot.timelineItem?.plannedDurationMs ?? 5000) / 1000)));
      const started = await startShotVideoJob({
        storyId: job.storyId,
        shotNo: shot.shotNo,
        stableShotId: shotId,
        imageId,
        prompt,
        durationSec,
        renderMode: "economy",
        directorPromptApproved: true,
        rerenderRequestId: `film-update:${job.id}:${shotId}`,
      }, job.userId);
      if (started.status !== "ok") return { ok: false, error: started.error };
      let take = started.take;
      for (let attempt = 0; attempt < 120; attempt++) {
        await sleep(5000);
        const refreshed = await refreshVideoTakeStatus(take.id, job.userId);
        if (refreshed.status !== "ok") return { ok: false, error: refreshed.error };
        take = refreshed.take;
        if (take.status === "available") break;
        if (take.status === "failed" || take.status === "unfollowable" || take.status === "timeout")
          return { ok: false, error: take.errorMessage ?? "视频生成失败。" };
      }
      if (take.status !== "available" || !take.videoUrl)
        return { ok: false, error: "视频生成超时，原片仍保留。" };
      await setVideoTimelineSelection({
        storyId: job.storyId,
        userId: job.userId,
        stableShotId: shotId,
        takeId: take.id,
        rangeId: null,
        selectionType: "full_take",
      });
    }
  }
  onStage("preparing");
  return exportStoryFilmUpdate(job, onStage);
};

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
  const workflow = await getVideoWorkflow({ storyId: job.storyId, userId: job.userId });
  const previous = workflow.state.versions.at(-1);
  const actor = previous?.author ?? { userId: job.userId, name: "作者" };
  const intent = previous?.intent ?? {
    purpose: "按镜头更新成片",
    audience: "沿用原受众",
    platform: "沿用原发布",
  };
  const versionId = randomUUID();
  await saveVideoWorkVersion({
    storyId: job.storyId,
    userId: job.userId,
    id: versionId,
    actor,
    intent,
    summary: "按镜头更新生成",
  });
  const record = await exportVideoWorkVersion({
    storyId: job.storyId,
    userId: job.userId,
    id: versionId,
    exportId: randomUUID(),
    aspectRatio: previous?.exports.at(-1)?.aspectRatio ?? "16:9",
    actor,
    onStage,
  });
  if (record.status !== "ready" || !record.videoUrl) {
    return { ok: false, error: record.error ?? "导出未完成，原片仍保留。" };
  }
  const filmCreatedAt = Number(/-(\d+)\.mp4$/.exec(record.videoUrl)?.[1]);
  return filmCreatedAt
    ? { ok: true, filmCreatedAt }
    : { ok: false, error: "成片登记缺失，请重试。" };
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
  let quote: StoryFilmUpdateQuote | undefined;
  if (saved.plan.requiresQuote) {
    const priced = await quoteFilmUpdate({ userId: input.userId, storyId: input.storyId, plan: saved.plan });
    if (!priced.quote) {
      return {
        status: "clarify",
        storyRevision: saved.storyRevision,
        plan: { ...saved.plan, status: "clarify", clarification: priced.error ?? "暂时无法计算报价。" },
      };
    }
    quote = priced.quote;
  }
  const job = await startStoryFilmUpdateJob({
    userId: input.userId,
    storyId: input.storyId,
    baseFilmCreatedAt: input.filmCreatedAt,
    storyRevision: saved.storyRevision,
    plan: saved.plan,
    ...(quote ? { quote } : {}),
    edits: input.edits,
  }, executor);
  return {
    status: job.status === "awaiting_confirmation" ? "quote_required" : "queued",
    storyRevision: saved.storyRevision,
    plan: saved.plan,
    job,
  };
}

export async function confirmStoryFilmUpdate(
  input: { userId: number; storyId: number; jobId: string; accepted: true; maxCny: number },
  executor: StoryFilmUpdateExecutor = generateAndExportFilmUpdate
): Promise<StoryFilmUpdateJob | null> {
  return confirmStoryFilmUpdateJob(input, executor);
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
