import { describe, expect, it } from "vitest";
import type { ResolvedTimelineTransition } from "@shared/timelineTransition";
import {
  previewTransitionLayers,
  resolveActivePreviewTransition,
} from "./previewTransitionStyle";

const join = (kind: ResolvedTimelineTransition["kind"]): ResolvedTimelineTransition => ({
  leftStableShotId: "a",
  rightStableShotId: "b",
  boundaryFrame: 90,
  kind,
  durationFrames: 18,
});

describe("previewTransitionLayers", () => {
  it("is null outside the window", () => {
    expect(previewTransitionLayers(join("crossfade"), 70)).toBeNull();
    expect(previewTransitionLayers(join("crossfade"), 99)).toBeNull();
  });

  it("crossfade: outgoing fades out while incoming fades in", () => {
    const early = previewTransitionLayers(join("crossfade"), 81)!;
    const late = previewTransitionLayers(join("crossfade"), 98)!;
    expect(early.outgoing.opacity).toBe(1);
    expect(early.incoming.opacity).toBe(0);
    expect(late.incoming.opacity).toBeGreaterThan(0.9);
    expect(late.outgoing.opacity).toBeLessThan(0.1);
  });

  it("dipBlack: both sides are dark at the middle and a black veil peaks at 1", () => {
    const mid = previewTransitionLayers(join("dipBlack"), 90)!;
    expect(mid.veil).toEqual({ color: "black", opacity: 1 });
    expect(previewTransitionLayers(join("dipBlack"), 81)!.veil?.opacity).toBe(0);
  });

  it("dipWhite uses a white veil", () => {
    expect(previewTransitionLayers(join("dipWhite"), 90)!.veil?.color).toBe("white");
  });

  it("blink: eyelids close to the middle then open, swapping the picture at the middle", () => {
    const start = previewTransitionLayers(join("blink"), 81)!;
    const mid = previewTransitionLayers(join("blink"), 90)!;
    const end = previewTransitionLayers(join("blink"), 98)!;
    expect(start.lids).toBe(0);
    expect(mid.lids).toBe(1);
    expect(end.lids).toBeLessThan(0.15);
    expect(start.incoming.opacity).toBe(0);
    expect(end.incoming.opacity).toBe(1);
  });

  it("slide: the incoming picture enters from the right while the outgoing leaves left", () => {
    const early = previewTransitionLayers(join("slide"), 81)!;
    const mid = previewTransitionLayers(join("slide"), 90)!;
    expect(early.incoming.translateXPercent).toBe(100);
    expect(early.outgoing.translateXPercent).toBe(0);
    expect(mid.incoming.translateXPercent).toBe(50);
    expect(mid.outgoing.translateXPercent).toBe(-50);
  });
});

describe("resolveActivePreviewTransition", () => {
  it("matches dipBlack, dipWhite, and blink in the first half without a standby video", () => {
    for (const kind of ["dipBlack", "dipWhite", "blink"] as const) {
      expect(
        resolveActivePreviewTransition({
          transitions: [join(kind)],
          transitionFrame: 85,
          activeStableShotId: "a",
          standbyStableShotId: null,
        })
      ).toEqual({ join: join(kind), outgoingIsMain: true });
    }
  });

  it("still requires matching standby video for crossfade and slide on outgoing frames", () => {
    for (const kind of ["crossfade", "slide"] as const) {
      expect(
        resolveActivePreviewTransition({
          transitions: [join(kind)],
          transitionFrame: 85,
          activeStableShotId: "a",
          standbyStableShotId: null,
        })
      ).toBeNull();
      expect(
        resolveActivePreviewTransition({
          transitions: [join(kind)],
          transitionFrame: 85,
          activeStableShotId: "a",
          standbyStableShotId: "b",
        })
      ).toEqual({ join: join(kind), outgoingIsMain: true });
    }
  });

  it("keeps the transition alive at boundaryFrame while activeStableShotId catches up, then hands off", () => {
    const crossfade = join("crossfade");
    expect(
      resolveActivePreviewTransition({
        transitions: [crossfade],
        transitionFrame: 90,
        activeStableShotId: "a",
        standbyStableShotId: "b",
      })
    ).toEqual({ join: crossfade, outgoingIsMain: true });
    expect(
      resolveActivePreviewTransition({
        transitions: [crossfade],
        transitionFrame: 90,
        activeStableShotId: "b",
        standbyStableShotId: null,
      })
    ).toEqual({ join: crossfade, outgoingIsMain: false });
  });
});
