import { describe, expect, it } from "vitest";
import type { StoredChapterBlocks } from "../../shared/chapterStore";
import { validWritingStyle } from "../../shared/bookWritingStyle";
import { readBookShotChapter } from "../../shared/bookShotDocument";
import {
  applyShotPatchToStoryboardChapterBlocks,
  manualChapterShotModuleId,
} from "./shotChapterBackSync";

function makeBlocks(body: string, writingStyle: StoredChapterBlocks["writingStyle"]): StoredChapterBlocks {
  return {
    body,
    blockIds: [],
    containsAiText: false,
    manuscriptKind: "storyboard",
    settings: null,
    coverKey: null,
    bodyTextureKey: null,
    images: {},
    illustrations: [],
    writingStyle,
  };
}

describe("shotChapterBackSync", () => {
  it("updates a book-linked shot's text/prompt fields without disturbing embedded image or audio lines", () => {
    const body = [
      "回来的脚步",
      "画面描述：黄昏，两名战士把担架抬进屋。",
      "![图片](/api/images/stretcher.png)",
      "视频｜11秒：低机位固定。",
      "音效：远处一声闷响。",
      "![有声书:配音](/api/story-audio-asset/1226/70#frame=0)",
      "![音乐:配乐](/api/story-audio-asset/1226/44#frame=0)",
    ].join("\n");
    const style = [
      { id: "s1", format: "shot" as const, parentId: null, collapsed: false },
      { id: "s1-pic", format: "text" as const, parentId: "s1", collapsed: false },
      { id: "s1-img", format: "text" as const, parentId: "s1", collapsed: false },
      { id: "s1-vid", format: "text" as const, parentId: "s1", collapsed: false },
      { id: "s1-sfx", format: "text" as const, parentId: "s1", collapsed: false },
      { id: "s1-nar", format: "text" as const, parentId: "s1", collapsed: false },
      { id: "s1-mus", format: "text" as const, parentId: "s1", collapsed: false },
    ];
    const blocks = makeBlocks(body, style);

    const result = applyShotPatchToStoryboardChapterBlocks(blocks, {
      chapterId: 21,
      stableShotId: "book-shot-21-s1",
      draftShotId: "book-shot-21-s1",
      shotNo: 8,
      subject: "回来的脚步",
      promptDraft: "黄昏南门外，战士抬着担架穿过门槛。",
      videoPrompt: "视频｜11秒：低机位固定。",
      dialogue: "",
      sound: "音效：沉重木柄蹭过门槛。\n音乐：配乐 /api/story-audio-asset/1226/44",
      scriptText: "",
    });

    expect(result?.changed).toBe(true);
    expect(validWritingStyle(result!.blocks.body, result!.blocks.writingStyle!)).toBe(true);
    expect(result!.blocks.body).toContain("![图片](/api/images/stretcher.png)");
    expect(result!.blocks.body).toContain("![有声书:配音](/api/story-audio-asset/1226/70#frame=0)");
    expect(result!.blocks.body).toContain("![音乐:配乐](/api/story-audio-asset/1226/44#frame=0)");
    expect(result!.blocks.body).toContain("画面描述：黄昏南门外，战士抬着担架穿过门槛。");
    expect(result!.blocks.body).toContain("音效：沉重木柄蹭过门槛。");
    expect(result!.blocks.body).not.toContain("/api/story-audio-asset/1226/44\n");
  });

  it("inserts a manual shot block after the preceding shot idempotently with validWritingStyle", () => {
    const body = ["马停了", "画面描述：清晨城门。", "回来的脚步", "画面描述：黄昏南门。"].join("\n");
    const style = [
      { id: "s1", format: "shot" as const, parentId: null, collapsed: false },
      { id: "s1-pic", format: "text" as const, parentId: "s1", collapsed: false },
      { id: "s2", format: "shot" as const, parentId: null, collapsed: false },
      { id: "s2-pic", format: "text" as const, parentId: "s2", collapsed: false },
    ];
    const blocks = makeBlocks(body, style);
    const input = {
      chapterId: 21,
      stableShotId: "manual-sh06-mxj18ryy-p6gbuj",
      prevDraftShotId: "book-shot-21-s1",
      shotNo: 7,
      subject: "城门炮火冲锋",
      promptDraft: "橘红天空下战士向城门冲锋。",
      videoPrompt: "视频｜10秒：快速抖动推镜。",
      dialogue: "",
      sound: "音效：城门炮火连续爆炸轰鸣。",
      scriptText: "",
    };

    const first = applyShotPatchToStoryboardChapterBlocks(blocks, input);
    expect(first?.changed).toBe(true);
    expect(validWritingStyle(first!.blocks.body, first!.blocks.writingStyle!)).toBe(true);
    const parsed = readBookShotChapter({ id: 21, blocks: first!.blocks });
    expect(parsed.shots.map(s => s.title)).toEqual(["马停了", "城门炮火冲锋", "回来的脚步"]);
    expect(parsed.shots[1].moduleId).toBe(manualChapterShotModuleId(input.stableShotId));

    // Second run with identical values is a no-op (no duplicate shot inserted).
    const second = applyShotPatchToStoryboardChapterBlocks(first!.blocks, input);
    expect(second).toBeNull();
  });
});
