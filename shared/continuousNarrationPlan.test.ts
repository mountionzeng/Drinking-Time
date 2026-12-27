import { describe, expect, it } from "vitest";
import {
  DEFAULT_NARRATION_FADE_IN_FRAMES,
  DEFAULT_NARRATION_FADE_OUT_FRAMES,
  planContinuousNarration,
} from "./continuousNarrationPlan";

describe("planContinuousNarration", () => {
  it("merges adjacent short shots into one unbroken L-cut phrase and aligns cues inside it", () => {
    const plan = planContinuousNarration({
      lines: [
        { stableShotId: "s1", text: "第一句话。", srcStartSec: 0.2, srcEndSec: 2.2 },
        { stableShotId: "s2", text: "第二句话接得很紧。", srcStartSec: 2.5, srcEndSec: 4.6 },
      ],
      shots: [
        { stableShotId: "s1", startFrame: 0, endFrame: 90, durationFrames: 90 },
        { stableShotId: "s2", startFrame: 90, endFrame: 210, durationFrames: 120 },
      ],
      silences: [{ startSec: 2.2, endSec: 2.5 }],
      options: { audioDurationFrames: 150, idPrefix: "t1" },
    });

    expect(plan.phrases).toHaveLength(1);
    expect(plan.phrases[0]).toMatchObject({
      sourceInFrame: 0,
      sourceOutFrame: 150,
      fadeInFrames: DEFAULT_NARRATION_FADE_IN_FRAMES,
      fadeOutFrames: DEFAULT_NARRATION_FADE_OUT_FRAMES,
      lineIndices: [0, 1],
    });
    expect(plan.cues).toHaveLength(2);
    expect(plan.cues[0].bindingId).toBe(plan.phrases[0].bindingId);
    expect(plan.cues[1].bindingId).toBe(plan.phrases[0].bindingId);
    expect(plan.cues[0].startFrame).toBe(plan.phrases[0].timelineStartFrame + 6);
    expect(plan.cues[1].startFrame).toBeGreaterThanOrEqual(
      plan.cues[0].startFrame + plan.cues[0].durationFrames
    );
  });

  it("splits separated shots strictly at measured silences and avoids video cut boundaries", () => {
    const plan = planContinuousNarration({
      lines: [
        { stableShotId: "s1", text: "开场。", srcStartSec: 0.1, srcEndSec: 2.0 },
        { stableShotId: "s2", text: "很久以后的转折。", srcStartSec: 2.8, srcEndSec: 5.5 },
      ],
      shots: [
        { stableShotId: "s1", startFrame: 0, endFrame: 300, durationFrames: 300 },
        { stableShotId: "s2", startFrame: 300, endFrame: 600, durationFrames: 300 },
      ],
      silences: [
        { startSec: 2.0, endSec: 2.1 },
        { startSec: 2.25, endSec: 2.75 }, // widest silence (0.5s), midpoint 2.5s = frame 75
      ],
      options: { audioDurationFrames: 180, idPrefix: "t2" },
    });

    expect(plan.phrases).toHaveLength(2);
    // Split lands at midpoint of widest silence (2.5s -> 75f)
    expect(plan.phrases[0].sourceOutFrame).toBe(75);
    expect(plan.phrases[1].sourceInFrame).toBe(75);
    // Second phrase uses J-cut lead (24f before frame 300 = 276f), NOT on the cut boundary
    expect(plan.phrases[1].timelineStartFrame).toBe(276);
    expect(Math.abs(plan.phrases[1].timelineStartFrame - 300)).toBeGreaterThanOrEqual(6);
  });

  it("never places phrase start within +/-5 frames of an internal video cut", () => {
    const plan = planContinuousNarration({
      lines: [
        { stableShotId: "s1", text: "第一段。", srcStartSec: 0.1, srcEndSec: 5.0 },
        { stableShotId: "s2", text: "第二段。", srcStartSec: 5.6, srcEndSec: 8.5 },
      ],
      shots: [
        { stableShotId: "s1", startFrame: 0, endFrame: 150, durationFrames: 150 },
        { stableShotId: "s2", startFrame: 150, endFrame: 300, durationFrames: 150 },
        { stableShotId: "s3", startFrame: 300, endFrame: 500, durationFrames: 200 },
      ],
      silences: [{ startSec: 5.0, endSec: 5.6 }],
      options: { audioDurationFrames: 270, minGapFrames: 14, jCutLeadFrames: 0 },
    });

    const cuts = [150, 300];
    for (const phrase of plan.phrases) {
      for (const cut of cuts) {
        expect(Math.abs(phrase.timelineStartFrame - cut)).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it("compresses opening lead and slack gaps to prevent trailing black-screen overhang", () => {
    const plan = planContinuousNarration({
      lines: [
        { stableShotId: "s1", text: "一。", srcStartSec: 0.1, srcEndSec: 2.0 },
        { stableShotId: "s2", text: "二。", srcStartSec: 2.6, srcEndSec: 5.5 },
      ],
      shots: [
        { stableShotId: "s1", startFrame: 0, endFrame: 120, durationFrames: 120 },
        { stableShotId: "s2", startFrame: 120, endFrame: 210, durationFrames: 90 },
      ],
      silences: [{ startSec: 2.0, endSec: 2.6 }],
      options: { audioDurationFrames: 170, tailMarginFrames: 12 },
    });

    expect(plan.totalSpeechEndFrame).toBeLessThanOrEqual(210);
  });
});
