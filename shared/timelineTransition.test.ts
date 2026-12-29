import { describe, expect, it } from "vitest";
import type { StoryTimelineItem } from "./storyMaterial";
import { planTimelineTransitionSet, resolveTimelineTransitions } from "./timelineCommands";
import {
  normalizeTimelineTransition,
  transitionProgress,
  TIMELINE_TRANSITION_KINDS,
} from "./timelineTransition";

function item(
  id: string,
  position: number,
  startFrame: number,
  durationFrames: number,
  extra: Partial<StoryTimelineItem> = {}
): StoryTimelineItem {
  return {
    stableShotId: id,
    included: true,
    position,
    plannedDurationMs: Math.round((durationFrames * 1000) / 30),
    durationFrames,
    timelineStartFrame: startFrame,
    stackOrder: position,
    transform: { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0 },
    ...extra,
  };
}

describe("normalizeTimelineTransition", () => {
  it("offers exactly the five supported kinds", () => {
    expect([...TIMELINE_TRANSITION_KINDS]).toEqual([
      "crossfade",
      "dipBlack",
      "dipWhite",
      "blink",
      "slide",
    ]);
  });

  it("keeps a valid transition and rounds the duration down to an even frame count", () => {
    expect(normalizeTimelineTransition({ kind: "blink", durationFrames: 13 })).toEqual({
      kind: "blink",
      durationFrames: 12,
    });
  });

  it("clamps the duration into 6..60 frames", () => {
    expect(normalizeTimelineTransition({ kind: "slide", durationFrames: 2 })?.durationFrames).toBe(6);
    expect(normalizeTimelineTransition({ kind: "slide", durationFrames: 900 })?.durationFrames).toBe(60);
  });

  it("uses the per-kind default when the duration is missing", () => {
    expect(normalizeTimelineTransition({ kind: "crossfade" })?.durationFrames).toBe(18);
  });

  it("drops unknown kinds and non-objects", () => {
    expect(normalizeTimelineTransition({ kind: "wipe", durationFrames: 12 })).toBeUndefined();
    expect(normalizeTimelineTransition(null)).toBeUndefined();
    expect(normalizeTimelineTransition("crossfade")).toBeUndefined();
  });
});

describe("resolveTimelineTransitions", () => {
  it("resolves a transition on a magnetic join, centred on the boundary", () => {
    const items = [
      item("a", 0, 0, 90),
      item("b", 1, 90, 90, { joinTransition: { kind: "crossfade", durationFrames: 18 } }),
    ];
    expect(resolveTimelineTransitions(items)).toEqual([
      {
        leftStableShotId: "a",
        rightStableShotId: "b",
        boundaryFrame: 90,
        kind: "crossfade",
        durationFrames: 18,
      },
    ]);
  });

  it("ignores a transition when the shots do not touch", () => {
    const items = [
      item("a", 0, 0, 90),
      item("b", 1, 120, 90, { joinTransition: { kind: "crossfade", durationFrames: 18 } }),
    ];
    expect(resolveTimelineTransitions(items)).toEqual([]);
  });

  it("ignores a transition when the join was detached", () => {
    const items = [
      item("a", 0, 0, 90),
      item("b", 1, 90, 90, {
        detachedFromPreviousShotId: "a",
        joinTransition: { kind: "crossfade", durationFrames: 18 },
      }),
    ];
    expect(resolveTimelineTransitions(items)).toEqual([]);
  });

  it("shortens the transition so it fits inside the shorter shot", () => {
    const items = [
      item("a", 0, 0, 10),
      item("b", 1, 10, 90, { joinTransition: { kind: "dipBlack", durationFrames: 30 } }),
    ];
    const [join] = resolveTimelineTransitions(items);
    expect(join.durationFrames).toBe(10);
  });

  it("drops a transition that cannot be at least 6 frames", () => {
    const items = [
      item("a", 0, 0, 4),
      item("b", 1, 4, 90, { joinTransition: { kind: "dipBlack", durationFrames: 30 } }),
    ];
    expect(resolveTimelineTransitions(items)).toEqual([]);
  });

  it("never lets two transitions on one shot overlap each other", () => {
    const items = [
      item("a", 0, 0, 60),
      item("b", 1, 60, 20, { joinTransition: { kind: "crossfade", durationFrames: 30 } }),
      item("c", 2, 80, 60, { joinTransition: { kind: "crossfade", durationFrames: 30 } }),
    ];
    const joins = resolveTimelineTransitions(items);
    expect(joins).toHaveLength(2);
    // Shot b is 20 frames: its head half plus its tail half must fit.
    expect(joins[0].durationFrames / 2 + joins[1].durationFrames / 2).toBeLessThanOrEqual(20);
  });

  it("skips excluded shots", () => {
    const items = [
      item("a", 0, 0, 90),
      item("b", 1, 90, 90, {
        included: false,
        joinTransition: { kind: "crossfade", durationFrames: 18 },
      }),
    ];
    expect(resolveTimelineTransitions(items)).toEqual([]);
  });
});

describe("transitionProgress", () => {
  const join = { boundaryFrame: 90, durationFrames: 18 } as const;

  it("is null outside the window", () => {
    expect(transitionProgress(join, 80)).toBeNull();
    expect(transitionProgress(join, 99)).toBeNull();
  });

  it("starts at 0 at the window start, 0.5 on the boundary and approaches 1", () => {
    expect(transitionProgress(join, 81)).toBe(0);
    expect(transitionProgress(join, 90)).toBe(0.5);
    expect(transitionProgress(join, 98)).toBeCloseTo(17 / 18, 5);
  });
});

describe("planTimelineTransitionSet", () => {
  const items = () => [item("a", 0, 0, 90), item("b", 1, 90, 90)];

  it("writes the transition on the right-hand shot of a magnetic join", () => {
    const plan = planTimelineTransitionSet({
      items: items(),
      leftStableShotId: "a",
      rightStableShotId: "b",
      transition: { kind: "blink", durationFrames: 12 },
    });
    expect(plan.kind).toBe("ok");
    if (plan.kind !== "ok") return;
    expect(plan.items[1].joinTransition).toEqual({ kind: "blink", durationFrames: 12 });
    expect(plan.items[0].joinTransition).toBeUndefined();
  });

  it("removes the transition when asked for null", () => {
    const withTransition = [
      item("a", 0, 0, 90),
      item("b", 1, 90, 90, { joinTransition: { kind: "slide", durationFrames: 18 } }),
    ];
    const plan = planTimelineTransitionSet({
      items: withTransition,
      leftStableShotId: "a",
      rightStableShotId: "b",
      transition: null,
    });
    expect(plan.kind).toBe("ok");
    if (plan.kind !== "ok") return;
    expect("joinTransition" in plan.items[1]).toBe(false);
  });

  it("refuses shots that are not joined", () => {
    const apart = [item("a", 0, 0, 90), item("b", 1, 120, 90)];
    const plan = planTimelineTransitionSet({
      items: apart,
      leftStableShotId: "a",
      rightStableShotId: "b",
      transition: { kind: "crossfade", durationFrames: 18 },
    });
    expect(plan.kind).toBe("blocked");
  });

  it("refuses a join that is too short for the minimum transition", () => {
    const tiny = [item("a", 0, 0, 4), item("b", 1, 4, 90)];
    const plan = planTimelineTransitionSet({
      items: tiny,
      leftStableShotId: "a",
      rightStableShotId: "b",
      transition: { kind: "crossfade", durationFrames: 18 },
    });
    expect(plan.kind).toBe("blocked");
  });

  it("rejects an unknown kind", () => {
    const plan = planTimelineTransitionSet({
      items: items(),
      leftStableShotId: "a",
      rightStableShotId: "b",
      transition: { kind: "wipe", durationFrames: 12 } as never,
    });
    expect(plan.kind).toBe("blocked");
  });
});
