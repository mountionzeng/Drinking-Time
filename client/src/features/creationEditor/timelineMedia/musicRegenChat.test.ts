import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPendingMusicRegenQuote,
  getPendingMusicRegenQuote,
  handleMusicRegenChat,
  isMusicRegenCancel,
  isMusicRegenConfirm,
} from "./musicRegenChatStore";

beforeEach(() => {
  clearPendingMusicRegenQuote(1226);
});

describe("C: music regeneration chat quote -> confirm -> generate flow", () => {
  it("quotes layered whole-film music without calling paid generateSceneAudio", async () => {
    const quoteSceneAudio = vi.fn().mockResolvedValue({
      quoteToken: "tok-music-layered-1234567890123456789012345678901234567890",
      kind: "music",
      provider: "302-minimax",
      model: "music-01",
      currency: "CNY",
      estimatedCny: 0.15,
      expiresAt: Date.now() + 300_000,
      prompt: "分层递进配乐",
      context: {
        shotNo: 1,
        endShotNo: 22,
        startFrame: 0,
        durationFrames: 6780,
        dialogue: "九月十八日，满城解放。",
        filmPosition: "全片 22 镜",
      },
    });
    const generateSceneAudio = vi.fn();

    const res = await handleMusicRegenChat({
      storyId: 1226,
      instruction: "背景音乐太单调，换一版更有层次的",
      scope: "story",
      targetFrame: 0,
      musicClipsCount: 10,
      quoteSceneAudio,
      generateSceneAudio,
    });

    expect(res.handled).toBe(true);
    expect(quoteSceneAudio).toHaveBeenCalledWith({
      storyId: 1226,
      kind: "music",
      scope: "story",
      targetFrame: 0,
      intent: "背景音乐太单调，换一版更有层次的",
    });
    expect(generateSceneAudio).not.toHaveBeenCalled();
    expect(res.reply).toContain("10 段");
    expect(res.reply).toContain("302-minimax");
    expect(res.reply).toMatch(/算力/);
    expect(res.reply).toContain("确认生成音乐");
    expect(getPendingMusicRegenQuote(1226)?.quoteToken).toContain("tok-music-layered");
  });

  it("recognizes explicit confirmation and calls generateSceneAudio with exact quoteToken", async () => {
    expect(isMusicRegenConfirm("确认生成音乐")).toBe(true);
    expect(isMusicRegenConfirm("确认生成配乐")).toBe(true);
    expect(isMusicRegenConfirm("先不生成")).toBe(false);
    expect(isMusicRegenCancel("取消")).toBe(true);

    const quoteSceneAudio = vi.fn().mockResolvedValue({
      quoteToken: "tok-music-layered-1234567890123456789012345678901234567890",
      kind: "music",
      provider: "302-minimax",
      model: "music-01",
      currency: "CNY",
      estimatedCny: 0.15,
      expiresAt: Date.now() + 300_000,
      prompt: "分层递进配乐",
      context: {
        shotNo: 1,
        endShotNo: 22,
        startFrame: 0,
        durationFrames: 6780,
      },
    });
    const generateSceneAudio = vi.fn().mockResolvedValue({
      status: "ready",
      assetId: 99,
      replayed: false,
      timeline: { status: "ok", timelineVersion: 107, changed: true },
    });

    await handleMusicRegenChat({
      storyId: 1226,
      instruction: "背景音乐太单调，换一版更有层次的",
      scope: "story",
      targetFrame: 0,
      musicClipsCount: 10,
      quoteSceneAudio,
      generateSceneAudio,
    });

    const confirmed = await handleMusicRegenChat({
      storyId: 1226,
      instruction: "确认生成音乐",
      scope: "story",
      targetFrame: 0,
      musicClipsCount: 10,
      quoteSceneAudio,
      generateSceneAudio,
      confirm: true,
    });

    expect(confirmed.handled).toBe(true);
    expect(generateSceneAudio).toHaveBeenCalledTimes(1);
    expect(generateSceneAudio.mock.calls[0][0]).toMatchObject({
      storyId: 1226,
      quoteToken: "tok-music-layered-1234567890123456789012345678901234567890",
    });
    expect(confirmed.reply).toContain("#99");
    expect(getPendingMusicRegenQuote(1226)).toBeNull();
  });
});
