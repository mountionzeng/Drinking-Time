import {
  readBookShotChapter,
  shotDirections,
  shotMediaDirections,
} from "@shared/bookShotDocument";
import { readProductionSeconds } from "@shared/bookShotProduction";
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
      audioTracks.tracks
        .find(t => t.kind === sound.kind)
        ?.clips.push({
          id: owner + ":audio:" + i,
          assetId: sound.assetId,
          timelineStartFrame: start,
          sourceInFrame: 0,
          sourceOutFrame: length,
          durationFrames: length,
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
    const stableShotId = "edition-shot-" + shotNo;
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
      if (end > start && offsetMs < durationMs)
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
            a => a.kind === "narration" && a.storyId === input.storyId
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
