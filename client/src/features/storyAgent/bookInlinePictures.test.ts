import { describe, expect, it } from "vitest";
import { inlineImageToken as img } from "@shared/inlineChatImages";
import type { PictureShot } from "../publishingAlbum/ShotPictureVersions";
import { bookInlinePicturePlan as plan } from "./bookInlinePictures";

const ref = (imageId: number) => ({imageId, imageUrl:"/img/" + imageId, label:"#"+imageId});
const slotIds = [80,17,42,26];
const shot = {
  chapterId:1, moduleId:"illustrated",
  plan:slotIds.map((id,i) => ({number:i+1,moduleId:"p"+i,url:i<2 ? ref(id).imageUrl : undefined})),
  choices:[...slotIds,21].map(id => ({
    id, url:ref(id).imageUrl, status:"candidate", sourceModuleIds:["p" + (id===21 ? 2 : slotIds.indexOf(id))],
  })),
} as PictureShot;
const refs = [17,26,42,80].map(ref);

describe("inline book picture roles", () => {
  it("takes the selected candidate as the content source and finds its three peers in book order", () => {
    const words="这张图的内容我是满意的，但是绘画的风格我希望像另外三张靠齐。";
    for (const edit of [plan(img(42)+words,[ref(42)],[shot])?.edit, plan(words,[],[shot],ref(42))?.edit]) {
      expect(edit?.keepDrawing).toBe(true);
      expect(edit?.refs.map(ref=>ref.imageId)).toEqual([42,80,17,26]);
      expect(edit?.slot.moduleId).toBe("p2");
    }
    expect(plan(words,[],[shot])?.error).toBeTruthy();
    expect(plan("#42这张图的内容满意，画风向 #80 和 #26 靠齐",[],[shot])?.edit?.refs.map(r=>r.imageId)).toEqual([42,80,26]);
    for (const other of ["画风要和另外三张靠齐吗？","内容满意，另外三张的画风也很好","内容满意，画风和另外三张靠齐，再添加一个人","内容满意，画风按另外三张统一，用GPT重绘"]) {
      expect(plan(other,[ref(42)],[shot])?.edit?.keepDrawing).toBeFalsy();
    }
  });
  it("resolves the target in the sentence independently of click order", () => {
    const text = '参考'+img(17)+img(26)+'，只改'+img(42)+'的画风，也参考'+img(80)+'，不要改变构图';
    const edit = plan(text,refs,[shot])?.edit;
    expect(edit?.refs.map(p=>p.imageId)).toEqual([42,17,26,80]);
    expect(edit?.words).toContain("不要改变构图");
    expect(edit?.slot).toEqual({chapterId:1,moduleId:"p2"});
  });
  it("uses ordinal positions from the named shot or the message", () => {
    const selected = [42,26,17,80].map(ref);
    expect(plan("第01镜，参考其他三张，只改第三张的画风",selected,[shot])?.edit?.refs.map(p=>p.imageId)).toEqual([42,80,17,26]);
    expect(plan("参考其余三张，只改第三张的画风",selected,[shot])?.edit?.refs.map(p=>p.imageId)).toEqual([17,42,26,80]);
    expect(plan("第01镜，第三张和其他三张画风不搭，重新修改第三张",[],[shot])?.edit?.refs.map(p=>p.imageId)).toEqual([42,80,17,26]);
  });
  it("adopts the liked source and independently prepares the edit", () => {
    const text = img(17)+"我很满意，放进文章。第01镜，只改第三张画风，参考其他三张。";
    const result = plan(text,refs,[shot]);
    expect(result?.adopt).toEqual({ref:ref(17),shot:"1",picture:"2",inferredSlot:{chapterId:1,moduleId:"p1"}});
    expect(result?.edit?.refs.map(p=>p.imageId)).toEqual([42,80,17,26]);
    expect(result?.edit?.words).not.toMatch(/放进文章|很满意/);
  });
  it("uses the source shot number when a standalone manuscript has only one shot", () => {
    const standalone = [{ ...shot, sourceShotNo: 3 }];
    const result = plan(img(17) + "我很满意，放进文章。第03镜，只改第三张画风，参考其他三张。", refs, standalone);
    expect(result?.adopt).toMatchObject({shot:"3", picture:"2", inferredSlot:{chapterId:1, moduleId:"p1"}});
    expect(result?.edit?.slot).toEqual({chapterId:1, moduleId:"p2"});
    expect(plan("第01镜，只改第三张画风，参考其他三张。", refs, standalone)?.error).toMatch(/找不到指定的镜头/);
  });
  it("sends stable image identifiers for the book ordinals even after reordering attachments", () => {
    const edit = plan("第01镜，只改第3张的画风，参考其他三张。保留第 3 张方形构图，沿用第1张的笔触，保留第2张桌子",[],[shot])?.edit;
    expect(edit?.refs.map(ref => ref.imageId)).toEqual([42,80,17,26]);
    expect(edit?.words).toContain("只改图片 #42的画风");
    expect(edit?.words).toContain("保留图片 #42方形构图，沿用图片 #80的笔触，保留第2张桌子");
  });
  it("honors an explicit destination, including an unassigned library image", () => {
    expect(plan("把"+img(99)+"放进第01镜第3张",[ref(99)],[shot])?.adopt).toEqual({ref:ref(99),shot:"01",picture:"3"});
    expect(plan(img(99)+"放进文章",[ref(99)],[shot])?.error).toMatch(/镜头和图位/);
    expect(plan(img(17)+img(42)+"放进文章",refs,[shot])?.error).toBeTruthy();
  });
  it("leaves a pure palette match to local grading", () => {
    expect(plan("参考"+img(17)+"的颜色，修改"+img(42),[ref(17),ref(42)],[shot])).toBeUndefined();
  });
  it("keeps the original sequence for reference-before-target and target-before-reference wording", () => {
    for (const text of ["按#17的画风，把#42的笔触调成一样", "把#42改成相同画风，#17作参考", "#17作参考，#42用作底图，只改画风"])
      expect(plan(text,[ref(17),ref(42)],[shot])?.edit?.refs.map(p=>p.imageId)).toEqual([42,17]);
  });
  it("asks for a missing or ambiguous version and keeps questions and negative directions read-only", () => {
    expect(plan("统一画风，参考这几张",refs,[shot])?.error).toBeTruthy();
    expect(plan("第01镜，参考其他三张，修改第三张的画风",[ref(21),ref(42)],[shot])?.error).toBeTruthy();
    expect(plan("第01镜，参考其他两张，修改第三张的画风",[],[shot])?.error).toBeTruthy();
    for (const text of ["放进文章吗？","怎么放进文章","不要放进文章","只参考画风，不要改第三张"]) {
      const result=plan(text,refs,[shot]);expect(result?.adopt).toBeUndefined();expect(result?.edit).toBeUndefined();
    }
  });
});
