import { describe, expect, it } from "vitest";
import {
  getVideoModelCapability,
  rewriteMultiRefPromptTokens,
  stripImageGenOnlyDirectives,
  trimPromptAtSentenceBoundary,
} from "./videoModelCapabilities";

describe("videoModelCapabilities", () => {
  it("exposes accurate frame, duration, and prompt limits per render mode", () => {
    const vidu = getVideoModelCapability("economy");
    expect(vidu).toMatchObject({
      maxFramesPerCall: 7,
      minDurationSec: 2,
      maxDurationSec: 8,
      maxTotalPromptChars: 2000,
      supportsEndFrame: true,
    });
    const wan = getVideoModelCapability("wan-2.7");
    expect(wan).toMatchObject({
      maxFramesPerCall: 5,
      maxDurationSec: 10,
      maxTotalPromptChars: 2000,
      supportsEndFrame: true,
    });
    const kling480 = getVideoModelCapability("kling-4.5-480p");
    expect(kling480).toMatchObject({
      maxFramesPerCall: 9,
      minDurationSec: 3,
      maxDurationSec: 45,
      maxTotalPromptChars: 20000,
      supportsEndFrame: true,
    });
    const kling1080 = getVideoModelCapability("kling-4.5-1080p");
    expect(kling1080).toMatchObject({
      maxFramesPerCall: 9,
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

  it("rewrites multi-image reference tokens per provider style safely and idempotently", () => {
    const source = "图1走向图2，和 Image 3 挥手；忽略图10与已有的 @Image1、@2。";
    expect(rewriteMultiRefPromptTokens(source, 3, "kling")).toBe(
      "@Image1走向@Image2，和 @Image3 挥手；忽略图10与已有的 @Image1、@2。"
    );
    expect(rewriteMultiRefPromptTokens(source, 3, "vidu")).toBe(
      "@1走向@2，和 @3 挥手；忽略图10与已有的 @Image1、@2。"
    );
    expect(rewriteMultiRefPromptTokens(source, 3, "wan")).toBe(source);
    // Double-running is idempotent for kling and vidu
    const klingOnce = rewriteMultiRefPromptTokens("图1和图2及Image 3", 3, "kling");
    expect(rewriteMultiRefPromptTokens(klingOnce, 3, "kling")).toBe(klingOnce);
    const viduOnce = rewriteMultiRefPromptTokens("图1和图2及Image 3", 3, "vidu");
    expect(rewriteMultiRefPromptTokens(viduOnce, 3, "vidu")).toBe(viduOnce);
  });
});
