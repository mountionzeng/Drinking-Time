import { describe, expect, it } from "vitest";
import {
  cameraPlanMatchesFrames,
  estimateShotVideoCameraPlanCost,
  normalizeShotVideoCameraPlan,
  orderedShotVideoFrameIds,
} from "./shotVideoCameraPlan";

describe("shotVideoCameraPlan", () => {
  it("deduplicates ordered frame IDs preserving start -> middle -> end order", () => {
    expect(
      orderedShotVideoFrameIds({
        startImageId: 2755,
        middleImageIds: [2752, 2755, 2754],
        endImageId: 2754,
      })
    ).toEqual([2755, 2752, 2754]);
  });

  it("falls back deterministically so every frame including middle frames is covered", () => {
    // LLM drops middle frame #2752 -> normalize must fall back and cover all 3 frames!
    const plan = normalizeShotVideoCameraPlan(
      {
        sharedSpaceSummary: "test",
        segments: [
          {
            startImageId: 2755,
            endImageId: 2754,
            durationSec: 5,
            prompt: "bad skip",
          },
        ],
      },
      [2755, 2752, 2754],
      8
    );

    expect(plan.segments).toHaveLength(2);
    expect(plan.segments[0]).toMatchObject({
      index: 1,
      startImageId: 2755,
      endImageId: 2752,
      mode: "start_end",
      transitionFromPrev: null,
      durationSec: 4,
    });
    expect(plan.segments[1]).toMatchObject({
      index: 2,
      startImageId: 2754,
      endImageId: null,
      mode: "single_start",
      transitionFromPrev: "cut_on_action",
      durationSec: 4,
    });
    expect(cameraPlanMatchesFrames(plan, [2755, 2752, 2754])).toBe(true);
    expect(cameraPlanMatchesFrames(plan, [2755, 2754])).toBe(false);
  });

  it("accepts a valid AI-authored multi-segment shared-space plan and estimates summed cost", () => {
    const plan = normalizeShotVideoCameraPlan(
      {
        sharedSpaceSummary: "城墙外侧战场与城头垛口构成同一纵深空间，高差约10米。",
        cameraArcSummary: "城下全景推近喊话 → 抬手高点反打切至城头长焦俯拍",
        segments: [
          {
            startImageId: 2755,
            endImageId: 2752,
            mode: "start_end",
            transitionFromPrev: null,
            durationSec: 4,
            vantagePoint: "城下低机位全景 → 近中景",
            objectMotion: "战士冲锋交火，前景士兵转身仰望城头喊话。",
            cameraMotion: "同侧平稳推近并微仰。",
            prompt: "Continuous push-in across battlefield.",
          },
          {
            startImageId: 2754,
            endImageId: null,
            mode: "single_start",
            transitionFromPrev: "cut_on_action",
            durationSec: 4,
            vantagePoint: "城头高机位长焦俯拍",
            objectMotion: "城下士兵持续朝城头嘶吼，烟尘飘散。",
            cameraMotion: "抬手高点动作切镜，长焦轻微推进锁住喊话士兵。",
            prompt: "Reverse telephoto downward shot from parapet.",
          },
        ],
      },
      [2755, 2752, 2754],
      8
    );

    expect(plan.segments).toHaveLength(2);
    expect(plan.sharedSpaceSummary).toContain("高差");
    const eco = estimateShotVideoCameraPlanCost({
      segments: plan.segments,
      renderMode: "economy",
    });
    expect(eco.totalDurationSec).toBe(8);
    expect(eco.segmentCosts).toHaveLength(2);
    expect(eco.totalEstimatedCny).toBeCloseTo(
      eco.segmentCosts[0]! + eco.segmentCosts[1]!,
      2
    );
    expect(eco.label).toContain("算力");
  });
});
