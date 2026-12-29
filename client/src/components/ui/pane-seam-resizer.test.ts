import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  PaneSeamResizer,
  clampPaneWidth,
  computeSeamThumb,
  computeSplitLayoutFromDelta,
  resolveSeamDragAxis,
  scrollTopFromThumbDrag,
} from "./pane-seam-resizer";

describe("pane-seam-resizer geometry", () => {
  it("hides thumb when content does not overflow or track is empty", () => {
    expect(
      computeSeamThumb({ scrollTop: 0, scrollHeight: 500, clientHeight: 500, trackHeight: 400 })
    ).toEqual({ visible: false, height: 0, top: 0, maxScrollTop: 0, maxThumbTravel: 0 });
    expect(
      computeSeamThumb({ scrollTop: 0, scrollHeight: 1200, clientHeight: 400, trackHeight: 0 })
    ).toEqual({ visible: false, height: 0, top: 0, maxScrollTop: 0, maxThumbTravel: 0 });
  });

  it("computes proportional thumb height with minimum clamp and exact travel", () => {
    const mid = computeSeamThumb({
      scrollTop: 300,
      scrollHeight: 1000,
      clientHeight: 400,
      trackHeight: 500,
    });
    expect(mid.visible).toBe(true);
    expect(mid.height).toBeCloseTo(200);
    expect(mid.maxScrollTop).toBe(600);
    expect(mid.maxThumbTravel).toBeCloseTo(300);
    expect(mid.top).toBeCloseTo(150);

    const tiny = computeSeamThumb({
      scrollTop: 99999,
      scrollHeight: 50000,
      clientHeight: 400,
      trackHeight: 400,
      minThumbHeight: 28,
    });
    expect(tiny.height).toBe(28);
    expect(tiny.top).toBe(372);
  });

  it("locks drag axis cleanly after deadzone", () => {
    expect(resolveSeamDragAxis(2, 2)).toBe("pending");
    expect(resolveSeamDragAxis(5, 3)).toBe("resize");
    expect(resolveSeamDragAxis(3, 5)).toBe("scroll");
    expect(resolveSeamDragAxis(4, 4)).toBe("scroll");
  });

  it("maps vertical thumb drag to clamped scrollTop", () => {
    expect(scrollTopFromThumbDrag(100, 50, 600, 300)).toBe(200);
    expect(scrollTopFromThumbDrag(100, -500, 600, 300)).toBe(0);
    expect(scrollTopFromThumbDrag(100, 500, 600, 300)).toBe(600);
    expect(scrollTopFromThumbDrag(100, 50, 600, 0)).toBe(0);
  });

  it("clamps pane width and split layout percentage safely", () => {
    expect(clampPaneWidth(200, 260, 560)).toBe(260);
    expect(clampPaneWidth(389.6, 260, 560)).toBe(390);
    expect(clampPaneWidth(700, 260, 560)).toBe(560);

    expect(computeSplitLayoutFromDelta(50, 100, 1000, 30, 68)).toEqual([60, 40]);
    expect(computeSplitLayoutFromDelta(50, 500, 1000, 30, 68)).toEqual([68, 32]);
    expect(computeSplitLayoutFromDelta(50, -500, 1000, 30, 68)).toEqual([30, 70]);
    expect(computeSplitLayoutFromDelta(80, 10, 0, 30, 68)).toEqual([68, 32]);
  });

  it("renders accessible vertical separator with unified thumb markup", () => {
    const html = renderToStaticMarkup(
      React.createElement(PaneSeamResizer, {
        leftPaneRef: { current: null },
        ariaLabel: "调整面板宽度或滚动",
        className: "workspace-chat-paper-seam",
        dataSlot: "resizable-handle",
      })
    );
    expect(html).toContain('role="separator"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('data-slot="resizable-handle"');
    expect(html).toContain("workspace-chat-paper-seam");
    expect(html).toContain('data-seam-thumb="true"');
  });
});
