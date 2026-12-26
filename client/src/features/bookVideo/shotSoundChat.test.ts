import { describe, expect, it } from "vitest";
import {
  changeSoundOrder,
  confirmsShotSound,
  isShotSoundRequest,
  isShotSoundUpdate,
  type SoundSelection,
} from "./shotSoundChat";

const shots = (): SoundSelection[] => [
  { chapterId: 1, moduleId: "m1", shotNo: 1, hasDialogue: true },
  { chapterId: 1, moduleId: "m2", shotNo: 5, hasDialogue: true },
];

describe("shot sound chat", () => {
  it("turns an explicit shot request into both tracks", () => {
    const rows = changeSoundOrder("生成第05镜的配乐和配音", shots(), []);
    expect(rows.map(row => [row.moduleId, row.kind])).toEqual([
      ["m2", "music"],
      ["m2", "narration"],
    ]);
  });

  it("changes only the named parameter of each track", () => {
    const initial = changeSoundOrder("生成第05镜的配乐和配音", shots(), []);
    const revised = changeSoundOrder(
      "配乐从第 2 秒开始，旁白换女声",
      shots(),
      initial
    );
    expect(revised.map(row => [row.kind, row.edits])).toEqual([
      ["music", { startFrame: 60 }],
      ["narration", { voice: "female" }],
    ]);
  });

  it("keeps a music brief out of timing words", () => {
    const rows = changeSoundOrder("配乐从第 2 秒开始", shots(), []);
    expect(rows[0].edits).toEqual({ startFrame: 60 });
    const brief = changeSoundOrder("生成第05镜的配乐，用钢琴", shots(), []);
    expect(brief[0].edits.intent).toBe("用钢琴");
  });

  it("applies a follow-up without a music keyword to the named track", () => {
    const initial = changeSoundOrder("生成第05镜的配乐和配音", shots(), []);
    const revised = changeSoundOrder("更克制一点", shots(), initial);
    expect(revised.map(row => [row.kind, row.edits])).toEqual([
      ["music", { intent: "更克制一点" }],
      ["narration", {}],
    ]);
  });

  it("does not swallow video rendering commands", () => {
    for (const text of ["渲染视频", "生成视频", "改图"])
      expect(isShotSoundRequest(text)).toBe(false);
    expect(isShotSoundUpdate("渲染视频")).toBe(false);
    expect(confirmsShotSound("渲染视频")).toBe(false);
    expect(confirmsShotSound("确认提交渲染")).toBe(true);
  });

  it("still generates music when the row asked for it explicitly", () => {
    const silent: SoundSelection[] = [
      {
        chapterId: 1,
        moduleId: "m1",
        shotNo: 1,
        hasDialogue: true,
        silentMusic: true,
      },
    ];
    expect(
      changeSoundOrder("生成第01镜的配乐", silent, []).map(row => row.kind)
    ).toEqual(["music"]);
  });

  it("skips a deliberately silent track when the request is generic", () => {
    const silent: SoundSelection[] = [
      {
        chapterId: 1,
        moduleId: "m1",
        shotNo: 1,
        hasDialogue: true,
        silentMusic: true,
      },
    ];
    expect(
      changeSoundOrder("生成配乐和配音", silent, []).map(row => row.kind)
    ).toEqual(["narration"]);
  });

  it("generates narration only when the user asks for it alone", () => {
    const rows = changeSoundOrder("生成第05镜的旁白，只做配音", shots(), []);
    expect(rows.map(row => row.kind)).toEqual(["narration"]);
  });

  it("keeps the previous draft when an edit names a missing shot", () => {
    const initial = changeSoundOrder("生成第05镜的配乐和配音", shots(), []);
    const before = JSON.stringify(initial);
    expect(() =>
      changeSoundOrder("生成第09镜的配乐", shots(), initial)
    ).toThrow(/没有找到这个镜头/);
    expect(JSON.stringify(initial)).toBe(before);
  });

  it("includes sfx only when the shot has sfx directions or the user asks for it explicitly", () => {
    const withSfx: SoundSelection[] = [
      { chapterId: 1, moduleId: "m1", shotNo: 1, hasDialogue: true, hasSfx: true },
      { chapterId: 1, moduleId: "m2", shotNo: 2, hasDialogue: true, hasSfx: false },
    ];
    expect(isShotSoundRequest("补第01镜的音效")).toBe(true);
    expect(isShotSoundRequest("生成全片配乐、音效和配音")).toBe(true);
    expect(confirmsShotSound("确认生成音效")).toBe(true);
    expect(
      changeSoundOrder("生成全片配乐、音效和配音", withSfx, [], "all").map(r => [r.moduleId, r.kind])
    ).toEqual([
      ["m1", "music"],
      ["m1", "sfx"],
      ["m1", "narration"],
      ["m2", "music"],
      ["m2", "narration"],
    ]);
    expect(
      changeSoundOrder("生成第02镜的音效，只做音效", withSfx, []).map(r => [r.moduleId, r.kind])
    ).toEqual([["m2", "sfx"]]);
    expect(
      changeSoundOrder("音效从第 1 秒到第 4 秒，轻风渐弱", withSfx, [], 1)
    ).toEqual([
      {
        chapterId: 1,
        moduleId: "m1",
        shotNo: 1,
        kind: "sfx",
        edits: { startFrame: 30, endFrame: 120, intent: "轻风渐弱" },
      },
    ]);
  });
});
