import { describe, expect, it } from "vitest";
import { framePx, msToPx, pxToMs } from "@shared/timelineViewport";
import {
  rulerMsFromClientX,
  storyboardRulerTicks,
  storyboardZoomForScale,
  storyboardZoomViewport,
} from "./StoryboardTimelineRuler";

describe("storyboard zoom", () => {
  it("fits the entire film exactly in narrow and wide panels", () => {
    for (const total of [1000 / 30, 10000, 600000]) {
      for (const width of [240, 720, 1400]) {
        const viewport = storyboardZoomViewport(total, width, 0);
        expect(viewport.contentWidth).toBeCloseTo(width);
        expect(msToPx(viewport, total)).toBeCloseTo(width);
      }
    }
  });
  it("gives a single frame an information column at maximum zoom", () => {
    const viewport = storyboardZoomViewport(60000, 720, 100);
    expect(framePx(viewport)).toBeCloseTo(248);
    expect(pxToMs(viewport, msToPx(viewport, 1234))).toBeCloseTo(1234);
  });
  it("keeps intermediate zoom monotonic and empty timelines finite", () => {
    const widths = [0, 25, 50, 75, 100].map(zoom => storyboardZoomViewport(60000, 720, zoom).contentWidth);
    expect(widths).toEqual([...widths].sort((a, b) => a - b));
    expect(Number.isFinite(storyboardZoomViewport(0, 0, 100).scale)).toBe(true);
  });
});

it("round-trips gesture scale through the existing logarithmic zoom slider", () => {
  for (const total of [0, 1000/30, 68000, 600000]) for (const width of [240,720,1400]) {
    for (const zoom of [0,0.25,12.5,50,100]) {
      const viewport = storyboardZoomViewport(total,width,zoom);
      const restored = storyboardZoomViewport(total,width,storyboardZoomForScale(total,width,viewport.scale));
      expect(restored.scale).toBeCloseTo(viewport.scale);
    }
  }
  expect(storyboardZoomForScale(68000,500,NaN)).toBe(0);
});

describe("storyboardRulerTicks", () => {
  it("shows dense 10s major labels with 5s mid and 2s minor ticks on a default 108s viewport", () => {
    const viewport = storyboardZoomViewport(108_000, 916, 0);
    const ticks = storyboardRulerTicks(viewport);
    const majors = ticks.filter(t => t.kind === "major");
    const mids = ticks.filter(t => t.kind === "mid");
    const minors = ticks.filter(t => t.kind === "minor");

    expect(majors.map(t => t.label)).toEqual([
      "00:00",
      "00:10",
      "00:20",
      "00:30",
      "00:40",
      "00:50",
      "01:00",
      "01:10",
      "01:20",
      "01:30",
      "01:40",
    ]);
    expect(mids.some(t => t.ms === 5_000)).toBe(true);
    expect(minors.some(t => t.ms === 2_000)).toBe(true);
    expect(ticks.every(t => t.left <= viewport.contentWidth + 0.5)).toBe(true);
  });

  it("densifies major intervals further when zoomed in", () => {
    const zoomed = storyboardZoomViewport(108_000, 916, 45);
    const majors = storyboardRulerTicks(zoomed).filter(t => t.kind === "major");
    expect(majors.length).toBeGreaterThan(20);
    expect(majors[1]!.ms - majors[0]!.ms).toBeLessThanOrEqual(5_000);
  });

  it("returns a safe 00:00 major tick when viewport scale or duration is degenerate", () => {
    expect(storyboardRulerTicks({ totalMs: 0, scale: 0, contentWidth: 0 })).toEqual([
      { ms: 0, left: 0, kind: "major", label: "00:00" },
    ]);
  });
});

describe("rulerMsFromClientX", () => {
  it("maps pointer X inside the ruler to clamped milliseconds", () => {
    const viewport = storyboardZoomViewport(100_000, 1000, 0);
    expect(rulerMsFromClientX(100, 100, viewport)).toBe(0);
    expect(rulerMsFromClientX(350, 100, viewport)).toBe(25_000);
    expect(rulerMsFromClientX(50, 100, viewport)).toBe(0);
    expect(rulerMsFromClientX(1400, 100, viewport)).toBe(100_000);
  });
});
