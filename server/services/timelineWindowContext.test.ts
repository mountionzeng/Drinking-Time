import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ENV } from "../_core/env";
import { DEFAULT_TIMELINE_TRANSFORM } from "../../shared/storyMaterial";
import {
  analyzeVideoWindowForFoley,
  extractCleanTakePrompt,
  isPlaceholderShotText,
  readTimelineWindowContext,
} from "./timelineWindowContext";
import { VIDEO_ELEMENT_RULE } from "../../shared/videoMotionPolicy";

function makeSyntheticVideo(filePath: string, durationSec = 4) {
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    `color=c=orange:s=320x320:r=30:d=${durationSec}`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-an",
    filePath,
  ]);
}

describe("timelineWindowContext", () => {
  let tmpDir: string;
  let videoDir: string;
  let prevLocalImageDir: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tl-win-ctx-test-"));
    const imageDir = path.join(tmpDir, "images");
    videoDir = path.join(tmpDir, "videos");
    fs.mkdirSync(imageDir, { recursive: true });
    fs.mkdirSync(videoDir, { recursive: true });
    prevLocalImageDir = ENV.localImageDir;
    ENV.localImageDir = imageDir;
  });

  afterAll(() => {
    ENV.localImageDir = prevLocalImageDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("collects overlapping video take, book-shot visual/action fallback, subtitles, and audio clips", async () => {
    const videoFile = path.join(videoDir, "take-101.mp4");
    makeSyntheticVideo(videoFile, 4);

    const ctx = await readTimelineWindowContext({
      storyId: 1,
      userId: 2,
      startFrame: 0,
      endFrame: 300,
      timelineItems: [
        {
          stableShotId: "book-shot-1",
          position: 0,
          included: true,
          timelineStartFrame: 0,
          durationFrames: 300,
          plannedDurationMs: 10000,
          transform: { ...DEFAULT_TIMELINE_TRANSFORM },
          primaryVideoEdit: {
            takeId: 101,
            sourceStartSec: 0,
            sourceEndSec: 10,
            effects: { playbackRate: 1, reverse: false, volume: 1, muted: false },
          },
        },
      ],
      extensions: {
        subtitleTracks: {
          tracks: [
            {
              id: "c1",
              cues: [
                {
                  id: "cue-1",
                  startFrame: 60,
                  durationFrames: 180,
                  text: "日本宣布投降已经一个月了。",
                  textRevision: 1,
                },
                {
                  id: "cue-outside",
                  startFrame: 330,
                  durationFrames: 60,
                  text: "不应出现",
                  textRevision: 1,
                },
              ],
            },
          ],
        },
        audioTracks: {
          tracks: [
            {
              kind: "narration",
              muted: false,
              defaultGain: 1,
              clips: [
                {
                  id: "nar-1",
                  assetId: 66,
                  timelineStartFrame: 60,
                  sourceInFrame: 0,
                  sourceOutFrame: 220,
                  durationFrames: 220,
                  gain: 1,
                  muted: false,
                  fadeInFrames: 0,
                  fadeOutFrames: 0,
                },
              ],
            },
            {
              kind: "music",
              muted: false,
              defaultGain: 1,
              clips: [
                {
                  id: "mus-1",
                  assetId: 47,
                  timelineStartFrame: 0,
                  sourceInFrame: 0,
                  sourceOutFrame: 300,
                  durationFrames: 300,
                  gain: 0.3,
                  muted: false,
                  fadeInFrames: 0,
                  fadeOutFrames: 0,
                },
              ],
            },
          ],
        },
      },
      storyBody: {
        shots: [
          {
            stableShotId: "book-shot-1",
            shotNo: 1,
            subject: "",
            action: "",
            promptDraft: "清晨，通讯员骑马赶向城门。",
            videoPrompt: "前四秒贴着马肩向前，蹄声突然停下。",
          },
        ],
      },
      loadTakes: vi.fn().mockResolvedValue([
        {
          id: 101,
          videoKey: "take-101.mp4",
          videoUrl: "/api/videos/take-101.mp4",
          prompt: "马停了",
          durationSec: 10,
        },
      ]),
      loadSelections: vi.fn().mockResolvedValue([]),
    });

    expect(ctx.primaryLocalVideo).toMatchObject({
      localVideoPath: videoFile,
      takeId: 101,
    });
    expect(ctx.subtitles).toEqual([
      { fromSec: 2, toSec: 8, text: "日本宣布投降已经一个月了。" },
    ]);
    expect(ctx.audio.map(a => a.kind)).toEqual(["narration", "music"]);
    expect(ctx.summary).toContain("通讯员骑马赶向城门");
    expect(ctx.summary).toContain("日本宣布投降已经一个月了");
    expect(ctx.summary).toContain("旁白 2–9.3s");
    expect(ctx.summary).not.toContain("不应出现");
  });

  it("samples real frames, clamps active window, rejects CJK output, and caches repeated analysis", async () => {
    const videoFile = path.join(videoDir, "foley-src.mp4");
    makeSyntheticVideo(videoFile, 4);

    const visionFn = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        visualTimeline: "0-3.5s horse trots in, 3.5-4s stops, 4-8s still, 8-10s hard cut",
        activeStartSec: -2,
        activeEndSec: 4.8,
        foleyPrompt: "Crisp horse hooves trotting on dirt road slowing to a halt at 3.5s, followed by a soft horse exhale fading into stillness.",
      }),
      modelLabel: "mock-vision",
    });

    const first = await analyzeVideoWindowForFoley({
      localVideoPath: videoFile,
      sourceStartSec: 0,
      sourceEndSec: 4,
      shotDurationSec: 10,
      soundBrief: "蹄声由急到停。最后一蹄之后，听见马喘了一口气。",
      timelineWindowSummary: "同期音轨: 旁白 2–9.5s",
      kind: "sfx",
      visionFn,
    });
    expect(first).toEqual({
      visualTimeline: "0-3.5s horse trots in, 3.5-4s stops, 4-8s still, 8-10s hard cut",
      activeStartSec: 0,
      activeEndSec: 4.8,
      foleyPrompt: "Crisp horse hooves trotting on dirt road slowing to a halt at 3.5s, followed by a soft horse exhale fading into stillness.",
    });
    expect(visionFn).toHaveBeenCalledTimes(1);
    expect(visionFn.mock.calls[0][0].imageUrls.length).toBe(6);

    // Repeated call hits cache without invoking vision again
    const second = await analyzeVideoWindowForFoley({
      localVideoPath: videoFile,
      sourceStartSec: 0,
      sourceEndSec: 4,
      shotDurationSec: 10,
      soundBrief: "蹄声由急到停。最后一蹄之后，听见马喘了一口气。",
      timelineWindowSummary: "同期音轨: 旁白 2–9.5s",
      kind: "sfx",
      visionFn,
    });
    expect(second).toEqual(first);
    expect(visionFn).toHaveBeenCalledTimes(1);

    // CJK inside foleyPrompt is rejected safely
    const cjkRejected = await analyzeVideoWindowForFoley({
      localVideoPath: videoFile,
      sourceStartSec: 0,
      sourceEndSec: 4,
      shotDurationSec: 10,
      soundBrief: "马蹄声不要含中文",
      timelineWindowSummary: "",
      kind: "sfx",
      visionFn: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          visualTimeline: "test",
          activeStartSec: 0,
          activeEndSec: 4,
          foleyPrompt: "Horse hooves 蹄声",
        }),
        modelLabel: "mock-vision",
      }),
    });
    expect(cjkRejected).toBeNull();
  });

  it("prefers visible V2 over occluded V1, ignores placeholder shot names, and strips take prompt boilerplate", async () => {
    const v1File = path.join(videoDir, "take-v1.mp4");
    const v2File = path.join(videoDir, "take-v2.mp4");
    makeSyntheticVideo(v1File, 2);
    makeSyntheticVideo(v2File, 2);

    expect(isPlaceholderShotText("新增镜头")).toBe(true);
    expect(isPlaceholderShotText("城门激战")).toBe(false);
    expect(
      extractCleanTakePrompt({
        prompt: `${VIDEO_ELEMENT_RULE} 同期剪辑参考（片段内秒数）：foo\n2–3秒 旁白\n城门炮火与战士冲锋。`,
      })
    ).toBe("城门炮火与战士冲锋。");

    const ctx = await readTimelineWindowContext({
      storyId: 1,
      userId: 2,
      startFrame: 1080,
      endFrame: 1380,
      timelineItems: [
        {
          stableShotId: "v1-book-shot",
          position: 7,
          visualLayer: 0,
          stackOrder: 38,
          included: true,
          timelineStartFrame: 1080,
          durationFrames: 330,
          plannedDurationMs: 11000,
          transform: { ...DEFAULT_TIMELINE_TRANSFORM },
          primaryVideoEdit: {
            takeId: 1731,
            sourceStartSec: 0,
            sourceEndSec: 11,
            effects: { playbackRate: 1, reverse: false, volume: 1, muted: false },
          },
        },
        {
          stableShotId: "v2-manual-shot",
          position: 6,
          visualLayer: 1,
          stackOrder: 40,
          included: true,
          timelineStartFrame: 1080,
          durationFrames: 300,
          plannedDurationMs: 10000,
          transform: { ...DEFAULT_TIMELINE_TRANSFORM },
          primaryVideoEdit: {
            takeId: 1761,
            sourceStartSec: 0,
            sourceEndSec: 10,
            effects: { playbackRate: 1, reverse: false, volume: 1, muted: false },
          },
        },
      ],
      extensions: {},
      storyBody: {
        shots: [
          {
            stableShotId: "v1-book-shot",
            shotNo: 8,
            promptDraft: "两名战士把担架抬进屋里。",
          },
          {
            stableShotId: "v2-manual-shot",
            shotNo: 7,
            subject: "新增镜头",
          },
        ],
      },
      loadTakes: vi.fn().mockResolvedValue([
        {
          id: 1731,
          videoKey: "take-v1.mp4",
          videoUrl: "/api/videos/take-v1.mp4",
          prompt: "抬担架",
          durationSec: 11,
        },
        {
          id: 1761,
          videoKey: "take-v2.mp4",
          videoUrl: "/api/videos/take-v2.mp4",
          prompt: `${VIDEO_ELEMENT_RULE} fallback`,
          durationSec: 10,
          parameterSnapshot: {
            promptDirector: {
              engineering: {
                userRequirement: "城门外战士在炮火烟尘中冲锋，子弹呼啸飞过。【渲染前信息包】不应保留",
              },
            },
          },
        },
      ]),
      loadSelections: vi.fn().mockResolvedValue([]),
    });

    expect(ctx.primaryLocalVideo).toMatchObject({
      localVideoPath: v2File,
      takeId: 1761,
    });
    expect(ctx.visuals).toHaveLength(1);
    expect(ctx.visuals[0].stableShotId).toBe("v2-manual-shot");
    expect(ctx.visuals[0].visualDescription).toBe("");
    expect(ctx.visuals[0].prompt).toBe("城门外战士在炮火烟尘中冲锋，子弹呼啸飞过。");
    expect(ctx.summary).not.toContain("担架");
    expect(ctx.summary).not.toContain("新增镜头");
    expect(ctx.summary).not.toContain("不应保留");
  });
});
