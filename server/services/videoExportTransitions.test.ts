import { describe, expect, it } from "vitest";
import {
  buildTransitionMixGraph,
  mergeTransitionSeams,
  seamBodyRange,
  type SeamPart,
} from "./videoExportTransitions";

describe("buildTransitionMixGraph", () => {
  const graph = (kind: Parameters<typeof buildTransitionMixGraph>[0]["kind"], durationFrames = 18) =>
    buildTransitionMixGraph({ kind, durationFrames, leftFrames: 90, rightFrames: 90 });

  it("consumes every labelled stream exactly once", () => {
    const text = graph("crossfade");
    for (const label of ["aw", "b0", "b1", "bfreeze", "bhead", "bw"]) {
      const uses = text.split(`[${label}]`).length - 1;
      expect(uses, label).toBe(2); // one definition, one use
    }
  });

  it("takes the last half-window of the left part and mixes over the full window", () => {
    const text = graph("crossfade", 18);
    expect(text).toContain("trim=start_frame=81");
    expect(text).toContain("duration=0.600000");
  });

  it("appends the colour finish after the mix", () => {
    const text = buildTransitionMixGraph({
      kind: "dipBlack", durationFrames: 12, leftFrames: 30, rightFrames: 30, finish: "setsar=1",
    });
    expect(text).toMatch(/offset=0,setsar=1\[o\]$/);
  });

  it.each([
    ["crossfade", "transition=fade"],
    ["dipBlack", "transition=fadeblack"],
    ["dipWhite", "transition=fadewhite"],
    ["slide", "transition=slideleft"],
    ["blink", "transition=custom"],
  ] as const)("maps %s to the matching xfade transition", (kind, expected) => {
    expect(graph(kind)).toContain(expected);
  });

  it("throws when the window does not fit inside either part", () => {
    expect(() =>
      buildTransitionMixGraph({ kind: "crossfade", durationFrames: 18, leftFrames: 5, rightFrames: 90 })
    ).toThrow(/不足/);
  });

  it("rejects an odd duration", () => {
    expect(() =>
      buildTransitionMixGraph({ kind: "crossfade", durationFrames: 17, leftFrames: 90, rightFrames: 90 })
    ).toThrow(/偶数/);
  });
});

describe("seamBodyRange", () => {
  const seam = (durationFrames: number) => ({
    leftPartIndex: 0, rightPartIndex: 1, kind: "crossfade" as const, durationFrames,
  });

  it("keeps the whole part when it has no transitions", () => {
    expect(seamBodyRange(90, undefined, undefined)).toEqual({ startFrame: 0, endFrame: 90 });
  });

  it("removes half of each adjacent window", () => {
    expect(seamBodyRange(90, seam(18), seam(12))).toEqual({ startFrame: 9, endFrame: 84 });
  });

  it("keeps total length: bodies plus mixes equal the original frames", () => {
    const a = seamBodyRange(90, undefined, seam(18));
    const b = seamBodyRange(90, seam(18), undefined);
    expect(a.endFrame - a.startFrame + 18 + (b.endFrame - b.startFrame)).toBe(180);
  });
});

describe("mergeTransitionSeams", () => {
  const parts: SeamPart[] = [
    { file: "p0.mp4", frames: 90 },
    { file: "p1.mp4", frames: 90 },
    { file: "p2.mp4", frames: 60 },
  ];
  const seam = (l: number, r: number, durationFrames: number) => ({
    leftPartIndex: l, rightPartIndex: r, kind: "crossfade" as const, durationFrames,
  });

  it("returns chained transitions in left-to-right order", () => {
    const jobs = mergeTransitionSeams(parts, [seam(1, 2, 12), seam(0, 1, 18)]);
    expect(jobs.map(job => [job.leftPartIndex, job.rightPartIndex])).toEqual([[0, 1], [1, 2]]);
  });

  it("returns nothing when there are no transitions", () => {
    expect(mergeTransitionSeams(parts, [])).toEqual([]);
  });

  it("drops a transition whose window exceeds a neighbouring part", () => {
    expect(mergeTransitionSeams(parts, [seam(1, 2, 130)])).toEqual([]);
  });

  it("drops the second window when a part cannot hold both halves", () => {
    const short: SeamPart[] = [
      { file: "a", frames: 90 }, { file: "b", frames: 16 }, { file: "c", frames: 90 },
    ];
    const jobs = mergeTransitionSeams(short, [seam(0, 1, 18), seam(1, 2, 18)]);
    expect(jobs.map(job => job.leftPartIndex)).toEqual([0]);
  });
});
