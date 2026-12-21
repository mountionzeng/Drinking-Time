import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_TIMELINE_TRANSFORM, type StoryTimelineVisualClip } from "@shared/storyMaterial";
import { createTimelineViewport } from "@shared/timelineViewport";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoryboardOwnedVideoClipBlock } from "./StoryboardOwnedVideoClipBlock";
import type { StoryboardBoardTimeline, StoryboardEditShot } from "./StoryboardVisualLayerRow";

function makeShot(): StoryboardEditShot {
  return {
    shotNo: 9,
    shotLabel: "09",
    stableShotId: "manual-sh09-test",
    posterUrl: null,
    extractedFrames: [],
    timing: {
      stableShotId: "manual-sh09-test",
      shotNo: 9,
      position: 8,
      startMs: 50_000,
      endMs: 60_000,
      durationMs: 10_000,
      startFrame: 1500,
      durationFrames: 300,
      visualLayer: 1,
      stackOrder: 0,
      anchorFrames: [],
    },
    timelineItem: {
      stableShotId: "manual-sh09-test",
      position: 8,
      timelineStartFrame: 1500,
      durationFrames: 300,
      included: true,
      plannedDurationMs: 10_000,
      visualLayer: 1,
      visualClipsReplacePrimary: true,
      transform: DEFAULT_TIMELINE_TRANSFORM,
    },
  };
}

function makeClip(id: string, label: string, offsetMs: number): StoryTimelineVisualClip {
  return {
    id,
    takeId: offsetMs === 0 ? 1782 : 1783,
    rangeId: offsetMs === 0 ? 101 : 102,
    sourceStableShotId: "manual-sh09-test",
    videoUrl: `/api/videos/${id}.mp4`,
    visualLayer: 1,
    label,
    sourceStartSec: 0,
    sourceEndSec: 5,
    offsetMs,
    durationMs: 5_000,
  };
}

function makeTimeline(): StoryboardBoardTimeline {
  return {
    storySessionKey: "story-1226",
    playheadMs: 0,
    isPlaying: false,
    totalMs: 60_000,
    audioClips: [],
    selectedRange: null,
    canSplitAt: () => true,
    canExtractAt: () => true,
    onTogglePlay: vi.fn(),
    onSeek: vi.fn(),
    onSelectRange: vi.fn(),
    onTrimShotDuration: vi.fn(),
    onSplitAt: vi.fn(),
    onExtractFrameAt: vi.fn(),
    onReorderShot: vi.fn(),
  };
}

function renderClip(clip: StoryTimelineVisualClip) {
  return renderToStaticMarkup(
    <StoryboardOwnedVideoClipBlock
      shot={makeShot()}
      clip={clip}
      visualLayer={1}
      viewport={createTimelineViewport({ totalMs: 60_000, scale: 16 })}
      timeline={makeTimeline()}
      selectedVisualObject={null}
      onSelectVisualObject={vi.fn()}
      onNudgeVisualClip={vi.fn()}
      onOpenObjectMenu={vi.fn()}
    />
  );
}

describe("StoryboardOwnedVideoClipBlock", () => {
  beforeEach(() => {
    vi.stubGlobal("React", React);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders unified shot label on the clip badge while preserving segment detail in title and aria-label", () => {
    const seg1 = renderClip(makeClip("camera-seg:1", "段1", 0));
    const seg2 = renderClip(makeClip("camera-seg:2", "段2", 5_000));

    expect(seg1).toContain('<span class="truncate">09</span>');
    expect(seg1).not.toContain(">段1<");
    expect(seg1).toContain('title="09 · 段1"');
    expect(seg1).toContain('aria-label="09 · 段1，视频片段，视觉层 2"');

    expect(seg2).toContain('<span class="truncate">09</span>');
    expect(seg2).not.toContain(">段2<");
    expect(seg2).toContain('title="09 · 段2"');
    expect(seg2).toContain('aria-label="09 · 段2，视频片段，视觉层 2"');
  });

  it("avoids duplicating the shot label when clip.label is empty or matches shot.shotLabel", () => {
    const emptyLabel = renderClip(makeClip("camera-seg:1", "   ", 0));
    const sameLabel = renderClip(makeClip("camera-seg:2", "09", 5_000));

    for (const html of [emptyLabel, sameLabel]) {
      expect(html).toContain('<span class="truncate">09</span>');
      expect(html).toContain('title="09"');
      expect(html).not.toContain("09 · 09");
      expect(html).toContain('aria-label="09，视频片段，视觉层 2"');
    }
  });
});
