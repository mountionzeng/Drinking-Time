import { describe, expect, it } from "vitest";
import { applySoundChat, parseSoundChat } from "./soundChat";
import { emptyAudioState } from "./timelineAudioModel";
const state = () => {
  const result = emptyAudioState();
  result.tracks.find(t => t.kind === "music")!.clips.push({ id: "m", assetId: 1, timelineStartFrame: 0, sourceInFrame: 0, sourceOutFrame: 100, durationFrames: 100, gain: .25, muted: false, fadeInFrames: 0, fadeOutFrames: 0 });
  return result;
};
describe("sound chat", () => {
  it.each(["背景音乐小一点", "把音乐音量调到20%", "音乐淡出2秒", "取消音乐静音", "music quieter", "我觉得背景音乐太响了", "旁白听不清"])("recognizes %s", text => expect(parseSoundChat(text)?.type).toBe("edit"));
  it.each(["音乐小一点，旁白慢一点", "音乐和旁白小一点", "音乐小一点不要改旁白", "不要把音乐调到20%", "音乐调到500%", "第2镜音乐小一点"])("does not partly execute %s", text => expect(parseSoundChat(text)?.type).toBe("unsupported"));
  it.each(["我想做一段音乐", "爸爸听见音乐就回头了", "我在做短片，先写台词和音效提示词，不生成音乐", "音乐让我想起了去接他的那天"])(
    "leaves a creative wish or a remembered sound in chat: %s", text => expect(parseSoundChat(text)).toBeNull()
  );
  it.each(["添加背景音乐", "给整本书生成音乐", "生成有声书"])(
    "keeps explicit soundtrack and narration controls: %s", text => expect(parseSoundChat(text)).not.toBeNull()
  );
  it("leaves questions and book writing to conversation", () => {
    expect(parseSoundChat("怎么改音乐？")).toBeNull();
    expect(parseSoundChat("把这一章写得生动一些")).toBeNull();
  });
  it("changes actual gain relatively, clamps fades and leaves input unchanged", () => {
    const before = state();
    const parsed = parseSoundChat("音乐小一点，音乐淡出20秒");
    if (parsed?.type !== "edit") throw Error("parse");
    const after = applySoundChat(before, parsed.commands);
    expect(after.status).toBe("ok");
    if (after.status !== "ok") return;
    expect(after.state.tracks[2].clips[0]).toMatchObject({ gain: .2, fadeOutFrames: 100 });
    expect(before.tracks[2].clips[0].gain).toBe(.25);
  });
  it("rejects missing tracks atomically", () => {
    const parsed = parseSoundChat("音乐小一点，旁白大一点");
    if (parsed?.type !== "edit") throw Error("parse");
    const before = state();
    expect(applySoundChat(before, parsed.commands).status).toBe("error");
    expect(before.tracks[2].clips[0].gain).toBe(.25);
  });

  it("routes SFX generation and backfill requests without touching volume edits", () => {
    expect(parseSoundChat("把缺的音效补出来")).toMatchObject({
      type: "generate-sfx",
      scope: "story",
      missingOnly: true,
    });
    expect(parseSoundChat("给第3镜生成一阵轻风的音效")).toMatchObject({
      type: "generate-sfx",
      scope: "shot",
      shotNo: 3,
      missingOnly: false,
    });
    expect(parseSoundChat("模型没渲染声音，用音效模型补一下")).toMatchObject({
      type: "generate-sfx",
      scope: "story",
      missingOnly: true,
    });
    expect(parseSoundChat("把所有没有渲染的音效全部渲染出来")).toMatchObject({
      type: "generate-sfx",
      scope: "story",
      missingOnly: true,
    });
    expect(parseSoundChat("音效小一点")?.type).toBe("edit");
  });

  it("routes free speech-flow and sfx-video alignment commands", () => {
    expect(parseSoundChat("让人声连贯一点")).toEqual({
      type: "flow-speech",
      flowContinuous: true,
    });
    expect(parseSoundChat("消除人声停顿")).toEqual({
      type: "flow-speech",
      flowContinuous: true,
    });
    expect(parseSoundChat("把人声和字幕对齐")).toEqual({
      type: "flow-speech",
      flowContinuous: false,
    });
    expect(parseSoundChat("音效和视频对齐")).toEqual({
      type: "align-sfx-video",
    });
  });

  it("routes whole-film narration regeneration requests while keeping free speech-flow free", () => {
    expect(parseSoundChat("重新生成全片旁白")).toEqual({
      type: "regenerate-narration",
      intent: "重新生成全片旁白",
    });
    expect(parseSoundChat("用女声生成连贯有声书")).toEqual({
      type: "regenerate-narration",
      voiceGender: "female",
      intent: "用女声生成连贯有声书",
    });
    expect(parseSoundChat("重录男声旁白")).toEqual({
      type: "regenerate-narration",
      voiceGender: "male",
      intent: "重录男声旁白",
    });
    // Free alignment commands remain flow-speech
    expect(parseSoundChat("把人声和字幕对齐")?.type).toBe("flow-speech");
    expect(parseSoundChat("消除人声停顿")?.type).toBe("flow-speech");
  });
});
