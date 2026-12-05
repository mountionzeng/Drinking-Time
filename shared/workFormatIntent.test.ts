import { describe, expect, it } from "vitest";
import { workFormatIntent } from "./workFormatIntent";

describe("desktop work format", () => {
  it.each([
    "做图文",
    "我想生成一个图文",
    "切回图文版",
    "我想要文字版",
    "不做视频，只想写图文",
    "我想做视频，不对，我想做图文",
  ])("selects the illustrated manuscript for %s", message => {
    expect(workFormatIntent(message)).toEqual({ format: "illustrated", selectionOnly: true });
  });
  it.each(["我想做一个短视频", "切换到分镜版", "视频", "我想要一部纪录片", "发条短视频到朋友圈"])(
    "selects the storyboard for %s",
    message => {
      expect(workFormatIntent(message)?.format).toBe("video");
    }
  );
  it.each(["请把这个故事改写成一篇图文，正文从早晨写起", "我想做一条视频，保留妈妈的原话"])(
    "forwards the full brief for %s",
    message => {
      expect(workFormatIntent(message)?.selectionOnly).toBe(false);
    }
  );
  it.each([
    "发朋友圈",
    "发社交媒体",
    "给孩子看",
    "想做一个图文还是视频？",
    "我想做个视频，也想写图文",
    "她说：“我想做短片”",
    "如果做短片",
    "要不要做图文",
    "我还没决定",
    "我不做视频",
    "我想做短视频的封面",
    "我想写图文的标题",
    "我想做第05镜的短视频",
    "用 #2477 做视频",
    "用这张图做视频",
    "继续改",
    "单图",
    "我想发张图",
    "图文和视频都要",
    "我想做图文、发短片",
  ])("preserves the open edition for %s", message => {
    expect(workFormatIntent(message)).toBeUndefined();
  });
});
