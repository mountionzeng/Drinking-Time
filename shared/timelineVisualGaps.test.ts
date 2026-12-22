import { describe, expect, it } from "vitest";
import type { StoryTimelineItem } from "./storyMaterial";
import {
  detectTimelineVisualGaps,
  findTrailingVisualGapForShot,
} from "./timelineVisualGaps";

const T = {
  cropX: 0,
  cropY: 0,
  cropWidth: 1,
  cropHeight: 1,
  zoom: 1,
  panX: 0,
  panY: 0,
  rotationDeg: 0,
  flipX: false,
  flipY: false,
};

function item(
  id: string,
  pos: number,
  startFrame: number,
  durationFrames: number,
  extra?: Partial<StoryTimelineItem>
): StoryTimelineItem {
  return {
    stableShotId: id,
    included: true,
    position: pos,
    plannedDurationMs: Math.round((durationFrames / 30) * 1000),
    durationFrames,
    timelineStartFrame: startFrame,
    transform: T,
    ...extra,
  };
}

describe("timelineVisualGaps", () => {
  it("detects mid-timeline gaps and attaches uncovered subtitles and narration", () => {
    const items = [
      item("s2", 0, 0, 512),
      item("s3", 1, 512, 124), // ends 636 (21.2s)
      item("s4", 2, 722, 118), // starts 722 (24.07s) -> 86f gap (2.9s)
      item("s8", 3, 1408, 300, {
        // multi-segment video replacing primary
        visualClipsReplacePrimary: true,
        visualClips: [
          {
            id: "seg-1",
            takeId: 1782,
            rangeId: 0,
            sourceStableShotId: "s8",
            label: "段1",
            videoUrl: "/1782.mp4",
            offsetMs: 0,
            durationMs: 5000,
            sourceStartSec: 0,
            sourceEndSec: 5,
            visualLayer: 0,
          },
          {
            id: "seg-2",
            takeId: 1783,
            rangeId: 0,
            sourceStableShotId: "s8",
            label: "段2",
            videoUrl: "/1783.mp4",
            offsetMs: 5000,
            durationMs: 5000,
            sourceStartSec: 0,
            sourceEndSec: 5,
            visualLayer: 0,
          },
        ],
      }), // 1408..1708 (46.9s..56.9s)
      item("s9", 4, 2040, 300), // 2040..2340 (68.0s..78.0s)
    ];

    const gaps = detectTimelineVisualGaps({
      items,
      subtitleTracks: {
        tracks: [
          {
            id: "c1",
            cues: [
              {
                id: "sub-1",
                startFrame: 1800,
                durationFrames: 83,
                text: "西北城角终于举起了白旗。",
                provenance: { kind: "manual" },
                sourceTextRevision: 1,
                textEdited: false,
                timingEdited: false,
                textRevision: 1,
              },
              {
                id: "sub-2",
                startFrame: 1883,
                durationFrames: 157,
                text: "守军用绳子，从墙头送下来四十多支步枪。",
                provenance: { kind: "manual" },
                sourceTextRevision: 1,
                textEdited: false,
                timingEdited: false,
                textRevision: 1,
              },
            ],
          },
        ],
      },
      audioTracks: {
        tracks: [
          {
            kind: "narration",
            muted: false,
            defaultGain: 1,
            clips: [
              {
                id: "a1-gap",
                assetId: 76,
                timelineStartFrame: 1800,
                sourceInFrame: 0,
                sourceOutFrame: 200,
                durationFrames: 200,
                gain: 1,
                muted: false,
                fadeInFrames: 0,
                fadeOutFrames: 0,
              },
            ],
          },
        ],
      },
      minGapFrames: 30,
    });

    // Between s3..s4, between s4..s8, and between s8..s9
    expect(gaps.map(g => [g.startFrame, g.endFrame])).toEqual([
      [636, 722],
      [840, 1408],
      [1708, 2040],
    ]);

    const s8Gap = findTrailingVisualGapForShot(gaps, "s8", 1708);
    expect(s8Gap).not.toBeNull();
    expect(s8Gap!.startSec).toBe(56.9);
    expect(s8Gap!.endSec).toBe(68);
    expect(s8Gap!.durationSec).toBe(11.1);
    expect(s8Gap!.hasUncoveredNarration).toBe(true);
    expect(s8Gap!.dialogueSummary).toBe(
      "西北城角终于举起了白旗。 守军用绳子，从墙头送下来四十多支步枪。"
    );
  });

  it("ignores intervals covered by an upper-layer V2 shot", () => {
    const items = [
      item("s1", 0, 0, 100, { visualLayer: 0 }),
      item("s2-v2", 1, 100, 150, { visualLayer: 1 }),
      item("s3", 2, 250, 100, { visualLayer: 0 }),
    ];
    expect(detectTimelineVisualGaps({ items, minGapFrames: 30 })).toEqual([]);
  });
});
