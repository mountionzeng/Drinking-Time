import { describe, expect, it } from "vitest";
import {
  getVideoModelCapability,
  stripImageGenOnlyDirectives,
  trimPromptAtSentenceBoundary,
} from "./videoModelCapabilities";

describe("videoModelCapabilities", () => {
  it("exposes accurate frame, duration, and prompt limits per render mode", () => {
    const vidu = getVideoModelCapability("economy");
    expect(vidu).toMatchObject({
      maxFramesPerCall: 2,
      minDurationSec: 2,
      maxDurationSec: 8,
      maxTotalPromptChars: 2000,
      supportsEndFrame: true,
    });
    const wan = getVideoModelCapability("wan-2.7");
    expect(wan).toMatchObject({
      maxFramesPerCall: 2,
      maxDurationSec: 10,
      maxTotalPromptChars: 2000,
      supportsEndFrame: true,
    });
    const kling480 = getVideoModelCapability("kling-4.5-480p");
    expect(kling480).toMatchObject({
      maxFramesPerCall: 2,
      minDurationSec: 3,
      maxDurationSec: 45,
      maxTotalPromptChars: 20000,
      supportsEndFrame: true,
    });
    const kling1080 = getVideoModelCapability("kling-4.5-1080p");
    expect(kling1080).toMatchObject({
      maxFramesPerCall: 2,
      minDurationSec: 3,
      maxDurationSec: 45,
      maxTotalPromptChars: 20000,
      supportsEndFrame: true,
    });
    const mj = getVideoModelCapability("existing");
    expect(mj).toMatchObject({
      maxFramesPerCall: 1,
      maxDurationSec: 5,
      maxTotalPromptChars: 500,
      supportsEndFrame: false,
    });
  });

  it("strips image-generation-only layout override chatter while preserving motion and spatial cues", () => {
    const raw = [
      "Slow push-in toward the shouting soldier.",
      "主体与构图覆写：解除底图单人前景构图，拉远为宽广群像视野。",
      "COMPOSITION REBUILD (OVERRIDES 图1 LAYOUT): Do NOT copy single foreground figure.",
      "定向动作「朝城头喊话」：主体须正面面向城头。",
      "【本镜用户画面描述与分帧意图】\n- 图1：把场景拉广\n- 图2：改成俯视",
      "【渲染前信息包】\n冗长的历史上下文...",
    ].join("\n\n");

    const cleaned = stripImageGenOnlyDirectives(raw);
    expect(cleaned).toContain("Slow push-in toward the shouting soldier.");
    expect(cleaned).toContain("定向动作「朝城头喊话」：主体须正面面向城头。");
    expect(cleaned).not.toContain("COMPOSITION REBUILD");
    expect(cleaned).not.toContain("OVERRIDES 图1 LAYOUT");
    expect(cleaned).not.toContain("主体与构图覆写");
    expect(cleaned).not.toContain("【本镜用户画面描述与分帧意图】");
    expect(cleaned).not.toContain("【渲染前信息包】");
  });

  it("trims cleanly at sentence or word boundaries without mid-word truncation", () => {
    const text =
      "Start wide across the battlefield. Camera pushes forward steadily toward the soldier actively fighting near the wall.";
    const trimmed = trimPromptAtSentenceBoundary(text, 70);
    expect(trimmed.length).toBeLessThanOrEqual(70);
    expect(trimmed.endsWith("fighti")).toBe(false);
    // Ends on a clean word or sentence boundary
    expect(/[.!?]$|\b(the|soldier|toward|steadily|forward|battlefield)$/.test(trimmed)).toBe(true);
  });
});
