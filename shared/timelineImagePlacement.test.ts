import { describe, expect, it } from "vitest";
import type { StoryTimelineItem } from "./storyMaterial";
import {
  parseInsertBlankShotBetweenIntent,
  parseVideoImageShotPlacementIntent,
  resolveVideoImageShotPlacement,
} from "./timelineImagePlacement";
import { detectTimelineVisualGaps } from "./timelineVisualGaps";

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

function makeItem(
  id: string,
  pos: number,
  startFrame: number,
  durationFrames: number
): StoryTimelineItem {
  return {
    stableShotId: id,
    included: true,
    position: pos,
    plannedDurationMs: Math.round((durationFrames / 30) * 1000),
    durationFrames,
    timelineStartFrame: startFrame,
    transform: T,
  };
}

describe("timelineImagePlacement", () => {
  it("parses single-image placement between two shots and ignores edit/video intents", () => {
    expect(
      parseVideoImageShotPlacementIntent(
        "[[ref:image:2712]] 这张图放在02和03之间",
        [2712]
      )
    ).toMatchObject({
      imageId: 2712,
      placement: { kind: "between", leftShotNo: 2, rightShotNo: 3 },
    });

    expect(
      parseVideoImageShotPlacementIntent(
        "把这张图放到第8镜后面",
        [2712]
      )
    ).toMatchObject({
      imageId: 2712,
      placement: { kind: "after", shotNo: 8 },
    });

    expect(
      parseVideoImageShotPlacementIntent(
        "[[ref:image:2712]] 放进后面的空白",
        [2712]
      )
    ).toMatchObject({
      imageId: 2712,
      placement: { kind: "into_gap" },
    });

    // Must not hijack image edits, book placements, or immediate video generation
    expect(
      parseVideoImageShotPlacementIntent(
        "[[ref:image:2712]] 把这张图放进书稿",
        [2712]
      )
    ).toBeNull();
    expect(
      parseVideoImageShotPlacementIntent(
        "[[ref:image:2712]] 我希望就这个角度开始制作后面的镜头",
        [2712]
      )
    ).toBeNull();
    expect(
      parseVideoImageShotPlacementIntent(
        "[[ref:image:2712]] 放到02后面并改成夜景",
        [2712]
      )
    ).toBeNull();
  });

  it("fills existing blank gap without rippling, and ripples when adjacent shots touch", () => {
    const shots = [
      { shotNo: 1, stableShotId: "s1" },
      { shotNo: 2, stableShotId: "s2" },
      { shotNo: 3, stableShotId: "s3" },
    ];

    const itemsWithGap = [
      makeItem("s1", 0, 0, 200),
      makeItem("s2", 1, 200, 150), // ends 350
      makeItem("s3", 2, 440, 150), // starts 440 -> 90f gap
    ];
    const gaps = detectTimelineVisualGaps({ items: itemsWithGap, minGapFrames: 15 });
    const intent = parseVideoImageShotPlacementIntent("这张图放在02和03之间", [2712])!;
    const filled = resolveVideoImageShotPlacement({
      intent,
      items: itemsWithGap,
      shots,
      gaps,
    });
    expect(filled).toMatchObject({
      anchorStableShotId: "s2",
      timelineFrame: 350,
      durationFrames: 90,
      rippleFollowingItems: false,
      filledExistingGap: true,
    });

    const itemsTouching = [
      makeItem("s1", 0, 0, 200),
      makeItem("s2", 1, 200, 150), // ends 350
      makeItem("s3", 2, 350, 150), // starts 350 -> touching
    ];
    const rippled = resolveVideoImageShotPlacement({
      intent,
      items: itemsTouching,
      shots,
      gaps: [],
    });
    expect(rippled).toMatchObject({
      anchorStableShotId: "s2",
      timelineFrame: 350,
      durationFrames: 90,
      rippleFollowingItems: true,
      filledExistingGap: false,
    });
  });

  it("parses no-image between-shot insertion commands cleanly", () => {
    expect(
      parseInsertBlankShotBetweenIntent("咱们实际上是要在08和09之间再加一个镜头", [])
    ).toMatchObject({
      placement: { kind: "between", leftShotNo: 8, rightShotNo: 9 },
    });
    expect(
      parseInsertBlankShotBetweenIntent("在02和03之间再加一个镜头", [])
    ).toMatchObject({
      placement: { kind: "between", leftShotNo: 2, rightShotNo: 3 },
    });
    expect(
      parseInsertBlankShotBetweenIntent("把这张图放在02和03之间", [2712])
    ).toBeNull();
  });

  it("supports contextual single-image shot placement and Chinese separators", () => {
    expect(
      parseVideoImageShotPlacementIntent("[[ref:image:2712]] 这张图放在2、3之间", [2712])
    ).toMatchObject({
      imageId: 2712,
      placement: { kind: "between", leftShotNo: 2, rightShotNo: 3 },
    });
    expect(
      parseVideoImageShotPlacementIntent(
        "[[ref:image:2712]] 把这张图放上去单独作为一个镜头",
        [2712]
      )
    ).toMatchObject({
      imageId: 2712,
      placement: { kind: "at_context" },
    });
    const resolved = resolveVideoImageShotPlacement({
      intent: parseVideoImageShotPlacementIntent(
        "[[ref:image:2712]] 把这张图放上去单独作为一个镜头",
        [2712]
      )!,
      items: [makeItem("s1", 0, 0, 120), makeItem("s2", 1, 120, 120)],
      shots: [
        { shotNo: 1, stableShotId: "s1" },
        { shotNo: 2, stableShotId: "s2" },
      ],
      gaps: [],
      playheadFrame: 60,
    });
    expect(resolved).toMatchObject({
      anchorStableShotId: "s1",
      timelineFrame: 120,
      durationFrames: 90,
      rippleFollowingItems: true,
    });
  });

  it("recognizes no-shot-number blank-gap insertion even when user mentions deleting the old clip", () => {
    const intent = parseInsertBlankShotBetweenIntent(
      "我已经删掉了，这个地方是空白的，所以我现在需要的是直接在这个空白处加一个镜头",
      []
    );
    expect(intent).toMatchObject({
      placement: { kind: "into_gap", shotNo: null },
    });

    const items = [
      {
        ...makeItem("sh08", 0, 783, 270),
        visualClipsReplacePrimary: true,
        visualClips: [
          {
            id: "c8",
            takeId: 1793,
            rangeId: 1,
            sourceStableShotId: "sh08",
            videoUrl: "/v.mp4",
            visualLayer: 0,
            sourceStartSec: 5.63,
            sourceEndSec: 9,
            offsetMs: 33,
            durationMs: 3367,
            effects: { playbackRate: 1, reverse: false, volume: 1, muted: true, motionPreset: null },
            transform: T,
          },
        ],
      },
      makeItem("sh09", 1, 1031, 222),
    ] as StoryTimelineItem[];
    const gaps = detectTimelineVisualGaps({ items, minGapFrames: 15 });
    const resolved = resolveVideoImageShotPlacement({
      intent: { imageId: 0, placement: intent!.placement, instruction: intent!.instruction },
      items,
      shots: [
        { shotNo: 8, stableShotId: "sh08" },
        { shotNo: 9, stableShotId: "sh09" },
      ],
      gaps,
      playheadFrame: 930,
    });
    expect(resolved).toMatchObject({
      anchorStableShotId: "sh08",
      timelineFrame: 885,
      durationFrames: 146,
      rippleFollowingItems: false,
      filledExistingGap: true,
    });
  });
});
