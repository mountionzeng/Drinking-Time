import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bookMotionPictures, pictureBeats } from "./bookMotionPictures";
import { BookFrameCatalog, MotionPictureChip } from "./BookFrameChip";
import { shotVideoCandidateFrames, videoFramesFromBookPicture } from "./bookVideoFrames";
import { bookImageNextReply } from "./BookImageNextStep";
import * as spine from "../storyAgent/spine/storySpine";
import { BookFrameText, BookFrameTextContext, inlineFrameText } from "./BookFrameText";
import { blockBody, newWritingBlock, writingStyleOf } from "./chapterBlockTree";
import { SavedManuscriptReader } from "./BookManuscriptPicker";
import { BookShotDocument } from "./BookShotDocument";
import type { ManuscriptVersion } from "@shared/bookWorkflow";

const shot = { ...newWritingBlock("山路"), format: "shot" as const };
const field = (text: string) => newWritingBlock(text, shot.id);
const ridge = field("画面描述｜第 1 张：人在山脊。");
const bridge = field("画面描述｜第 2 张：桥下有一条船。");
const motion = field("视频｜8秒：从山脊推近，再切第二张。跟船向前。");
const rows = [shot, ridge, bridge, motion];
const view = bookMotionPictures(rows);
const sequence = view.groups.get(shot.id)!;
beforeAll(() => { vi.stubGlobal("React", React); });
afterAll(() => { vi.unstubAllGlobals(); });

describe("运镜中的画面标签", () => {
  it("图位只展示本拍，编辑仍能取回原段落和原模块", () => {
    const authored="门被推开了。随后孩子走进院子。最后孩子回头递出书包。";
    const opening=field("画面描述｜第 1 张："+authored);
    const next=field("画面描述｜第 2 张：孩子走进院子。");
    const result=bookMotionPictures([shot,opening,next,motion]).groups.get(shot.id)!;
    const [first,second]=result.pictures;
    expect(first).toMatchObject({moduleId:opening.id,editId:opening.id,description:authored,beat:"门被推开了。"});
    const chip=renderToStaticMarkup(<MotionPictureChip picture={first}/>);
    expect(chip).toContain("门被推开了。");
    expect(chip).not.toContain("递出书包");
    expect(renderToStaticMarkup(<MotionPictureChip picture={second}/>)).toContain("孩子走进院子。");
  });
  it("有图片的运镜只有一个原位文本编辑区", () => {
    const frames = new Map([[motion.id, view.hosts.get(motion.id)!.map(cue => ({
      ...cue, id: cue.picture.moduleId, chip: <MotionPictureChip picture={cue.picture}/>,
    }))]]);
    const html = renderToStaticMarkup(<BookFrameTextContext.Provider value={{frames, dragging: () => null, drop: vi.fn()}}>
      <BookFrameText id={motion.id} text={motion.text} start={0} style={{}} motionEditing={{
        label: "运镜要求", disabled: false, change: vi.fn(), select: vi.fn(),
      }}><textarea defaultValue={motion.text}/></BookFrameText>
    </BookFrameTextContext.Provider>);
    expect(html).toContain('data-book-motion-editor="' + motion.id + '"');
    expect(html).toContain('contentEditable="plaintext-only"');
    expect(html).not.toContain("<textarea");
  });
  it("在原文的切点显示对应画面，并保留后文的编辑偏移", () => {
    const cues = view.hosts.get(motion.id)!;
    expect([...view.hidden]).toEqual([ridge.id, bridge.id]);
    expect(cues.map(p => [p.picture.moduleId, p.picture.description])).toEqual([[ridge.id, "人在山脊。"], [bridge.id, "桥下有一条船。"]]);
    expect(motion.text.slice(cues[1].offset, cues[1].offset + cues[1].replace)).toBe("第二张");
    const start = motion.text.indexOf("从山");
    const html = renderToStaticMarkup(<>{inlineFrameText(motion.text.slice(start), start, cues.map(c => ({...c, id:c.picture.moduleId, chip: <i>{c.picture.description}</i>})))}</>);
    expect(html).toContain("再切</span><i>桥下有一条船。</i>");
    expect(html).toContain('data-frame-words="' + motion.text.indexOf("。跟船") + '"');
    expect(html).not.toContain("第二张");
  });
  it("识别切景，也容许运镜原文未写图号、回到先前画面或只有一张图", () => {
    const {pictures} = sequence;
    const cuts = "向山顶推近。回头切到河面，看船。";
    expect(pictureBeats(cuts, pictures).map(p => p.offset)).toEqual([0, cuts.indexOf("河面")]);
    expect(pictureBeats("上山。看船。", pictures).map(p => p.offset)).toEqual([0, 3]);
    expect(pictureBeats("第2张切回第一张又回到第二张", pictures).map(p => p.picture.moduleId)).toEqual([bridge.id, ridge.id, bridge.id]);
    expect(pictureBeats("他买了第二张车票。走到窗边。", pictures).every(p => !p.replace)).toBe(true);
    expect(pictureBeats("镜头不动", pictures.slice(0,1))).toMatchObject([{ offset: 0, picture:{moduleId:ridge.id} }]);
    expect(bookMotionPictures([shot, motion]).hosts.size).toBe(0);
    expect(bookMotionPictures([shot, ridge]).hidden.size).toBe(0);
  });
  it("把旧稿分开的标题和正文关联到原画面，只取这张的缩略图", () => {
    const title = field("画面｜第 2 张"), words = field("桥上的人抬头。");
    const image = field("![图片](/api/images/bridge.png)");
    const host = field("沿山脊上移。切到桥头。");
    const result = bookMotionPictures([shot,ridge,title,words,image,field("运镜"),host]);
    const [a,b] = result.hosts.get(host.id)!;
    expect(a.picture.url).toBeUndefined();
    expect(b.picture).toMatchObject({moduleId:title.id, partIds:[title.id,words.id], url:"/api/images/bridge.png"});
    const html = renderToStaticMarkup(<MotionPictureChip picture={b.picture} onOpen={vi.fn()}/>);
    expect(html).toContain('src="/api/images/bridge.png"');
    expect(html).toContain('aria-label="画面内容 · 桥上的人抬头。"');
    expect(html).toContain(">桥上的人抬头。</span>");
    const pending = renderToStaticMarkup(<MotionPictureChip picture={a.picture} onOpen={vi.fn()}/>);
    expect(pending).toContain(">人在山脊。</span>");
    const description = "第一束光落在船上。\n船尾的人转身朝岸上招手。";
    const reading = renderToStaticMarkup(<MotionPictureChip picture={{...a.picture, description}}/>);
    expect(reading).toContain(">" + description + "</span>");
  });
  it("只显示有本画面回执的候选，不取同镜其他画面的图", () => {
    const [a,b] = sequence.pictures;
    const catalog: React.ContextType<typeof BookFrameCatalog> = [{moduleId: shot.id, chapterId:1,
      title:"山路", revision:1, placements:[], picture:"", hasVideo:false,
      videoShotId:undefined, timelineVersion:undefined, durationFrames:undefined, pageUrl:"/api/images/unrelated.png", currentUrl:"/api/images/unrelated.png",
      choices:[{id:1, name:"#1", status:"candidate", url:"/api/images/old.png", sourceModuleIds:[ridge.id]},
        {id:3, name:"#3", status:"candidate", url:"/api/images/ridge.png", sourceModuleIds:[ridge.id]}]}];
    const html = (picture:typeof a) => renderToStaticMarkup(<BookFrameCatalog.Provider value={catalog}><MotionPictureChip picture={picture}/></BookFrameCatalog.Provider>);
    expect(html(a)).toContain("ridge.png");
    expect(html(a)).not.toContain("old.png");
    expect(html(a)).toContain("候选图，尚未采用");
    expect(html(b)).not.toContain("ridge.png");
    expect(html(b)).not.toContain("unrelated.png");
    const [first, missing] = shotVideoCandidateFrames(rows, shot.id, catalog[0])!;
    expect(first.displayed?.id).toBe(3);
    expect(missing.displayed).toBeUndefined();
    const adopted = field("![图片](/api/images/old.png)");
    expect(shotVideoCandidateFrames([shot,ridge,adopted,bridge,motion],shot.id,catalog[0])).toBeUndefined();
    const mixed = {...catalog[0],choices:[...catalog[0].choices,
      {id:4,name:"#4",status:"candidate" as const,url:"/api/images/bridge.png",sourceModuleIds:[bridge.id]}]};
    expect(shotVideoCandidateFrames([shot,ridge,adopted,bridge,motion],shot.id,mixed)?.map(p=>p.displayed?.id)).toEqual([1,4]);
    const plan=[
      {number:2,moduleId:bridge.id,url:undefined,adopted:false,hasCandidates:true},
      {number:1,moduleId:ridge.id,url:"/api/images/old.png",adopted:true,hasCandidates:true},
    ];
    const revised={...mixed,plan,choices:[...mixed.choices,{id:6,name:"#6",status:"candidate" as const,url:"/edit.png",sourceModuleIds:[bridge.id]}]};
    expect(videoFramesFromBookPicture(revised,bridge.id,4)).toEqual([1,4]);
    expect(videoFramesFromBookPicture(revised,bridge.id,6)).toEqual([1,6]);
    expect(videoFramesFromBookPicture(revised,ridge.id,3)).toEqual([3,6]);
    expect(()=>videoFramesFromBookPicture({...catalog[0],plan},ridge.id,1)).toThrow("第 2 张");
    expect(videoFramesFromBookPicture({...revised,plan:[plan[0]]},bridge.id,6)).toBeUndefined();
    expect(bookImageNextReply("用这张图做视频")).toBe("video");
    expect(bookImageNextReply("只用这一张做视频")).toBe("single-video");
    const later = field("画面｜第 3 张：船靠岸。");
    const draft = {...mixed,choices:[...mixed.choices,
      {id:5,name:"#5",status:"candidate" as const,url:"/later.png",sourceModuleIds:[later.id]}]};
    const twoPlaced = [shot,ridge,adopted,bridge,field("![图片](/api/images/bridge.png)"),later,motion];
    expect(shotVideoCandidateFrames(twoPlaced,shot.id,draft,false,12)?.map(p=>p.displayed?.id)).toEqual([1,4,5]);
    const store = spine.storySpineStore.getState();
    const active = vi.spyOn(spine, "useStorySpine").mockImplementation(select => select({...store, activeStoryId:7}));
    try {
      expect(html(a)).toContain('data-testid="image-ref-toggle-3"');
      expect(html(b)).not.toContain('image-ref-toggle-3');
      expect(html({...a,url:"/another-version.png"})).not.toContain('image-ref-toggle-3');
    } finally { active.mockRestore(); }
  });
  it("当前稿显示该画面新采用的图，历史稿保留保存时的图", () => {
    const picture = {...sequence.pictures[1], url: "/api/images/original.png"};
    const catalog: React.ContextType<typeof BookFrameCatalog> = [{
      moduleId: shot.id, chapterId: 7, title: "山路", revision: 2, picture: "", hasVideo: false,
      placements: [], choices: [], pageUrl: "", currentUrl: "", videoShotId: undefined,
      timelineVersion: undefined, durationFrames: undefined,
      plan: [{moduleId: bridge.id, number: 2, url: "/api/images/replacement.png", adopted: true, hasCandidates: false}],
    }];
    const show = (currentEdition: boolean, chapterId: number) => renderToStaticMarkup(
      <BookFrameCatalog.Provider value={catalog}>
        <MotionPictureChip picture={picture} chapterId={chapterId} currentEdition={currentEdition}/>
      </BookFrameCatalog.Provider>
    );
    expect(show(true, 7)).toContain('src="/api/images/replacement.png"');
    expect(show(false, 7)).toContain('src="/api/images/original.png"');
    expect(show(true, 8)).toContain('src="/api/images/original.png"');
  });
  it("已保存版本内联显示且沿用原稿的模块ID", () => {
    const version = { kind:"storyboard",number:1,summary:"山路",chapters:[{title:"章",blocks:{body:blockBody(rows),writingStyle:writingStyleOf(rows)}}] } as ManuscriptVersion;
    const html = renderToStaticMarkup(<SavedManuscriptReader version={version} onProduce={vi.fn()}/>);
    expect(html).toContain('data-book-picture-cue="'+bridge.id+'"');
    expect(html).not.toMatch(/第二张|画面描述｜第/);
  });
  it("待采用试稿的制作单也在运镜里显示两个入口，保留旁边的时长", () => {
    const doc = {id: 1, blocks: {body:blockBody(rows), writingStyle:writingStyleOf(rows)}};
    const html = renderToStaticMarkup(<BookShotDocument initiallyOpen chapters={[doc]} onPicture={vi.fn()}/>);
    expect(html.match(/data-book-picture-cue=/g)).toHaveLength(2);
    expect(html).toContain("8 秒");
    expect(html).not.toContain('data-production="image"');
    expect(html).not.toContain("第二张");
  });
});
