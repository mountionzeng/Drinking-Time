import { describe, expect, it } from "vitest";
import { analyzeCreationEmotion, resolveCreationEmotion, type CreationEmotionState } from "./creationEmotion";
import { renderContextFromStory, storyLevelRenderContextText } from "./renderContextPack";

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

  it("书稿镜头字段为空时回落到 promptDraft / videoPrompt / scriptText 并带上同期时间轴信息", () => {
    const bookBody = {
      shots: [
        {
          stableShotId: "book-1",
          shotNo: 1,
          subject: "",
          action: "",
          promptDraft: "清晨，通讯员骑马赶向右上方的城门。",
          videoPrompt: "前四秒贴着马肩向前，蹄声突然停下。",
          sound: "音效：蹄声由急到停。",
        },
      ],
    };
    const { pack, entry } = renderContextFromStory({
      body: bookBody,
      stableShotId: "book-1",
      medium: "music",
      timelineWindow: "同期音轨: 旁白 2–9.5s",
    });
    expect(entry.shotContext.subject).toContain("通讯员骑马赶向右上方的城门");
    expect(entry.shotContext.action).toContain("前四秒贴着马肩向前");
    expect(pack.timelineWindow).toContain("旁白 2–9.5s");
    expect(pack.text).toContain("同期时间轴信息：同期音轨: 旁白 2–9.5s");
  });
});
