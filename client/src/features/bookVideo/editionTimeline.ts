import {
  readBookShotChapter,
  shotDirections,
  shotMediaDirections,
} from "@shared/bookShotDocument";
import { readProductionSeconds, secondBookPictureTime } from "@shared/bookShotProduction";
import { shotCaptionSpans } from "@shared/bookShotActions";
import { emptySubtitleState } from "@shared/timelineSubtitleModel";
import { generatedScreenTextTrack } from "@shared/bookScreenText";
import {
  DEFAULT_TIMELINE_TRANSFORM,
  DEFAULT_TIMELINE_VIDEO_EFFECTS,
  timelineMsToFrames,
  timelineFramesToMs,
  type StoryTimelineItem,
  type StoryMaterialState,
} from "@shared/storyMaterial";
import { resolveTimelineVisualLayerState } from "@shared/timelineVisualLayers";
import { emptyAudioState } from "@shared/timelineAudioModel";
import type { VideoWorkVersion } from "@shared/videoWorkflow";
import type { RouterOutputs } from "@/lib/trpc";
import {
  normalizeStoryShots,
  resolveCreationEditorImages,
  mergeShotsWithImages,
  applyTimelineImageReferences,
  mergeShotsWithVideos,
  creationTimelineShotId,
} from "../creationEditor/CreationEditorContext";
import type { CreationEditorShot } from "../creationEditor/types";

import { displayedBookFrame } from "../publishingAlbum/bookVideoFrames";

type BookShot = ReturnType<typeof readBookShotChapter>["shots"][number];
type Picture = RouterOutputs["chapters"]["shotPictures"][number];

function editionRows(
  shots: CreationEditorShot[],
  items: StoryTimelineItem[],
  material?: StoryMaterialState
) {
  const byId = new Map(shots.map(s => [creationTimelineShotId(s), s]));
  const ordered = items
    .filter(i => i.included)
    .sort((a, b) => a.position - b.position);
  const overlays = material?.timeline.overlays ?? [];
  return {
    shots: ordered.flatMap(item => {
      const shot = byId.get(item.stableShotId);
      return shot
        ? [{ ...shot, durationMs: item.plannedDurationMs, timelineItem: item }]
        : [];
    }),
    timelineItems: ordered,
    timelineShotIds: ordered.map(i => i.stableShotId),
    timelineOverlays: overlays,
    timelineVisualLayerState: resolveTimelineVisualLayerState(
      material?.timeline.visualLayerState,
      ordered,
      overlays
    ),
  };
}

export function savedEditionTimeline(version: VideoWorkVersion) {
  const { material } = version;
  const images = resolveCreationEditorImages(material, []);
  const withImages = applyTimelineImageReferences(
    mergeShotsWithImages(normalizeStoryShots(version), images),
    images,
    material.timeline.items
  );
  const shots = mergeShotsWithVideos(
    withImages,
    material.reusableVideoTakes ?? [],
    material.shots
  );
  return {
    ...editionRows(shots, material.timeline.items, material),
    key: version.id,
    storyId: material.storyId,
    source: "video" as const,
    extensions: material.timeline.extensions,
    legacyAudioSources: version.legacyAudioSources,
  };
}

export function manuscriptTimeline(input: {
  storyId: number;
  key: string;
  documents: Pick<
    ReturnType<typeof readBookShotChapter>,
    "shots" | "wholeAudio"
  >[];
  working: boolean;
  pictures?: Picture[];
}) {
  const audioTracks = emptyAudioState();
  const subtitles = emptySubtitleState();
  function addAudio(
    sounds: BookShot["audio"],
    start: number,
    length: number,
    owner: string
  ) {
    sounds.forEach((sound, i) => {
      if (sound.storyId !== input.storyId || !length) return;
      const offset = sound.timing?.startFrame ?? 0;
      const duration = Math.min(length - offset, sound.timing?.durationFrames ?? length);
      if (duration <= 0) return;
      audioTracks.tracks
        .find(t => t.kind === sound.kind)
        ?.clips.push({
          id: owner + ":audio:" + i,
          assetId: sound.assetId,
          timelineStartFrame: start + offset,
          sourceInFrame: 0,
          sourceOutFrame: duration,
          durationFrames: duration,
          gain: 1,
          muted: false,
          fadeInFrames: 0,
          fadeOutFrames: 0,
        });
    });
  }
  let startFrame = 0,
    mediaIndex = 0;
  const items: StoryTimelineItem[] = [];
  const spans = [];
  const screenSources = [];
  const shots: CreationEditorShot[] = [];
  for (const [position, row] of input.documents
    .flatMap(doc => doc.shots)
    .entries()) {
    const shotNo = position + 1;
    const stableShotId = "edition-" + row.id;
    const picture = input.working
      ? input.pictures?.find(
          p => p.chapterId === row.chapterId && p.moduleId === row.moduleId
        )
      : undefined;
    const seconds = readProductionSeconds([row.notes]);
    const durationFrames = seconds
      ? timelineMsToFrames(seconds * 1000)
      : picture?.durationFrames || 90;
    const durationMs = timelineFramesToMs(durationFrames);
    const directions = shotDirections(row.notes);
    const media = shotMediaDirections(directions, row.title);
    const stills = row.images.map(img => {
      const placed = picture?.placements.find(p => p.blockId === img.moduleId);
      return {
        ...img,
        id: placed?.imageId ?? --mediaIndex,
        atFrame: placed ? placed.atFrame : img.atFrame,
      };
    });
    // A two-picture preview follows the cut in the manuscript when neither still has an edited placement.
    if (!picture?.confirmedVideo && stills.length === 2 && stills.every(s=>!s.videoUrl && s.atFrame == null) &&
        !picture?.placements.some(placement=>placement.authoredAtFrame != null)) {
      const at = secondBookPictureTime(media.video, seconds);
      if (at) {
        stills[0].atFrame = 0;
        stills[1].atFrame = timelineMsToFrames(at * 1000);
      }
    }
    const primary =
      stills.find(s => s.url === picture?.currentUrl) ??
      stills.find(s => s.atFrame === undefined || s.atFrame === 0);
    const opening = picture?.confirmedVideo?.offsetSec && picture.plan?.find(slot=>slot.number===1);
    const primaryUrl = picture?.currentUrl ?? primary?.url ?? (opening ? displayedBookFrame(picture,opening.partIds ?? [opening.moduleId],opening.url).url : undefined);
    const primaryId =
      picture?.choices.find(c => c.url === primaryUrl)?.id ??
      primary?.id ??
      (primaryUrl ? --mediaIndex : undefined);
    const timed = stills
      .filter(
        s =>
          !s.videoUrl &&
          s.atFrame != null &&
          s.atFrame >= 0 &&
          s.atFrame < durationFrames
      )
      .sort((a, b) => a.atFrame! - b.atFrame!);
    const item: StoryTimelineItem = {
      stableShotId,
      position,
      included: true,
      timelineStartFrame: startFrame,
      durationFrames,
      plannedDurationMs: durationMs,
      transform: { ...DEFAULT_TIMELINE_TRANSFORM },
      imageClips: timed.map((s, i) => ({
        id: "book-frame:" + s.moduleId,
        imageId: s.id,
        imageUrl: s.url,
        label: row.title,
        offsetFrames: s.atFrame!,
        durationFrames: (timed[i + 1]?.atFrame ?? durationFrames) - s.atFrame!,
        visualLayer: 0,
      })),
    };
    const confirmed = picture?.confirmedVideo;
    const pageVideo = stills.find(s => s.videoUrl);
    const videoUrl = confirmed?.url ?? pageVideo?.videoUrl;
    if (videoUrl) {
      const rate = confirmed?.playbackRate || 1;
      const offsetMs = confirmed
        ? (confirmed.offsetSec ?? 0)*1000
        : timelineFramesToMs(pageVideo?.atFrame ?? 0);
      const start = confirmed?.startSec ?? 0;
      const end = confirmed?.endSec ?? (durationMs - offsetMs) / 1000;
      if (end > start && offsetMs < durationMs && confirmed?.pacingSegments?.length) {
        let clipOffsetMs = offsetMs;
        item.visualClips = confirmed.pacingSegments.map((segment, index) => {
          const rate = segment.playbackRate;
          const clipDurationMs = Math.round(
            ((segment.sourceEndSec - segment.sourceStartSec) * 1000) / rate
          );
          const clip = {
            id: stableShotId + ":video:" + index,
            takeId: confirmed.takeId,
            rangeId: 0,
            sourceStableShotId: stableShotId,
            label: row.title,
            videoUrl: confirmed.url,
            sourceStartSec: segment.sourceStartSec,
            sourceEndSec: segment.sourceEndSec,
            offsetMs: clipOffsetMs,
            durationMs: clipDurationMs,
            effects: {
              ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
              playbackRate: rate,
              muted: confirmed.muted,
            },
          };
          clipOffsetMs += clipDurationMs;
          return clip;
        });
      } else if (end > start && offsetMs < durationMs) {
        item.visualClips = [
          {
            id: stableShotId + ":video",
            takeId: confirmed?.takeId ?? --mediaIndex,
            rangeId: 0,
            sourceStableShotId: stableShotId,
            label: row.title,
            videoUrl,
            sourceStartSec: start,
            sourceEndSec: end,
            offsetMs,
            durationMs: Math.min(
              durationMs - offsetMs,
              Math.round(((end - start) * 1000) / rate)
            ),
            effects: {
              ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
              playbackRate: rate,
              muted: confirmed?.muted ?? false,
            },
          },
        ];
      }
    }
    items.push(item);
    const [shot] = normalizeStoryShots({
      shots: [
        {
          stableShotId,
          shotNo,
          subject: row.title,
          action: media.video || media.picture,
          scriptText: [row.title, row.notes].filter(Boolean).join("\n"),
          dialogue: row.dialogueText,
          sound: directions.audio.join("\n"),
          voiceAudioUrl: row.audio.find(
            a => a.kind === "narration" && !a.timing && a.storyId === input.storyId
          )?.url,
          voiceAudioText: row.dialogueText,
          promptDraft: media.picture,
          videoPrompt: media.video,
          cameraMove: directions.motion.join("\n"),
          ...(input.working && {
            publishingVideo: {
              draftShotId: row.id,
              sourceModuleIds: row.sourceModuleIds,
            },
          }),
        },
      ],
    });
    shots.push({
      ...shot,
      imageUrl: primaryUrl,
      imageId: primaryId,
      imageVersions: stills.map(s => ({
        id: s.id,
        imageUrl: s.url,
        shotNo,
        shotIdentity: stableShotId,
        isPrimary: s.url === primaryUrl,
      })),
    });
    spans.push({ stableShotId, startFrame, durationFrames });
    screenSources.push({
      stableShotId,
      scriptText: row.notes,
      publishingVideo: true,
    });
    const voice = shotCaptionSpans(
      row.dialogueText,
      directions.timing.join("\n"),
      durationFrames
    );
    subtitles.tracks[0].cues.push(
      ...voice.map((span, i) => ({
        id: stableShotId + ":caption:" + i,
        text: span.text,
        startFrame: startFrame + span.startFrame,
        durationFrames: span.durationFrames,
        provenance: { kind: "shot-dialogue" as const, stableShotId },
        sourceTextRevision: 0,
        textRevision: 1,
        textEdited: false,
        timingEdited: false,
      }))
    );
    addAudio(row.audio, startFrame, durationFrames, stableShotId);
    startFrame += durationFrames;
  }
  let offset = 0;
  for (const doc of input.documents) {
    const first = spans[offset];
    const last = spans[offset + doc.shots.length - 1];
    if (doc.shots.length && first && last)
      addAudio(
        doc.wholeAudio,
        first.startFrame,
        last.startFrame + last.durationFrames - first.startFrame,
        "chapter:" + offset
      );
    offset += doc.shots.length;
  }
  let cueNo = 0;
  const screen = generatedScreenTextTrack({
    shots: screenSources,
    spans,
    revision: 0,
    nextId: () => "book-caption-" + ++cueNo,
  });
  if (screen) subtitles.tracks.push(screen);
  return {
    ...editionRows(shots, items),
    key: input.key,
    storyId: input.storyId,
    source: input.working ? ("working" as const) : ("manuscript" as const),
    extensions: { subtitleTracks: subtitles, audioTracks },
    legacyAudioSources: undefined,
  };
}
export type EditionTimeline =
  | ReturnType<typeof savedEditionTimeline>
  | ReturnType<typeof manuscriptTimeline>;

export function selectEditionShot(
  timeline: { onTogglePlay(playing: boolean): void; onSeek(ms: number): void } | undefined,
  rows: readonly { shotNo: number; startMs: number }[],
  select?: (shotNo: number | null) => void,
) {
  return (shotNo: number | null) => {
    const timing = timeline && shotNo !== null && rows.find(row => row.shotNo === shotNo);
    if (timing && timeline) {
      timeline.onTogglePlay(false);
      timeline.onSeek(timing.startMs);
    }
    select?.(shotNo);
  };
}

type FrameRow = { stableShotId?: string; timelineStartFrame?: number; durationFrames?: number };

/**
 * 把投影（分镜版/历史版本）上的播放头位置换算成故事时间线上的帧。
 * 只按 stableShotId 找同一镜，再保留镜内偏移；找不到同一镜就返回 null，
 * 绝不猜一个位置——猜错会把用户看不见的另一帧当成"这一帧"。
 */
export function projectionFrameToStoryFrame(input: {
  projectionFrame: number;
  projectionItems: readonly FrameRow[];
  storyItems: readonly FrameRow[];
}): number | null {
  const frame = Math.max(0, Math.floor(input.projectionFrame));
  const row = input.projectionItems.find(item => {
    const start = item.timelineStartFrame;
    const duration = item.durationFrames;
    return typeof start === "number" && typeof duration === "number" && frame >= start && frame < start + duration;
  });
  if (!row?.stableShotId) return null;
  const exact = input.storyItems.find(item => item.stableShotId === row.stableShotId);
  // 投影与故事时间线的镜头 id 只差前缀：
  //   投影 edition-book-shot-21-<moduleId> / 书稿 moduleId
  //   故事 book-shot-21-<moduleId>
  // 去掉 edition- 前缀后，再允许故事 id 以 -<id> 结尾；只有唯一匹配才采用，
  // 多个或没有都返回 null（不猜是哪一镜）。
  const normalized = row.stableShotId.replace(/^edition-/, "");
  const prefixed = exact
    ? []
    : input.storyItems.filter(item =>
        typeof item.stableShotId === "string" &&
        (item.stableShotId === normalized || item.stableShotId.endsWith("-" + normalized))
      );
  const storyRow = exact ?? (prefixed.length === 1 ? prefixed[0] : undefined);
  if (!storyRow || typeof storyRow.timelineStartFrame !== "number") return null;
  const duration = storyRow.durationFrames ?? 0;
  const offset = frame - (row.timelineStartFrame ?? 0);
  const bounded = duration > 0 ? Math.min(offset, duration - 1) : offset;
  return storyRow.timelineStartFrame + Math.max(0, bounded);
}
