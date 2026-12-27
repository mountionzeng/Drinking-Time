import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_TIMELINE_TRANSFORM,
  DEFAULT_TIMELINE_VIDEO_EFFECTS,
  type StoryTimelineItem,
} from "@shared/storyMaterial";
import type { StoryboardEditShot } from "./views/StoryboardVisualLayerRow";
import {
  applyVisualObjectPlaybackRate,
  applyVisualObjectReverse,
  clampVideoPlaybackRate,
  formatVideoSpeedButtonLabel,
  resolveSelectedVideoPlaybackRate,
  resolveSelectedVideoReverse,
  stepVideoPlaybackRate,
} from "./timelineVideoSpeed";

function makeShot(overrides: Partial<StoryboardEditShot> = {}): StoryboardEditShot {
  return {
    shotNo: 3,
    shotLabel: "03",
    stableShotId: "sh-03",
    posterUrl: null,
    extractedFrames: [],
    timing: {
      stableShotId: "sh-03",
      shotNo: 3,
      position: 2,
      startMs: 10_000,
      endMs: 14_000,
      durationMs: 4_000,
      startFrame: 300,
      durationFrames: 120,
      visualLayer: 0,
      stackOrder: 2,
      anchorFrames: [],
    },
    timelineItem: {
      stableShotId: "sh-03",
      position: 2,
      timelineStartFrame: 300,
      durationFrames: 120,
      included: true,
      plannedDurationMs: 4_000,
      transform: DEFAULT_TIMELINE_TRANSFORM,
      primaryVideoEdit: {
        takeId: 1768,
        sourceStartSec: 0,
        sourceEndSec: 4,
        effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, playbackRate: 1 },
      },
    },
    ...overrides,
  };
}

describe("timelineVideoSpeed", () => {
  it("clamps, steps, and formats playback rate labels", () => {
    expect(clampVideoPlaybackRate(0.1)).toBe(0.25);
    expect(clampVideoPlaybackRate(9)).toBe(4);
    expect(clampVideoPlaybackRate(Number.NaN)).toBe(1);
    expect(stepVideoPlaybackRate(1, 0.05)).toBe(1.05);
    expect(stepVideoPlaybackRate(0.25, -0.05)).toBe(0.25);
    expect(formatVideoSpeedButtonLabel(1)).toBe("倍速");
    expect(formatVideoSpeedButtonLabel(1.25)).toBe("倍速 1.25x");
    expect(formatVideoSpeedButtonLabel(1.5)).toBe("倍速 1.5x");
  });

  it("resolves speed only for video-backed shots and owned video clips", () => {
    const videoShot = makeShot();
    expect(
      resolveSelectedVideoPlaybackRate({
        shots: [videoShot],
        selectedVisualObject: { type: "story-shot", stableShotId: "sh-03", shotNo: 3 },
        targetedShot: videoShot,
      })
    ).toEqual({
      target: { type: "story-shot", stableShotId: "sh-03", shotNo: 3 },
      playbackRate: 1,
    });

    const imageShot = makeShot({
      primaryFrameSource: null,
      timelineItem: {
        ...videoShot.timelineItem!,
        primaryVideoEdit: undefined,
        visualClips: [],
      },
    });
    expect(
      resolveSelectedVideoPlaybackRate({
        shots: [imageShot],
        selectedVisualObject: { type: "story-shot", stableShotId: "sh-03", shotNo: 3 },
        targetedShot: imageShot,
      })
    ).toBeNull();

    expect(
      resolveSelectedVideoPlaybackRate({
        shots: [videoShot],
        selectedVisualObject: { type: "image-clip", clipId: "img-1", ownerStableShotId: "sh-03" },
        targetedShot: videoShot,
      })
    ).toBeNull();

    const segShot = makeShot({
      timelineItem: {
        ...videoShot.timelineItem!,
        visualClipsReplacePrimary: true,
        visualClips: [
          {
            id: "camera-seg:1",
            takeId: 1782,
            rangeId: 1,
            sourceStableShotId: "sh-03",
            videoUrl: "/api/videos/1782.mp4",
            visualLayer: 1,
            label: "段1",
            sourceStartSec: 0,
            sourceEndSec: 5,
            offsetMs: 0,
            durationMs: 5000,
            effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, playbackRate: 1.5 },
            transform: DEFAULT_TIMELINE_TRANSFORM,
          },
        ],
      },
    });
    expect(
      resolveSelectedVideoPlaybackRate({
        shots: [segShot],
        selectedVisualObject: {
          type: "owned-video-clip",
          clipId: "camera-seg:1",
          ownerStableShotId: "sh-03",
        },
        targetedShot: null,
      })
    ).toEqual({
      target: {
        type: "owned-video-clip",
        clipId: "camera-seg:1",
        ownerStableShotId: "sh-03",
      },
      playbackRate: 1.5,
    });
  });

  it("applies playback rate via updateTimelineVideoEdit for primary and owned clips", async () => {
    const updateTimelineVideoEdit = vi.fn().mockResolvedValue(undefined);
    const items: StoryTimelineItem[] = [
      {
        stableShotId: "sh-03",
        position: 0,
        timelineStartFrame: 0,
        durationFrames: 120,
        included: true,
        plannedDurationMs: 4_000,
        transform: DEFAULT_TIMELINE_TRANSFORM,
        primaryVideoEdit: {
          takeId: 1768,
          sourceStartSec: 0,
          sourceEndSec: 4,
          effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, playbackRate: 1 },
        },
      },
      {
        stableShotId: "sh-09",
        position: 1,
        timelineStartFrame: 1500,
        durationFrames: 300,
        included: true,
        plannedDurationMs: 10_000,
        transform: DEFAULT_TIMELINE_TRANSFORM,
        visualClipsReplacePrimary: true,
        visualClips: [
          {
            id: "camera-seg:1",
            takeId: 1782,
            rangeId: 1,
            sourceStableShotId: "sh-09",
            videoUrl: "/api/videos/1782.mp4",
            visualLayer: 1,
            label: "段1",
            sourceStartSec: 0,
            sourceEndSec: 5,
            offsetMs: 0,
            durationMs: 5000,
            effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, playbackRate: 1 },
            transform: DEFAULT_TIMELINE_TRANSFORM,
          },
        ],
      },
    ];

    await applyVisualObjectPlaybackRate({
      target: { type: "story-shot", stableShotId: "sh-03", shotNo: 3 },
      nextRate: 1.5,
      shots: [],
      timelineItems: items,
      updateTimelineVideoEdit,
    });
    expect(updateTimelineVideoEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        stableShotId: "sh-03",
        takeId: 1768,
        clipId: null,
        effects: expect.objectContaining({ playbackRate: 1.5 }),
      })
    );

    await applyVisualObjectPlaybackRate({
      target: { type: "owned-video-clip", clipId: "camera-seg:1", ownerStableShotId: "sh-09" },
      nextRate: 0.75,
      shots: [],
      timelineItems: items,
      updateTimelineVideoEdit,
    });
    expect(updateTimelineVideoEdit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        stableShotId: "sh-09",
        takeId: 1782,
        clipId: "camera-seg:1",
        effects: expect.objectContaining({ playbackRate: 0.75 }),
      })
    );
  });

  it("fills missing transform fields from DEFAULT_TIMELINE_TRANSFORM", async () => {
    const updateTimelineVideoEdit = vi.fn(async () => {});
    const items: StoryTimelineItem[] = [
      {
        stableShotId: "sh-legacy",
        position: 0,
        timelineStartFrame: 0,
        durationFrames: 120,
        included: true,
        plannedDurationMs: 4000,
        transform: { zoom: 1.2 } as unknown as StoryTimelineItem["transform"],
        primaryVideoEdit: {
          takeId: 99,
          sourceStartSec: 0,
          sourceEndSec: 4,
          effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, playbackRate: 1 },
        },
      },
    ];

    await applyVisualObjectPlaybackRate({
      target: { type: "story-shot", stableShotId: "sh-legacy", shotNo: 1 },
      nextRate: 1.25,
      shots: [],
      timelineItems: items,
      updateTimelineVideoEdit,
    });

    expect(updateTimelineVideoEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        transform: {
          ...DEFAULT_TIMELINE_TRANSFORM,
          zoom: 1.2,
        },
      })
    );
  });

  it("resolves and toggles reverse playback while preserving playbackRate and transform", async () => {
    const updateTimelineVideoEdit = vi.fn().mockResolvedValue(undefined);
    const items: StoryTimelineItem[] = [
      {
        stableShotId: "sh-16",
        position: 0,
        timelineStartFrame: 0,
        durationFrames: 150,
        included: true,
        plannedDurationMs: 5000,
        transform: DEFAULT_TIMELINE_TRANSFORM,
        primaryVideoEdit: {
          takeId: 1786,
          sourceStartSec: 0,
          sourceEndSec: 5,
          effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, playbackRate: 1.5, reverse: false },
        },
      },
    ];
    const shot = makeShot({ stableShotId: "sh-16", shotNo: 16, timelineItem: items[0] });
    expect(
      resolveSelectedVideoReverse({
        shots: [shot],
        selectedVisualObject: null,
        targetedShot: shot,
      })
    ).toEqual({
      target: { type: "story-shot", stableShotId: "sh-16", shotNo: 16 },
      reversed: false,
    });
    expect(
      resolveSelectedVideoReverse({
        shots: [shot],
        selectedVisualObject: { type: "image-clip", clipId: "img-1", ownerStableShotId: "sh-16" },
        targetedShot: shot,
      })
    ).toBeNull();

    await applyVisualObjectReverse({
      target: { type: "story-shot", stableShotId: "sh-16", shotNo: 16 },
      nextReverse: true,
      shots: [],
      timelineItems: items,
      updateTimelineVideoEdit,
    });
    expect(updateTimelineVideoEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        stableShotId: "sh-16",
        takeId: 1786,
        effects: expect.objectContaining({ playbackRate: 1.5, reverse: true }),
      })
    );
  });
});
