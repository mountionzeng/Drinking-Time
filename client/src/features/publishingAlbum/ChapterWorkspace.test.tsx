vi.mock("./LiveBookWriting", () => ({ LiveBookWriting: () => null }));
vi.mock("wouter", () => ({ useLocation: () => ["/editing", vi.fn()] }));
vi.mock("./BookMusicInsert",()=>({BookMusicInsert:()=>null}));
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ChapterWorkspace, mapChapterImages, chapterImageAssets, shouldSeedFirstChapter } from "./ChapterWorkspace";
import { ChapterWriting, type ChapterWritingHandle } from "./ChapterWriting";
import { SavedManuscriptReader } from "./BookManuscriptPicker";
import { shotCueSourceKey } from "./savedShotCue";
import * as shareArticle from "./bookShareArticle";
import type { Chapter } from "./useChapters";
import { emptyBookWorkflow, type ManuscriptVersion } from "@shared/bookWorkflow";
import { castBasis, pictureCastKey } from "@shared/bookCharacters";
import type { RouterOutputs } from "@/lib/trpc";
const savedView = vi.hoisted(() => ({
  versionId: "", workflow: undefined as RouterOutputs["bookWorkflow"]["get"] | undefined,
  chapters: [] as Chapter[], pictures: [] as RouterOutputs["chapters"]["shotPictures"],
}));
vi.mock("../publishingDraft/readingTrialSelection", async importOriginal => ({
  ...await importOriginal<typeof import("../publishingDraft/readingTrialSelection")>(),
  useBookVersionSelection: () => savedView.versionId,
}));
vi.stubGlobal("React", React);
const deliveryState = vi.hoisted(() => ({ enabled: false, externalVersion: null as number | null, inbox: [] as any[], candidates: [] as any[], inboxOptions: null as any, candidateOptions: null as any }));
const chapter: Chapter = {
  id: 2,
  storyId: 1,
  position: 1,
  title: "第二章",
  version: 4,
  updatedAt: new Date(),
  layout: null,
  blocks: {
    body: "这一章自己的正文",
    blockIds: ["id"],
    containsAiText: false,
    settings: null,
    coverKey: null,
    bodyTextureKey: null,
    images: {},
    illustrations: [],
  },
};
vi.mock("./useChapters", () => ({
  useChapters: () => ({
    chapters: savedView.chapters.length ? savedView.chapters : [chapter],
    active: chapter,
    imageUrls: {},
    error: "",
    saving: false,
    loading: false,
    epoch: 0,
    externalVersion: deliveryState.externalVersion,
    change: vi.fn(),
    flush: vi.fn(),
    refresh: vi.fn(),
    version: () => 4,
    open: vi.fn(),
    reloadList: vi.fn(),
  }),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    storyMailbox: {
      collaborations: { useQuery: () => ({ data: [] }) },
      reviewCollaboration: { useQuery: () => ({ data: undefined, isPending: false, isError: false }) },
      adoptCollaborationText: { useMutation: () => ({ isPending: false, mutateAsync: vi.fn() }) },
    },
    storyAgent: { storyMaterialState: { useQuery: () => ({ data: undefined }) } },
    bookWorkflow: { get: { useQuery: () => ({ data: savedView.workflow }) }, organizeReading: {useMutation: () => ({mutateAsync: vi.fn()})} },
    creationAgent: { importStoryMaterial: { useMutation: () => ({ mutateAsync: vi.fn() }) } },
    chapterDelivery: {
      status: { useQuery: () => ({ data: { enabled: deliveryState.enabled } }) },
      contacts: { useQuery: () => ({ data: [], refetch: vi.fn() }) },
      inbox: { useQuery: (_input: unknown, options: unknown) => {deliveryState.inboxOptions = options; return { data: deliveryState.inbox, refetch: vi.fn() };} },
      ...Object.fromEntries(
          ["send", "createClaimLink", "return", "resolve"].map(name => [
            name,
            { useMutation: () => ({ mutateAsync: vi.fn() }) },
          ])
        ),
      },
    chapters: Object.fromEntries(
      [
        "create",
        "openShotDraft",
        "list",
        "save",
        "remove",
        "reorder",
        "exportPackage",
        "importPackage",
        "restoreVersion",
        "resolveCandidate",
        "candidates",
        "versions",
        "shotPictures",
        "sharingHistory",
      ].map(name => [
        name,
        {
          useMutation: () => ({ mutateAsync: vi.fn() }),
          useQuery: (_input: unknown, options: unknown) => {if(name === "candidates") deliveryState.candidateOptions = options; return ({
            data: name === "shotPictures" ? savedView.pictures : ["list", "versions", "sharingHistory"].includes(name) ? [] : { candidates: deliveryState.candidates },
            refetch: vi.fn(),
          }); },
        },
      ])
    ),
    useUtils: () => ({ chapters: { get: { fetch: vi.fn() } },
      client: { storyMailbox: { refreshCollaborations: { mutate: async () => [] } } },
      storyMailbox: { collaborations: { invalidate: async () => {} } }, storyAgent: { storyMaterialState: { invalidate: async () => {} } } }),
  },
}));
vi.mock("@/features/writingCompanion/DesktopWritingContext", () => ({ DesktopWritingContext: () => null }));
vi.mock("./BookImageGenerator", () => ({BookImageGenerator: () => <button>生成图片</button>}));
vi.mock("./ChapterComparison", () => ({ ChapterComparison: () => null }));
describe("chapter workspace", () => {
  it("opens cast from the current saved image in its own chapter and keeps a changed picture and history read-only", () => {
    const description = "她站在窗前。";
    const blocks = {...chapter.blocks, body: ["归来", "画面描述｜第1张：" + description, "视频：走近。"].join("\n"),
      writingStyle: [{id:"shot",parentId:null,format:"shot" as const,collapsed:false},
        ...["pic","motion"].map(id=>({id,parentId:"shot",format:"text" as const,collapsed:false}))]};
    const content = {title:"第二场", layout:null, blocks};
    const actor = {userId:9,name:"作者"};
    const version: ManuscriptVersion = {id:"current",kind:"storyboard",number:2,chapters:[content],
      name:"新稿",summary:"",intent:{purpose:"",audience:"",platform:""},createdAt:1,author:actor,confirmedBy:actor,aiAssisted:false,fingerprint:"new"};
    const state = emptyBookWorkflow();
    const alternative = {...content, blocks:{...blocks, shotTextOrigin:{trialId:"trial",shotId:"shot",source:"older",shotNo:1}}};
    state.versions = [version, {...version,id:"older",number:1,chapters:[content,alternative]}];
    state.current.storyboard = version.id;
    state.pictureCast = {[pictureCastKey(8,"pic")]:{basis:castBasis(description),names:["小禾"]}};
    const draft = {count:1, fingerprint:"new",dirty:false,version:null};
    savedView.workflow = {state,characters:[{name:"小禾",role:"",oneLiner:"灰布衣"}],preferredKind:"storyboard",drafts:{storyboard:draft,text:draft}};
    savedView.chapters = [chapter, {...chapter,...content,id:8}];
    const url = "/api/images/current-frame.png";
    savedView.pictures = [{moduleId:"shot", chapterId:8, title:"归来", revision:1, placements:[], picture:"", hasVideo:false,
      videoShotId:undefined, timelineVersion:undefined, durationFrames:undefined, pageUrl:"", currentUrl:"",
      plan:[{moduleId:"pic",number:1,url,adopted:true,hasCandidates:false}], choices:[]}];
    const read = () => renderToStaticMarkup(<ChapterWorkspace scope="book" storyId={1} accountId={9} versionId="v1" hasAlbum={false}
      title="分镜" body="" assets={[]} adoptedCoverId={null} coverBusy={false} mode="text" render={()=>null}/>);
    try {
      savedView.versionId = version.id;
      const html = read();
      expect(html).toContain("核对人物");
      expect(html.split('<article aria-label="分镜版 V2"')[1].split("</article>")[0]).toMatch(/data-book-picture-cue="pic".*?已确认本图人物 · 小禾.*?data-book-character="pic"/s);
      expect(html.split("data-book-edit-image")[1].split("</button>")[0]).toContain('src="'+url+'"');
      expect(html.split('data-book-picture-cue="pic"')[1].split("</button>")[0]).toContain("她站在窗前。");
      savedView.chapters.push({...chapter,...content,id:9});
      expect(read()).not.toContain('data-book-character="pic"');
      expect(read()).not.toContain(url);
      savedView.chapters.pop();
      savedView.chapters[1] = {...savedView.chapters[1],blocks:{...blocks,body:blocks.body.replace(description,"空窗。")}};
      expect(read()).not.toContain('data-book-character="pic"');
      expect(read()).not.toContain(url);
      savedView.chapters[1] = {...chapter,...content,id:8};
      savedView.versionId = "older";
      expect(read()).toMatch(/分镜脉络[^<]*<span[^>]*>1 个镜头</);
      expect(read()).not.toContain('data-book-character="pic"');
      expect(read()).not.toContain(url);
    } finally { savedView.workflow = undefined; savedView.versionId = ""; savedView.chapters = []; savedView.pictures = []; }
  });
  it("checks the saved spoken line, including a separate dialogue row, against the same live shot", () => {
    const rows = [
      {id:"shot", parentId:null, format:"shot", text:"清晨"},
      {id:"cue", parentId:"shot", format:"text", text:"旁白｜第2秒开口："},
      {id:"line", parentId:"shot", format:"text", videoRole:"dialogue", text:"早班车来了。"},
      {id:"music", parentId:"shot", format:"text", text:"音乐：钢琴。"},
    ];
    const saved = shotCueSourceKey(rows, 1, "narration");
    expect(saved).toContain("早班车来了。");
    expect(shotCueSourceKey(rows.map(r=>r.id==="line"?{...r,text:"天亮了。"}:r), 1, "narration")).not.toBe(saved);
    expect(shotCueSourceKey(rows.map(r=>r.id==="music"?{...r,text:"音乐：留白。"}:r), 1, "narration")).toBe(saved);
    expect(shotCueSourceKey(rows, -1, "narration")).toBeUndefined();
  });
  it("opens the full saved manuscript with its own body and pictures independently of the working chapter", () => {
    const actor = {userId:9,name:"作者"};
    const html=renderToStaticMarkup(<SavedManuscriptReader onProduce={()=>{}} version={{id:"read",kind:"storyboard",number:4,
      name:"灯光",summary:"车站的两束光",createdAt:1,intent:{purpose:"短片",audience:"朋友",platform:"书"},
      author:actor,confirmedBy:actor,aiAssisted:false,fingerprint:"saved",chapters:[
        {layout:null,title:"车站",blocks:{...chapter.blocks,body:"到站\n画面：一盏黄灯。\n![图片](/api/images/lamp.png)\n音乐：钢琴。\n音效：雨声。\n旁白｜第2秒开口：\n到站了。",
          writingStyle:[{id:"a",format:"shot",collapsed:false,parentId:null},
            ...["b","c","music","sfx","voice","speech"].map(id=>({id,format:"text" as const,collapsed:false,parentId:"a"}))]}},
        {layout:null,title:"尾声",blocks:{...chapter.blocks,body:"另一束光。"}}]}}/>);
    for(const part of ["分镜版 V4","第 01 镜","到站","一盏黄灯。","/api/images/lamp.png","尾声","另一束光。"]) expect(html).toContain(part);
    expect(html).not.toContain(chapter.blocks.body);
    expect(html).not.toContain("textarea");
    for(const hint of ["渲染成图片","渲染成音乐","渲染成音效","生成配音"]) expect(html).toContain('aria-description="'+hint+'"');
  });
  it.each([
    [false, undefined], [true, undefined], [false, "wechat_moments"], [true, "wechat_moments"],
  ] as const)("prepares current writing before sharing, failed save=%s, platform=%s", async (failed, platform) => {
    let handle!: React.MutableRefObject<ChapterWritingHandle | null>;
    let share!: () => void;
    const createElement = React.createElement;
    const capture = vi.spyOn(React, "createElement").mockImplementation(((type: any, props: any, ...children: any[]) => {
      if (type === ChapterWriting) { handle = props.handle; share = platform ? () => props.footerActions.props.onPlatform(platform) : props.footerActions.props.onShare; }
      return createElement(type, props, ...children);
    }) as typeof React.createElement);
    const build = vi.spyOn(shareArticle, "bookShareArticle");
    try {
      renderToStaticMarkup(<ChapterWorkspace scope="platform:v1" storyId={1} accountId={9} versionId="v1" hasAlbum={false} title="过期平台标题" body="过期平台正文" assets={[]} adoptedCoverId={null} coverBusy={false} mode="text" render={() => null} />);
      let body = "保存前正文";
      const prepare = vi.fn(async () => { if (failed) throw new Error("保存冲突"); body = "保存期间继续写的当前正文"; });
      handle.current = { prepare, snapshot: () => ({ title: "当前标题", body, baseVersion: 4 }), insertImage: vi.fn(), releaseCleanDraft: () => true };
      expect(build).not.toHaveBeenCalled();
      share();
      await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());
      if (failed) expect(build).not.toHaveBeenCalled();
      else await vi.waitFor(() => expect(build).toHaveBeenCalledWith("当前标题", "保存期间继续写的当前正文", platform));
    } finally { capture.mockRestore(); build.mockRestore(); }
  });
  it('uses the shared story title editor while retaining independent chapter content', () => {
    const html = renderToStaticMarkup(<ChapterWorkspace scope="platform:v1" storyId={1} accountId={9} versionId="v1" hasAlbum={false} title="旧平台标题" body="" assets={[]} adoptedCoverId={null} coverBusy={false} mode="text" render={() => null}
      titleEditor={<input aria-label="故事名称" value="launch video" readOnly />} />);
    expect(html).toContain('value="launch video"');
    expect(html).not.toContain('aria-label="章节标题"');
    expect(html).toContain('这一章自己的正文');
    expect(chapter.title).toBe('第二章');
  });
  it("opens chapter writing directly with the same chapter and an inline history entry", () => {
    const render = vi.fn();
    const html = renderToStaticMarkup(<ChapterWorkspace scope="platform:v1" storyId={1} accountId={9} versionId="v1" hasAlbum={false} title="旧平台标题" body="" assets={[]} adoptedCoverId={null} coverBusy={false} mode="text" render={render} />);
    expect(html).toContain('aria-label="章节写作"');
    expect(html).not.toContain('aria-label="当前章节"');
    expect(html).not.toContain('保存章节');
    expect(html).toContain('这一章自己的正文');
    expect(html).toContain('aria-label="查看稿件版本"');
    expect(html).toContain('>对比与记录</button>');
    expect(html).not.toContain('对比生成的文字');
    expect(html).not.toContain('平台稿与章节');
    expect(render).not.toHaveBeenCalled();
  });
  it.each([false, true])("renders isolated chapter content with delivery enabled=%s", enabled => {
    deliveryState.enabled = enabled;
    let seen: Record<string, unknown> = {};
    const html = renderToStaticMarkup(
      <ChapterWorkspace
        scope="platform:v1"
        storyId={1}
        accountId={9}
        versionId="v1"
        hasAlbum={false}
        title="平台标题"
        body="不能写进第二章的平台正文"
        assets={[]}
        adoptedCoverId={99}
        coverBusy={false}
        render={props => {
          seen = props;
          return <>{props.layoutHeader}<p>{props.body}</p></>;
        }}
      />
    );
    expect(html).toContain(">版本</button>");
    expect(html).not.toContain("当前版本与分享记录");
    expect(html).not.toContain("新增章节");
    for (const removed of ["更多", "上移", "下移", "删除章节", "打包这一章", "导入章节包", "按章保存", "选择章节包文件"]) {
      expect(html).not.toContain(removed);
    }
    expect(html).toContain("这一章自己的正文");
    expect(html.includes("收件箱")).toBe(enabled);
    expect(html.includes("生成故事链接")).toBe(enabled);
    expect(html).not.toContain("发送到微信 / 亲友");
    expect(html).not.toContain("收件人");
    expect(html).not.toContain("不能写进第二章");
    expect(seen.scope).toBe("chapter:9:1:2:v4:0");
    expect(seen.adoptedCoverId).toBeNull();
  });
  it("generates from the chapter selection and never falls back to the platform manuscript", async () => {
    const generate = vi.fn().mockResolvedValue(undefined);
    let seen: any;
    renderToStaticMarkup(<ChapterWorkspace scope="platform:v1" storyId={1} versionId="v1" hasAlbum={false}
      title="平台稿" body="不能用于章节配图的平台正文" assets={[]} adoptedCoverId={null} coverBusy={false}
      onGenerateCover={generate} render={props => { seen=props; return null; }} />);
    await seen.onGenerateCover("水彩", "蓝色纸船");
    expect(generate).toHaveBeenLastCalledWith("水彩", "蓝色纸船");
    await seen.onGenerateCover("");
    expect(generate).toHaveBeenLastCalledWith("", "这一章自己的正文");
  });
  it("keeps received cover, background and illustration available in the image library", () => {
    const facts = { width: 1, height: 1, mime: "image/png" as const, bytes: 4, sha256: "a".repeat(64), aiGenerated: false };
    const received: Chapter = { ...chapter, blocks: { ...chapter.blocks, images: { cover: facts, background: facts, illustration: facts }, coverKey: "cover", bodyTextureKey: "background" } };
    const images = chapterImageAssets(received, { cover: "https://example.com/cover" });
    expect(images).toHaveLength(3);
    expect(images[0]).toMatchObject({ imageUrl: "https://example.com/cover", label: "章节 · 封面 1" });
    expect(images[1].kind).toBe("body-texture");
    expect(images[2].kind).toBe("illustration");
    expect(new Set(images.map(image => image.id)).size).toBe(3);
    expect(chapterImageAssets(received, { cover: "https://example.com/refreshed" })[0].id).toBe(images[0].id);
  });
  it("resolves image URLs for rendering without mutating the persisted keys", () => {
    const layout = {
      version: 1 as const,
      pages: [
        {
          label: "页",
          modules: [
            {
              id: "i",
              kind: "image" as const,
              imageUrl: "chapters/9/a.png",
              rect: { x: 0, y: 0, width: 1, height: 1 },
              crop: { x: 0, y: 0, width: 1, height: 1 },
            },
          ],
        },
      ],
    };
    const rendered = mapChapterImages(layout, {
      "chapters/9/a.png": "https://example.com/signed",
    });
    expect(rendered?.pages[0].modules[0]).toMatchObject({
      imageUrl: "https://example.com/signed",
    });
    expect(layout.pages[0].modules[0].imageUrl).toBe("chapters/9/a.png");
  });
});

it('shows actionable saved-version and returned-draft notices without hiding them in history', () => {
  deliveryState.enabled = true;
  deliveryState.externalVersion = 5;
  deliveryState.inbox = [{deliveryId:'delivery',kind:'return',status:'pending'}];
  deliveryState.candidates = [{id:1,status:'pending',senderName:'Jane'}];
  try {
    const html = renderToStaticMarkup(<ChapterWorkspace scope="platform:v1" storyId={1} versionId="v1" hasAlbum={false} title="故事" body="" assets={[]} adoptedCoverId={null} coverBusy={false} mode="text" render={()=>null}/>);
    expect(html).toContain('查看并接收');
    expect(html).toContain('Jane');
    expect(html).toContain('查看更新');
    expect(html).toContain('包含别人发回的修改');
    expect(html).toContain('查看来稿');
    for (const options of [deliveryState.inboxOptions, deliveryState.candidateOptions]) {
      expect(options.refetchInterval).toBe(15000);
      expect(options.refetchOnWindowFocus).toBe('always');
    }
  } finally { deliveryState.externalVersion=null; deliveryState.inbox=[]; deliveryState.candidates=[]; }
});

describe("first chapter seeding", () => {
  const base = { loading: false, queryError: undefined, selectedKind: "text", chapterCount: 0, body: "" };
  it("does not create an empty chapter when a story has no chapters and no text", () => {
    expect(shouldSeedFirstChapter(base)).toBe(false);
    expect(shouldSeedFirstChapter({ ...base, body: "  \n " })).toBe(false);
  });
  it("seeds only when real text exists and nothing else is loading or present", () => {
    expect(shouldSeedFirstChapter({ ...base, body: "正文" })).toBe(true);
    expect(shouldSeedFirstChapter({ ...base, body: "正文", loading: true })).toBe(false);
    expect(shouldSeedFirstChapter({ ...base, body: "正文", queryError: "x" })).toBe(false);
    expect(shouldSeedFirstChapter({ ...base, body: "正文", chapterCount: 1 })).toBe(false);
    expect(shouldSeedFirstChapter({ ...base, body: "正文", selectedKind: "storyboard" })).toBe(false);
  });
});
