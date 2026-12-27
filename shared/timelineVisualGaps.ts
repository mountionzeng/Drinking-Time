import { isBookPacingVisualClip } from "./bookVideoPacing";
import {
  STORY_TIMELINE_FPS,
  timelineFramesToMs,
  timelineMsToFrames,
  type StoryTimelineItem,
} from "./storyMaterial";
import { normalizeAudioState } from "./timelineAudioModel";
import { buildTimelineLayout, durationFramesForItem } from "./timelineLayout";
import { normalizeSubtitleState } from "./timelineSubtitleModel";

export type TimelineVisualGapKind = "leading" | "between" | "tail";

export type TimelineVisualGap = {
  kind: TimelineVisualGapKind;
  startFrame: number;
  endFrame: number;
  durationFrames: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  prevStableShotId: string | null;
  nextStableShotId: string | null;
  uncoveredSubtitles: string[];
  dialogueSummary: string;
  hasUncoveredNarration: boolean;
};

type FrameSpan = {
  startFrame: number;
  endFrame: number;
  stableShotId: string;
};

function roundSec(frames: number): number {
  return Math.round((Math.max(0, frames) / STORY_TIMELINE_FPS) * 10) / 10;
}

function collectVisualCoverageSpans(
  items: readonly StoryTimelineItem[]
): FrameSpan[] {
  const layout = buildTimelineLayout(items).filter(
    row => row.item.included !== false
  );
  const spans: FrameSpan[] = [];

  for (const row of layout) {
    const item = row.item;
    if (item.visualClipsReplacePrimary && item.visualClips?.length) {
      const activeClips = item.visualClips.filter(
        clip =>
          !isBookPacingVisualClip(clip) &&
          (clip.takeId > 0 || Boolean(clip.videoUrl))
      );
      if (activeClips.length > 0) {
        for (const clip of activeClips) {
          const offsetF = Math.round(
            ((clip.offsetMs ?? 0) * STORY_TIMELINE_FPS) / 1000
          );
          const clipStart = Math.max(0, Math.round(row.startFrame + offsetF));
          const clipDur = Math.max(
            1,
            clip.durationMs > 0
              ? timelineMsToFrames(clip.durationMs)
              : durationFramesForItem(item)
          );
          spans.push({
            startFrame: clipStart,
            endFrame: clipStart + clipDur,
            stableShotId: item.stableShotId,
          });
        }
        continue;
      }
    }
    spans.push({
      startFrame: Math.max(0, row.startFrame),
      endFrame: Math.max(row.startFrame + 1, row.endFrame),
      stableShotId: item.stableShotId,
    });
  }

  spans.sort((a, b) => a.startFrame - b.startFrame || a.endFrame - b.endFrame);
  return spans;
}

type MergedSpan = {
  startFrame: number;
  endFrame: number;
  prevStableShotId: string;
  nextStableShotId: string;
};

function mergeSpans(spans: readonly FrameSpan[]): MergedSpan[] {
  const merged: MergedSpan[] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (!last || span.startFrame > last.endFrame) {
      merged.push({
        startFrame: span.startFrame,
        endFrame: span.endFrame,
        prevStableShotId: span.stableShotId,
        nextStableShotId: span.stableShotId,
      });
    } else if (span.endFrame >= last.endFrame) {
      last.endFrame = span.endFrame;
      last.nextStableShotId = span.stableShotId;
    }
  }
  return merged;
}

export type PlayheadVisualGap = {
  kind: TimelineVisualGapKind;
  startFrame: number;
  endFrame: number;
  durationFrames: number;
  beforeStableShotId: string | null;
  afterStableShotId: string | null;
};

function collectSubtitleTextsInRange(
  subtitleTracks: unknown,
  startFrame: number,
  endFrame: number
): string[] {
  if (!subtitleTracks) return [];
  const cues = normalizeSubtitleState(subtitleTracks).tracks.flatMap(t => t.cues);
  const overlapping = cues
    .filter(cue => {
      const cs = cue.startFrame ?? 0;
      const ce = cs + Math.max(0, cue.durationFrames ?? 0);
      return ce > startFrame && cs < endFrame && Boolean(cue.text?.trim());
    })
    .sort((a, b) => (a.startFrame ?? 0) - (b.startFrame ?? 0))
    .map(cue => cue.text.trim());
  return Array.from(new Set(overlapping));
}

export function summarizeUncoveredSubtitlesInRange(
  subtitleTracks: unknown,
  startFrame: number,
  endFrame: number
): string {
  return collectSubtitleTextsInRange(subtitleTracks, startFrame, endFrame)
    .join(" ")
    .slice(0, 240);
}

/**
 * Finds the leading, between-shot, or tail visual blank gap containing `playheadMs`.
 */
export function findVisualGapAtPlayhead(input: {
  timings: ReadonlyArray<{
    stableShotId: string;
    startMs: number;
    endMs: number;
    startFrame?: number;
    durationFrames?: number;
  }>;
  playheadMs: number;
  totalMs?: number | null;
  minGapFrames?: number;
}): PlayheadVisualGap | null {
  if (!input.timings.length || input.playheadMs < 0) return null;
  const minGapFrames = Math.max(1, Math.round(input.minGapFrames ?? 15));
  const rawSpans: FrameSpan[] = input.timings
    .map(timing => {
      const startFrame =
        timing.startFrame != null
          ? Math.max(0, Math.round(timing.startFrame))
          : Math.max(0, Math.round((timing.startMs * STORY_TIMELINE_FPS) / 1000));
      const endFrame =
        timing.startFrame != null && timing.durationFrames != null
          ? startFrame + Math.max(1, Math.round(timing.durationFrames))
          : Math.max(
              startFrame + 1,
              Math.round((timing.endMs * STORY_TIMELINE_FPS) / 1000)
            );
      return { startFrame, endFrame, stableShotId: timing.stableShotId };
    })
    .sort((a, b) => a.startFrame - b.startFrame || a.endFrame - b.endFrame);
  const merged = mergeSpans(rawSpans);
  const playheadFrame = Math.max(
    0,
    Math.round((input.playheadMs * STORY_TIMELINE_FPS) / 1000)
  );

  if (
    merged[0].startFrame >= minGapFrames &&
    playheadFrame < merged[0].startFrame &&
    input.playheadMs < timelineFramesToMs(merged[0].startFrame)
  ) {
    return {
      kind: "leading",
      startFrame: 0,
      endFrame: merged[0].startFrame,
      durationFrames: merged[0].startFrame,
      beforeStableShotId: null,
      afterStableShotId: merged[0].prevStableShotId,
    };
  }

  for (let i = 0; i < merged.length - 1; i++) {
    const left = merged[i];
    const right = merged[i + 1];
    const dur = right.startFrame - left.endFrame;
    if (
      dur >= minGapFrames &&
      input.playheadMs > timelineFramesToMs(left.endFrame) &&
      input.playheadMs < timelineFramesToMs(right.startFrame)
    ) {
      return {
        kind: "between",
        startFrame: left.endFrame,
        endFrame: right.startFrame,
        durationFrames: dur,
        beforeStableShotId: left.nextStableShotId,
        afterStableShotId: right.prevStableShotId,
      };
    }
  }

  if (input.totalMs != null) {
    const totalFrames = Math.round(
      (input.totalMs * STORY_TIMELINE_FPS) / 1000
    );
    const visualEnd = merged[merged.length - 1].endFrame;
    if (
      totalFrames - visualEnd >= Math.max(minGapFrames, STORY_TIMELINE_FPS) &&
      input.playheadMs > timelineFramesToMs(visualEnd) &&
      input.playheadMs <= input.totalMs
    ) {
      return {
        kind: "tail",
        startFrame: visualEnd,
        endFrame: totalFrames,
        durationFrames: totalFrames - visualEnd,
        beforeStableShotId: merged[merged.length - 1].nextStableShotId,
        afterStableShotId: null,
      };
    }
  }

  return null;
}

/**
 * Computes true visual blank gaps across all included V-layers (V1/V2/segments),
 * attaching uncovered C1 subtitle lines and A1 narration presence inside each gap.
 */
export function detectTimelineVisualGaps(input: {
  items: readonly StoryTimelineItem[];
  subtitleTracks?: unknown;
  audioTracks?: unknown;
  minGapFrames?: number;
}): TimelineVisualGap[] {
  const minGapFrames = Math.max(1, Math.round(input.minGapFrames ?? 15));
  const rawSpans = collectVisualCoverageSpans(input.items);
  if (!rawSpans.length) return [];

  const merged = mergeSpans(rawSpans);
  const subtitleCues = input.subtitleTracks
    ? normalizeSubtitleState(input.subtitleTracks).tracks.flatMap(t => t.cues)
    : [];
  const audioTracks = input.audioTracks
    ? normalizeAudioState(input.audioTracks).tracks
    : [];
  const narrationClips = audioTracks
    .filter(t => t.kind === "narration" || t.kind === "dialogue")
    .flatMap(t => t.clips);

  let audioEndFrame = 0;
  for (const track of audioTracks) {
    for (const clip of track.clips) {
      const end =
        Math.max(0, clip.timelineStartFrame ?? 0) +
        Math.max(0, clip.durationFrames ?? 0);
      if (end > audioEndFrame) audioEndFrame = end;
    }
  }
  for (const cue of subtitleCues) {
    const end =
      Math.max(0, cue.startFrame ?? 0) + Math.max(0, cue.durationFrames ?? 0);
    if (end > audioEndFrame) audioEndFrame = end;
  }

  const buildGap = (
    kind: TimelineVisualGapKind,
    startFrame: number,
    endFrame: number,
    prevStableShotId: string | null,
    nextStableShotId: string | null
  ): TimelineVisualGap => {
    const uncoveredSubtitles = collectSubtitleTextsInRange(
      input.subtitleTracks,
      startFrame,
      endFrame
    );
    const hasUncoveredNarration = narrationClips.some(clip => {
      const cs = clip.timelineStartFrame ?? 0;
      const ce = cs + Math.max(0, clip.durationFrames ?? 0);
      return ce > startFrame && cs < endFrame;
    });
    const durationFrames = Math.max(0, endFrame - startFrame);
    return {
      kind,
      startFrame,
      endFrame,
      durationFrames,
      startSec: roundSec(startFrame),
      endSec: roundSec(endFrame),
      durationSec: roundSec(durationFrames),
      prevStableShotId,
      nextStableShotId,
      uncoveredSubtitles,
      dialogueSummary: uncoveredSubtitles.join(" ").slice(0, 240),
      hasUncoveredNarration,
    };
  };

  const gaps: TimelineVisualGap[] = [];
  if (merged[0].startFrame >= minGapFrames) {
    gaps.push(
      buildGap(
        "leading",
        0,
        merged[0].startFrame,
        null,
        merged[0].prevStableShotId
      )
    );
  }
  for (let i = 0; i < merged.length - 1; i++) {
    const left = merged[i];
    const right = merged[i + 1];
    const dur = right.startFrame - left.endFrame;
    if (dur >= minGapFrames) {
      gaps.push(
        buildGap(
          "between",
          left.endFrame,
          right.startFrame,
          left.nextStableShotId,
          right.prevStableShotId
        )
      );
    }
  }
  const visualEnd = merged[merged.length - 1].endFrame;
  if (audioEndFrame - visualEnd >= Math.max(minGapFrames, STORY_TIMELINE_FPS)) {
    gaps.push(
      buildGap(
        "tail",
        visualEnd,
        audioEndFrame,
        merged[merged.length - 1].nextStableShotId,
        null
      )
    );
  }

  return gaps;
}

/**
 * Finds a blank gap starting right after the given shot (within toleranceFrames).
 */
export function findTrailingVisualGapForShot(
  gaps: readonly TimelineVisualGap[],
  stableShotId: string | null | undefined,
  shotEndFrame: number | null | undefined,
  toleranceFrames = 15
): TimelineVisualGap | null {
  if (!gaps.length) return null;
  if (typeof shotEndFrame === "number" && shotEndFrame >= 0) {
    const byEdge = gaps.find(
      gap =>
        gap.kind !== "leading" &&
        Math.abs(gap.startFrame - shotEndFrame) <= toleranceFrames
    );
    if (byEdge) return byEdge;
  }
  if (stableShotId) {
    const byOwner = gaps.find(
      gap => gap.kind !== "leading" && gap.prevStableShotId === stableShotId
    );
    if (byOwner) return byOwner;
  }
  return null;
}
