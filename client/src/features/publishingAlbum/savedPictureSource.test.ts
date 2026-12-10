import { expect, it } from "vitest";
import { matchesSavedPictureSource, revisePictureDescription } from "./savedPictureSource";
import { shotOutputSource } from "@shared/bookShotActions";
import {readBookShotChapter} from "@shared/bookShotDocument";

const style = [
  { id: "shot", parentId: null, format: "shot" as const, collapsed: false },
  { id: "picture", parentId: "shot", format: "text" as const, collapsed: false },
  { id: "other", parentId: "shot", format: "text" as const, collapsed: false },
];
const picture = "画面：米白色的书页。";
const base = {body: ["书页", picture, "音乐：风声"].join("\n"), writingStyle: style};
const selection = { id: "picture", text: picture, prompt: "米白色的书页。", selectionId: "picture" };

it("edits the original picture span in a legacy mixed module, retaining its page source and identical words in video and dialogue", () => {
  const text = "视频：桥下有船。\n画面｜第 2 张：见第268页，桥下有船。\n台词：桥下有船。";
  const rows = style.slice(0,2).map((s,i)=>({...s,text:i ? text : "渡口"}));
  const source = shotOutputSource(rows,0,"image",true)!;
  const selected = {id:"picture",text,prompt:source.prompt,selectionId:"shot",shotOwner:"shot"};
  expect(source.pictureFields!.map(f=>f.value)).toEqual(["桥下有船。"]);
  const edit = revisePictureDescription(rows,selected,source.pictureFields!,["桥下停着一艘竹筏。"]);
  expect(edit.rows[1].text).toBe("视频：桥下有船。\n画面｜第 2 张：见第268页，桥下停着一艘竹筏。\n台词：桥下有船。");
  expect(edit.selection.prompt).toBe("桥下停着一艘竹筏。");
  expect(()=>revisePictureDescription(edit.rows,selected,source.pictureFields!,["过期修改"])).toThrow("已变化");
});

it("preserves split headings and paragraph IDs on save and retry", () => {
  const rows = [style[0],style[1],{...style[2],id:"a"},{...style[2],id:"b"}].map((s,i)=>({...s,text:["渡口","画面｜第 2 张","岸边的树。","船头的灯。"][i]}));
  const read = shotOutputSource(rows,1,"image",true)!;
  const selected = {id:"a",text:rows[2].text,parts:read.parts,prompt:read.prompt,selectionId:"picture",shotOwner:"shot"};
  const edit = revisePictureDescription(rows,selected,read.pictureFields!,["岸边的树。","船头的灯熄灭。"]);
  expect(edit.rows.slice(0,3)).toEqual(rows.slice(0,3));
  expect(edit.selection.parts?.map(p=>p.id)).toEqual(["a","b"]);
  expect(revisePictureDescription(edit.rows,edit.selection,edit.selection.pictureFields!,["岸边的树。","船头的灯熄灭。"]).rows.every((r,i)=>r===edit.rows[i])).toBe(true);
});

it("merges two paragraphs in one description without consuming the next picture or losing its ID", () => {
  const rows = ["渡口","画面｜第 1 张","岸边的树。","船头的灯。","画面｜第 2 张：船进港。"].map((text,i)=>({
    ...style[i ? 1 : 0],id:["shot","picture","a","b","next"][i],text,
  }));
  const image = shotOutputSource(rows,1,"image",true)!;
  const selected = {id:"a",text:rows[2].text,parts:image.parts,prompt:image.prompt,selectionId:"picture",shotOwner:"shot"};
  const edit = revisePictureDescription(rows,selected,image.pictureFields!,["船灯照亮岸边的树。",""]);
  expect(edit.selection.prompt).toBe("船灯照亮岸边的树。");
  expect(edit.rows.map(r=>r.id)).toEqual(rows.map(r=>r.id));
  expect(edit.rows.at(-1)).toEqual(rows.at(-1));
});

it("requires the source shot's saved setting to match even when the destination text did not change",()=>{
  const raw = "画面：同一条步道。";
  const doc={body:["步道","画面：清晨的公园步道。","树荫",raw].join("\n"), writingStyle:[
    {id:"first",parentId:null,format:"shot" as const,collapsed:false},
    {id:"scene",parentId:"first",format:"text" as const,collapsed:false},
    {id:"next",parentId:null,format:"shot" as const,collapsed:false},
    {id:"picture",parentId:"next",format:"text" as const,collapsed:false},
  ]};
  const sceneLink=readBookShotChapter({id:2,blocks:doc},undefined,9).shots[1].link;
  const selected={id:"picture",text:raw,selectionId:"picture",prompt:"同一条步道。",shotOwner:"next",precedingShots:9,sceneLink};
  expect(sceneLink?.sourceNumber).toBe(10);
  expect(matchesSavedPictureSource(selected,doc,doc)).toBe(true);
  expect(matchesSavedPictureSource(selected,doc,{...doc,body:doc.body.replace("清晨","黄昏")})).toBe(false);
});

it("can render identical picture directions while a different module has unsaved edits", () => {
  const local = {...base, body: base.body.replace("风声", "留白")};
  expect(matchesSavedPictureSource(selection, local, base)).toBe(true);
  expect(matchesSavedPictureSource({ id: "picture", text: picture }, local, base)).toBe(true);
});
it("requires the saved text, stable module, shot and full image prompt to match", () => {
  expect(matchesSavedPictureSource(selection, base, {...base, body: base.body.replace("米白色","黑色")})).toBe(false);
  expect(matchesSavedPictureSource(selection, base, {...base, writingStyle: style.map(s => ({...s,id:s.id+"2"}))})).toBe(false);
  expect(matchesSavedPictureSource(selection, base, {...base, writingStyle: style.map(s=>({...s,parentId:null}))})).toBe(false);
  expect(matchesSavedPictureSource({...selection, prompt:"另一个要求"}, base, base)).toBe(false);
  expect(matchesSavedPictureSource({id:"absent",text:picture},base,base)).toBe(false);
});
