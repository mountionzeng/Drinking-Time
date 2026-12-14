import { describe, expect, it } from "vitest";
import { emptyAudioState, insertAudioClip } from "../../shared/timelineAudioModel";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import type { StoryTimelineItem } from "../../shared/storyMaterial";
import { inspectThreeTrackAlignment } from "./timelineBridgeEdit";

function shotItem(
  stableShotId: string,
  position: number,
  startFrame: number,
  durationFrames: number
): StoryTimelineItem {
  return {
    stableShotId,
    position,
    included: true,
    timelineStartFrame: startFrame,
    durationFrames,
    plannedDurationMs: Math.round((durationFrames / 30) * 1000),
    transform: {
      cropX: 0,
      cropY: 0,
      cropWidth: 1,
      cropHeight: 1,
      zoom: 1,
      panX: 0,
      panY: 0,
      rotationDeg: 0,
      flipX: false,
      flipY: false,
    },
  };
}

describe("inspectThreeTrackAlignment (A+B 三轨自动匹配与主动询问)", () => {
  it("detects visual gap, missing music, and silent narration after shortening Shot 8", () => {
    // Shot 8 shortened from 63-75s (1890-2250) to 63-72s (1890-2160), leaving a 3s gap before Shot 9 (2250-2490)
    const items = [
      shotItem("shot-8", 0, 1890, 270),
      shotItem("shot-9", 1, 2250, 240),
    ];
    const subtitleState = normalizeSubtitleState({
      tracks: [
        {
          kind: "subtitles",
          cues: [
            {
              id: "cue-1",
              startFrame: 2157, // 71.9s - 75.4s, spills across the 72-75s gap!
              durationFrames: 105,
              text: "这里的枪放下了。",
              textRevision: 1,
            },
          ],
        },
      ],
    });
    const audioState = emptyAudioState();

    const report = inspectThreeTrackAlignment({
      items,
      audioState,
      subtitleState,
      focusStartFrame: 1890,
      focusEndFrame: 2250,
    });

    expect(report.gaps).toHaveLength(1);
    expect(report.gaps[0]).toMatchObject({
      startFrame: 2160,
      endFrame: 2250,
      beforeStableShotId: "shot-8",
      afterStableShotId: "shot-9",
    });
    expect(report.mismatches.some(m => m.kind === "visual-gap")).toBe(true);
    expect(report.mismatches.some(m => m.kind === "subtitle-visual")).toBe(true);
    expect(report.mismatches.some(m => m.kind === "music-missing")).toBe(true);
    expect(report.mismatches.some(m => m.kind === "narration-missing")).toBe(true);
    expect(report.summaryLines.join("\n")).toContain("空白");
    expect(report.summaryLines.join("\n")).toContain("右键");
    expect(report.summaryLines.join("\n")).toContain("音乐");
  });

  it("reports no mismatch when visual, subtitle, narration, and music all cover the edited range", () => {
    const items = [
      shotItem("shot-10", 0, 2490, 540), // 83-101s
      shotItem("shot-11", 1, 3030, 300), // 101-111s
    ];
    const subtitleState = normalizeSubtitleState({
      tracks: [
        {
          kind: "subtitles",
          cues: [
            {
              id: "cue-22",
              startFrame: 2664, // 88.8-97.8s
              durationFrames: 270,
              text: "前辈把勇气和智慧用在了让枪声停下来这件事上。",
              textRevision: 1,
            },
          ],
        },
      ],
    });
    let audio = emptyAudioState();
    const m = insertAudioClip(audio, {
      id: "music-1",
      kind: "music",
      assetId: 10,
      timelineStartFrame: 2490,
      sourceOutFrame: 600,
    });
    if (m.status !== "ok") throw new Error(m.message);
    audio = m.state;
    const n = insertAudioClip(audio, {
      id: "nar-1",
      kind: "narration",
      assetId: 11,
      timelineStartFrame: 2664,
      sourceOutFrame: 270,
    });
    if (n.status !== "ok") throw new Error(n.message);
    audio = n.state;

    const report = inspectThreeTrackAlignment({
      items,
      audioState: audio,
      subtitleState,
      focusStartFrame: 2664,
      focusEndFrame: 2934,
    });

    expect(report.gaps).toHaveLength(0);
    expect(report.mismatches).toHaveLength(0);
    expect(report.summaryLines).toHaveLength(0);
  });
});
