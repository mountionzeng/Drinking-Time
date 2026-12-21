import type { StoryTimelineVisualClip } from "./storyMaterial";

export type BookPacingCue = { startSec: number; text: string };
export type BookPacingSegment = {
  sourceStartSec: number;
  sourceEndSec: number;
  playbackRate: number;
};

const MIN_BOOK_PACING_RATE = 0.5;
const MAX_BOOK_PACING_RATE = 2;

export function bookPlaybackRateAtSourceTime(
  segments: BookPacingSegment[] | undefined,
  sourceTimeSec: number,
  fallbackRate = 1
) {
  return segments?.find(segment =>
    sourceTimeSec >= segment.sourceStartSec &&
    sourceTimeSec < segment.sourceEndSec
  )?.playbackRate ?? fallbackRate;
}

export const BOOK_PACING_CLIP_ID_PREFIX = "book-pacing:";

export function isBookPacingVisualClip(
  clip: Pick<StoryTimelineVisualClip, "id">
): boolean {
  return clip.id.startsWith(BOOK_PACING_CLIP_ID_PREFIX);
}

/**
 * Translate authored subtitle boundaries onto source-video cuts. The subtitles
 * remain fixed on the timeline while each source segment receives its own rate.
 */
export function matchBookVideoToCues(input: {
  takeId: number;
  stableShotId: string;
  videoUrl: string;
  label: string;
  sourceDurationSec: number;
  targetDurationSec: number;
  sourceCutsSec: number[];
  cues: BookPacingCue[];
}): StoryTimelineVisualClip[] | null {
  const { sourceDurationSec, targetDurationSec } = input;
  if (
    !Number.isFinite(sourceDurationSec) ||
    !Number.isFinite(targetDurationSec) ||
    sourceDurationSec <= 0 ||
    targetDurationSec <= 0
  )
    return null;

  const candidateSourceCuts = input.sourceCutsSec.filter(
    value =>
      Number.isFinite(value) &&
      value > 0.05 &&
      value < sourceDurationSec - 0.05
  ).sort((left, right) => left - right);
  const cueCuts = input.cues
    .filter(cue => cue.text.trim())
    .map(cue => cue.startSec)
    .filter(
      (value, index, values) =>
        index > 0 &&
        Number.isFinite(value) &&
        value > 0 &&
        value < targetDurationSec &&
        value > values[index - 1]
    );
  const matchedCuts =
    candidateSourceCuts.length === cueCuts.length ? cueCuts : [];
  const sourceCuts = matchedCuts.length ? candidateSourceCuts : [];
  const sourceEdges = [0, ...sourceCuts, sourceDurationSec];
  const targetEdges = [0, ...matchedCuts, targetDurationSec];
  const clips: StoryTimelineVisualClip[] = [];

  for (let index = 0; index < sourceEdges.length - 1; index++) {
    const sourceStartSec = sourceEdges[index];
    const sourceEndSec = sourceEdges[index + 1];
    const offsetMs = Math.round(targetEdges[index] * 1000);
    const durationMs =
      Math.round(targetEdges[index + 1] * 1000) - offsetMs;
    const sourceSpan = sourceEndSec - sourceStartSec;
    const targetSpan = durationMs / 1000;
    const playbackRate = sourceSpan / targetSpan;
    if (
      sourceSpan <= 0 ||
      targetSpan <= 0 ||
      !Number.isFinite(playbackRate) ||
      playbackRate < MIN_BOOK_PACING_RATE ||
      playbackRate > MAX_BOOK_PACING_RATE
    )
      return null;
    clips.push({
      id: `${BOOK_PACING_CLIP_ID_PREFIX}${input.takeId}:${index}`,
      takeId: input.takeId,
      rangeId: 0,
      sourceStableShotId: input.stableShotId,
      videoUrl: input.videoUrl,
      label: input.label,
      sourceStartSec,
      sourceEndSec,
      offsetMs,
      durationMs,
      effects: { playbackRate, reverse: false, volume: 1, muted: false },
      visualLayer: 0,
    });
  }
  if (
    clips.length === 1 &&
    Math.abs(clips[0].effects!.playbackRate - 1) < 0.01
  )
    return null;
  return clips;
}
