import { describe, expect, it } from "vitest";
import type { StoryTimelineItem } from "./storyMaterial";
import {
  detectTimelineVisualGaps,
  findTrailingVisualGapForShot,
  findVisualGapAtPlayhead,
  summarizeUncoveredSubtitlesInRange,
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

  it("finds leading, between, and tail visual gaps at the playhead", () => {
    const timings = [
      { stableShotId: "s1", startMs: 3300, endMs: 10000, startFrame: 99, durationFrames: 201 },
      { stableShotId: "s2", startMs: 12000, endMs: 16000, startFrame: 360, durationFrames: 120 },
    ];
    // Leading gap at 0ms and mid-gap
    expect(findVisualGapAtPlayhead({ timings, playheadMs: 0, totalMs: 20000 })).toEqual({
      kind: "leading",
      startFrame: 0,
      endFrame: 99,
      durationFrames: 99,
      beforeStableShotId: null,
      afterStableShotId: "s1",
    });
    expect(findVisualGapAtPlayhead({ timings, playheadMs: 1500, totalMs: 20000 })?.kind).toBe("leading");
    // Between gap
    expect(findVisualGapAtPlayhead({ timings, playheadMs: 11000, totalMs: 20000 })).toEqual({
      kind: "between",
      startFrame: 300,
      endFrame: 360,
      durationFrames: 60,
      beforeStableShotId: "s1",
      afterStableShotId: "s2",
    });
    // Tail gap
    expect(findVisualGapAtPlayhead({ timings, playheadMs: 18000, totalMs: 20000 })).toEqual({
      kind: "tail",
      startFrame: 480,
      endFrame: 600,
      durationFrames: 120,
      beforeStableShotId: "s2",
      afterStableShotId: null,
    });
    // Inside shot returns null
    expect(findVisualGapAtPlayhead({ timings, playheadMs: 5000, totalMs: 20000 })).toBeNull();
    // V2 overlap covers between gap -> returns null
    const overlapped = [
      ...timings,
      { stableShotId: "s1b", startMs: 9500, endMs: 12500, startFrame: 285, durationFrames: 90 },
    ];
    expect(findVisualGapAtPlayhead({ timings: overlapped, playheadMs: 11000, totalMs: 20000 })).toBeNull();
    // Gap smaller than minGapFrames is ignored
    expect(
      findVisualGapAtPlayhead({
        timings: [{ stableShotId: "s1", startMs: 300, endMs: 2000, startFrame: 9, durationFrames: 51 }],
        playheadMs: 100,
      })
    ).toBeNull();
  });

  it("summarizes uncovered subtitles in a frame range", () => {
    const summary = summarizeUncoveredSubtitlesInRange(
      {
        tracks: [
          {
            id: "c1",
            cues: [
              { id: "c-1", startFrame: 10, durationFrames: 40, text: "片头第一句。", provenance: { kind: "manual" }, sourceTextRevision: 1, textEdited: false, timingEdited: false, textRevision: 1 },
              { id: "c-2", startFrame: 60, durationFrames: 40, text: "片头第二句。", provenance: { kind: "manual" }, sourceTextRevision: 1, textEdited: false, timingEdited: false, textRevision: 1 },
              { id: "c-3", startFrame: 120, durationFrames: 40, text: "不在范围内。", provenance: { kind: "manual" }, sourceTextRevision: 1, textEdited: false, timingEdited: false, textRevision: 1 },
            ],
          },
        ],
      },
      0,
      99
    );
    expect(summary).toBe("片头第一句。 片头第二句。");
  });

  it("detects blank gap after a visualClipsReplacePrimary shot whose clip ends before its ghost outer shell", () => {
    const timings = [
      {
        stableShotId: "sh08",
        startMs: 26100,
        endMs: 35100,
        startFrame: 783,
        durationFrames: 270, // ghost shell 783..1053
        visualSpans: [
          {
            startMs: 26133,
            endMs: 29500,
            startFrame: 784,
            endFrame: 885, // actual surviving clip
          },
        ],
      },
      {
        stableShotId: "sh09",
        startMs: 34367,
        endMs: 41767,
        startFrame: 1031,
        durationFrames: 222,
        visualSpans: [
          {
            startMs: 34367,
            endMs: 40667,
            startFrame: 1031,
            endFrame: 1220,
          },
        ],
      },
    ];
    expect(
      findVisualGapAtPlayhead({ timings, playheadMs: 31000, totalMs: 45000 })
    ).toEqual({
      kind: "between",
      startFrame: 885,
      endFrame: 1031,
      durationFrames: 146,
      beforeStableShotId: "sh08",
      afterStableShotId: "sh09",
    });

    // Empty visualSpans (all clips deleted) leaves the whole span blank
    expect(
      findVisualGapAtPlayhead({
        timings: [
          { stableShotId: "s1", startMs: 0, endMs: 3000, startFrame: 0, durationFrames: 90 },
          { stableShotId: "s2", startMs: 3000, endMs: 8000, startFrame: 90, durationFrames: 150, visualSpans: [] },
          { stableShotId: "s3", startMs: 8000, endMs: 11000, startFrame: 240, durationFrames: 90 },
        ],
        playheadMs: 5000,
        totalMs: 12000,
      })
    ).toEqual({
      kind: "between",
      startFrame: 90,
      endFrame: 240,
      durationFrames: 150,
      beforeStableShotId: "s1",
      afterStableShotId: "s3",
    });
  });

  it("detects gap when visualClipsReplacePrimary has no remaining clips", () => {
    const items = [
      {
        stableShotId: "s1",
        included: true,
        position: 0,
        plannedDurationMs: 3000,
        timelineStartFrame: 0,
        durationFrames: 90,
        transform: { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0, rotationDeg: 0, flipX: false, flipY: false },
      },
      {
        stableShotId: "s2-empty",
        included: true,
        position: 1,
        plannedDurationMs: 5000,
        timelineStartFrame: 90,
        durationFrames: 150,
        visualClipsReplacePrimary: true,
        visualClips: [],
        transform: { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0, rotationDeg: 0, flipX: false, flipY: false },
      },
      {
        stableShotId: "s3",
        included: true,
        position: 2,
        plannedDurationMs: 3000,
        timelineStartFrame: 240,
        durationFrames: 90,
        transform: { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0, rotationDeg: 0, flipX: false, flipY: false },
      },
    ] as Parameters<typeof detectTimelineVisualGaps>[0]["items"];
    const gaps = detectTimelineVisualGaps({ items, minGapFrames: 15 });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({
      kind: "between",
      startFrame: 90,
      endFrame: 240,
      durationFrames: 150,
      prevStableShotId: "s1",
      nextStableShotId: "s3",
    });
  });
});
