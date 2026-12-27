import { describe, expect, it } from "vitest";
import type { StoryMaterialState } from "@shared/storyMaterial";
import {
  collectShotVideoImages,
  collectShotVideoTakes,
  estimateShotVideoComposerCost,
  loadShotVideoDraft,
  saveShotVideoDraft,
  videoComposerDraftStorageKey,
} from "./shotVideoDraft";

describe("shotVideoDraft helpers", () => {
  it("persists, restores, and protects shot video drafts from empty overwrites", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };
    const key = videoComposerDraftStorageKey(1226, "manual-sh09");
    expect(key).toBe("dt:video-composer-draft:1226:manual-sh09");
    expect(videoComposerDraftStorageKey(null, "manual-sh09")).toBeNull();

    expect(
      saveShotVideoDraft(key, { prompt: "   ", startImageId: null }, storage)
    ).toBeNull();

    saveShotVideoDraft(
      key,
      {
        startImageId: 2755,
        endImageId: 2754,
        middleImageIds: [2750, 2750, 2751],
        userContent: "从全景缓慢推进至城头俯视喊话",
        prompt: "Slow push-in from wide battle shot to parapet shout.",
        cameraPlan: {
          sharedSpaceSummary: "城墙外侧与城头共享空间",
          cameraArcSummary: "推近后动作切镜",
          segments: [
            {
              index: 1,
              startImageId: 2755,
              endImageId: 2750,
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
              startImageId: 2754,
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
        },
        durationSec: 5,
        renderMode: "wan-2.7",
      },
      storage
    );
    // Attempting to save an empty draft leaves existing draft intact
    saveShotVideoDraft(key, { prompt: "", startImageId: null }, storage);

    const restored = loadShotVideoDraft(key, storage);
    expect(restored?.startImageId).toBe(2755);
    expect(restored?.endImageId).toBe(2754);
    expect(restored?.middleImageIds).toEqual([2750, 2751]);
    expect(restored?.userContent).toBe("从全景缓慢推进至城头俯视喊话");
    expect(restored?.prompt).toBe("Slow push-in from wide battle shot to parapet shout.");
    expect(restored?.cameraPlan?.segments).toHaveLength(2);
    expect(restored?.durationSec).toBe(5);
    expect(restored?.renderMode).toBe("wan-2.7");

    mem.set(key!, "{corrupt");
    expect(loadShotVideoDraft(key, storage)).toBeNull();
  });

  it("collects current-shot images first with extracted descriptions and deduplicates takes", () => {
    const material = {
      storyId: 1226,
      unassignedImages: [],
      warehouseImages: [
        {
          id: 2700,
          storyId: 1226,
          shotIdentity: "sh01",
          imageUrl: "/2700.png",
          prompt: "城门清晨远景",
        },
        {
          id: 2755,
          storyId: 1226,
          shotIdentity: "sh09",
          imageUrl: "/2755.png",
          prompt: "【分帧 1/2 · 起势】群像拉广全员战斗\n\n【时间轴剧情与情绪】\n50.1s–53.1s",
        },
        {
          id: 2754,
          storyId: 1226,
          shotIdentity: "sh09",
          imageUrl: "/2754.png",
          prompt: "【分帧 2/2 · 落点】城头俯视士兵喊话",
        },
      ],
      shots: [
        {
          stableShotId: "sh09",
          shotNo: 9,
          imageVersions: [],
          currentImage: null,
          currentVideo: { id: 1802 },
          videoTakes: [
            { id: 1801, status: "available", videoUrl: "/1801.mp4", durationSec: 5, prompt: "旧版" },
            { id: 1802, status: "available", videoUrl: "/1802.mp4", durationSec: 5, prompt: "新版" },
          ],
        },
        {
          stableShotId: "sh09-v2",
          shotNo: 9,
          imageVersions: [],
          currentImage: null,
          currentVideo: null,
          videoTakes: [
            { id: 1802, status: "available", videoUrl: "/1802.mp4", durationSec: 5, prompt: "新版" },
          ],
        },
      ],
    } as unknown as StoryMaterialState;

    const images = collectShotVideoImages(material, "sh09", "zh-CN");
    expect(images.map(i => i.imageId)).toEqual([2755, 2754, 2700]);
    expect(images[0]?.isCurrentShot).toBe(true);
    expect(images[0]?.description).toBe("【分帧 1/2 · 起势】群像拉广全员战斗");
    expect(images[2]?.isCurrentShot).toBe(false);

    const takes = collectShotVideoTakes(material, "sh09", "sh09-v2");
    expect(takes.map(t => t.id)).toEqual([1802, 1801]);
    expect(takes[0]?.isAdopted).toBe(true);
    expect(takes[1]?.isAdopted).toBe(false);
  });

  it("estimates clamped cost for wan-2.7, economy, and kling-4.5 render modes", () => {
    const wan = estimateShotVideoComposerCost({ durationSec: 5, renderMode: "wan-2.7" });
    const eco = estimateShotVideoComposerCost({ durationSec: 12, renderMode: "economy" });
    const kling480 = estimateShotVideoComposerCost({ durationSec: 30, renderMode: "kling-4.5-480p" });
    const kling1080 = estimateShotVideoComposerCost({ durationSec: 2, renderMode: "kling-4.5-1080p" });
    expect(wan.durationSec).toBe(5);
    expect(wan.estimatedCny).toBeGreaterThan(0);
    expect(wan.label).toContain("算力");
    expect(eco.durationSec).toBe(10);
    expect(eco.estimatedCny).toBeGreaterThan(0);
    expect(kling480.durationSec).toBe(30);
    expect(kling480.estimatedCny).toBe(12);
    expect(kling1080.durationSec).toBe(3);
    expect(kling1080.estimatedCny).toBe(5.37);

    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };
    const key = videoComposerDraftStorageKey(1226, "sh-kling");
    saveShotVideoDraft(
      key,
      { startImageId: 101, prompt: "kling test", durationSec: 30, renderMode: "kling-4.5-480p" },
      storage
    );
    expect(loadShotVideoDraft(key, storage)).toMatchObject({
      renderMode: "kling-4.5-480p",
      durationSec: 30,
    });
  });
});
