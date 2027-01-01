import { describe, expect, it } from "vitest";
import { pickFreeVisualLayerAtFrame } from "./warehouseVideoPlacement";

describe("pickFreeVisualLayerAtFrame", () => {
  const rows = [
    { startFrame: 0, endFrame: 300, item: { visualLayer: 0 } },
    { startFrame: 600, endFrame: 900, item: { visualLayer: 0 } },
  ];

  it("places onto V1 (layer 0) in a blank gap", () => {
    expect(
      pickFreeVisualLayerAtFrame({
        rows,
        startFrame: 300,
        durationFrames: 270,
      })
    ).toBe(0);
  });

  it("places onto V2 (layer 1) when playhead overlaps an existing V1 shot", () => {
    expect(
      pickFreeVisualLayerAtFrame({
        rows,
        startFrame: 650,
        durationFrames: 270,
      })
    ).toBe(1);
  });

  it("stacks onto V3 (layer 2) when both V1 and V2 overlap at the playhead", () => {
    expect(
      pickFreeVisualLayerAtFrame({
        rows: [
          ...rows,
          { startFrame: 600, endFrame: 800, item: { visualLayer: 1 } },
        ],
        overlays: [{ startFrame: 700, endFrame: 760, visualLayer: 1 }],
        startFrame: 650,
        durationFrames: 120,
      })
    ).toBe(2);
  });

  it("places onto V1 (layer 0) past the timeline tail", () => {
    expect(
      pickFreeVisualLayerAtFrame({
        rows,
        startFrame: 1200,
        durationFrames: 270,
      })
    ).toBe(0);
  });
});
