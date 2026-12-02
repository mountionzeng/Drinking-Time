import { TRPCError } from "@trpc/server";
import { readBookShotChapter, shotDirections, shotMediaDirections } from "../../shared/bookShotDocument";
import { readProductionSeconds } from "../../shared/bookShotProduction";
import { DEFAULT_TIMELINE_TRANSFORM, timelineMsToFrames } from "../../shared/storyMaterial";
import { buildTimelineLayout, timelineTotalFrames } from "../../shared/timelineLayout";
import { getChapter } from "../repositories/chapters";
import { getStoryById } from "../repositories/stories";
import { jsonRecord } from "../repositories/storyValues";
import { updateStoryAndTimelineAtomic } from "../repositories/timelines";
import { loadOwnedStoryTimelineEnvelope } from "../persistence/storyVisualPersistence";
import { getStoryRevision, prepareStoryBody } from "./storySync";

/** Creates space for a book shot without overwriting a different edition's timeline shot. */
export async function ensureBookShotVideoLink(input: {
  storyId: number; userId: number; chapterId: number; moduleId: string; expectedChapterVersion: number;
}) {
  const [chapter, story, timeline] = await Promise.all([
    getChapter(input.chapterId, input.userId), getStoryById(input.storyId, input.userId), loadOwnedStoryTimelineEnvelope(input),
  ]);
  if (!chapter || chapter.storyId !== input.storyId || chapter.blocks.manuscriptKind !== "storyboard" || chapter.blocks.manuscriptArchived || chapter.blocks.shotTextOrigin || !story || !timeline || !Array.isArray(timeline.items))
    throw new TRPCError({ code: "NOT_FOUND", message: "找不到这份分镜或剪辑。" });
  if (chapter.version !== input.expectedChapterVersion) throw new TRPCError({ code: "CONFLICT", message: "分镜已更新，请重新打开。" });
  const source = readBookShotChapter(chapter).shots.find(shot => shot.moduleId === input.moduleId);
  if (!source) throw new TRPCError({ code: "NOT_FOUND", message: "找不到本镜。" });
  const body = jsonRecord(story.body);
  const shots = Array.isArray(body.shots) ? body.shots.map(jsonRecord) : [];
  const linked = shots.filter(shot => jsonRecord(shot.publishingVideo).draftShotId === source.id);
  if (linked.length === 1 && typeof linked[0].stableShotId === "string" && timeline.items.some(row => row.stableShotId === linked[0].stableShotId))
    return { stableShotId: linked[0].stableShotId };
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
  const item = { stableShotId: source.id, included: true, position, plannedDurationMs: durationMs,
    durationFrames: timelineMsToFrames(durationMs), timelineStartFrame: startFrame, transform: DEFAULT_TIMELINE_TRANSFORM };
  const revision = getStoryRevision(body);
  await updateStoryAndTimelineAtomic({ ...input, expectedStoryRevision: revision, expectedTimelineVersion: timeline.version,
    nextStoryBody: prepareStoryBody({ ...body, shots: [...shots, shot] }, revision + 1, body),
    nextTimeline: { items: [...timeline.items, item], overlays: timeline.overlays, visualLayerState: timeline.visualLayerState },
    recordVideoRevision: true });
  return { stableShotId: source.id };
}
