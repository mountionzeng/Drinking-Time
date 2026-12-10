import { expect, it } from "vitest";
import { castBasis, characterSuggestions, parseBookCharacterMerge, pictureCastNames, readChapterCast } from "./bookCharacters";

const person = (name:string) => ({name,role:"",oneLiner:""});
it("keeps a conditional staging instruction out of the cast list", () => {
  expect(characterSuggestions("人物入画时站在墙脚地面。", [])).toEqual([]);
  expect(characterSuggestions("小林站在墙脚地面。", [person("小林")])).toEqual([person("小林")]);
});
const rows = (lines: [string,string,string|null][]) => lines.map(([id,text,parentId]) =>
  ({id,text,parentId,format:parentId ? "text" : "shot"}));
it("recognizes an explicit merge and reads either name as the same person", () => {
  expect(parseBookCharacterMerge("把「守军」和「伪军」改成同一个人。")).toEqual({kind:"merge",from:"守军",to:"伪军"});
  expect(parseBookCharacterMerge("守军和伪军是同一个人，保留守军")).toEqual({kind:"merge",from:"伪军",to:"守军"});
  expect(parseBookCharacterMerge("请帮我把 守军 和 伪军 改成同一个人")).toEqual({kind:"merge",from:"守军",to:"伪军"});
  expect(parseBookCharacterMerge("守军和伪军是同一个人吗？")).toBeUndefined();
  expect(characterSuggestions("守军站在门边。", [{...person("伪军"),aliases:["守军"]}]).map(p=>p.name)).toEqual(["伪军"]);
  expect(characterSuggestions("守军站在门边。", [], true, ["守军"])).toEqual([]);
});
it("reads a picture in its scene, distinguishes a companion from narration and keeps names with their actions",()=>{
  const items = rows([
    ["s","渡口交班",null],["a","画面：屋里的人坐得很近。林舟站在桌边，阿禾在他身侧。门边的工人欠着身子。","s"],
    ["b","画面：门外，两名船工抬起船桨。","s"],["voice","台词：船长林舟和副手阿禾交班。阿雪明天才到。","s"],
    ["next","夜航",null],["c","画面：船长站在船头。","next"],["d","画面：他低头。","next"],
    ["another","落日",null],["e","画面：他低头。","another"],
  ]);
  const notes=readChapterCast(items,[person("林舟"),person("阿雪")]);
  expect(notes.get("a")?.people.map(p=>p.name)).toEqual(["林舟","阿禾"]);
  expect(notes.get("a")?.narrative).toContain("船长林舟和副手阿禾交班");
  expect(notes.get("a")?.background).toContain("门边的工人欠着身子");
  expect(notes.get("b")?.people.map(p=>p.name)).toEqual(["船工"]);
  expect(notes.get("c")?.people.map(p=>p.name)).toEqual(["林舟"]);
  expect(notes.get("d")?.people.map(p=>p.name)).toEqual(["林舟"]);
  expect(notes.get("e")?.people).toEqual([]);
  const changed=readChapterCast(items,[person("林舟"),person("阿雪")],id=>id==="c"?{basis:castBasis("船长站在船头。"),names:["阿雪"]}:undefined);
  expect(changed.get("d")?.people.map(p=>p.name)).toEqual(["阿雪"]);
  const absent=readChapterCast(items,[person("林舟")],id=>id==="c"?{basis:castBasis("船长站在船头。"),excludedNames:["林舟"]}:undefined);
  expect(absent.get("d")?.people).toEqual([]);
});
it("does not create identities out of camera directions, props or fragments of a collective action",()=>{
  const frame="孩子先跑进一块日光里。老人还在树荫下。孩子回头，把手递给他。两个人并肩走出画幅。";
  expect(characterSuggestions(frame,[]).map(p=>p.name)).toEqual(["孩子","老人"]);
  expect(characterSuggestions("张和平和林舟已经向前走出几步。",[]).map(p=>p.name)).toEqual(["张和平","林舟"]);
});
it("keeps an ambiguous title open and respects the current scene when a previous identity is ruled out",()=>{
  const roster = [{...person("林舟"),role:"船长"}, person("阿禾")];
  const items = rows([
    ["first","交接",null],["a","画面：林舟站在窗边。","first"],["n1","台词：船长林舟来交班。","first"],
    ["other","接班",null],["b","画面：阿禾站在岸边。","other"],["n2","台词：阿禾担任船长。","other"],
    ["fog","雾中",null],["c","画面：船长低头。","fog"],
    ["last","值班",null],["d","画面：船长回头。","last"],["n3","台词：船长不是林舟。","last"],
  ]);
  const cast = readChapterCast(items,roster);
  expect(cast.get("c")?.people.map(p=>p.name)).toEqual(["船长"]);
  expect(cast.get("d")?.people.map(p=>p.name)).not.toContain("林舟");
  const withoutSuccessor = readChapterCast(items.filter(row=>row.id!=="n2"),roster);
  expect(withoutSuccessor.get("d")?.people.map(p=>p.name)).toEqual(["船长"]);
});
it("keeps both people in a handoff and reads a registered role even in a still without an action verb",()=>{
  const items = rows([
    ["s","换班",null],["a","画面：林舟站在窗前。","s"],
    ["b","画面：他走向阿禾，阿禾接过钥匙。","s"],
    ["c","画面：他低头。","s"],
    ["next","旧照片",null],["d","画面：只有船长的背影。","next"],
    ["e","画面：他的同伴站在岸边。","next"],["more","交接",null],
    ["f","画面：阿禾站在岸边。近处的船工望向码头。","more"],
  ]);
  const cast = readChapterCast(items,[{...person("林舟"),role:"船长"},person("阿禾")]);
  expect(cast.get("b")?.people.map(p=>p.name).sort()).toEqual(["林舟","阿禾"].sort());
  expect(cast.get("b")?.evidence.get("林舟")).toContain("他走向阿禾");
  expect(cast.get("c")?.people).toEqual([]);
  expect(cast.get("d")?.people.map(p=>p.name)).toEqual(["林舟"]);
  expect(cast.get("e")?.people.map(p=>p.name)).toEqual(["同伴"]);
  expect(cast.get("f")?.people.map(p=>p.name)).toContain("船工");
});
it("remembers a local removal as suggestions change and distinguishes an explicit empty list",()=>{
  const old={basis:castBasis("旧文"),excludedNames:["船工"]};
  expect(pictureCastNames("新文",old,["船工","林舟"])).toEqual(["林舟"]);
  expect(pictureCastNames("新文",{basis:castBasis("新文"),names:[]},["船工"])).toEqual([]);
});
