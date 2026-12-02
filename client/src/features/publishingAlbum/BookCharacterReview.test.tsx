import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { castBasis, characterSuggestions, pictureCastKey } from "@shared/bookCharacters";
import { emptyBookWorkflow, type ManuscriptVersion } from "@shared/bookWorkflow";
import { BookCharacterInvite, BookCharacterReview } from "./BookCharacterReview";
import { MotionPictureChip } from "./BookFrameChip";
vi.mock("@/lib/trpc",()=>({trpc:{useUtils:()=>({})}}));

beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());
const person = {name:"云岫", role:"守灯人", oneLiner:"蓝布短衫", confirmedAt: 2};
const actor = {userId:9,name:"作者"};
const version: ManuscriptVersion = {kind:"storyboard", id:"accepted", number:1, name:"初稿", createdAt:1,
  chapters:[], intent:{purpose:"成片",audience:"观众",platform:"电影"},author:actor,confirmedBy:actor,
  aiAssisted:false,summary:"",fingerprint:"test"};
const description = "她站在窗边。";
const picture = {moduleId:"pic", shotId:"shot", number:1, description, partIds:["pic"],editId:"pic",pages:[]};
function read(confirmed: boolean, edited = false, current?: ManuscriptVersion, portraitId?: number, source?: "identity") {
  const state = emptyBookWorkflow();
  if (confirmed) {
    state.pictureCast = {[pictureCastKey(1,"pic")]:{basis:castBasis(description),names:["云岫"]}};
    state.characterReviewedVersions = {storyboard:{versionId:version.id,names:["云岫"]}};
  }
  const draft = {count:1, fingerprint:"abc", dirty:false, version:null};
  return renderToStaticMarkup(<BookCharacterReview storyId={10} chapterId={1} version={current}
    portraits={portraitId ? [{name:"云岫",imageId:portraitId,imageUrl:"/art/"+portraitId+".png",source}] : undefined}
    workflow={{state,characters:[person],drafts:{storyboard:draft,text:draft},preferredKind:"storyboard"}}>
    <BookCharacterInvite/><MotionPictureChip picture={{...picture,description:edited ? "窗外是雨。" : description}} onOpen={vi.fn()}/>
  </BookCharacterReview>);
}
it("invites after adoption and retains a voluntary entry after review", () => {
  expect(read(false)).not.toContain("这版文字已确认");
  expect(read(false,false,version)).toContain("这版文字已确认，要核对出场人物吗？");
  expect(read(true,false,version)).not.toContain("这版文字已确认");
  expect(read(true,false,version)).toContain("核对人物</button>");
});
it("places each person's control after the image button and invalidates a changed description", () => {
  const html = read(true,false,version);
  expect(html).toMatch(/data-book-picture-cue="pic".*?<\/button>.*?data-book-character="pic".*?>云岫</);
  expect(html).toContain("已确认本图人物 · 云岫 · 守灯人 · 蓝布短衫");
  expect(html).toContain('aria-label="从本图移除「云岫」"');
  expect(read(true,true,version)).not.toContain("已确认本图人物");
});
it("suggests human actors from written action, ignores captions, remembered people and partial name matches", () => {
  const text = "守灯人抬头，船工走向码头。她想起阿莲。墙上写着「阿莲」。";
  expect(characterSuggestions(text,[person,{name:"阿莲",role:"",oneLiner:""}]).map(p=>p.name)).toEqual(["云岫","船工"]);
  const may = {name:"Ann",role:"",oneLiner:""};
  expect(characterSuggestions("Joanna walks along the shore.",[may]).map(p=>p.name)).not.toContain("Ann");
  expect(characterSuggestions("空船停在岸边。",[])).toEqual([]);
});
it("shows the adopted face in the cast and picture buttons and updates both when the author changes it",()=>{
  const previous=read(true,false,version,31,"identity");
  expect(previous.match(/src="\/art\/31.png"/g)).toHaveLength(2);
  expect(previous).toContain("本人面部参考图 #31");
  expect(previous).not.toContain("已采用造型");
  const next=read(true,false,version,62);
  expect(next.match(/src="\/art\/62.png"/g)).toHaveLength(2);
  expect(next).toContain("已采用造型 #62");
  expect(next).not.toContain("/art/31.png");
  expect(read(true,true,version,62).split('data-book-character="pic"')[1]).not.toContain("/art/62.png");
});
it("keeps a person's name separate from a companion and an adverb in the written action", () => {
  const text = "林舟侧身停在路边，后面的队员刚走到他身旁。林舟和队员已经向前走出几步。张刚举手。";
  expect(characterSuggestions(text,[]).map(p=>p.name)).toEqual(["林舟","队员","张刚"]);
});
it("recognizes a passive reappearance from this manuscript without writing the suggestion to memory", () => {
  const draft = {count:1, fingerprint:"story", dirty:false, version:null};
  const paragraphs = {title:"渡口",layout:null,blocks:{body:"摆渡人站在码头。", blockIds:["a"],containsAiText:false,settings:null,
    coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}};
  const workflow = {state:emptyBookWorkflow(),characters:[],drafts:{storyboard:draft,text:draft},preferredKind:"text" as const};
  const render = (chapters:ManuscriptVersion["chapters"]) => renderToStaticMarkup(<BookCharacterReview
    storyId={11} chapterId={4} workflow={workflow} version={{...version,chapters}}>
    <MotionPictureChip picture={{...picture,description:"摆渡人的侧脸。"}} onOpen={vi.fn()}/>
  </BookCharacterReview>);
  expect(render([paragraphs])).toContain("核对本图人物 · 摆渡人");
  expect(render([])).not.toContain("核对本图人物 · 摆渡人");
  expect(workflow.characters).toEqual([]);
});
