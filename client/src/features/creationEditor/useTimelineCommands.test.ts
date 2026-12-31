import { describe, expect, it, vi } from "vitest";
import {
  mergeTimelineIntoStoryMaterial,
  replayVisualOperationOnce,
} from "./useTimelineCommands";
import type { StoryMaterialState, TimelineDocument } from "@shared/storyMaterial";

describe("visual operation transport replay", () => {
  it("replays one thrown/unknown response with the same invocation", async () => {
    const invoke = vi
      .fn()
      .mockRejectedValueOnce(new Error("connection reset after commit"))
      .mockResolvedValueOnce({
        status: "ok",
        receipt: { operationId: "same" },
      });
    await expect(replayVisualOperationOnce(invoke)).resolves.toMatchObject({
      status: "ok",
    });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("does not replay a resolved business rejection", async () => {
    const invoke = vi
      .fn()
      .mockResolvedValue({ status: "error", error: "invalid" });
    await expect(replayVisualOperationOnce(invoke)).resolves.toMatchObject({
      status: "error",
    });
    expect(invoke).toHaveBeenCalledOnce();
  });

  it("is bounded to one replay", async () => {
    const invoke = vi.fn().mockRejectedValue(new Error("offline"));
    await expect(replayVisualOperationOnce(invoke)).rejects.toThrow("offline");
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});

describe("mergeTimelineIntoStoryMaterial", () => {
  it("updates timeline, shot timelineItem, and derived currentVideo in place without refetching", () => {
    const transform = { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0 };
    const takeA = { id: 101, status: "available", videoUrl: "/api/videos/take-101.mp4", isTimelineSelected: false, isStale: false };
    const takeB = { id: 102, status: "available", videoUrl: "/api/videos/take-102.mp4", isTimelineSelected: false, isStale: false };
    const prev = {
      storyId: 1,
      timeline: { storyId: 1, version: 1, items: [] },
      shots: [
        {
          stableShotId: "sh-01",
          shotNo: 1,
          timelineItem: null,
          videoTakes: [takeA, takeB],
          currentVideo: null,
        },
      ],
    } as unknown as StoryMaterialState;
    const nextTimeline: TimelineDocument = {
      storyId: 1,
      version: 2,
      items: [
        {
          stableShotId: "sh-01",
          included: true,
          position: 0,
          plannedDurationMs: 3000,
          durationFrames: 90,
          timelineStartFrame: 0,
          transform,
          primaryVideoEdit: {
            takeId: 102,
            sourceStartSec: 0,
            sourceEndSec: 3,
            effects: { playbackRate: 1, reverse: false, volume: 1, muted: false },
          },
        },
      ],
    };
    const merged = mergeTimelineIntoStoryMaterial(prev, nextTimeline);
    expect(merged.timeline.version).toBe(2);
    expect(merged.shots[0].timelineItem?.primaryVideoEdit?.takeId).toBe(102);
    expect(merged.shots[0].currentVideo?.id).toBe(102);
  });
});
