import { describe, expect, it } from "vitest";
import {
  buildSyncedShotPatch,
  extractCleanImagePrompt,
} from "./shotStoryboardSync";
import { VIDEO_ELEMENT_RULE } from "../../shared/videoMotionPolicy";

describe("shotStoryboardSync", () => {
  it("strips wrapper boilerplate from generated image prompts and ignores pure video reference frames", () => {
    expect(
      extractCleanImagePrompt({
        prompt:
          "视频参考帧 / Video reference · 第 02 镜 · Take 1682 · 源 9.133s · 剪辑修订 106",
      })
    ).toBe("");

    expect(
      extractCleanImagePrompt({
        prompt: [
          "Compose one new image from the supplied reference images.",
          "图1 is the base: its aspect ratio and overall composition carry over unless the user asks otherwise.",
          "Take from each reference only what the user names below; do not borrow anything else from them.",
          "Create exactly one cinematic key frame for SH05.",
          "在候选图 #2731 基础上修改画面（保留整体美术风格与构图基调，把想改的地方写在这里）：",
          "战士们依托残墙向城门冲锋，城墙右侧炮火炸裂。",
        ].join("\n"),
      })
    ).toBe("战士们依托残墙向城门冲锋，城墙右侧炮火炸裂。");
  });

  it("populates placeholder fields on manual shots from take and source image", () => {
    const patch = buildSyncedShotPatch(
      {
        stableShotId: "manual-sh06",
        subject: "新增镜头",
        action: "",
        promptDraft: "",
        videoPrompt: "",
        note: "手动添加，等待补充。",
        intent: "承接上一镜，等待补充画面任务。",
      },
      {
        prompt: `${VIDEO_ELEMENT_RULE} 忽视这段`,
        parameterSnapshot: {
          promptDirector: {
            engineering: {
              userRequirement:
                "以所选图片为首帧，保持暖色墨线质感。10秒连续镜头，快速抖动推镜，子弹飞过人物特效。【渲染前信息包】台词：忽略",
            },
          },
        },
      },
      {
        prompt:
          "Create exactly one cinematic key frame for SH05.\n城门外炮火连天，战士持枪推进。",
      }
    );

    expect(patch).toEqual({
      videoPrompt: "以所选图片为首帧，保持暖色墨线质感。10秒连续镜头，快速抖动推镜，子弹飞过人物特效。",
      promptDraft: "城门外炮火连天，战士持枪推进。",
      action: "以所选图片为首帧，保持暖色墨线质感。10秒连续镜头，快速抖动推镜，子弹飞过人物特效。",
      subject: "城门外炮火连天，战士持枪推进",
      scriptText: [
        "城门外炮火连天，战士持枪推进",
        "画面描述：城门外炮火连天，战士持枪推进。",
        "视频：以所选图片为首帧，保持暖色墨线质感。10秒连续镜头，快速抖动推镜，子弹飞过人物特效。",
      ].join("\n"),
      note: "",
      intent: "",
    });
  });

  it("never overwrites user-authored fields on existing book shots", () => {
    const patch = buildSyncedShotPatch(
      {
        stableShotId: "book-shot-08",
        subject: "抬担架回屋",
        action: "两名战士把担架抬进屋里。",
        promptDraft: "九月十七日黄昏，南门外。",
        videoPrompt: "低机位固定。",
        note: "保留原备注",
      },
      {
        prompt: "不应覆盖原分镜文字",
      },
      {
        prompt: "不应覆盖原画面草稿",
      }
    );

    expect(patch).toBeNull();
  });
});
