import { describe, expect, it } from "vitest";
import { locateTimelineFeedback } from "./timelineFeedbackLocation";

const snapshot = {
  storyId: 1226,
  version: 107,
  playing: false,
  positionMs: 63000,
  totalMs: 226000,
  range: null,
  hidden: [],
  rows: [
    {
      shotNo: 8,
      stableShotId: "publishing-v1-790fe29a1b6a6286c71f",
      startFrame: 1890,
      durationFrames: 270,
      startMs: 63000,
      endMs: 72000,
    },
  ],
  cues: [],
};

describe("locateTimelineFeedback does not hijack A/B/C conversational edits", () => {
  it("returns null for B shot pace edit '第8镜画面放慢一点，和旁白对齐'", () => {
    expect(
      locateTimelineFeedback("第8镜画面放慢一点，和旁白对齐", snapshot as any)
    ).toBeNull();
  });

  it("returns null for A timestamp bridge edit and C music regeneration edit", () => {
    expect(
      locateTimelineFeedback(
        "在93秒那里加一句承接，把两个名字放到最后",
        snapshot as any
      )
    ).toBeNull();
    expect(
      locateTimelineFeedback(
        "背景音乐太单调，换一版更有层次的",
        snapshot as any
      )
    ).toBeNull();
  });
});
