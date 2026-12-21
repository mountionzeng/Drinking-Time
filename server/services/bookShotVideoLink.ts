import { TRPCError } from "@trpc/server";
import { readBookShotChapter, shotDirections, shotMediaDirections } from "../../shared/bookShotDocument";
import { readProductionSeconds } from "../../shared/bookShotProduction";
import { shotCaptionSpans } from "../../shared/bookShotActions";
import {
  BOOK_PACING_CLIP_ID_PREFIX,
  matchBookVideoToCues,
} from "../../shared/bookVideoPacing";
import { DEFAULT_TIMELINE_TRANSFORM, DEFAULT_TIMELINE_VIDEO_EFFECTS, timelineMsToFrames, type StoryTimelineItem } from "../../shared/storyMaterial";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import { bookVideoShotId } from "../../shared/warehouseVideoSequence";
import { buildTimelineLayout, timelineTotalFrames } from "../../shared/timelineLayout";
import { getChapter } from "../repositories/chapters";
import { getStoryById } from "../repositories/stories";
import { jsonRecord } from "../repositories/storyValues";
import { getStoryTimeline, updateStoryAndTimelineAtomic, updateStoryTimeline } from "../repositories/timelines";
import { createVideoTakeRange, getStoryVideoTakeRanges, getVideoTakeById } from "../repositories/videos";
import { bookShotPictures } from "./bookShotPictures";
import { localVideoDir } from "./videoMedia";
import { videoFileName, probeVideoFileMetadata } from "./videoConform";
import fs from "node:fs";
import path from "node:path";
import { projectStoryTimelineDocument } from "./storyMaterials";
import { getStoryRevision, prepareStoryBody } from "./storySync";

type LinkRequest = {
  storyId: number; userId: number; chapterId: number; moduleId: string; expectedChapterVersion: number;
};

const placementChanged = () => new TRPCError({ code: "CONFLICT", message: "本镜已更新，请核对当前视频后再采用。" });

type ReviewedRender = { takeId: number; durationSec: number; timelineVersion: number | null };

async function actualVideoDuration(take: NonNullable<Awaited<ReturnType<typeof getVideoTakeById>>>) {
  const file = videoFileName(take);
  if (!file) return take.durationSec!;
  const fullPath = path.join(localVideoDir(), file);
  if (!fs.existsSync(fullPath)) return take.durationSec!;
  return (await probeVideoFileMetadata(fullPath)).durationSec ?? take.durationSec!;
}

async function pacingForShot(input: {
  take: NonNullable<Awaited<ReturnType<typeof getVideoTakeById>>>;
  userId: number;
  storyId: number;
  shot: ReturnType<typeof readBookShotChapter>["shots"][number];
  item: StoryTimelineItem;
  timeline: { items?: unknown; extensions?: Record<string, unknown> } | null;
  render: ReviewedRender;
}) {
  const durationSec = Math.max(0.1,
    input.item.plannedDurationMs / 1000 ||
      readProductionSeconds([input.shot.notes]) ||
      input.render.durationSec);
  const timelineItems = Array.isArray(input.timeline?.items)
    ? input.timeline.items as StoryTimelineItem[]
    : [input.item];
  const itemStartFrame = input.item.timelineStartFrame ??
    buildTimelineLayout(timelineItems).find(
      row => row.item.stableShotId === input.item.stableShotId
    )?.startFrame ?? 0;
  const existingCues = normalizeSubtitleState(
    input.timeline?.extensions?.subtitleTracks
  ).tracks.flatMap(track => track.cues)
    .filter(cue => cue.provenance.kind === "shot-dialogue" &&
      cue.provenance.stableShotId === input.item.stableShotId)
    .map(cue => ({
      startSec: Math.max(0, (cue.startFrame - itemStartFrame) / 30),
      text: cue.text,
    }))
    .sort((left, right) => left.startSec - right.startSec);
  const cues = existingCues.length
    ? existingCues
    : shotCaptionSpans(
        input.shot.dialogueText,
        shotDirections(input.shot.notes).timing.join("\n"),
        timelineMsToFrames(durationSec * 1000)
      ).map(cue => ({ startSec: cue.startFrame / 30, text: cue.text }));
  const parameters =
    input.take.parameterSnapshot &&
    typeof input.take.parameterSnapshot === "object" &&
    !Array.isArray(input.take.parameterSnapshot)
      ? input.take.parameterSnapshot as Record<string, unknown>
      : {};
  const cut = parameters.segmentSeconds;
  const sourceCutsSec =
    parameters.kind === "warehouse-image-sequence" &&
    parameters.bookCut &&
    typeof parameters.bookCut === "object" &&
    (!(parameters.bookCut as Record<string, unknown>).onlySegment ||
      Boolean((parameters.bookCut as Record<string, unknown>).edit &&
        ((parameters.bookCut as Record<string, unknown>).edit as Record<string, unknown>).keepFromTakeId)) &&
    typeof cut === "number" &&
    Number.isFinite(cut)
      ? [cut]
      : [];
  const clips = matchBookVideoToCues({
    takeId: input.render.takeId,
    stableShotId: input.item.stableShotId,
    videoUrl: input.take.videoUrl ?? "",
    label: input.shot.title,
    sourceDurationSec: input.render.durationSec,
    targetDurationSec: durationSec,
    sourceCutsSec,
    cues,
  });
  if (!clips) return null;
  const ranges = (await getStoryVideoTakeRanges(input.storyId, input.userId))
    .filter(range => range.takeId === input.take.id);
  return Promise.all(clips.map(async (clip, index) => {
    const existing = ranges.find(range =>
      range.stableShotId === input.take.stableShotId &&
      Math.abs(range.startSec - clip.sourceStartSec) < 0.001 &&
      Math.abs(range.endSec - clip.sourceEndSec) < 0.001
    );
    const range = existing ?? await createVideoTakeRange({
      takeId: input.take.id,
      storyId: input.storyId,
      userId: input.userId,
      stableShotId: input.take.stableShotId,
      startSec: clip.sourceStartSec,
      endSec: clip.sourceEndSec,
      label: `字幕节奏分段 ${index + 1}`,
      source: "extracted",
    });
    return { ...clip, rangeId: range.id };
  }));
}
function bookPrimaryEdit(render: ReviewedRender, existing?: StoryTimelineItem["primaryVideoEdit"]) {
  if (existing && existing.sourceEndSec <= render.durationSec) return { ...existing, takeId: render.takeId };
  return { takeId: render.takeId, sourceStartSec: existing && existing.sourceStartSec < render.durationSec ? existing.sourceStartSec : 0,
    sourceEndSec: render.durationSec, effects: existing?.effects ?? DEFAULT_TIMELINE_VIDEO_EFFECTS };
}

function hasUntouchedPrimaryEdit(
  item: StoryTimelineItem,
  take: NonNullable<Awaited<ReturnType<typeof getVideoTakeById>>>
) {
  const edit = item.primaryVideoEdit;
  if (!edit) return true;
  return edit.sourceStartSec <= 0.001 &&
    Math.abs(edit.sourceEndSec - (take.durationSec ?? 0)) <= 0.05 &&
    edit.effects.playbackRate === 1 &&
    !edit.effects.reverse &&
    !edit.effects.muted;
}

/** Old renders may be keyed to an illustration block, newer renders to the shot heading. */
export async function bookRenderPlacement(owner: { storyId: number; userId: number }, stableShotId: string) {
  const match = /^book:([1-9]\d*):[a-f0-9]{32}$/u.exec(stableShotId);
  if (!match) return null;
  return (await bookRenderPlacements(owner, Number(match[1])))[stableShotId] ?? null;
}

export async function bookRenderPlacements(owner: {storyId: number; userId: number}, chapterId: number) {
  const catalog = await bookShotPictures(owner, chapterId);
  const entries = await Promise.all(catalog.map(async (shot, index) => {
    if (shot.chapterId !== chapterId) return [];
    const ids = new Set([shot.moduleId, ...shot.placements.map(frame => frame.blockId), ...(shot.plan ?? []).map(slot => slot.moduleId)]);
    const keys = await Promise.all([...ids].map(id => bookVideoShotId(chapterId, id)));
    const target = { chapterId, moduleId: shot.moduleId, shotNo: shot.sourceShotNo ?? index + 1,
      expectedChapterVersion: shot.revision, expectedTimelineVersion: shot.timelineVersion ?? null,
      expectedTakeId: shot.confirmedVideo?.takeId ?? null };
    return keys.map(key => [key, target] as const);
  }));
  const targets: Record<string, typeof entries[number][number][1] | null> = {};
  for (const [key, target] of entries.flat()) targets[key] = key in targets ? null : target;
  return targets;
}

export async function confirmBookRender(input: LinkRequest & {
  takeId: number; expectedTakeId: number | null; expectedTimelineVersion: number | null;
}) {
  const take = await getVideoTakeById(input.takeId, input.userId);
  if (!take || take.storyId !== input.storyId || take.status !== "available" || !take.videoUrl || !take.durationSec || !Number.isFinite(take.durationSec) || take.durationSec <= 0)
    throw new TRPCError({ code: "BAD_REQUEST", message: "这条候选视频暂时无法播放。" });
  const target = await bookRenderPlacement(input, take.stableShotId);
  if (!target || target.chapterId !== input.chapterId || target.moduleId !== input.moduleId) throw placementChanged();
  if (target.expectedChapterVersion !== input.expectedChapterVersion)
    throw placementChanged();
  if (target.expectedTakeId !== take.id &&
      (target.expectedTakeId !== input.expectedTakeId ||
        target.expectedTimelineVersion !== input.expectedTimelineVersion))
    throw placementChanged();
  const render = {
    takeId: take.id,
    durationSec: await actualVideoDuration(take),
    timelineVersion: target.expectedTimelineVersion,
  };
  await ensureBookShotVideoLink(input, render);
  return { takeId: take.id, shotNo: target.shotNo };
}

/** A first adoption creates the linked slot and its primary edit in one write. */
export async function ensureBookShotVideoLink(input: LinkRequest, render?: ReviewedRender) {
  const [chapter, story, stored] = await Promise.all([
    getChapter(input.chapterId, input.userId), getStoryById(input.storyId, input.userId), getStoryTimeline(input.storyId, input.userId),
  ]);
  if (!chapter || chapter.storyId !== input.storyId || chapter.blocks.manuscriptKind !== "storyboard" || chapter.blocks.manuscriptArchived || !story)
    throw new TRPCError({ code: "NOT_FOUND", message: "找不到这份分镜或剪辑。" });
  if (chapter.blocks.shotTextOrigin && !render) throw placementChanged();
  const timeline = stored ?? projectStoryTimelineDocument(story, null);
  if (!Array.isArray(timeline.items)) throw placementChanged();
  if (chapter.version !== input.expectedChapterVersion) throw new TRPCError({ code: "CONFLICT", message: "分镜已更新，请重新打开。" });
  const source = readBookShotChapter(chapter).shots.find(shot => shot.moduleId === input.moduleId);
  if (!source) throw new TRPCError({ code: "NOT_FOUND", message: "找不到本镜。" });
  const body = jsonRecord(story.body);
  const shots = Array.isArray(body.shots) ? body.shots.map(jsonRecord) : [];
  const linked = shots.filter(shot => jsonRecord(shot.publishingVideo).draftShotId === source.id);
  const targetId = linked.length === 1 && linked[0].stableShotId;
  const timelineItems = timeline.items as StoryTimelineItem[];
  const targets = targetId ? timelineItems.filter(row => row.stableShotId === targetId) : [];
  if (typeof targetId === "string" && targets.length === 1) {
    const item = targets[0];
    if (render && item.primaryVideoEdit?.takeId !== render.takeId) {
      const canReplacePacing =
        item.visualClipsReplacePrimary &&
        (item.visualClips ?? []).every(clip =>
          clip.id.startsWith(`${BOOK_PACING_CLIP_ID_PREFIX}${item.primaryVideoEdit?.takeId}:`)
        );
      if (render.timelineVersion !== timeline.version || !item.included ||
        item.visualClipsReplacePrimary && !canReplacePacing)
        throw placementChanged();
      const primaryVideoEdit = bookPrimaryEdit(render, item.primaryVideoEdit);
      const take = await getVideoTakeById(render.takeId, input.userId);
      if (!take) throw placementChanged();
      const previousTake = item.primaryVideoEdit
        ? await getVideoTakeById(item.primaryVideoEdit.takeId, input.userId)
        : null;
      const mayPace = item.primaryVideoEdit
        ? Boolean(previousTake && hasUntouchedPrimaryEdit(item, previousTake))
        : true;
      const matched = mayPace
        ? await pacingForShot({ take, userId: input.userId, storyId: input.storyId, shot: source, item, timeline, render })
        : null;
      await updateStoryTimeline({ ...input, expectedVersion: timeline.version, recordVideoRevision: true,
        items: timeline.items.map(row => row === item ? {
          ...item,
          primaryVideoEdit,
          visualClips: matched ?? [],
          visualClipsReplacePrimary: Boolean(matched),
        } : row) });
    } else if (render && item.primaryVideoEdit?.takeId === render.takeId &&
      !item.visualClipsReplacePrimary && !(item.visualClips?.length)) {
      const take = await getVideoTakeById(render.takeId, input.userId);
      if (!take) throw placementChanged();
      if (!hasUntouchedPrimaryEdit(item, take)) return { stableShotId: targetId };
      const matched = await pacingForShot({ take, userId: input.userId, storyId: input.storyId, shot: source, item, timeline, render });
      if (matched) {
        if (render.timelineVersion !== timeline.version || !item.included)
          throw placementChanged();
        await updateStoryTimeline({ ...input, expectedVersion: timeline.version, recordVideoRevision: true,
          items: timeline.items.map(row => row === item ? {
            ...item, visualClips: matched, visualClipsReplacePrimary: true,
          } : row) });
      }
    } else if (render && item.primaryVideoEdit?.takeId === render.takeId &&
      item.visualClipsReplacePrimary &&
      item.visualClips?.some(clip =>
        clip.id.startsWith(`${BOOK_PACING_CLIP_ID_PREFIX}${render.takeId}:`) &&
        clip.rangeId <= 0
      )) {
      if (render.timelineVersion !== timeline.version || !item.included)
        throw placementChanged();
      const take = await getVideoTakeById(render.takeId, input.userId);
      if (!take) throw placementChanged();
      if (!hasUntouchedPrimaryEdit(item, take)) return { stableShotId: targetId };
      const matched = await pacingForShot({ take, userId: input.userId, storyId: input.storyId, shot: source, item, timeline, render });
      if (matched)
        await updateStoryTimeline({ ...input, expectedVersion: timeline.version, recordVideoRevision: true,
          items: timeline.items.map(row => row === item ? { ...item, visualClips: matched } : row) });
    }
    return { stableShotId: targetId };
  }
  if (render?.timelineVersion != null) throw placementChanged();
  if (linked.length || shots.some(shot => shot.stableShotId === source.id) || timeline.items.some(row => row.stableShotId === source.id))
    throw new TRPCError({ code: "CONFLICT", message: "本镜已有待核对的剪辑连接。" });

  const seconds = readProductionSeconds([source.notes]);
  if (!seconds || seconds > 30) throw new TRPCError({ code: "BAD_REQUEST", message: "请先填写本镜时长。" });
  const durationMs = Math.round(seconds * 1000);
  const directions = shotDirections(source.notes);
  const media = shotMediaDirections(directions, source.title);
  const number = Math.max(0, ...shots.map(shot => typeof shot.shotNo === "number" ? shot.shotNo : 0)) + 1;
  const shot = { shotNo: number, stableShotId: source.id, title: source.title, durationMs,
    promptDraft: media.picture, videoPrompt: media.video, cameraMove: directions.motion.join("\n"),
    scriptText: source.text, dialogue: source.dialogueText,
    publishingVideo: { draftShotId: source.id, sourceModuleIds: source.sourceModuleIds } };
  const rows = buildTimelineLayout(timeline.items);
  const overlayEnds = Array.isArray(timeline.overlays) ? timeline.overlays.map(overlay => Number(jsonRecord(overlay).endFrame)).filter(Number.isFinite) : [];
  const startFrame = Math.max(timelineTotalFrames(rows), ...overlayEnds);
  const position = Math.max(-1, ...rows.map(row => row.item.position)) + 1;
  const item: StoryTimelineItem = { stableShotId: source.id, included: true, position, plannedDurationMs: durationMs,
    durationFrames: timelineMsToFrames(durationMs), timelineStartFrame: startFrame, transform: DEFAULT_TIMELINE_TRANSFORM,
    ...(render && { primaryVideoEdit: bookPrimaryEdit(render) }) };
  if (render) {
    const take = await getVideoTakeById(render.takeId, input.userId);
    if (!take) throw placementChanged();
    const matched = await pacingForShot({ take, userId: input.userId, storyId: input.storyId, shot: source, item, timeline, render });
    if (matched) {
      item.visualClips = matched;
      item.visualClipsReplacePrimary = true;
    }
  }
  const revision = getStoryRevision(body);
  await updateStoryAndTimelineAtomic({ ...input, expectedStoryRevision: revision, expectedTimelineVersion: timeline.version,
    nextStoryBody: prepareStoryBody({ ...body, shots: [...shots, shot] }, revision + 1, body),
    nextTimeline: { items: [...timeline.items, item], overlays: timeline.overlays, visualLayerState: timeline.visualLayerState },
    recordVideoRevision: true });
  return { stableShotId: source.id };
}
