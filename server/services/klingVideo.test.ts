import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENV } from "../_core/env";
import { estimateShotVideoCost } from "../../shared/shotDirector";
import { resolveSeparatedAudioTrackKind } from "./videoAudioSeparation";
import {
  DEFAULT_KLING_BASE_URL,
  KLING_45_I2V_PATH,
  KLING_POLL_PATH,
  buildKlingI2VRequest,
  normalizeKlingBaseUrl,
  normalizeKlingImageInput,
  refreshKlingVideoTask,
  submitKling45Video,
} from "./klingVideo";
import {
  getShotVideoProviderStatus,
  refreshShotVideoTask,
  resolveShotVideoPollTarget,
} from "./videoGen";
import {
  adaptApprovedPromptForKling45,
  compileKling45Prompt,
  compileVideoPromptEngineering,
  sanitizeKlingFoleyCue,
} from "./videoPromptEngineering";
import { directionFromTimeline } from "./videoTimelineCues";
import {
  VIDEO_VISUAL_FIDELITY_CLAUSE_EN,
  withVideoElementRule,
} from "../../shared/videoMotionPolicy";

const savedEnv = { ...ENV };

beforeEach(() => {
  ENV.klingApiKey = "test-kling-key";
  ENV.klingBaseUrl = DEFAULT_KLING_BASE_URL;
  ENV.api302Key = "test-302-key";
});

afterEach(() => {
  Object.assign(ENV, savedEnv);
  vi.unstubAllGlobals();
});

describe("klingVideo helpers", () => {
  it("normalizes Beijing default origin and validates HTTPS override", () => {
    expect(normalizeKlingBaseUrl("")).toBe("https://api-beijing.klingai.com");
    expect(normalizeKlingBaseUrl("https://api-singapore.klingai.com/v1/")).toBe(
      "https://api-singapore.klingai.com"
    );
    expect(normalizeKlingBaseUrl("http://insecure.example.com")).toBe(
      "https://api-beijing.klingai.com"
    );
    expect(normalizeKlingBaseUrl("https://user:pass@api-beijing.klingai.com")).toBe(
      "https://api-beijing.klingai.com"
    );
  });

  it("strips data URI prefix to raw Base64 and passes HTTPS URLs through verbatim", () => {
    expect(normalizeKlingImageInput("https://cdn.example/frame.png")).toBe(
      "https://cdn.example/frame.png"
    );
    expect(normalizeKlingImageInput("data:image/png;base64,iVBORw0KGgo=")).toBe(
      "iVBORw0KGgo="
    );
    expect(normalizeKlingImageInput("data:image/jpeg;base64,/9j/4AAQ")).toBe(
      "/9j/4AAQ"
    );
  });

  it("builds official Kling 4.5 payload without settings.audio or settings.aspect_ratio", () => {
    const req = buildKlingI2VRequest({
      baseUrl: "https://api-beijing.klingai.com",
      prompt: "Slow push in with wind and footsteps.",
      sourceImage: "data:image/png;base64,AAAA",
      endImage: "https://cdn.example/end.jpg",
      durationSec: 12,
      resolution: "480p",
    });
    expect(req.url).toBe(`https://api-beijing.klingai.com${KLING_45_I2V_PATH}`);
    expect(req.body).toEqual({
      contents: [
        { type: "prompt", text: "Slow push in with wind and footsteps." },
        { type: "first_frame", url: "AAAA" },
        { type: "last_frame", url: "https://cdn.example/end.jpg" },
      ],
      settings: { duration: 12, resolution: "480p" },
      options: { watermark_info: { enabled: false } },
    });
    expect("audio" in req.body.settings).toBe(false);
    expect("aspect_ratio" in req.body.settings).toBe(false);
  });

  it("builds Kling 4.5 multi-image reference payload without first_frame/last_frame", () => {
    const req = buildKlingI2VRequest({
      baseUrl: "https://api-beijing.klingai.com",
      prompt: "图1走向图2，和 Image 3 交换武器。",
      sourceImage: "https://cdn.example/ignored-when-multiref.jpg",
      endImage: "https://cdn.example/ignored-end.jpg",
      referenceImages: [
        "data:image/png;base64,ONE",
        "https://cdn.example/two.jpg",
        "https://cdn.example/three.jpg",
      ],
      aspectRatio: "16:9",
      durationSec: 8,
      resolution: "1080p",
    });
    expect(req.url).toBe(`https://api-beijing.klingai.com${KLING_45_I2V_PATH}`);
    expect(req.body).toEqual({
      contents: [
        { type: "prompt", text: "@Image1走向@Image2，和 @Image3 交换武器。" },
        { type: "refer_image", url: "ONE", id: "Image1" },
        { type: "refer_image", url: "https://cdn.example/two.jpg", id: "Image2" },
        { type: "refer_image", url: "https://cdn.example/three.jpg", id: "Image3" },
      ],
      settings: { duration: 8, resolution: "1080p", aspect_ratio: "16:9" },
      options: { watermark_info: { enabled: false } },
    });
  });

  it("rejects more than 9 reference images before fetch", async () => {
    const fetcher = vi.fn();
    const res = await submitKling45Video(
      {
        prompt: "多图测试",
        sourceImage: "https://cdn.example/1.png",
        referenceImages: Array.from({ length: 10 }, (_, i) => `https://cdn.example/${i + 1}.png`),
        durationSec: 5,
        resolution: "480p",
      },
      { fetcher }
    );
    expect(res).toMatchObject({ status: "error", submissionState: "not_submitted" });
    if (res.status === "error") {
      expect(res.message).toContain("已达到图像上限");
      expect(res.message).toContain("9 张");
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("maps Kling takes to the sfx lane during audio separation", () => {
    expect(
      resolveSeparatedAudioTrackKind({
        provider: "kling",
        model: "kling-4.5-preview",
      })
    ).toBe("sfx");
  });

  it("quotes Kling 4.5 480p/1080p across 3–45s and rejects out-of-range durations", () => {
    expect(
      estimateShotVideoCost({
        durationSec: 3,
        motion: "low",
        priceProfile: "kling-4.5-480p",
      }).estimatedCny
    ).toBe(1.2);
    expect(
      estimateShotVideoCost({
        durationSec: 45,
        motion: "low",
        priceProfile: "kling-4.5-480p",
      })
    ).toMatchObject({ durationSec: 45, estimatedCny: 18 });
    expect(
      estimateShotVideoCost({
        durationSec: 5,
        motion: "low",
        priceProfile: "kling-4.5-1080p",
      }).estimatedCny
    ).toBe(8.95);
    expect(() =>
      estimateShotVideoCost({
        durationSec: 2,
        motion: "low",
        priceProfile: "kling-4.5-480p",
      })
    ).toThrow(/3至45秒/);
    expect(() =>
      estimateShotVideoCost({
        durationSec: 46,
        motion: "low",
        priceProfile: "kling-4.5-1080p",
      })
    ).toThrow(/3至45秒/);
  });
});

describe("submitKling45Video", () => {
  it("refuses submission before fetch when KLING_API_KEY is missing", async () => {
    ENV.klingApiKey = "";
    const fetcher = vi.fn();
    const res = await submitKling45Video(
      {
        prompt: "Push in.",
        sourceImage: "https://cdn.example/start.png",
        durationSec: 5,
        resolution: "480p",
      },
      { fetcher }
    );
    expect(res.status).toBe("error");
    if (res.status === "error") {
      expect(res.submissionState).toBe("not_submitted");
      expect(res.message).toContain("KLING_API_KEY");
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects out-of-range duration without touching the network", async () => {
    const fetcher = vi.fn();
    const res = await submitKling45Video(
      {
        prompt: "Push in.",
        sourceImage: "https://cdn.example/start.png",
        durationSec: 2,
        resolution: "480p",
      },
      { fetcher }
    );
    expect(res).toMatchObject({
      status: "error",
      submissionState: "not_submitted",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sends Bearer auth to domestic Beijing endpoint by default and respects KLING_BASE_URL override", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        code: 0,
        message: "ok",
        request_id: "req-1",
        data: { id: "893605946402811985", status: "submitted" },
      })
    );
    const res = await submitKling45Video(
      {
        prompt: "Rain tapping on window, subtle camera push.",
        sourceImage: "data:image/png;base64,BBBB",
        durationSec: 5,
        resolution: "1080p",
      },
      { fetcher }
    );
    expect(res).toMatchObject({
      status: "ok",
      taskId: "893605946402811985",
      submitUrl: "https://api-beijing.klingai.com/image-to-video/kling-4.5-preview",
    });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://api-beijing.klingai.com/image-to-video/kling-4.5-preview");
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-kling-key"
    );

    ENV.klingBaseUrl = "https://api-singapore.klingai.com";
    await submitKling45Video(
      {
        prompt: "Second call.",
        sourceImage: "https://cdn.example/a.png",
        durationSec: 3,
        resolution: "480p",
      },
      { fetcher }
    );
    expect(fetcher.mock.calls[1]![0]).toBe(
      "https://api-singapore.klingai.com/image-to-video/kling-4.5-preview"
    );
  });

  it("classifies HTTP 400 / code 1201 as not_submitted and 429/502/network/missing-id as unknown", async () => {
    const http400 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ code: 1201, message: "Invalid parameter: contents" }), {
        status: 400,
      })
    );
    expect(
      await submitKling45Video(
        { prompt: "p", sourceImage: "https://cdn.example/a.png", durationSec: 5, resolution: "480p" },
        { fetcher: http400 }
      )
    ).toMatchObject({ status: "error", submissionState: "not_submitted" });

    const code1201 = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ code: 1201, message: "Invalid parameter" })
    );
    expect(
      await submitKling45Video(
        { prompt: "p", sourceImage: "https://cdn.example/a.png", durationSec: 5, resolution: "480p" },
        { fetcher: code1201 }
      )
    ).toMatchObject({ status: "error", submissionState: "not_submitted" });

    for (const status of [429, 502]) {
      const f = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ message: "upstream issue" }), { status })
      );
      expect(
        await submitKling45Video(
          { prompt: "p", sourceImage: "https://cdn.example/a.png", durationSec: 5, resolution: "480p" },
          { fetcher: f }
        )
      ).toMatchObject({ status: "error", submissionState: "unknown" });
    }

    const netErr = vi.fn<typeof fetch>().mockRejectedValue(new Error("ECONNRESET"));
    expect(
      await submitKling45Video(
        { prompt: "p", sourceImage: "https://cdn.example/a.png", durationSec: 5, resolution: "480p" },
        { fetcher: netErr }
      )
    ).toMatchObject({ status: "error", submissionState: "unknown" });

    const noId = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ code: 0, message: "ok", data: {} })
    );
    expect(
      await submitKling45Video(
        { prompt: "p", sourceImage: "https://cdn.example/a.png", durationSec: 5, resolution: "480p" },
        { fetcher: noId }
      )
    ).toMatchObject({ status: "error", submissionState: "unknown" });
  });
});

describe("refreshKlingVideoTask and videoGen routing", () => {
  it("parses data[] array matching by task id across processing, succeeded, failed, and query error", async () => {
    const processingFetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        code: 0,
        data: [
          { id: "other", status: "succeeded", outputs: [{ type: "video", url: "https://wrong.mp4" }] },
          { id: "task-123", status: "processing" },
        ],
      })
    );
    expect(await refreshKlingVideoTask("task-123", { fetcher: processingFetcher })).toEqual({
      status: "processing",
      taskId: "task-123",
    });
    expect(processingFetcher.mock.calls[0]![0]).toBe(
      "https://api-beijing.klingai.com/tasks?task_ids=task-123"
    );

    const succeededFetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        code: 0,
        data: [
          {
            id: "task-123",
            status: "succeeded",
            outputs: [
              { type: "image", url: "https://cdn.example/thumb.jpg" },
              { type: "video", id: "draft-1", url: "https://vod.klingai.com/out.mp4" },
            ],
          },
        ],
      })
    );
    expect(await refreshKlingVideoTask("task-123", { fetcher: succeededFetcher })).toEqual({
      status: "available",
      videoUrl: "https://vod.klingai.com/out.mp4",
      taskId: "task-123",
    });

    const failedFetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        code: 0,
        data: [{ id: "task-123", status: "failed", message: "Content policy rejected" }],
      })
    );
    expect(await refreshKlingVideoTask("task-123", { fetcher: failedFetcher })).toMatchObject({
      status: "failed",
      providerConfirmed: true,
      taskId: "task-123",
      message: "Content policy rejected",
    });

    const http500Fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ message: "boom" }), { status: 500 })
    );
    expect(await refreshKlingVideoTask("task-123", { fetcher: http500Fetcher })).toMatchObject({
      status: "failed",
      queryFailed: true,
      taskId: "task-123",
    });
  });

  it("polls Kling via refreshShotVideoTask even when API302_KEY is empty", async () => {
    ENV.api302Key = "";
    const status = getShotVideoProviderStatus("kling-4.5-480p");
    expect(status).toMatchObject({
      provider: "kling",
      ready: true,
      model: "kling-4.5-preview",
      submitPath: KLING_45_I2V_PATH,
      pollPath: KLING_POLL_PATH,
      baseUrl: "https://api-beijing.klingai.com",
    });

    const target = resolveShotVideoPollTarget({
      renderMode: "kling-4.5-480p",
      submitUrl: "https://api-beijing.klingai.com/image-to-video/kling-4.5-preview",
      submitPath: KLING_45_I2V_PATH,
      pollPath: KLING_POLL_PATH,
    });
    expect(target).toEqual({
      pollPath: KLING_POLL_PATH,
      baseUrl: "https://api-beijing.klingai.com",
      source: "snapshot",
    });

    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        code: 0,
        data: [
          {
            id: "k-777",
            status: "succeeded",
            outputs: [{ type: "video", url: "https://vod.klingai.com/k777.mp4" }],
          },
        ],
      })
    );
    const refreshed = await refreshShotVideoTask("k-777", {
      fetcher,
      snapshot: {
        renderMode: "kling-4.5-480p",
        submitUrl: "https://api-beijing.klingai.com/image-to-video/kling-4.5-preview",
        submitPath: KLING_45_I2V_PATH,
        pollPath: KLING_POLL_PATH,
      },
    });
    expect(refreshed).toEqual({
      status: "available",
      videoUrl: "https://vod.klingai.com/k777.mp4",
      taskId: "k-777",
    });
  });
});

describe("compileKling45Prompt", () => {
  it("strips internal audio asset links and dialogue tags while keeping physical Foley", () => {
    const raw =
      "声音：音效：远处一声闷响。画面切回时，两个人的脚步一齐慢下来。\n台词｜第 2 秒开口\n有声书：回来的脚步 · 配音 /api/story-audio-asset/1226/70\n音乐：回来的脚步 · 配乐 /api/story-audio-asset/1226/44";
    expect(sanitizeKlingFoleyCue(raw)).toBe(
      "远处一声闷响。画面切回时，两个人的脚步一齐慢下来。"
    );
    const flattened =
      "声音：音效：远处一声闷响。两个人的脚步一齐慢下来。 台词｜第 2 秒开口 有声书：回来的脚步 · 配音 /api/story-audio-asset/1226/70 音乐：回来的脚步 · 配乐 /api/story-audio-asset/1226/44";
    expect(sanitizeKlingFoleyCue(flattened)).toBe(
      "远处一声闷响。两个人的脚步一齐慢下来。"
    );
    expect(
      sanitizeKlingFoleyCue("不生成可视化声音元素；仅按画面动作的因果节拍控制速度")
    ).toBe("");
  });

  it("preserves core prompt engineering sections, reinforces 2D look, and outputs Foley-only Native Audio", () => {
    const eng = compileVideoPromptEngineering({
      shotNo: 8,
      cueCode: "SH08",
      draftPrompt: "两名战士把担架抬进屋门，最后空门口停两秒。",
      fallbackPrompt: "两名战士把担架抬进屋门。",
      currentShot: {
        cameraMove: "低机位固定",
        materialTexture: "纸上墨线与色块，适度排线与颗粒",
        sound:
          "音效：远处一声闷响。两个人的脚步一齐慢下来。\n台词｜第 2 秒开口\n有声书：回来的脚步 · 配音 /api/story-audio-asset/1226/70\n音乐：回来的脚步 · 配乐 /api/story-audio-asset/1226/44",
        dialogue: "九月十七日黄昏，南门强攻受挫。",
        emotionPacing: "沉重放缓",
      },
    });
    const compiled = compileKling45Prompt(eng, {
      durationSec: 6,
      hasEndFrame: false,
    });
    expect(compiled).toContain(eng.materialLock);
    expect(compiled).toContain("Medium lock: Keep the exact 2D hand-drawn illustration look");
    expect(compiled).toContain("Total duration: 6s");
    expect(compiled).toContain("Causal three-beat motion:");
    expect(compiled).toContain("Camera plan:");
    expect(compiled).toContain("Preservation:");
    expect(compiled).toContain("Negative constraints:");
    expect(compiled).toContain(VIDEO_VISUAL_FIDELITY_CLAUSE_EN);
    expect(compiled).toContain(
      "Native Audio (diegetic ambient & Foley only): 远处一声闷响。两个人的脚步一齐慢下来。 Strictly NO human speech, NO voiceover, NO narration, NO background music."
    );
    expect(compiled).toContain("3D stage lock:");
    expect(compiled).not.toContain("Sound/pacing cue only; do not visualize sound");
    expect(compiled).not.toContain("/api/story-audio-asset/");
    expect(compiled).not.toContain("九月十七日黄昏，南门强攻受挫。");
    expect(withVideoElementRule(compiled).length).toBeLessThanOrEqual(20_000);
  });

  it("adapts editor-approved prompts for Kling 4.5 with medium lock, timing, spatial guard, and Foley-only audio", () => {
    const eng = compileVideoPromptEngineering({
      shotNo: 10,
      cueCode: "SH10",
      draftPrompt: "白旗晃动，守军用绳子顺下步枪。",
      fallbackPrompt: "白旗晃动。",
      currentShot: {
        materialTexture: "手绘黑墨轮廓与暖赭色块",
        sound:
          "音效：城头风声呼啸，粗麻绳摩擦砖沿，步枪木托轻碰。\n有声书：满城 /api/story-audio-asset/1226/72",
        emotionPacing:
          "克制沉稳\n人-物空间关系：守军位于高城墙上方，步枪经绳索垂向墙脚接应士兵，严禁水平递送",
      },
    });
    const approved = "首帧锚定城角白旗与垂落绳索，镜头缓慢下移跟随步枪落入墙脚士兵怀中。";
    const adapted = adaptApprovedPromptForKling45(approved, eng, {
      durationSec: 11,
      hasEndFrame: true,
      artBrief: "2D hand-drawn ink illustration with warm ochre paper grain",
    });
    expect(adapted).toContain(approved);
    expect(adapted).toContain(eng.materialLock);
    expect(adapted).toContain("Medium lock: Keep the exact 2D hand-drawn illustration look");
    expect(adapted).toContain("3D stage & 180° axis lock:");
    expect(adapted).toContain(
      "Total duration: 11s (start-to-end anchor frames; interpolate smoothly across the shared space)."
    );
    expect(adapted).toContain("人-物空间关系：守军位于高城墙上方");
    expect(adapted).toContain(
      "Native Audio (diegetic ambient & Foley only): 城头风声呼啸，粗麻绳摩擦砖沿，步枪木托轻碰。 Strictly NO human speech, NO voiceover, NO narration, NO background music."
    );
    expect(adapted).not.toContain("/api/story-audio-asset/");

    // Does not duplicate spatial guard or 3D stage lock when already present in the approved prompt.
    const alreadySpatial = `${approved}\n人-物空间关系：已有明确描述\n3D stage lock: already set`;
    const adaptedNoDup = adaptApprovedPromptForKling45(alreadySpatial, eng, {
      durationSec: 11,
      hasEndFrame: false,
    });
    expect(adaptedNoDup.match(/人-物空间关系/g)?.length).toBe(1);
    expect(adaptedNoDup.match(/3D stage/g)?.length).toBe(1);
    expect(adaptedNoDup).toContain("single starting anchor frame");
  });

  it("switches timeline cue header to Foley-only no-speech/no-BGM for Kling 4.5 while preserving default behavior", () => {
    const cue = {
      startFrame: 1708,
      endFrame: 2040,
      text: [{ from: 3.07, to: 5.84, text: "西北城角终于举起了白旗。" }],
      audio: [
        {
          kind: "music" as const,
          assetId: 59,
          name: "低沉弦乐",
          from: 0,
          to: 11.07,
          sourceIn: 0,
          sourceOut: 332,
          gain: 0.4,
          fadeIn: 0,
          fadeOut: 0,
          accents: [3.2],
        },
      ],
    };
    const klingHeader = directionFromTimeline(cue, false, {
      nativeAudioFoleyOnly: true,
    });
    expect(klingHeader).toContain("严禁朗读台词、严禁旁白人声、严禁生成背景音乐");
    expect(klingHeader).not.toContain("沿用已有配乐");

    const defaultHeader = directionFromTimeline(cue, false);
    expect(defaultHeader).toContain("沿用已有配乐");
    expect(defaultHeader).not.toContain("严禁朗读台词");
  });
});
