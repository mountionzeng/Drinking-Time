import { describe, expect, it } from "vitest";
import { parseDialogueVisualSync } from "./dialogueVisualSync";
import { parseShotFieldEdits } from "./shotFieldEdit";
import { parseSoundChat } from "./soundChat";
import {
  parseGapFillIntent,
  parseShotPaceEdit,
  parseTimestampBridgeEdit,
} from "./timelineChatIntents";

describe("A: parseTimestampBridgeEdit (时间点承接/补旁白字幕/修空档)", () => {
  it("parses natural Chinese timestamp bridge request with names at end", () => {
    const parsed = parseTimestampBridgeEdit(
      "在93秒那里加一句承接，把两个名字放到最后"
    );
    expect(parsed).toMatchObject({
      targetSec: 93,
      wantsBridge: true,
      namesAtEnd: true,
      explicitText: null,
    });
  });

  it("parses MM:SS.mmm timestamp and explicit quoted bridge text verbatim", () => {
    const parsed = parseTimestampBridgeEdit(
      "在01:33.848那里补一句承接：「枪声停下后，人们才记住彭正谟与这位长辈的名字。」"
    );
    expect(parsed).toMatchObject({
      targetSec: 93.848,
      wantsBridge: true,
      explicitText: "枪声停下后，人们才记住彭正谟与这位长辈的名字。",
    });
  });

  it("parses 分/秒 format and gap repair phrasing", () => {
    const parsed = parseTimestampBridgeEdit("在1分33秒那里修一下空档并补一句过渡旁白");
    expect(parsed).toMatchObject({
      targetSec: 93,
      wantsBridge: true,
    });
    expect(parseTimestampBridgeEdit("把93秒那里的空白补齐")).toMatchObject({
      targetSec: 93,
      wantsGapFix: true,
    });
  });

  it("parses standalone natural-language gap fill intents by shot, timestamp, or whole timeline", () => {
    expect(parseGapFillIntent("补齐第8镜后面的空白")).toMatchObject({
      shotNo: 8,
      targetSec: null,
    });
    expect(parseGapFillIntent("把72.5秒处的空白补齐")).toMatchObject({
      shotNo: null,
      targetSec: 72.5,
    });
    expect(parseGapFillIntent("把时间线里的空白补齐")).toMatchObject({
      shotNo: null,
      targetSec: null,
    });
    expect(parseGapFillIntent("把第8镜放大一点")).toBeNull();
  });

  it("ignores unrelated timestamp/duration/audio commands", () => {
    expect(parseTimestampBridgeEdit("第8镜时长改成9秒")).toBeNull();
    expect(parseTimestampBridgeEdit("背景音乐淡出2秒")).toBeNull();
    expect(parseTimestampBridgeEdit("把第3秒到第6秒截取出来")).toBeNull();
    expect(parseTimestampBridgeEdit("把左边城墙改暗一点")).toBeNull();
  });
});

describe("B: parseShotPaceEdit & parseDialogueVisualSync non-hijack", () => {
  it("does NOT let parseDialogueVisualSync hijack shot slow-down requests", () => {
    expect(parseDialogueVisualSync("第8镜画面放慢一点，和旁白对齐")).toBeNull();
    expect(parseDialogueVisualSync("第8镜放慢到0.75倍速，和台词同步")).toBeNull();
    expect(parseDialogueVisualSync("第8镜拉长到12秒，和旁白对齐")).toBeNull();
  });

  it("still preserves genuine dialogue-visual entrance sync requests", () => {
    expect(
      parseDialogueVisualSync("第3镜让红茶杯随着第一句旁白出现")
    ).not.toBeNull();
    expect(
      parseDialogueVisualSync("第5镜图片#12跟台词对齐入画")
    ).not.toBeNull();
  });

  it("parses natural Chinese shot pace / speed / duration edits without pre-selection", () => {
    expect(parseShotPaceEdit("第8镜画面放慢一点，和旁白对齐")).toMatchObject({
      shotNo: 8,
      mode: "slower",
      factor: 0.75,
      alignsWithNarration: true,
    });
    expect(parseShotPaceEdit("第8镜调成0.5倍速")).toMatchObject({
      shotNo: 8,
      mode: "speed",
      playbackRate: 0.5,
    });
    expect(parseShotPaceEdit("第8镜拉长到12秒")).toMatchObject({
      shotNo: 8,
      mode: "duration",
      durationSec: 12,
    });
    expect(parseShotPaceEdit("第八镜画面加快一点")).toMatchObject({
      shotNo: 8,
      mode: "faster",
      factor: 1.25,
    });
    expect(parseShotPaceEdit("第8镜拉长一点")).toMatchObject({
      shotNo: 8,
      mode: "lengthen",
    });
  });

  it("ignores audio-only speed or non-pace shot edits", () => {
    expect(parseShotPaceEdit("旁白慢一点")).toBeNull();
    expect(parseShotPaceEdit("音乐慢一点")).toBeNull();
    expect(parseShotPaceEdit("第8镜情绪改成紧张")).toBeNull();
    expect(parseShotPaceEdit("把第3镜画面放大2倍")).toBeNull();
    // 拉长/放慢让位给时间线节奏路由，不落入纯字段修改
    expect(parseShotFieldEdits("第8镜拉长到12秒")).toEqual([]);
    expect(parseShotFieldEdits("第8镜画面放慢一点，和旁白对齐")).toEqual([]);
  });
});

describe("C: parseSoundChat layered music regeneration intent", () => {
  it("recognizes whole-film music redesign requests instead of dead-ending at unsupported", () => {
    expect(parseSoundChat("背景音乐太单调，换一版更有层次的")).toEqual({
      type: "regenerate-music",
      scope: "story",
      intent: "背景音乐太单调，换一版更有层次的",
    });
    expect(parseSoundChat("配乐太单一，重新生成一版更有起伏的")).toEqual({
      type: "regenerate-music",
      scope: "story",
      intent: "配乐太单一，重新生成一版更有起伏的",
    });
  });

  it("recognizes single-shot music redesign requests with shotNo", () => {
    expect(parseSoundChat("第12镜的背景音乐太单调，换一版更有层次的")).toEqual({
      type: "regenerate-music",
      scope: "shot",
      shotNo: 12,
      intent: "第12镜的背景音乐太单调，换一版更有层次的",
    });
  });

  it("recognizes free add-music-track requests without triggering paid music regeneration", () => {
    expect(parseSoundChat("直接再加一个音乐剪辑栏")).toEqual({
      type: "add-music-track",
    });
    expect(parseSoundChat("新增一条音乐轨")).toEqual({
      type: "add-music-track",
    });
  });
});
