import { expect, it } from "vitest";
import {
  bookFrameComposition,
  bookCompositionDirection,
  compositionRatioDecisions,
} from "./bookFrameComposition";
import {
  storyImageAspectRatio,
  type CreativeDecision,
} from "./storyCreativeMemory";

const text = {
  dialogue: "护理员用吊带，从楼上送下来二十只药箱。",
  motion: "镜头下移。箱底碰到掌心时停住。",
};
const read = (frame: string) => bookFrameComposition({ ...text, frame });
it("distinguishes the two hands of a receiver from a second person, and the visible batch from the shipment", () => {
  const frame = "墙下接应的人伸出双手，托住第一批送下来的药箱。";
  const dialogue = "护理员用吊带，从墙头送下来二十只药箱。";
  const close = bookFrameComposition({frame:frame+"接应者可在画外。", dialogue, motion:text.motion})!;
  const wide = bookFrameComposition({frame,dialogue,motion:text.motion})!;
  expect(close.receiving?.support).toMatchObject({handCount:2,singleReceiver:true,quantity:"第一批",focus:"hands"});
  expect(wide.receiving?.support).toMatchObject({handCount:2,singleReceiver:true,quantity:"第一批",focus:"load"});
  expect(close.blocking).not.toBe(wide.blocking);
  expect(bookCompositionDirection(wide)).toContain("双手从下方托住药箱");
  expect(bookCompositionDirection(wide)).toContain("一条吊带");
  expect(bookCompositionDirection(wide)).not.toMatch(/二十只|刚碰到|送出者可在/);
  expect(read("楼下的人用左手托住两只药箱。")?.receiving?.support).toMatchObject({handCount:1,quantity:"两只"});
  expect(read("两名护理员伸出双手，托住药箱。")?.receiving?.support).toMatchObject({singleReceiver:false});
  expect(bookFrameComposition({frame,dialogue,otherCastVisible:true})?.receiving?.support?.singleReceiver).toBe(false);
  expect(read("楼下的护理员托住药箱。")?.receiving?.support?.handCount).toBeUndefined();
  expect(read("小岚把药箱递给妈妈。")?.receiving).toBeUndefined();
  expect(read("小岚把药箱递给妈妈，妈妈伸出双手托住药箱。")?.receiving).toBeUndefined();
});
it("finds the recipient and shared contact from the adjoining prose, while respecting an explicit later cut", () => {
  const frame="吊带贴着外墙慢慢往下走。";
  const next="楼下接应的人伸出双手，托住送下来的药箱。";
  const readParagraph=(continuation:string)=>bookFrameComposition({...text,frame,paragraph:frame+continuation});
  expect(readParagraph(next)).toMatchObject({coverage:"contact",receiving:{receiver:"楼下接应的人",cargo:"药箱"}});
  expect(readParagraph("随后"+next)?.coverage).toBe("descent");
  expect(readParagraph(next.replace("药箱","一束花"))?.coverage).toBe("descent");
});
it("binds the same cargo to three different beats and does not put an entire shipment or the sender on screen", () => {
  const descent = read("吊带贴着外墙慢慢往下走。")!;
  expect(descent).toMatchObject({
    suggestedRatio: "2:3",
    visible: ["吊带", "药箱", "外墙"],
    coverage: "descent",
  });
  expect(bookCompositionDirection(descent)).not.toContain("二十只");
  const contact = read("楼下接应的人伸出双手，托住第一批送下来的药箱。")!;
  expect(contact).toMatchObject({
    suggestedRatio: "3:2",
    coverage: "contact",
    focalLength: "50 mm",
  });
  expect(contact.relations.join("")).toContain("箱底与掌心");
  expect(contact.evidence).toContain("箱底碰到掌心");
  expect(contact.visible).not.toContain("护理员");
  const after = read("吊带松了，楼下接应的人抬头望向楼上，等着下一批。")!;
  expect(after).toMatchObject({ suggestedRatio: "2:3", coverage: "reaction" });
  expect(after.visible).not.toContain("药箱");
  expect(after.relations.join("")).toContain("视线朝向楼上");
});
it("keeps a vacant part of the scene separate from the observer and unloaded line", () => {
  const plan = read("吊带松了，楼下接应的人抬头望向楼上，等着下一批。阳台上没有任何东西。上方只露出栏杆轮廓和天空。")!;
  expect(plan.coverage).toBe("reaction");
  expect(plan.vacantRegions).toEqual([{ place:"阳台上", scope:"all", evidence:"阳台上没有任何东西" }]);
  expect(plan.visible).toContain("楼下接应的人");
  expect(bookCompositionDirection(plan)).toContain("阳台上只露出建筑本身");
  expect(bookCompositionDirection(plan)).toContain("空载");
  const peopleOnly = bookFrameComposition({frame:"小岚抬头看着露台上的花盆。露台上空无一人。"});
  expect(peopleOnly?.visible).toEqual(["小岚", "露台上的花盆"]);
  expect(peopleOnly?.vacantRegions?.[0].scope).toBe("people");
  expect(peopleOnly && bookCompositionDirection(peopleOnly)).not.toContain("道具留在画外");
  expect(read("吊带松了，楼下接应的人抬头望向楼上的护理员，等着下一批。")?.vacantRegions).toBeUndefined();
  expect(read("如果楼上没有任何东西，楼下的人抬头。")?.vacantRegions).toBeUndefined();
});
it("does not import unrelated action, ambiguous transport or an explicitly excluded subject", () => {
  expect(read("楼下的人已经接过送下来的药箱。")?.receiving).toBeUndefined();
  expect(read("楼下的人伸手但还没碰到药箱。")?.receiving).toBeUndefined();
  for (const frame of [
    "桌上一杯茶。",
    "只拍吊带贴着外墙往下走。",
    "如果吊带松了，他抬头。",
  ])
    expect(read(frame)?.coverage).not.toBe("descent");
  expect(
    bookFrameComposition({
      ...text,
      dialogue: text.dialogue + "助手用吊带，从楼上放下来一幅画。",
      frame: "吊带沿墙面垂下。",
    })
  ).toBeUndefined();
  expect(
    bookFrameComposition({ ...text, frame: "女孩把画册递给妈妈。" })
  ).toMatchObject({ visible: ["女孩", "画册", "妈妈"], suggestedRatio: "3:2" });
  expect(read("两名护工把担架抬进屋内。")?.relations).toEqual([
    "两名护工把担架抬进屋内。",
  ]);
  expect(read("背包靠在椅背上。")?.visible).toEqual(["背包", "椅背上"]);
  expect(read("伞沿挡住窗框。")?.blocking).toContain("前景");
  expect(
    read("女孩把画册递给妈妈。使用85mm镜头。大特写。俯拍。")
  ).toMatchObject({
    shotSize: "大特写",
    focalLength: "85 mm",
    blocking: expect.stringContaining("俯拍"),
  });
});
it("distinguishes a per-image crop and a video ratio from a film-wide canvas", () => {
  const decision = (
    sourceText: string,
    shotNo: number,
    value = "1:1"
  ): CreativeDecision => ({
    sourceText,
    shotNo,
    kind: "aspectRatio",
    value,
    label: value,
  });
  const old = decision("这张图改成正方形，左边裁掉。", 4),
    video = decision("视频改回方形", 2);
  const ratio = (
    decisions: CreativeDecision[],
    shotNo: number,
    shotRatio?: string
  ) =>
    storyImageAspectRatio({
      decisions: compositionRatioDecisions(decisions, { shotNo }),
      shot: { shotNo },
      shotRatio,
      fallback: "2:3",
    });
  expect(ratio([old, video], 7)).toBe("2:3");
  expect(ratio([old, video], 4)).toBe("1:1");
  expect(
    ratio([decision("后续所有图片用 16:9", 2, "16:9"), old, video], 7)
  ).toBe("16:9");
  expect(ratio([old, video], 7, "3:4")).toBe("3:4");
});
it("keeps a prop's location and its owner's gesture in the same frame when their written subjects overlap", () => {
  const frame = "女孩把画册递给妈妈，书签夹在画册里。";
  const plan = bookFrameComposition({ frame })!;
  expect(plan.visible).toEqual(["女孩", "画册", "妈妈", "书签"]);
  expect(plan.relations.join("")).toContain("女孩把画册递给妈妈");
  expect(plan.relations.join("")).toContain("书签夹在画册里");
  expect(plan.suggestedRatio).toBe("3:2");
  expect(plan.blocking).toContain("交接双方");
});
