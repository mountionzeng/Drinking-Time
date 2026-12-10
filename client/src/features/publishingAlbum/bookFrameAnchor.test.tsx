import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe,expect,it } from "vitest";
import { bookWritingStyleSchema, sameWritingStyle } from "@shared/bookWritingStyle";
import { bookImageText } from "@shared/bookImageBlock";
import { placeFrameInText, reconcileFrameAnchors } from "./bookFrameAnchor";
import { blockBody, newWritingBlock, restoreStyledBlocks, writingStyleOf } from "./chapterBlockTree";
import { inlineFrameText } from "./BookFrameText";

const shot = {...newWritingBlock("开场"), format:"shot" as const};
const nextShot = {...newWritingBlock("结尾"), format:"shot" as const};
const words = newWritingBlock("旁白：清晨风起。",shot.id);
const ending = newWritingBlock("树影轻晃。",nextShot.id);
const pic = {...newWritingBlock(bookImageText("/api/images/window.png"),shot.id),pictureAtFrame:12};
const rows = [shot,words,pic,nextShot,ending];
const anchor = {moduleId:words.id,offset:5};
const placed = placeFrameInText(rows,pic.id,anchor);
const at = (doc:typeof rows) => doc.find(b=>b.id===pic.id)!;

describe("镜头图与原稿文字位置",()=>{
  it("文字插图可绑定普通段落，保存后重开仍保留，删除段落后解除",()=>{
    const prose=newWritingBlock("清晨喝咖啡"), frame={...newWritingBlock(bookImageText("/api/images/cup.png")),pictureTextAnchor:{moduleId:prose.id,offset:5}};
    const updated=reconcileFrameAnchors([prose,frame],[{...prose,text:"我清晨喝咖啡"},frame],true);
    const reopened=restoreStyledBlocks(blockBody(updated),writingStyleOf(updated));
    expect(reopened[1].pictureTextAnchor).toEqual({moduleId:prose.id,offset:6});
    expect(reconcileFrameAnchors(reopened,[frame],true)[0].pictureTextAnchor).toBeUndefined();
  });
  it("persists an exact inline position without changing the image id, time or any words",()=>{
    expect(blockBody(placed)).toBe(blockBody(rows));
    const style = bookWritingStyleSchema.parse(writingStyleOf(placed));
    expect(sameWritingStyle(style,writingStyleOf(rows))).toBe(false);
    const restored=restoreStyledBlocks(blockBody(rows),style);
    expect(at(restored)).toMatchObject({id:pic.id,pictureAtFrame:12,pictureTextAnchor:anchor});
    expect(sameWritingStyle(style,writingStyleOf(restored))).toBe(true);
    const result=renderToStaticMarkup(<div>{inlineFrameText(words.text.slice(3),3,[{id:pic.id,offset:5,chip:<i>图</i>}])}</div>);
    expect(result).toContain('>清晨</span><i>图</i><span data-frame-words="5">风起。');
  });
  it("reassigns a moved occurrence to the destination shot and clears its old time",()=>{
    const moved=placeFrameInText(placed,pic.id,{moduleId:ending.id,offset:0});
    expect(at(moved)).toMatchObject({parentId:nextShot.id,pictureAtFrame:undefined,pictureTextAnchor:{moduleId:ending.id,offset:0}});
    expect(moved.filter(r=>r.id===pic.id)).toHaveLength(1);
    expect(restoreStyledBlocks(blockBody(moved),writingStyleOf(moved)).map(r=>r.id)).toEqual(moved.map(r=>r.id));
    expect(placeFrameInText(placed,pic.id,{moduleId:pic.id,offset:1})).toBe(placed);
  });
  it("anchors in introductory prose while retaining the original shot and time",()=>{
    const intro=newWritingBlock("天色刚亮。");
    const moved=placeFrameInText([intro,...rows],pic.id,{moduleId:intro.id,offset:2});
    expect(at(reconcileFrameAnchors([intro,...rows],moved))).toMatchObject({parentId:shot.id,pictureAtFrame:12,pictureTextAnchor:{moduleId:intro.id,offset:2}});
  });
  it("follows text edits and returns to the shot when its paragraph is removed",()=>{
    const edit=placed.map(r=>r.id===words.id ? {...r,text:"旁白：又是清晨风起。"} : r);
    expect(at(reconcileFrameAnchors(placed,edit)).pictureTextAnchor?.offset).toBe(7);
    const deleted=reconcileFrameAnchors(placed,placed.filter(r=>r.id!==words.id));
    expect(at(deleted).pictureTextAnchor).toBeUndefined();
    expect(at(deleted).pictureAtFrame).toBe(12);
  });
  it("follows the words into the second half of a split and back after a merge",()=>{
    const right = newWritingBlock(words.text.slice(4),shot.id);
    const split = reconcileFrameAnchors(placed,[shot,{...words,text:words.text.slice(0,4)},right,...placed.slice(2)]);
    expect(at(split).pictureTextAnchor).toEqual({moduleId:right.id,offset:1});
    const merged = reconcileFrameAnchors(split,split.filter(r=>r.id!==right.id).map(r=>r.id===words.id ? words : r));
    expect(at(merged).pictureTextAnchor).toEqual(anchor);
  });
});

