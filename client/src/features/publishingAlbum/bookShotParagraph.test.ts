import { expect, it } from "vitest";
import { numberedBookPictureSources, shotActionHeading, shotOutputSource } from "@shared/bookShotActions";
import { readBookShotChapter, shotDirections } from "@shared/bookShotDocument";
import { blockBody, newWritingBlock, restoreStyledBlocks, writingStyleOf } from "./chapterBlockTree";
import { insertShotPictureFields, setShotParagraphFormat, shotParagraphs } from "./bookShotParagraph";

const shot = { ...newWritingBlock("雨停"), format: "shot" as const };
const child = (text: string) => newWritingBlock(text, shot.id);

it("retains an edited supplementary frame's source beat when reopening the manuscript",()=>{
  const first=child("画面｜第 1 张：他先推开门。随后他递出包裹。");
  const beat={sourceId:first.id,key:"fnv1a:abcd1234:12"};
  const {blocks,added}=insertShotPictureFields([shot,first],shot.id,["门口的人伸手，包裹刚刚交接。"],"append",[beat]);
  const restored=restoreStyledBlocks(blockBody(blocks),writingStyleOf(blocks));
  expect(restored.find(r=>r.id===added[0].id)?.pictureBeat).toEqual(beat);
  expect(restored[1]).toEqual(first);
});

it.each([true,false])("appends to a shot with two existing cues and preserves all source IDs (numbered=%s)", numbered=>{
  const one=child(numbered ? "画面｜第 1 张：雨落在窗台。" : "画面：雨落在窗台。");
  const two=child(numbered ? "画面｜第 2 张：水滴落下。路人抬头。云散开。" : "画面：水滴落下。路人抬头。云散开。");
  const motion=child("视频：镜头慢慢抬起。");
  const {blocks,added}=insertShotPictureFields([shot,one,two,motion],shot.id,["路人抬头。","云散开。"],"append");
  expect(blocks).toEqual([shot,one,two,...added,motion]);
  const reopened=restoreStyledBlocks(blockBody(blocks),writingStyleOf(blocks));
  expect(numberedBookPictureSources(reopened,shot.id).map(p=>[p.number,p.moduleId])).toEqual([
    [1,one.id],[2,two.id],[3,added[0].id],[4,added[1].id],
  ]);
});

it("adds a second picture after the full legacy description and keeps the render targets after reopening", () => {
  const heading = child("画面提示词");
  const visual = child("守门人站在桥上。");
  const sound = child("音效：水声");
  const rows = [shot, heading, visual, sound];
  const { blocks, added } = insertShotPictureFields(rows, shot.id, ["桥下驶过一叶扁舟。"], "append");
  expect(blocks.map(row => row.id)).toEqual([shot.id, heading.id, visual.id, added[0].id, sound.id]);
  const reopened = restoreStyledBlocks(blockBody(blocks), writingStyleOf(blocks));
  expect(numberedBookPictureSources(reopened, shot.id).map(plan => [plan.moduleId, plan.owner.id, plan.prompt])).toEqual([
    [heading.id, shot.id, visual.text], [added[0].id, shot.id, "桥下驶过一叶扁舟。"],
  ]);
  expect(shotOutputSource(reopened, 0, "sfx")?.prompt).toBe("水声");
});

it("edits the format of a legacy heading through its body and reopens the same shot modules", () => {
  const words = "纸页上写着“声音设计：”几个字。";
  const rows = [shot, child("**画面提示词**"), child(words), child("**音效提示词**"), child("滴水声。")];
  expect(shotParagraphs(rows).get(rows[2].id)).toEqual({ start: 1, output: "image" });
  const saved = setShotParagraphFormat(rows, 2, "subtitle");
  expect(saved.map(r => r.text)).toEqual(["雨停", "字幕", words, "**音效提示词**", "滴水声。"]);
  const restored = restoreStyledBlocks(blockBody(saved), writingStyleOf(saved));
  expect(restored.map(r => r.id)).toEqual(rows.map(r => r.id));
  expect(shotOutputSource(restored, 1, "subtitle")?.prompt).toBe(words);
  expect(shotOutputSource(restored, 3, "sfx")?.prompt).toBe("滴水声。");
  const sheet = shotDirections(readBookShotChapter({ id: 1, blocks: { body: blockBody(saved), writingStyle: writingStyleOf(saved) } }).shots[0].notes);
  expect(sheet.subtitle).toEqual([words]);
});

it("keeps quoted text, emphasis and timing and safely reclassifies a spoken continuation", () => {
  const rows = [shot, child("**旁白｜第 2 秒开口，第 7 秒前收住**"), { ...child("音乐：这是我的原话。"), videoRole: "dialogue" as const }, child("出处：手记")];
  const saved = setShotParagraphFormat(rows, 2, "subtitle");
  expect(saved[1].text).toBe("字幕｜第 2 秒开口，第 7 秒前收住");
  expect(shotActionHeading(saved[2].text)?.inline).toBe(rows[2].text);
  expect(shotOutputSource(saved, 1, "subtitle")?.prompt).toBe(rows[2].text);
  expect(saved[2].videoRole).toBeUndefined();
  expect(saved[3]).toBe(rows[3]);
  for (const [raw, body] of [
    ["画面与素材：**画面提示词：**纸上写着“画面提示词：**天空**”。", "纸上写着“画面提示词：**天空**”。"],
    ["**声音设计**\n**音效提示词**\n风吹纸页。", "风吹纸页。"],
    ["**音效提示词**\n雨声。\n\n又一声。", "雨声。\n\n又一声。"],
  ]) {
    const field = shotActionHeading(raw)!;
    expect(raw.slice(field.prefix.length)).toBe(body);
    expect(field.inline).toBe(body);
  }
});

it("changes one selected paragraph without carrying its new format into adjacent prose", () => {
  const rows = [shot, child("画面描述：窗边的灯"), child("清晨的街道。"), child("丝绸的光泽。")];
  const changed = setShotParagraphFormat(rows, 2, "subtitle");
  expect(changed.map(r => r.text)).toEqual(["雨停", "画面描述：窗边的灯", "字幕：清晨的街道。", "画面描述：丝绸的光泽。"]);
  expect(shotOutputSource(changed, 2, "subtitle")?.prompt).toBe("清晨的街道。");
});

it("changes only the leading field of an inline mixed module and never the next shot", () => {
  const rows = [shot, child("画面提示词：窗边的灯\n声音设计：风声"), {...newWritingBlock("窗外"),format:"shot" as const}, newWritingBlock("云")];
  const changed = setShotParagraphFormat(rows, 1, "video");
  expect(changed[1].text).toBe("视频：窗边的灯\n声音设计：风声");
  expect(shotOutputSource(changed,0,"sfx")?.prompt).toBe("风声");
  expect(shotParagraphs(changed).get(rows[3].id)).toBeUndefined();
});
