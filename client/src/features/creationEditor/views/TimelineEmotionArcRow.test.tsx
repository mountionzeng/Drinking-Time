import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_TIMELINE_TRANSFORM } from "@shared/storyMaterial";
import { createTimelineViewport } from "@shared/timelineViewport";
import type { StoryboardEditShot } from "./StoryboardVisualLayerRow";

vi.mock("@/lib/trpc", () => ({
  trpc: {
    storyAgent: {
      storyGet: {
        useQuery: () => ({ data: undefined }),
      },
    },
  },
}));

import {
  EMOTION_ARC_HEIGHT,
  EMOTION_ARC_RESET_PATCH,
  TimelineEmotionArcRow,
  buildEmotionArcAreaPath,
  buildEmotionArcPath,
  buildEmotionArcSavePatch,
  emotionArcY,
  intensityFromArcY,
} from "./TimelineEmotionArcRow";

function makeShot(
  shotNo: number,
  stableShotId: string,
  startMs: number,
  durationMs: number,
  storyArc?: StoryboardEditShot["storyArc"]
): StoryboardEditShot {
  return {
    shotNo,
    shotLabel: String(shotNo).padStart(2, "0"),
    stableShotId,
    posterUrl: null,
    extractedFrames: [],
    storyArc,
    timing: {
      stableShotId,
      shotNo,
      position: shotNo - 1,
      startMs,
      endMs: startMs + durationMs,
      durationMs,
      startFrame: Math.round((startMs / 1000) * 30),
      durationFrames: Math.round((durationMs / 1000) * 30),
      visualLayer: 0,
      stackOrder: shotNo,
      anchorFrames: [],
    },
    timelineItem: {
      stableShotId,
      position: shotNo - 1,
      timelineStartFrame: Math.round((startMs / 1000) * 30),
      durationFrames: Math.round((durationMs / 1000) * 30),
      included: true,
      plannedDurationMs: durationMs,
      transform: DEFAULT_TIMELINE_TRANSFORM,
      visualLayer: 0,
      imageClips: [],
    },
  };
}

describe("TimelineEmotionArcRow", () => {
  it("maps intensity values monotonically to SVG Y coordinates and round-trips", () => {
    const highY = emotionArcY(90);
    const midY = emotionArcY(50);
    const lowY = emotionArcY(15);
    expect(highY).toBeLessThan(midY);
    expect(midY).toBeLessThan(lowY);
    expect(highY).toBeGreaterThanOrEqual(0);
    expect(lowY).toBeLessThanOrEqual(EMOTION_ARC_HEIGHT);
    expect(Math.abs(intensityFromArcY(emotionArcY(72)) - 72)).toBeLessThanOrEqual(1);
  });

  it("builds smooth SVG stroke and closed area paths", () => {
    const pts = [
      { x: 20, y: 30 },
      { x: 100, y: 12 },
      { x: 200, y: 26 },
    ];
    expect(buildEmotionArcPath(pts)).toContain("C ");
    expect(buildEmotionArcAreaPath(pts)).toContain("Z");
    expect(buildEmotionArcPath([])).toBe("");
    expect(buildEmotionArcAreaPath([pts[0]!])).toBe("");
  });

  it("renders one vertical stem per shot and interactive nodes, with no resting curve, without auto-saving on mount", () => {
    vi.stubGlobal("React", React);
    const onUpdateShotFields = vi.fn().mockResolvedValue(undefined);
    const shots = [
      makeShot(1, "s1", 0, 8000, { dialogue: "满城城门前，一封通牒被挡回来。", emotion: "未标", beat: "起势" }),
      makeShot(2, "s2", 8000, 8000, { dialogue: "南门强攻受挫，一人牺牲。", emotion: "未标", beat: "起势" }),
      makeShot(3, "s3", 16000, 8000, { dialogue: "我们这一代恰好赶上了安稳。", emotion: "未标", beat: "起势" }),
    ];
    const html = renderToStaticMarkup(
      <TimelineEmotionArcRow
        storyId={1226}
        storyBody={{ shots: [] }}
        shots={shots}
        viewport={createTimelineViewport({ totalMs: 24000, scale: 30 })}
        columnSpan={3}
        selectedShotNo={2}
        onUpdateShotFields={onUpdateShotFields}
      />
    );

    expect(html).toContain('data-testid="timeline-emotion-arc-row"');
    expect(html).toContain('data-testid="emotion-arc-node-s1"');
    expect(html).toContain('data-testid="emotion-arc-node-s2"');
    expect(html).toContain('data-testid="emotion-arc-node-s3"');
    // 平时只有竖线；连起各节点的线只在拖动张力时出现。
    expect(html).toContain('data-testid="emotion-arc-stem-s1"');
    expect(html).toContain('data-testid="emotion-arc-stem-s2"');
    expect(html).toContain('data-testid="emotion-arc-stem-s3"');
    expect(html).not.toContain("<path");
    expect(html).not.toContain('data-testid="emotion-arc-drag-line"');
    expect(html).toContain('data-source="inferred"');
    expect(onUpdateShotFields).not.toHaveBeenCalled();
  });

  it("builds explicit save and reset patches for manual edits", () => {
    expect(
      buildEmotionArcSavePatch({
        beat: "转折",
        emotion: " 沉重压抑 ",
        intensity: 82,
        emotionDelta: " 前摇停一拍再落下 ",
      })
    ).toEqual({
      beat: "转折",
      emotion: "沉重压抑",
      emotionCharge: "82/100",
      emotionDelta: "前摇停一拍再落下",
    });

    expect(EMOTION_ARC_RESET_PATCH).toEqual({
      beat: "",
      emotion: "",
      emotionCharge: "",
      emotionDelta: "",
    });
  });
});
