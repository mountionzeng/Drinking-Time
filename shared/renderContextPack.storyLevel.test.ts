import { describe, expect, it } from "vitest";
import { analyzeCreationEmotion, resolveCreationEmotion, type CreationEmotionState } from "./creationEmotion";
import { storyLevelRenderContextText } from "./renderContextPack";

function emotionState(raw: string): CreationEmotionState {
  return {
    schemaVersion: 1,
    revision: 1,
    history: [{
      revision: 1,
      scope: { kind: "story" },
      intent: { raw, mediumDirections: {} },
      reading: analyzeCreationEmotion(raw),
      createdAt: "2026-11-10T00:00:00.000Z",
      userId: 1,
    }],
  };
}

describe("故事级文字草稿的渲染前信息包", () => {
  const body = { shots: [{ shotNo: 1, emotion: "平静" }, { shotNo: 2, emotion: "紧张" }] };

  it("带上生效的情绪与强度，且不编造镜位", () => {
    const text = storyLevelRenderContextText({ body, creationEmotion: resolveCreationEmotion(emotionState("温暖怀念")) });
    expect(text).toContain("【渲染前信息包】");
    expect(text).toContain("情绪与强度");
    expect(text).not.toContain("全片位置");
  });

  it("没有情绪意图时不产生噪音", () => {
    expect(storyLevelRenderContextText({ body })).toBe("");
  });
});
