import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPendingSfxGenQuote,
  getPendingSfxGenQuote,
  handleSfxGenChat,
  isSfxGenCancel,
  isSfxGenConfirm,
} from "./sfxRegenChatStore";

describe("sfxRegenChatStore", () => {
  const storyId = 9991;

  beforeEach(() => {
    clearPendingSfxGenQuote(storyId);
  });

  it("quotes only shots missing coverage on the sfx track without calling generateSceneAudio", async () => {
    const quoteSceneAudio = vi.fn().mockResolvedValue({
      quoteToken: "tok-sfx-2",
      kind: "sfx",
      provider: "302-elevenlabs",
      model: "eleven_text_to_sound_v2",
      currency: "CNY",
      estimatedCny: 0.06,
      expiresAt: Date.now() + 60_000,
      prompt: "wind",
      context: {},
    });
    const generateSceneAudio = vi.fn();

    const res = await handleSfxGenChat({
      storyId,
      instruction: "把缺的音效补出来",
      scope: "story",
      missingOnly: true,
      timelineItems: [
        {
          stableShotId: "sh-1",
          position: 0,
          included: true,
          plannedDurationMs: 4000,
          durationFrames: 120,
          transform: { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0 },
        },
        {
          stableShotId: "sh-2",
          position: 1,
          included: true,
          plannedDurationMs: 5000,
          durationFrames: 150,
          transform: { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0 },
        },
      ],
      shots: [
        { stableShotId: "sh-1", shotNo: 1, sound: "音效：马蹄声。\n音乐：留白。" },
        { stableShotId: "sh-2", shotNo: 2, sound: "音效：一阵轻风，人声进来时风声低下去。\n音乐：留白。" },
      ],
      audioTracks: {
        tracks: [
          {
            kind: "sfx",
            muted: false,
            defaultGain: 1,
            clips: [
              {
                id: "sep-sh1",
                assetId: 50,
                timelineStartFrame: 0,
                sourceInFrame: 0,
                sourceOutFrame: 120,
                durationFrames: 120,
                gain: 1,
                muted: false,
                fadeInFrames: 0,
                fadeOutFrames: 0,
                linkedVisualSourceId: "primary:sh-1:take-9",
              },
            ],
          },
        ],
      },
      quoteSceneAudio,
      generateSceneAudio,
    });

    expect(quoteSceneAudio).toHaveBeenCalledTimes(1);
    expect(quoteSceneAudio).toHaveBeenCalledWith({
      storyId,
      kind: "sfx",
      scope: "shot",
      targetFrame: 120,
      stableShotId: "sh-2",
      intent: "一阵轻风，人声进来时风声低下去。",
    });
    expect(generateSceneAudio).not.toHaveBeenCalled();
    expect(res.reply).toContain("第 02 镜");
    expect(res.reply).not.toContain("第 01 镜");
    expect(res.reply).toContain("eleven_text_to_sound_v2");
    expect(res.reply).toContain("确认生成音效");
    expect(getPendingSfxGenQuote(storyId)?.items).toHaveLength(1);
  });

  it("confirms and executes quoted SFX items and clears pending quote on success", async () => {
    expect(isSfxGenConfirm("确认生成音效")).toBe(true);
    expect(isSfxGenCancel("取消")).toBe(true);

    const quoteSceneAudio = vi.fn().mockResolvedValue({
      quoteToken: "tok-sfx-1",
      kind: "sfx",
      provider: "302-elevenlabs",
      model: "eleven_text_to_sound_v2",
      currency: "CNY",
      estimatedCny: 0.06,
      expiresAt: Date.now() + 60_000,
      prompt: "wind",
      context: {},
    });
    const generateSceneAudio = vi.fn().mockResolvedValue({
      status: "ready",
      assetId: 88,
    });

    await handleSfxGenChat({
      storyId,
      instruction: "给第1镜生成一阵轻风的音效",
      scope: "shot",
      shotNo: 1,
      missingOnly: false,
      timelineItems: [
        {
          stableShotId: "sh-1",
          position: 0,
          included: true,
          plannedDurationMs: 4000,
          durationFrames: 120,
          transform: { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0 },
        },
      ],
      shots: [{ stableShotId: "sh-1", shotNo: 1, sound: "音效：一阵轻风。" }],
      quoteSceneAudio,
      generateSceneAudio,
    });

    const confirmed = await handleSfxGenChat({
      storyId,
      instruction: "确认生成音效",
      scope: "story",
      missingOnly: true,
      confirm: true,
      quoteSceneAudio,
      generateSceneAudio,
    });

    expect(generateSceneAudio).toHaveBeenCalledTimes(1);
    expect(generateSceneAudio).toHaveBeenCalledWith(
      expect.objectContaining({ storyId, quoteToken: "tok-sfx-1" })
    );
    expect(confirmed.changed).toBe(true);
    expect(confirmed.reply).toContain("素材 #88");
    expect(getPendingSfxGenQuote(storyId)).toBeNull();
  });

  it("deduplicates overlapping rows preferring explicit SFX text and includes rebuilt video/dialogue shots", async () => {
    const quoteSceneAudio = vi.fn().mockResolvedValue({
      quoteToken: "tok",
      kind: "sfx",
      provider: "302-elevenlabs",
      model: "eleven_text_to_sound_v2",
      currency: "CNY",
      estimatedCny: 0.06,
      expiresAt: Date.now() + 60_000,
      prompt: "p",
      context: {},
    });
    const t = { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0 };
    const res = await handleSfxGenChat({
      storyId,
      instruction: "把所有没有渲染的音效全部渲染出来",
      scope: "story",
      missingOnly: true,
      timelineItems: [
        { stableShotId: "sh-3-tiny", position: 0, included: true, timelineStartFrame: 0, durationFrames: 54, plannedDurationMs: 1800, transform: t },
        { stableShotId: "sh-7-dup", position: 1, included: true, timelineStartFrame: 60, durationFrames: 300, plannedDurationMs: 10000, transform: t, primaryVideoEdit: { takeId: 1, sourceStartSec: 0, sourceEndSec: 10, effects: { playbackRate: 1, reverse: false, volume: 1, muted: false } } },
        { stableShotId: "sh-8-sfx", position: 2, included: true, timelineStartFrame: 60, durationFrames: 330, plannedDurationMs: 11000, transform: t },
        { stableShotId: "sh-9-vid", position: 3, included: true, timelineStartFrame: 390, durationFrames: 300, plannedDurationMs: 10000, transform: t, visualClips: [{ id: "c1", takeId: 2, rangeId: 1, sourceStableShotId: "sh-9-vid", label: "seg1", videoUrl: "/api/videos/t.mp4", sourceStartSec: 0, sourceEndSec: 5, offsetMs: 0, durationMs: 5000 }] },
      ],
      shots: [
        { stableShotId: "sh-3-tiny", shotNo: 3, dialogue: "短静图" },
        { stableShotId: "sh-7-dup", shotNo: 7 },
        { stableShotId: "sh-8-sfx", shotNo: 8, sound: "音效：远处一声闷响。" },
        { stableShotId: "sh-9-vid", shotNo: 9 },
      ],
      quoteSceneAudio,
      generateSceneAudio: vi.fn(),
    });
    expect(isSfxGenConfirm("确认方案 1")).toBe(true);
    expect(quoteSceneAudio.mock.calls.map(c => c[0].stableShotId)).toEqual(["sh-8-sfx", "sh-9-vid"]);
    expect(res.reply).toContain("第 08 镜");
    expect(res.reply).toContain("第 09 镜");
    expect(res.reply).not.toContain("第 03 镜");
    expect(res.reply).not.toContain("第 07 镜");
  });

  it("prefers higher visual layer (V2) over buried V1 even when V1 has explicit SFX text", async () => {
    const quoteSceneAudio = vi.fn().mockResolvedValue({
      quoteToken: "tok-v2",
      kind: "sfx",
      provider: "302-elevenlabs",
      model: "eleven_text_to_sound_v2",
      currency: "CNY",
      estimatedCny: 0.06,
      expiresAt: Date.now() + 60_000,
      prompt: "p",
      context: {},
    });
    const t = { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0 };
    const res = await handleSfxGenChat({
      storyId,
      instruction: "把所有没有渲染的音效全部渲染出来",
      scope: "story",
      missingOnly: true,
      timelineItems: [
        {
          stableShotId: "sh-7-v2",
          position: 6,
          visualLayer: 1,
          stackOrder: 40,
          included: true,
          timelineStartFrame: 1080,
          durationFrames: 300,
          plannedDurationMs: 10000,
          transform: t,
          primaryVideoEdit: { takeId: 1761, sourceStartSec: 0, sourceEndSec: 10, effects: { playbackRate: 1, reverse: false, volume: 1, muted: false } },
        },
        {
          stableShotId: "sh-8-v1",
          position: 7,
          visualLayer: 0,
          stackOrder: 38,
          included: true,
          timelineStartFrame: 1080,
          durationFrames: 330,
          plannedDurationMs: 11000,
          transform: t,
        },
      ],
      shots: [
        { stableShotId: "sh-7-v2", shotNo: 7, videoPrompt: "城门外炮火爆炸冲锋" },
        { stableShotId: "sh-8-v1", shotNo: 8, sound: "音效：远处一声闷响。" },
      ],
      quoteSceneAudio,
      generateSceneAudio: vi.fn(),
    });

    expect(quoteSceneAudio.mock.calls.map(c => c[0].stableShotId)).toEqual(["sh-7-v2"]);
    expect(res.reply).toContain("第 07 镜");
    expect(res.reply).not.toContain("第 08 镜");
  });
});
