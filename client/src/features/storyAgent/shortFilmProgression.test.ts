import { describe, expect, it } from "vitest";
import { buildShortFilmProgressionPlan } from "./shortFilmProgression";
import type { CreationEditorShot } from "../creationEditor/types";
import type { StoryMaterialState } from "@shared/storyMaterial";

function makeShot(shotNo: number, hasVideo: boolean, subject = ""): CreationEditorShot {
  return {
    shotNo,
    stableShotId: `shot-${shotNo}`,
    subject,
    videoTakes: hasVideo
      ? [{ id: shotNo * 100, status: "available", videoUrl: `/video/${shotNo}.mp4` }]
      : [],
  } as unknown as CreationEditorShot;
}

describe("buildShortFilmProgressionPlan", () => {
  it("prioritizes parked todos and missing video shots when film is still in visual production", () => {
    const plan = buildShortFilmProgressionPlan({
      shots: [makeShot(1, true, "开场"), makeShot(2, false, "攻城冲突")],
      parkedCount: 1,
    });
    expect(plan).not.toBeNull();
    expect(plan!.stage).toBe("visuals");
    expect(plan!.metrics.videoShots).toBe(1);
    expect(plan!.metrics.totalShots).toBe(2);
    expect(plan!.shotStatuses).toEqual([
      {
        shotNo: 1,
        code: "01",
        stableShotId: "shot-1",
        hasVideo: true,
        readyFrameCount: 0,
        timelineFrame: undefined,
        subject: "开场",
      },
      {
        shotNo: 2,
        code: "02",
        stableShotId: "shot-2",
        hasVideo: false,
        readyFrameCount: 0,
        timelineFrame: undefined,
        subject: "攻城冲突",
      },
    ]);
    expect(plan!.actions[0].kind).toBe("resume_parked");
    expect(plan!.actions[1].label).toContain("补齐第 02 镜视频");
  });

  it("prioritizes a missing-video shot whose reference frames are already ready", () => {
    const shot3 = {
      ...makeShot(3, false, "新增镜头"),
      imageVersions: [
        { id: 301, imageUrl: "/301.png", status: "selected" },
        { id: 302, imageUrl: "/302.png", status: "selected" },
        { id: 303, imageUrl: "/303.png", status: "selected" },
      ],
    } as unknown as CreationEditorShot;
    const plan = buildShortFilmProgressionPlan({
      shots: [makeShot(1, true, "开场"), shot3],
      parkedCount: 1,
    });
    expect(plan).not.toBeNull();
    expect(plan!.shotStatuses?.[1].readyFrameCount).toBe(3);
    expect(plan!.actions[0].id).toBe("fill-shot-3");
    expect(plan!.actions[0].primary).toBe(true);
    expect(plan!.actions[0].description).toContain("画面已齐（3 张参考帧）");
  });

  it("celebrates a just-completed shot and suggests the next shot, tail gap, rhythm check, and full preview", () => {
    const materialState = {
      storyId: 1226,
      shots: [],
      timeline: {
        items: [
          { stableShotId: "shot-5", timelineStartFrame: 1080, durationFrames: 300, included: true },
          { stableShotId: "shot-6", timelineStartFrame: 1380, durationFrames: 300, included: true },
        ],
        extensions: {
          audioTracks: {
            version: 1,
            tracks: [
              {
                id: "track-narration",
                kind: "narration",
                label: "A1 旁白",
                clips: [{ id: "c1", assetId: 1, timelineStartFrame: 0, sourceInFrame: 0, sourceOutFrame: 1860, durationFrames: 1860, gain: 1, muted: false, fadeInFrames: 0, fadeOutFrames: 0 }],
              },
              {
                id: "track-music",
                kind: "music",
                label: "A2 配乐",
                clips: [{ id: "c2", assetId: 2, timelineStartFrame: 0, sourceInFrame: 0, sourceOutFrame: 1860, durationFrames: 1860, gain: 1, muted: false, fadeInFrames: 0, fadeOutFrames: 0 }],
              },
            ],
          },
          subtitleTracks: {
            version: 1,
            tracks: [
              {
                id: "sub-1",
                label: "C1 字幕",
                cues: [{ id: "q1", startFrame: 0, durationFrames: 1800, text: "台词" }],
              },
            ],
          },
        },
      },
    } as unknown as StoryMaterialState;

    const plan = buildShortFilmProgressionPlan({
      shots: [makeShot(5, true, "新增镜头"), makeShot(6, true, "满城城墙")],
      materialState,
      lastCompleted: { shotNo: 5, takeId: 1761, stableShotId: "shot-5", completedAt: 1 },
    });

    expect(plan).not.toBeNull();
    expect(plan!.headline).toContain("第 05 镜已完成");
    expect(plan!.headline).toContain("Take #1761");
    expect(plan!.metrics.tailGapSec).toBe(6);
    expect(plan!.actions.map(a => a.kind)).toEqual([
      "focus_shot",
      "focus_gap",
      "send_prompt",
      "preview_film",
    ]);
    expect(plan!.actions[0].label).toContain("顺着看第 06 镜");
    expect(plan!.actions[0].timelineFrame).toBe(1380);
  });
});
