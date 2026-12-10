import { describe, expect, it } from "vitest";
import { projectionFrameToStoryFrame } from "./editionTimeline";

const projection = [
  { stableShotId: "book-shot-21-a", timelineStartFrame: 0, durationFrames: 300 },
  { stableShotId: "book-shot-21-b", timelineStartFrame: 300, durationFrames: 240 },
];
const story = [
  { stableShotId: "publishing-v1-1", timelineStartFrame: 0, durationFrames: 600 },
  { stableShotId: "book-shot-21-a", timelineStartFrame: 6180, durationFrames: 330 },
  { stableShotId: "book-shot-21-b", timelineStartFrame: 6510, durationFrames: 240 },
];

describe("投影播放头映射到故事时间线", () => {
  it("按 stableShotId 映射同镜内偏移", () => {
    expect(projectionFrameToStoryFrame({ projectionFrame: 0, projectionItems: projection, storyItems: story })).toBe(6180);
    expect(projectionFrameToStoryFrame({ projectionFrame: 60, projectionItems: projection, storyItems: story })).toBe(6240);
    expect(projectionFrameToStoryFrame({ projectionFrame: 360, projectionItems: projection, storyItems: story })).toBe(6570);
  });

  it("投影用 moduleId、故事用 book-shot-前缀时也能唯一匹配", () => {
    const mapped = projectionFrameToStoryFrame({
      projectionFrame: 60,
      projectionItems: [{ stableShotId: "bc92ec5b-eb17", timelineStartFrame: 0, durationFrames: 300 }],
      storyItems: [
        { stableShotId: "book-shot-21-bc92ec5b-eb17", timelineStartFrame: 6180, durationFrames: 330 },
        { stableShotId: "book-shot-49-bc92ec5b-eb17", timelineStartFrame: 0, durationFrames: 90 },
      ],
    });
    expect(mapped).toBeNull();
    expect(projectionFrameToStoryFrame({
      projectionFrame: 60,
      projectionItems: [{ stableShotId: "bc92ec5b-eb17", timelineStartFrame: 0, durationFrames: 300 }],
      storyItems: [{ stableShotId: "book-shot-21-bc92ec5b-eb17", timelineStartFrame: 6180, durationFrames: 330 }],
    })).toBe(6240);
  });

  it("投影带 edition- 前缀时按去掉前缀后的同一镜匹配", () => {
    expect(projectionFrameToStoryFrame({
      projectionFrame: 574,
      projectionItems: [
        { stableShotId: "edition-book-shot-21-f14efdf3", timelineStartFrame: 540, durationFrames: 300 },
      ],
      storyItems: [
        { stableShotId: "book-shot-21-f14efdf3", timelineStartFrame: 6510, durationFrames: 270 },
      ],
    })).toBe(6544);
  });

  it("映射不到同一镜时返回 null，不猜", () => {
    expect(projectionFrameToStoryFrame({ projectionFrame: 100, projectionItems: [{ stableShotId: "edition-9", timelineStartFrame: 0, durationFrames: 90 }], storyItems: story })).toBeNull();
    expect(projectionFrameToStoryFrame({ projectionFrame: 9999, projectionItems: projection, storyItems: story })).toBeNull();
  });

  it("偏移不越过故事那一镜的结尾", () => {
    expect(projectionFrameToStoryFrame({ projectionFrame: 200, projectionItems: projection, storyItems: [{ stableShotId: "book-shot-21-a", timelineStartFrame: 6180, durationFrames: 120 }] })).toBe(6299);
  });
});
