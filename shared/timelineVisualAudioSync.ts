/**
 * Pure visual-to-audio synchronization planner for Group B (`V1/V2` ↔ `sfx` / `source`).
 *
 * Hard track isolation invariant:
 * - Only `sfx`, `source`, and `ambience` clips that explicitly carry
 *   `linkedVisualSourceId` or `linkedShotId` are ever moved, trimmed, split, or removed.
 * - `narration`, `dialogue`, `music` (and unlinked `ambience`) are NEVER touched here.
 */
import {
  timelineOffsetMsToFrames,
  type StoryTimelineItem,
} from "./storyMaterial";
import {
  MIN_AUDIO_CLIP_FRAMES,
  audioClipEndFrame,
  type AudioClip,
  type AudioTrack,
  type TimelineAudioState,
} from "./timelineAudioModel";
import {
  buildTimelineLayout,
  timelineRowVisualPriority,
  type TimelineLayoutRow,
} from "./timelineLayout";
import { compareVisualPriority } from "./timelineVisualPriority";

export type LinkedVisualTarget =
  | { kind: "shot"; stableShotId: string }
  | { kind: "clip"; clipId: string };

export type VisualAudioSplitHint = {
  sourceStableShotId: string;
  rightStableShotId: string;
  cutFrame: number;
  clipSplit?: { sourceClipId: string; rightClipId: string };
  bindShotToClipSplit?: boolean;
};

type Span = {
  startFrame: number;
  endFrame: number;
};

/** Parse which visual shot or owned clip an audio clip is anchored to. */
export function parseLinkedVisualTarget(
  clip: Pick<AudioClip, "linkedVisualSourceId" | "linkedShotId">
): LinkedVisualTarget | null {
  const visualId = clip.linkedVisualSourceId?.trim();
  if (visualId) {
    if (visualId.startsWith("clip:")) {
      const clipId = visualId.slice("clip:".length).trim();
      if (clipId) return { kind: "clip", clipId };
    }
    if (visualId.startsWith("primary:")) {
      const rest = visualId.slice("primary:".length);
      const sep = rest.indexOf(":take-");
      const stableShotId = (sep >= 0 ? rest.slice(0, sep) : rest).trim();
      if (stableShotId) return { kind: "shot", stableShotId };
    }
  }
  const shotId = clip.linkedShotId?.trim();
  if (shotId) return { kind: "shot", stableShotId: shotId };
  return null;
}

function isVisualSyncedTrack(track: AudioTrack): boolean {
  return track.kind === "sfx" || track.kind === "source" || track.kind === "ambience";
}

function isExplicitlyLinked(clip: AudioClip): boolean {
  return parseLinkedVisualTarget(clip) !== null;
}

function layoutMaps(items: readonly StoryTimelineItem[]): {
  rows: TimelineLayoutRow[];
  shotSpans: Map<string, Span>;
  clipSpans: Map<string, Span>;
} {
  const included = items.filter(item => item && item.included !== false);
  const rows = buildTimelineLayout(included);
  const shotSpans = new Map<string, Span>();
  const clipSpans = new Map<string, Span>();
  for (const row of rows) {
    shotSpans.set(row.item.stableShotId, {
      startFrame: row.startFrame,
      endFrame: row.endFrame,
    });
    for (const vc of row.item.visualClips ?? []) {
      const startFrame = row.startFrame + timelineOffsetMsToFrames(vc.offsetMs);
      const durationFrames = Math.max(1, timelineOffsetMsToFrames(vc.durationMs));
      clipSpans.set(vc.id, {
        startFrame,
        endFrame: startFrame + durationFrames,
      });
    }
  }
  return { rows, shotSpans, clipSpans };
}

function findImplicitHostRow(
  rows: readonly TimelineLayoutRow[],
  clip: AudioClip,
  minOverlapRatio = 0.8
): TimelineLayoutRow | null {
  const clipStart = clip.timelineStartFrame;
  const clipEnd = audioClipEndFrame(clip);
  const clipDur = Math.max(1, clip.durationFrames);
  let best: TimelineLayoutRow | null = null;
  let bestOverlap = 0;
  let bestPriority: ReturnType<typeof timelineRowVisualPriority> | null = null;
  for (const row of rows) {
    const overlap = Math.max(0, Math.min(clipEnd, row.endFrame) - Math.max(clipStart, row.startFrame));
    if (overlap / clipDur < minOverlapRatio) continue;
    const priority = timelineRowVisualPriority(row);
    if (
      !best ||
      compareVisualPriority(priority, bestPriority!) > 0 ||
      (compareVisualPriority(priority, bestPriority!) === 0 && overlap > bestOverlap)
    ) {
      best = row;
      bestOverlap = overlap;
      bestPriority = priority;
    }
  }
  return best;
}

function rebindLinkedVisualIds(
  clip: AudioClip,
  nextTarget: LinkedVisualTarget
): Pick<AudioClip, "linkedVisualSourceId" | "linkedShotId"> {
  if (clip.linkedVisualSourceId) {
    if (nextTarget.kind === "clip") {
      return {
        linkedVisualSourceId: `clip:${nextTarget.clipId}`,
        ...(clip.linkedShotId ? { linkedShotId: clip.linkedShotId } : {}),
      };
    }
    const oldTakeSuffix = (() => {
      const idx = clip.linkedVisualSourceId.indexOf(":take-");
      return idx >= 0 ? clip.linkedVisualSourceId.slice(idx) : "";
    })();
    return {
      linkedVisualSourceId: `primary:${nextTarget.stableShotId}${oldTakeSuffix}`,
      ...(clip.linkedShotId ? { linkedShotId: nextTarget.stableShotId } : {}),
    };
  }
  if (nextTarget.kind === "shot") {
    return { linkedShotId: nextTarget.stableShotId };
  }
  return {
    linkedVisualSourceId: `clip:${nextTarget.clipId}`,
    ...(clip.linkedShotId ? { linkedShotId: clip.linkedShotId } : {}),
  };
}

function clampFades(
  fadeInFrames: number,
  fadeOutFrames: number,
  durationFrames: number
): Pick<AudioClip, "fadeInFrames" | "fadeOutFrames"> {
  return {
    fadeInFrames: Math.min(durationFrames, Math.max(0, fadeInFrames)),
    fadeOutFrames: Math.min(durationFrames, Math.max(0, fadeOutFrames)),
  };
}

function applySpanDeltaToClip(
  clip: AudioClip,
  before: Span,
  after: Span,
  assetDurationFrames?: number
): AudioClip | null {
  const beforeStart = before.startFrame;
  const beforeEnd = before.endFrame;
  const afterStart = after.startFrame;
  const afterEnd = after.endFrame;

  if (afterStart === beforeStart && afterEnd === beforeEnd) return clip;

  // Detect head-trim (start moved later while end stayed fixed).
  const isHeadTrim = afterStart > beforeStart && afterEnd === beforeEnd;
  if (isHeadTrim) {
    const clipStart = clip.timelineStartFrame;
    const clipEnd = audioClipEndFrame(clip);
    if (clipEnd <= afterStart) return null;
    if (clipStart < afterStart) {
      const cut = afterStart - clipStart;
      const nextSourceIn = clip.sourceInFrame + cut;
      const nextDuration = clip.sourceOutFrame - nextSourceIn;
      if (nextDuration < MIN_AUDIO_CLIP_FRAMES) return null;
      return {
        ...clip,
        timelineStartFrame: afterStart,
        sourceInFrame: nextSourceIn,
        durationFrames: nextDuration,
        ...clampFades(clip.fadeInFrames, clip.fadeOutFrames, nextDuration),
      };
    }
    return clip;
  }

  // Detect head-extend (start moved earlier while end stayed fixed).
  // Never shift the clip earlier when the video tail stayed fixed; only reveal
  // previously head-trimmed source audio when the clip was flush with beforeStart.
  const isHeadExtend = afterStart < beforeStart && afterEnd === beforeEnd;
  if (isHeadExtend) {
    if (clip.timelineStartFrame === beforeStart && clip.sourceInFrame > 0) {
      const reveal = Math.min(clip.sourceInFrame, beforeStart - afterStart);
      if (reveal > 0) {
        const nextSourceIn = clip.sourceInFrame - reveal;
        const nextDuration = clip.sourceOutFrame - nextSourceIn;
        return {
          ...clip,
          timelineStartFrame: clip.timelineStartFrame - reveal,
          sourceInFrame: nextSourceIn,
          durationFrames: nextDuration,
          ...clampFades(clip.fadeInFrames, clip.fadeOutFrames, nextDuration),
        };
      }
    }
    return clip;
  }

  // Move by start delta, then trim or reveal tail when duration changed.
  const shift = afterStart - beforeStart;
  const shiftedStart = Math.max(0, clip.timelineStartFrame + shift);
  const nextSourceIn = clip.sourceInFrame;
  let nextSourceOut = clip.sourceOutFrame;
  const nextStart = shiftedStart;

  if (shiftedStart >= afterEnd) return null;
  const afterDur = Math.max(0, afterEnd - afterStart);
  const beforeDur = Math.max(0, beforeEnd - beforeStart);
  if (afterDur < beforeDur) {
    const shiftedEnd = nextStart + (nextSourceOut - nextSourceIn);
    if (shiftedEnd > afterEnd) {
      const tailCut = shiftedEnd - afterEnd;
      nextSourceOut = nextSourceOut - tailCut;
    }
  } else if (
    afterDur > beforeDur &&
    assetDurationFrames !== undefined &&
    Math.abs(audioClipEndFrame(clip) - beforeEnd) <= 1
  ) {
    const maxSourceOut = Math.min(
      Math.max(nextSourceOut, assetDurationFrames),
      nextSourceIn + Math.max(0, afterEnd - nextStart)
    );
    if (maxSourceOut > nextSourceOut) {
      nextSourceOut = maxSourceOut;
    }
  }
  const nextDuration = nextSourceOut - nextSourceIn;
  if (nextDuration < MIN_AUDIO_CLIP_FRAMES) return null;
  return {
    ...clip,
    timelineStartFrame: nextStart,
    sourceInFrame: nextSourceIn,
    sourceOutFrame: nextSourceOut,
    durationFrames: nextDuration,
    ...clampFades(clip.fadeInFrames, clip.fadeOutFrames, nextDuration),
  };
}

/**
 * Synchronize visual-linked audio (`sfx`, `source`, and explicitly linked `ambience`)
 * with a visual timeline change. Leaves `narration`, `dialogue`, and `music` untouched.
 */
export function syncVisualLinkedAudio(input: {
  beforeItems: readonly StoryTimelineItem[];
  afterItems: readonly StoryTimelineItem[];
  audioState: TimelineAudioState;
  splitHint?: VisualAudioSplitHint;
  assetDurationFramesById?: ReadonlyMap<number, number>;
  nextClipId?: () => string;
}): { state: TimelineAudioState; changed: boolean } {
  const before = layoutMaps(input.beforeItems);
  const after = layoutMaps(input.afterItems);
  const split = input.splitHint;
  let splitCounter = 0;
  const mintClipId =
    input.nextClipId ??
    (() => `sfx-split-${++splitCounter}`);

  let changed = false;
  const nextTracks = input.audioState.tracks.map(track => {
    if (!isVisualSyncedTrack(track) || track.clips.length === 0) return track;

    const nextClips: AudioClip[] = [];
    let trackChanged = false;

    for (const clip of track.clips) {
      const explicit = parseLinkedVisualTarget(clip);
      if (track.kind === "ambience" && !explicit) {
        nextClips.push(clip);
        continue;
      }

      let target = explicit;
      let shouldStampImplicitShotId = false;
      if (!target && track.kind === "sfx") {
        const host = findImplicitHostRow(before.rows, clip, 0.5);
        if (host) {
          target = { kind: "shot", stableShotId: host.item.stableShotId };
          shouldStampImplicitShotId = true;
        }
      }
      if (!target) {
        nextClips.push(clip);
        continue;
      }

      // Handle explicit split first (shot split or owned visual-clip split).
      const matchesShotSplit =
        split &&
        target.kind === "shot" &&
        target.stableShotId === split.sourceStableShotId;
      const matchesClipSplit =
        split?.clipSplit &&
        target.kind === "clip" &&
        target.clipId === split.clipSplit.sourceClipId;

      if (split && (matchesShotSplit || matchesClipSplit)) {
        const clipStart = clip.timelineStartFrame;
        const clipEnd = audioClipEndFrame(clip);
        const rebindShotToClips = Boolean(
          split.bindShotToClipSplit && split.clipSplit && matchesShotSplit
        );
        const leftTarget: LinkedVisualTarget | null = rebindShotToClips
          ? { kind: "clip", clipId: split.clipSplit!.sourceClipId }
          : null;
        const rightTarget: LinkedVisualTarget =
          matchesClipSplit || rebindShotToClips
            ? { kind: "clip", clipId: split.clipSplit!.rightClipId }
            : { kind: "shot", stableShotId: split.rightStableShotId };

        if (clipEnd <= split.cutFrame) {
          if (leftTarget) {
            const rebound: AudioClip = {
              ...clip,
              ...rebindLinkedVisualIds(clip, leftTarget),
            };
            nextClips.push(rebound);
            if (rebound.linkedVisualSourceId !== clip.linkedVisualSourceId) {
              trackChanged = true;
            }
          } else {
            nextClips.push(clip);
          }
          continue;
        }
        if (clipStart >= split.cutFrame) {
          const rebound: AudioClip = {
            ...clip,
            ...rebindLinkedVisualIds(clip, rightTarget),
          };
          nextClips.push(rebound);
          if (
            rebound.linkedShotId !== clip.linkedShotId ||
            rebound.linkedVisualSourceId !== clip.linkedVisualSourceId
          ) {
            trackChanged = true;
          }
          continue;
        }
        const offset = split.cutFrame - clipStart;
        const sourceCut = clip.sourceInFrame + offset;
        const leftDuration = offset;
        const rightDuration = clip.durationFrames - offset;
        const left: AudioClip = {
          ...clip,
          sourceOutFrame: sourceCut,
          durationFrames: leftDuration,
          ...clampFades(clip.fadeInFrames, 0, leftDuration),
          ...(leftTarget ? rebindLinkedVisualIds(clip, leftTarget) : {}),
        };
        const right: AudioClip = {
          ...clip,
          id: mintClipId(),
          timelineStartFrame: split.cutFrame,
          sourceInFrame: sourceCut,
          durationFrames: rightDuration,
          ...clampFades(0, clip.fadeOutFrames, rightDuration),
          ...rebindLinkedVisualIds(clip, rightTarget),
        };
        nextClips.push(left, right);
        trackChanged = true;
        continue;
      }

      const beforeSpan =
        target.kind === "clip"
          ? before.clipSpans.get(target.clipId)
          : before.shotSpans.get(target.stableShotId);
      const afterSpan =
        target.kind === "clip"
          ? after.clipSpans.get(target.clipId)
          : after.shotSpans.get(target.stableShotId);

      if (!beforeSpan) {
        nextClips.push(clip);
        continue;
      }
      if (!afterSpan) {
        // Host shot or clip was deleted or excluded from the timeline.
        trackChanged = true;
        continue;
      }
      const assetDurationFrames = input.assetDurationFramesById?.get(clip.assetId);
      const updated = applySpanDeltaToClip(clip, beforeSpan, afterSpan, assetDurationFrames);
      if (!updated) {
        trackChanged = true;
        continue;
      }
      const finalClip =
        shouldStampImplicitShotId &&
        target.kind === "shot" &&
        updated !== clip &&
        !updated.linkedShotId &&
        !updated.linkedVisualSourceId
          ? { ...updated, linkedShotId: target.stableShotId }
          : updated;
      if (
        finalClip.timelineStartFrame !== clip.timelineStartFrame ||
        finalClip.sourceInFrame !== clip.sourceInFrame ||
        finalClip.sourceOutFrame !== clip.sourceOutFrame ||
        finalClip.durationFrames !== clip.durationFrames ||
        finalClip.fadeInFrames !== clip.fadeInFrames ||
        finalClip.fadeOutFrames !== clip.fadeOutFrames ||
        finalClip.linkedShotId !== clip.linkedShotId
      ) {
        trackChanged = true;
      }
      nextClips.push(finalClip);
    }

    if (!trackChanged) return track;
    changed = true;
    return {
      ...track,
      clips: nextClips.sort((a, b) => a.timelineStartFrame - b.timelineStartFrame),
    };
  });

  if (!changed) return { state: input.audioState, changed: false };
  return { state: { tracks: nextTracks }, changed: true };
}

/**
 * Restore only visual-linked audio tracks (`sfx`, `source`, and explicitly
 * linked `ambience` clips) on visual undo, preserving any independent edits
 * made to `narration`, `dialogue`, or `music` in the meantime.
 */
export function restoreVisualLinkedAudioTracks(
  currentAudio: TimelineAudioState,
  beforeAudio: TimelineAudioState
): TimelineAudioState {
  const beforeByKey = new Map<string, AudioTrack>();
  for (const track of beforeAudio.tracks) {
    if (isVisualSyncedTrack(track)) {
      beforeByKey.set(`${track.kind}:${track.id ?? track.kind}`, track);
    }
  }
  return {
    tracks: currentAudio.tracks.map(track => {
      if (!isVisualSyncedTrack(track)) return track;
      const prev = beforeByKey.get(`${track.kind}:${track.id ?? track.kind}`);
      if (!prev) return track;
      if (track.kind === "ambience") {
        const unlinkedCurrent = track.clips.filter(c => !isExplicitlyLinked(c));
        const linkedBefore = prev.clips.filter(c => isExplicitlyLinked(c));
        return {
          ...track,
          clips: [...unlinkedCurrent, ...linkedBefore].sort(
            (a, b) => a.timelineStartFrame - b.timelineStartFrame
          ),
        };
      }
      return prev;
    }),
  };
}

/**
 * Explicitly anchor legacy unlinked `sfx` clips to their covering video shot
 * (`linkedShotId`) and clamp any clip overflowing past its host shot's tail.
 */
export function bindUnlinkedSfxToVideoShots(
  items: readonly StoryTimelineItem[],
  audioState: TimelineAudioState
): { state: TimelineAudioState; changed: boolean; boundCount: number; clampedCount: number } {
  const { rows, shotSpans } = layoutMaps(items);
  let changed = false;
  let boundCount = 0;
  let clampedCount = 0;

  const tracks = audioState.tracks.map(track => {
    if (track.kind !== "sfx" || track.clips.length === 0) return track;
    let trackChanged = false;
    const clips = track.clips.map(clip => {
      let next = clip;
      const existing = parseLinkedVisualTarget(clip);
      let hostShotId = existing?.kind === "shot" ? existing.stableShotId : null;
      if (!existing) {
        const host = findImplicitHostRow(rows, clip, 0.5);
        if (host) {
          hostShotId = host.item.stableShotId;
          next = { ...next, linkedShotId: hostShotId };
          boundCount += 1;
          trackChanged = true;
        }
      }
      if (hostShotId) {
        const span = shotSpans.get(hostShotId);
        if (span) {
          const end = audioClipEndFrame(next);
          if (end > span.endFrame && next.timelineStartFrame < span.endFrame) {
            const nextOut = next.sourceInFrame + (span.endFrame - next.timelineStartFrame);
            if (nextOut - next.sourceInFrame >= MIN_AUDIO_CLIP_FRAMES) {
              next = {
                ...next,
                sourceOutFrame: nextOut,
                durationFrames: nextOut - next.sourceInFrame,
              };
              clampedCount += 1;
              trackChanged = true;
            }
          }
        }
      }
      return next;
    });
    if (!trackChanged) return track;
    changed = true;
    return { ...track, clips };
  });

  return {
    state: changed ? { tracks } : audioState,
    changed,
    boundCount,
    clampedCount,
  };
}
