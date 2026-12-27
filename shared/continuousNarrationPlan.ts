/**
 * Pure cinema-grade J-cut / L-cut phrase and subtitle planner.
 *
 * Slices one continuous, mastered narration recording cleanly at measured
 * silence midpoints so that:
 * - adjacent lines / short shots flow naturally across video cuts (L-cut)
 * - separated phrases lead slightly into their target visual shot (J-cut)
 * - phrase start boundaries never coincide with video cut boundaries
 * - every C1 subtitle cue aligns strictly to its spoken timestamps inside the
 *   phrase and shares its `speechBindingId`
 * - narration finishes cleanly inside the film when physically possible
 */
export const DEFAULT_NARRATION_FADE_IN_FRAMES = 2;
export const DEFAULT_NARRATION_FADE_OUT_FRAMES = 3;
const FPS = 30;

export type AlignedSpokenLine = {
  stableShotId: string;
  text: string;
  srcStartSec: number;
  srcEndSec: number;
};

export type VisualShotWindow = {
  stableShotId: string;
  startFrame: number;
  endFrame: number;
  durationFrames: number;
};

export type NarrationSilenceSpan = {
  startSec: number;
  endSec: number;
};

export type PlannedNarrationPhrase = {
  clipId: string;
  bindingId: string;
  sourceInFrame: number;
  sourceOutFrame: number;
  timelineStartFrame: number;
  durationFrames: number;
  fadeInFrames: number;
  fadeOutFrames: number;
  lineIndices: number[];
};

export type PlannedSubtitleCue = {
  cueId: string;
  bindingId: string;
  stableShotId: string;
  text: string;
  startFrame: number;
  durationFrames: number;
};

export type ContinuousNarrationPlan = {
  phrases: PlannedNarrationPhrase[];
  cues: PlannedSubtitleCue[];
  totalSpeechEndFrame: number;
};

export type ContinuousNarrationOptions = {
  audioDurationFrames: number;
  openingLeadFrames?: number;
  jCutLeadFrames?: number;
  maxJCutLeadFrames?: number;
  maxContinuousDriftFrames?: number;
  minGapFrames?: number;
  cutAvoidMarginFrames?: number;
  tailMarginFrames?: number;
  idPrefix?: string;
};

function findCutSec(
  prevEndSec: number,
  nextStartSec: number,
  silences: NarrationSilenceSpan[],
  maxSec: number
): number {
  const lo = Math.max(0, prevEndSec - 0.04);
  const hi = Math.min(maxSec, Math.max(lo, nextStartSec + 0.04));
  const candidates = silences
    .map(s => ({
      mid: (s.startSec + s.endSec) / 2,
      width: s.endSec - s.startSec,
    }))
    .filter(c => c.mid >= lo && c.mid <= hi);
  if (candidates.length > 0) {
    // Pick the widest measured silence inside the inter-line gap
    candidates.sort((a, b) => b.width - a.width);
    return candidates[0].mid;
  }
  return Math.max(0, Math.min(maxSec, (prevEndSec + nextStartSec) / 2));
}

function nudgeOffVideoCut(
  candidateFrame: number,
  videoCuts: number[],
  minStart: number,
  margin: number
): number {
  let start = Math.max(minStart, candidateFrame);
  for (const cutF of videoCuts) {
    if (Math.abs(start - cutF) < margin) {
      const early = cutF - 12;
      if (early >= minStart && videoCuts.every(c => Math.abs(early - c) >= margin)) {
        start = early;
      } else {
        start = cutF + 9;
      }
    }
  }
  return Math.max(minStart, start);
}

export function planContinuousNarration(input: {
  lines: AlignedSpokenLine[];
  shots: VisualShotWindow[];
  silences?: NarrationSilenceSpan[];
  options: ContinuousNarrationOptions;
}): ContinuousNarrationPlan {
  const { lines, shots, silences = [], options } = input;
  if (lines.length === 0 || shots.length === 0) {
    return { phrases: [], cues: [], totalSpeechEndFrame: 0 };
  }

  const audioDurationFrames = Math.max(1, Math.round(options.audioDurationFrames));
  const audioDurationSec = audioDurationFrames / FPS;
  const openingLead = options.openingLeadFrames ?? 45;
  const jCutLead = options.jCutLeadFrames ?? 24;
  const maxJCutLead = options.maxJCutLeadFrames ?? 36;
  const maxDrift = options.maxContinuousDriftFrames ?? 45;
  const minGap = options.minGapFrames ?? 14;
  const cutAvoidMargin = options.cutAvoidMarginFrames ?? 6;
  const tailMargin = options.tailMarginFrames ?? 12;
  const idPrefix = options.idPrefix ?? "narr-cont";

  const sortedShots = [...shots].sort((a, b) => a.startFrame - b.startFrame);
  const shotById = new Map(sortedShots.map(s => [s.stableShotId, s]));
  const filmEndFrame = sortedShots[sortedShots.length - 1].endFrame;
  const internalVideoCuts = sortedShots
    .slice(1)
    .map(s => s.startFrame)
    .filter((f, idx, arr) => idx === 0 || f !== arr[idx - 1]);

  // Resolve target shot for each line (by stableShotId, fallback sequentially)
  const lineTargets: VisualShotWindow[] = lines.map((line, i) => {
    const matched = shotById.get(line.stableShotId);
    if (matched) return matched;
    const fallbackIdx = Math.min(
      sortedShots.length - 1,
      Math.floor((i / lines.length) * sortedShots.length)
    );
    return sortedShots[fallbackIdx];
  });

  // Group lines into unbroken phrases; merge across cuts when natural pacing holds
  type GroupDraft = {
    lineIndices: number[];
    sourceInFrame: number;
    sourceOutFrame: number;
    timelineStartFrame: number;
  };

  const groups: GroupDraft[] = [];
  const firstShot = lineTargets[0];
  const firstOpeningOffset = Math.min(
    openingLead,
    Math.floor(Math.max(0, firstShot.durationFrames) * 0.25)
  );
  let curStartFrame = Math.max(0, firstShot.startFrame + firstOpeningOffset);
  let curSrcInFrame = 0;
  let curIndices: number[] = [0];

  for (let i = 1; i < lines.length; i += 1) {
    const prevLine = lines[i - 1];
    const line = lines[i];
    const prevShot = lineTargets[i - 1];
    const targetShot = lineTargets[i];

    const sameShot = targetShot.stableShotId === prevShot.stableShotId;
    const lineStartF = Math.round(line.srcStartSec * FPS);
    const lineEndF = Math.max(lineStartF + 1, Math.round(line.srcEndSec * FPS));
    const projectedStart = curStartFrame + (lineStartF - curSrcInFrame);
    const projectedEnd = curStartFrame + (lineEndF - curSrcInFrame);

    const canFlowContinuously =
      sameShot ||
      (projectedStart >= targetShot.startFrame - maxJCutLead &&
        projectedStart <= targetShot.startFrame + maxDrift &&
        projectedEnd <= targetShot.endFrame + maxDrift);

    if (canFlowContinuously) {
      curIndices.push(i);
      continue;
    }

    // Split cleanly at the widest measured silence midpoint
    const cutSec = findCutSec(prevLine.srcEndSec, line.srcStartSec, silences, audioDurationSec);
    const cutFrame = Math.max(
      curSrcInFrame + 1,
      Math.min(audioDurationFrames - 1, Math.round(cutSec * FPS))
    );
    groups.push({
      lineIndices: curIndices,
      sourceInFrame: curSrcInFrame,
      sourceOutFrame: cutFrame,
      timelineStartFrame: curStartFrame,
    });

    const prevPhraseEnd = curStartFrame + (cutFrame - curSrcInFrame);
    const desiredStart = Math.max(0, targetShot.startFrame - jCutLead);
    const minStart = prevPhraseEnd + minGap;
    curStartFrame = nudgeOffVideoCut(
      Math.max(minStart, desiredStart),
      internalVideoCuts,
      minStart,
      cutAvoidMargin
    );
    curSrcInFrame = cutFrame;
    curIndices = [i];
  }

  // Finalize last phrase
  groups.push({
    lineIndices: curIndices,
    sourceInFrame: curSrcInFrame,
    sourceOutFrame: audioDurationFrames,
    timelineStartFrame: curStartFrame,
  });

  // Ensure phrase 0 also avoids starting right on an internal cut (if it sits later)
  if (groups.length > 0 && internalVideoCuts.length > 0) {
    groups[0].timelineStartFrame = nudgeOffVideoCut(
      groups[0].timelineStartFrame,
      internalVideoCuts,
      0,
      cutAvoidMargin
    );
  }

  // Trailing black-screen guard: if last phrase runs past filmEndFrame - tailMargin,
  // compress inter-phrase gaps (down to 10f) and opening lead (down to 6f) proportionally.
  if (filmEndFrame > 0 && groups.length > 0) {
    const last = groups[groups.length - 1];
    const lastDur = last.sourceOutFrame - last.sourceInFrame;
    let overflow = last.timelineStartFrame + lastDur - (filmEndFrame - tailMargin);

    if (overflow > 0) {
      const hardMinGap = Math.min(minGap, 10);
      // 1) Shift whole chain earlier by trimming opening lead down to 6f
      const leadTrim = Math.min(
        overflow,
        Math.max(0, groups[0].timelineStartFrame - Math.min(6, firstShot.startFrame + 6))
      );
      if (leadTrim > 0 && groups[0].timelineStartFrame - leadTrim >= 0) {
        const shift = Math.min(leadTrim, groups[0].timelineStartFrame);
        for (const g of groups) g.timelineStartFrame -= shift;
        overflow -= shift;
      }

      // 2) Compress slack in inter-phrase gaps from right to left
      if (overflow > 0) {
        for (let k = groups.length - 1; k >= 1 && overflow > 0; k -= 1) {
          const prevEnd =
            groups[k - 1].timelineStartFrame +
            (groups[k - 1].sourceOutFrame - groups[k - 1].sourceInFrame);
          const gap = groups[k].timelineStartFrame - prevEnd;
          const reducible = Math.max(0, gap - hardMinGap);
          if (reducible > 0) {
            const take = Math.min(overflow, reducible);
            for (let m = k; m < groups.length; m += 1) {
              groups[m].timelineStartFrame -= take;
            }
            overflow -= take;
          }
        }
      }

      // Re-apply anti-coincidence guard only where it doesn't recreate overlap
      for (let k = 0; k < groups.length; k += 1) {
        const minStart =
          k === 0
            ? 0
            : groups[k - 1].timelineStartFrame +
              (groups[k - 1].sourceOutFrame - groups[k - 1].sourceInFrame) +
              hardMinGap;
        const nudged = nudgeOffVideoCut(
          groups[k].timelineStartFrame,
          internalVideoCuts,
          minStart,
          cutAvoidMargin
        );
        const dur = groups[k].sourceOutFrame - groups[k].sourceInFrame;
        if (nudged + dur <= filmEndFrame - tailMargin || groups[k].timelineStartFrame + dur > filmEndFrame - tailMargin) {
          groups[k].timelineStartFrame = nudged;
        }
      }
    }
  }

  const phrases: PlannedNarrationPhrase[] = [];
  const cues: PlannedSubtitleCue[] = [];
  let cueCursor = 0;
  let totalSpeechEndFrame = 0;

  groups.forEach((group, groupIdx) => {
    const durationFrames = Math.max(1, group.sourceOutFrame - group.sourceInFrame);
    const bindingId = `${idPrefix}-bind-${groupIdx + 1}`;
    const clipId = `${idPrefix}-clip-${groupIdx + 1}`;
    const fadeInFrames = Math.min(DEFAULT_NARRATION_FADE_IN_FRAMES, Math.floor(durationFrames / 2));
    const fadeOutFrames = Math.min(DEFAULT_NARRATION_FADE_OUT_FRAMES, Math.floor(durationFrames / 2));
    const phraseEnd = group.timelineStartFrame + durationFrames;
    if (phraseEnd > totalSpeechEndFrame) totalSpeechEndFrame = phraseEnd;

    phrases.push({
      clipId,
      bindingId,
      sourceInFrame: group.sourceInFrame,
      sourceOutFrame: group.sourceOutFrame,
      timelineStartFrame: group.timelineStartFrame,
      durationFrames,
      fadeInFrames,
      fadeOutFrames,
      lineIndices: group.lineIndices,
    });

    // Align 1..N subtitle cues strictly to spoken timestamps inside this phrase
    let prevCueEnd = group.timelineStartFrame;
    for (const lineIdx of group.lineIndices) {
      const line = lines[lineIdx];
      const relStart = Math.max(
        0,
        Math.round(line.srcStartSec * FPS) - group.sourceInFrame
      );
      const relEnd = Math.min(
        durationFrames,
        Math.max(relStart + 1, Math.round(line.srcEndSec * FPS) - group.sourceInFrame)
      );
      const startFrame = Math.max(prevCueEnd, group.timelineStartFrame + relStart);
      const endFrame = Math.max(startFrame + 1, Math.min(phraseEnd, group.timelineStartFrame + relEnd));
      cueCursor += 1;
      cues.push({
        cueId: `${idPrefix}-cue-${cueCursor}`,
        bindingId,
        stableShotId: line.stableShotId,
        text: line.text,
        startFrame,
        durationFrames: Math.max(1, endFrame - startFrame),
      });
      prevCueEnd = endFrame;
    }
  });

  return { phrases, cues, totalSpeechEndFrame };
}
