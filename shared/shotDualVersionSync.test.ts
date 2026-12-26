import { describe, expect, it } from "vitest";
import {
  buildStructuredShotScriptText,
  deriveDualVersionShotPatch,
  isStructuredScriptText,
  mergeShotSoundText,
  updateStructuredScriptSection,
} from "./shotDualVersionSync";

describe("shotDualVersionSync", () => {
  it("detects structured scriptText and merges sound text while preserving audio asset links", () => {
    expect(isStructuredScriptText("剧本 V1")).toBe(false);
    expect(isStructuredScriptText("画面描述：清晨城门")).toBe(true);

    const merged = mergeShotSoundText(
      "音效：远处一声闷响。\n台词｜第 2 秒开口\n有声书：回来的脚步 · 配音 /api/story-audio-asset/1226/70\n音乐：回来的脚步 · 配乐 /api/story-audio-asset/1226/44",
      ["音效：城门炮火连续爆炸轰鸣。"]
    );
    expect(merged).toContain("音效：城门炮火连续爆炸轰鸣。");
    expect(merged).not.toContain("远处一声闷响");
    expect(merged).toContain("有声书：回来的脚步 · 配音 /api/story-audio-asset/1226/70");
    expect(merged).toContain("音乐：回来的脚步 · 配乐 /api/story-audio-asset/1226/44");
    expect(merged).toContain("台词｜第 2 秒开口");
  });

  it("derives promptDraft, videoPrompt, cameraMove, sound, and dialogue when structured scriptText changes", () => {
    const derived = deriveDualVersionShotPatch(
      {
        subject: "新增镜头",
        scriptText: "",
        promptDraft: "",
        videoPrompt: "",
        sound: "有声书：配音 /api/story-audio-asset/1226/99",
      },
      {
        scriptText: [
          "城门炮火冲锋",
          "画面描述：橘红天空下，战士们依托残墙向城门洞推进。",
          "视频｜10秒：相机快速抖动推镜，0–2秒城门右侧爆炸。",
          "台词：南门强攻开始。",
          "音效：炮火轰鸣与冲锋枪点射。",
        ].join("\n"),
      }
    );

    expect(derived.subject).toBe("城门炮火冲锋");
    expect(derived.promptDraft).toBe("橘红天空下，战士们依托残墙向城门洞推进。");
    expect(derived.videoPrompt).toContain("相机快速抖动推镜");
    expect(derived.cameraMove).toContain("相机快速抖动推镜");
    expect(derived.dialogue).toBe("南门强攻开始。");
    expect(derived.sound).toContain("音效：炮火轰鸣与冲锋枪点射。");
    expect(derived.sound).toContain("/api/story-audio-asset/1226/99");
  });

  it("keeps explicit caller keys when deriving from scriptText", () => {
    const derived = deriveDualVersionShotPatch(
      { subject: "旧标题", promptDraft: "旧图", videoPrompt: "旧视频" },
      {
        scriptText: "新标题\n画面描述：新画面\n视频：新运动",
        promptDraft: "手动指定画面",
      }
    );
    expect(derived.promptDraft).toBe("手动指定画面");
    expect(derived.videoPrompt).toContain("新运动");
  });

  it("updates structured scriptText in place when prompt or sound changes, while leaving unlabelled prose untouched", () => {
    const structured = buildStructuredShotScriptText({
      subject: "城门炮火冲锋",
      promptDraft: "旧画面",
      videoPrompt: "旧动作",
      sound: "音效：旧风声",
    });
    const updated = deriveDualVersionShotPatch(
      { scriptText: structured, promptDraft: "旧画面", sound: "音效：旧风声" },
      { promptDraft: "新画面：浓烟翻滚", sound: "音效：连续爆炸轰鸣\n音乐：配乐 /api/story-audio-asset/1/2" }
    );
    expect(updated.scriptText).toContain("画面描述：新画面：浓烟翻滚");
    expect(updated.scriptText).toContain("视频：旧动作");
    expect(updated.scriptText).toContain("音效：连续爆炸轰鸣");
    expect(updated.scriptText).not.toContain("/api/story-audio-asset/");

    const plain = deriveDualVersionShotPatch(
      { scriptText: "剧本 V1", promptDraft: "图片 V1" },
      { promptDraft: "图片 V2" }
    );
    expect(plain.scriptText).toBeUndefined();

    expect(
      updateStructuredScriptSection("画面描述：A\n音效：B", "sound", "C")
    ).toBe("画面描述：A\n音效：C");
  });
});
