import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createGeneratedImage,
  createStory,
  getVideoTakeById,
  resetMemoryStateForTesting,
} from "../db";
import { estimateShotVideoCameraPlanCost } from "../../shared/shotVideoCameraPlan";
import {
  startShotCameraSequence,
  stitchCameraSequenceFiles,
} from "./shotVideoSequence";
import { ENV } from "../_core/env";

const runFile = promisify(execFile);
const savedEnv = { ...ENV };

describe("shotVideoSequence", () => {
  beforeEach(() => {
    resetMemoryStateForTesting();
    ENV.api302Key = "test-key";
    ENV.api302BaseUrl = "https://api.302ai.cn";
  });

  afterEach(() => {
    Object.assign(ENV, savedEnv);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("rejects mismatched quote before submitting any child segment", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);

    const res = await startShotCameraSequence(
      {
        storyId: 1,
        shotNo: 9,
        stableShotId: "sh09",
        renderMode: "economy",
        segments: [
          {
            index: 1,
            startImageId: 1,
            endImageId: 2,
            mode: "start_end",
            transitionFromPrev: null,
            durationSec: 4,
            vantagePoint: "城下",
            objectMotion: "冲锋",
            cameraMotion: "推近",
            prompt: "seg 1",
          },
          {
            index: 2,
            startImageId: 3,
            endImageId: null,
            mode: "single_start",
            transitionFromPrev: "cut_on_action",
            durationSec: 4,
            vantagePoint: "城头",
            objectMotion: "喊话",
            cameraMotion: "俯拍",
            prompt: "seg 2",
          },
        ],
        costConfirmation: { accepted: true, estimatedCny: 0.01 },
      },
      1
    );

    expect(res.status).toBe("error");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("submits every segment including middle frames using allowStoryImageFrame without mutating isCurrent", async () => {
    const story = await createStory({
      userId: 1,
      title: "Multi-segment shot",
      body: { shots: [{ shotNo: 9, stableShotId: "sh09-seq" }] },
    });
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const dataUrl = `data:image/png;base64,${pngBase64}`;
    const img1 = await createGeneratedImage({
      userId: 1,
      storyId: story.id,
      shotNo: "SH09",
      shotIdentity: "sh09-seq",
      imageUrl: dataUrl,
      prompt: "wide",
      isCurrent: false,
    });
    const img2 = await createGeneratedImage({
      userId: 1,
      storyId: story.id,
      shotNo: "SH09",
      shotIdentity: "sh09-seq",
      imageUrl: dataUrl,
      prompt: "mid",
      isCurrent: false,
    });
    const img3 = await createGeneratedImage({
      userId: 1,
      storyId: story.id,
      shotNo: "SH09",
      shotIdentity: "sh09-seq",
      imageUrl: dataUrl,
      prompt: "parapet",
      isCurrent: false,
    });

    const segs = [
      {
        index: 1,
        startImageId: img1.id,
        endImageId: img2.id,
        mode: "start_end" as const,
        transitionFromPrev: null,
        durationSec: 4,
        vantagePoint: "城下全景到近景",
        objectMotion: "冲锋交火",
        cameraMotion: "同侧推近",
        prompt: "Segment 1 continuous move.",
      },
      {
        index: 2,
        startImageId: img3.id,
        endImageId: null,
        mode: "single_start" as const,
        transitionFromPrev: "cut_on_action" as const,
        durationSec: 4,
        vantagePoint: "城头长焦俯拍",
        objectMotion: "仰头嘶吼",
        cameraMotion: "动作切镜",
        prompt: "Segment 2 parapet reverse.",
      },
    ];
    const quote = estimateShotVideoCameraPlanCost({ segments: segs, renderMode: "wan-2.7" });

    let count = 0;
    const fetcher = vi.fn(async () => {
      count += 1;
      return new Response(JSON.stringify({ id: `wan-seg-${count}` }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetcher);

    const started = await startShotCameraSequence(
      {
        storyId: story.id,
        shotNo: 9,
        stableShotId: "sh09-seq",
        renderMode: "wan-2.7",
        segments: segs,
        sharedSpaceSummary: "城墙内外重叠空间",
        cameraArcSummary: "推近后动作切镜至城头俯拍",
        costConfirmation: { accepted: true, estimatedCny: quote.totalEstimatedCny },
      },
      1
    );

    expect(started.status, JSON.stringify(started)).toBe("ok");
    if (started.status !== "ok") return;
    expect(started.take.status).toBe("processing");
    expect(started.take.durationSec).toBe(8);
    const snap = started.take.parameterSnapshot as { childTakeIds?: number[] };
    expect(snap.childTakeIds).toHaveLength(2);

    const c1 = await getVideoTakeById(snap.childTakeIds![0]!, 1);
    const c2 = await getVideoTakeById(snap.childTakeIds![1]!, 1);
    expect(c1?.sourceImageId).toBe(img1.id);
    expect(
      (c1?.parameterSnapshot as { submittedParameters?: { end_image?: string } })
        ?.submittedParameters?.end_image
    ).toBeTruthy();
    expect(c2?.sourceImageId).toBe(img3.id);
  });

  it("stitches two local mp4 segments seamlessly with ffmpeg", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "dt-seq-test-"));
    try {
      const a = path.join(tmp, "a.mp4");
      const b = path.join(tmp, "b.mp4");
      const out = path.join(tmp, "out.mp4");
      const ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg";
      await runFile(ffmpeg, [
        "-y", "-f", "lavfi", "-i", "color=c=red:s=320x320:d=1:r=30",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", a,
      ]);
      await runFile(ffmpeg, [
        "-y", "-f", "lavfi", "-i", "color=c=blue:s=320x320:d=1:r=30",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", b,
      ]);
      const meta = await stitchCameraSequenceFiles({ outputPath: out, inputPaths: [a, b] });
      expect(meta.width).toBe(320);
      expect(meta.height).toBe(320);
      expect(meta.durationSec).toBeGreaterThan(1.8);
      expect(meta.durationSec).toBeLessThan(2.2);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
