import { describe, expect, it } from "vitest";
import {
  createFrameQueue,
  transitionVideoFrameTime,
  transitionVideoWindow,
  transitionFrameFilter,
} from "./videoEndpointFrames";

it("keeps native edit frames unscaled and leaves legacy preview sizes explicit", () => {
  expect(transitionFrameFilter({ preserveDimensions: true, preserveAspect: true })).toBe("null");
  expect(transitionFrameFilter({ preserveAspect: true })).toContain("scale=1280");
  expect(transitionFrameFilter({})).toContain("crop=720:720");
});

it("uses compact sizes when previewJpeg is requested", () => {
  expect(transitionFrameFilter({ previewJpeg: true })).toContain("crop=320:320");
  expect(transitionFrameFilter({ previewJpeg: true, preserveAspect: true })).toContain("scale=720");
});

function video(overrides: Record<string, unknown> = {}) {
  return {
    durationSec: 8,
    ranges: [],
    selectedRangeId: null,
    selectedSelectionType: "full_take" as const,
    ...overrides,
  };
}

describe("transition video endpoint window", () => {
  it("uses the actual planned playback end instead of the physical file end", () => {
    const window = transitionVideoWindow(video(), {
      plannedDurationMs: 3_000,
    });

    expect(window).toEqual({
      startSec: 0,
      endSec: 3,
      rangeId: null,
      selectionType: "full_take",
    });
    expect(transitionVideoFrameTime(window, "start")).toBe(0);
    expect(transitionVideoFrameTime(window, "end")).toBeCloseTo(2.966667, 5);
  });

  it("respects the selected range and caps it by timeline duration", () => {
    const window = transitionVideoWindow(
      video({
        durationSec: 20,
        ranges: [
          {
            id: 77,
            startSec: 4,
            endSec: 12,
          },
        ],
        selectedRangeId: 77,
        selectedSelectionType: "range",
      }) as Parameters<typeof transitionVideoWindow>[0],
      { plannedDurationMs: 2_500 }
    );

    expect(window).toEqual({
      startSec: 4,
      endSec: 6.5,
      rangeId: 77,
      selectionType: "range",
    });
    expect(transitionVideoFrameTime(window, "start")).toBe(4);
    expect(transitionVideoFrameTime(window, "end")).toBeCloseTo(6.466667, 5);
  });
});

it("coalesces identical frames and limits concurrent decoders even when a job fails", async () => {
  const schedule = createFrameQueue();
  let running = 0, peak = 0, calls = 0;
  const jobs = Array.from({ length: 60 }, (_, index) =>
    schedule(String(index % 10), async () => {
      calls++;
      peak = Math.max(peak, ++running);
      await new Promise(resolve => setTimeout(resolve, 2));
      running--;
      if (index === 0) throw new Error("decode");
    })
  );
  const results = await Promise.allSettled(jobs);
  expect(results.filter(result => result.status === "rejected")).toHaveLength(6);
  expect(calls).toBe(10);
  expect(peak).toBe(2);
  await expect(schedule("0", async () => {})).resolves.toBeUndefined();
});
