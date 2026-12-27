import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptyPublishingDraftState,
  upsertPublishingPlatformDraft,
} from "@shared/publishingDraft";
import { emptyFinishedProductState } from "@shared/finishedProductVersion";

vi.stubGlobal("React", React);

const desktop = vi.hoisted(() => ({ props: null as any }));
vi.mock("@/features/writingCompanion/DesktopWritingContext", () => ({
  DesktopWritingContext: (props: any) => { desktop.props = props; return null; },
}));

const story = vi.hoisted(() => ({
  activeStoryId: 7 as number | null,
  publishing: null as any,
  publishingBuffers: {} as Record<string, unknown>,
}));

const actions = vi.hoisted(() => ({
  renameStory: vi.fn(async (_id: number, _title: string) => {}),
  setPublishing: vi.fn(),
  setPublishingBuffer: vi.fn(),
  discardPublishingBuffer: vi.fn(),
  ensureActiveStoryPersisted: vi.fn(async () => 7),
}));

const api = vi.hoisted(() => ({
  chaptersEnabled: false,
  readData: undefined as any,
  finishedProductData: undefined as any,
  textDraftHistory: undefined as any,
  buildVideoStoryboardPending: false,
  applyEditPending: false,
}));

vi.mock("@/features/storyAgent/StoryAgentContext", () => ({
  useStoryAgent: () => ({
    ...story,
    storyTitle: "AI 时代的浪费",
  }),
  useStoryAgentActions: () => actions,
}));

vi.mock("@/features/storyAgent/spine/selectors", () => ({
  useStoryAgentChatSlice: () => ({ storyTitle: "AI 时代的浪费" }),
}));

vi.mock("./PublishingPlatformPicker", () => ({
  usePublishingPlatformSelection: () => ({
    setActivePlatform: vi.fn(),
  }),
}));

vi.mock("@/lib/trpc", () => {
  const mutation = () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  });
  return {
    trpc: {
      bookVideo: { importStoryboard: { useMutation: mutation } },
      storyAgent: { storyMaterialState: { useQuery: () => ({ data: undefined }) } },
      useUtils: () => ({
        publishingDraft: {
          read: { setData: vi.fn() },
        },
        chapters: { list: { invalidate: vi.fn() } },
        storyAgent: {
          storyGet: { invalidate: vi.fn() },
          storyImages: { invalidate: vi.fn() },
          storyVideoAssets: { invalidate: vi.fn() },
          storyMaterialState: { invalidate: vi.fn() },
        },
      }),
      chapters: {
        enabled: { useQuery: () => ({ data: { enabled: api.chaptersEnabled } }) },
        list: { useQuery: () => ({ data: undefined }) },
        create: { useMutation: () => ({ mutate: vi.fn() }) },
        save: { useMutation: () => ({ mutate: vi.fn() }) },
      },
      artworkShare: {
        layout: { useQuery: () => ({ data: undefined }) },
        shareBackLayout: { useMutation: mutation },
        resolveLayoutCandidate: { useMutation: mutation },
      },
      publishingDraft: {
        readAlbum: { useQuery: () => ({ data: undefined }) },
        read: { useQuery: () => ({ data: api.readData }) },
        finishedProduct: {
          useQuery: () => ({ data: api.finishedProductData, refetch: vi.fn() }),
        },
        updateFinishedProduct: { useMutation: mutation },
        initBody: { useMutation: mutation },
        generate: { useMutation: mutation },
        convert: { useMutation: mutation },
        rewrite: { useMutation: mutation },
        repairFormatting: { useMutation: mutation },
        applyEdit: { useMutation: () => ({ ...mutation(), isPending: api.applyEditPending }) },
        confirmWordingChange: { useMutation: mutation },
        confirmCoreChange: { useMutation: mutation },
        refreshPlatformContext: { useMutation: mutation },
        selectPlatformContextTags: { useMutation: mutation },
        generateCover: { useMutation: mutation },
        adoptCoverCandidate: { useMutation: mutation },
        initializeAlbum: { useMutation: mutation },
        buildVideoStoryboard: {
          useMutation: () => ({
            isPending: api.buildVideoStoryboardPending,
            mutateAsync: vi.fn(),
          }),
        },
        prepareVideoStoryboard: { useMutation: mutation },
        confirmVideoStoryboard: { useMutation: mutation },
      },
      textDrafts: {
        read: { useQuery: () => ({ data: api.textDraftHistory }) },
        adopt: { useMutation: mutation },
      },
      storyContextShare: {
        preview: { useQuery: () => ({ data: undefined }) },
        source: { useQuery: () => ({ data: null }) },
        backStatus: { useQuery: () => ({ data: { available: false } }) },
        shareBack: { useMutation: mutation },
        create: { useMutation: mutation },
        revoke: { useMutation: mutation },
      },
      artAgent: {
        analyzeReference: { useMutation: mutation },
      },
    },
  };
});

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
  DialogFooter: ({ children }: { children: React.ReactNode }) => (
    <footer>{children}</footer>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <header>{children}</header>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
}));

import PublishingDraftWorkspace, {
  isCurrentCoverReferenceAnalysis,
  textDraftChangeSummary,
} from "./PublishingDraftWorkspace";
import { PublishingImagePack } from '@/features/publishingAlbum/PublishingImagePack';
import { publishingErrorMessage } from "./publishingDraftViewModel";

describe("PublishingDraftWorkspace", () => {
  beforeEach(() => {
    api.chaptersEnabled = false;
    story.activeStoryId = 7;
    story.publishing = emptyPublishingDraftState(1);
    story.publishingBuffers = {};
    api.readData = undefined;
    api.textDraftHistory = undefined;
    api.finishedProductData = {
      storyId: 7,
      storyRevision: 0,
      publishing: story.publishing,
      finishedProduct: emptyFinishedProductState(),
    };
    api.buildVideoStoryboardPending = false;
    api.applyEditPending = false;
    actions.renameStory.mockClear();
  });

  it.each([false, true])('binds the book title to the same story title and rename action, with platform content=%s', async hasDraft => {
    api.chaptersEnabled = true;
    if (hasDraft) story.publishingBuffers = { '7:xiaohongshu': {
      storyId: 7, platform: 'xiaohongshu', versionId: 'v1', content: { title: '旧平台标题', body: '已有正文', tags: [] }, updatedAt: 1,
    } };
    let titleEditor: any;
    const create = React.createElement;
    const spy = vi.spyOn(React, 'createElement').mockImplementation(((type: any, props: any, ...children: any[]) => {
      if (type === PublishingImagePack) {
        titleEditor = props.titleEditor;
        return create('div', null, titleEditor);
      }
      return create(type, props, ...children);
    }) as typeof create);
    try {
      const html = renderToStaticMarkup(<PublishingDraftWorkspace view="text" />);
      expect(html).toContain('aria-label="故事名称"');
      expect(titleEditor.props.title).toBe('AI 时代的浪费');
      await titleEditor.props.save('两处共用的新名称');
      expect(actions.renameStory).toHaveBeenCalledTimes(1);
      expect(actions.renameStory).toHaveBeenCalledWith(7, '两处共用的新名称');
    } finally { spy.mockRestore(); }
  });

  it("explains that a disconnected local service never submitted the paid image job", () => {
    expect(
      publishingErrorMessage(
        new Error("Failed to fetch"),
        "封面生成失败，原封面仍然保留"
      )
    ).toBe(
      "本地服务未连接，图片任务没有提交，也不会扣费。恢复服务后再试一次。"
    );
  });

  it("summarizes the user and assistant work that changed a text version", () => {
    expect(
      textDraftChangeSummary({
        request: { parentId: "text-1" },
        conversationDelta: [
          { id: "u1", role: "user", content: "结尾更短" },
          { id: "a1", role: "assistant", content: "保留外婆的原话" },
        ],
      } as any)
    ).toBe("补充 1 条 · 助手整理 1 条");
  });

  it("rejects a stale cover-reference analysis after a newer request or scope reset", () => {
    const requestedScope = { storyId: 7, versionId: "v1" };

    expect(
      isCurrentCoverReferenceAnalysis({
        requestId: 1,
        currentRequestId: 2,
        requestedScope,
        currentScope: requestedScope,
        activeStoryId: 7,
      })
    ).toBe(false);
    expect(
      isCurrentCoverReferenceAnalysis({
        requestId: 2,
        currentRequestId: 2,
        requestedScope,
        currentScope: { storyId: 7, versionId: "v2" },
        activeStoryId: 7,
      })
    ).toBe(false);
    expect(
      isCurrentCoverReferenceAnalysis({
        requestId: 2,
        currentRequestId: 2,
        requestedScope,
        currentScope: requestedScope,
        activeStoryId: 8,
      })
    ).toBe(false);
  });

  it("publishing-body snapshot reads the live caret and unsaved text without a second context store", () => {
    story.publishingBuffers = { "7:xiaohongshu": { storyId: 7, platform: "xiaohongshu", versionId: "v1", content: { title: "章", body: "甲\n重复\n\n重复\n尾", tags: [] }, updatedAt: 1 } };
    const native = { selectionStart: 7, selectionEnd: 9 };
    const create = React.createElement;
    const spy = vi.spyOn(React, "createElement").mockImplementation(((type: any, props: any, ...children: any[]) => {
      if (type === "textarea" && props?.id === "publishing-body") props.ref.current = native;
      return create(type, props, ...children);
    }) as typeof React.createElement);
    try {
      renderToStaticMarkup(<PublishingDraftWorkspace view="text" />);
      expect(desktop.props.getSnapshot()).toMatchObject({ draft: "甲\n重复\n\n重复\n尾", cursor: 7, selection: { start: 7, end: 9 } });
      native.selectionStart = native.selectionEnd = 2;
      expect(desktop.props.getSnapshot()).toMatchObject({ cursor: 2 });
      expect(desktop.props.getSnapshot().selection).toBeUndefined();
    } finally { spy.mockRestore(); }
  });

  it("offers a handwritten entry without creating a draft on page load", () => {
    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    expect(html).toContain("开始手写文稿");
    expect(html).toContain("写下的内容会成为左侧聊天的上下文");
    expect(html).not.toContain("生成 小红书 文字稿");
    expect(html).not.toContain('id="publishing-body"');
    expect(html).toMatch(/<button[^>]*>[\s\S]*?分享链接<\/button>/);
  });

  it("offers writing for an unsaved first story with chapters enabled", () => {
    api.chaptersEnabled = true;
    story.activeStoryId = -1;
    const html = renderToStaticMarkup(<PublishingDraftWorkspace view="text" />);
    expect(html).toContain("开始手写文稿");
    expect(html).not.toContain("故事图片素材库");
    expect(html).not.toContain("正在更新图片");
  });

  it("opens the story image library without requiring a text draft or starting generation", () => {
    const html = renderToStaticMarkup(<PublishingDraftWorkspace view="images" />);
    expect(html).toContain("故事图片素材库");
    expect(html).toContain("去写文案");
    expect(html).not.toContain("开始手写文稿");
  });

  it.each(["text", "images"] as const)("keeps the remote edit notice outside both hideable surfaces in %s", view => {
    story.publishingBuffers = { "7:xiaohongshu": {
      storyId: 7, platform: "xiaohongshu", versionId: "v1",
      content: { title: "标题", body: "电脑还未保存", tags: [] }, updatedAt: 1,
    } };
    api.readData = {
      storyId: 7, coverRounds: [],
      publishing: { ...story.publishing, revision: story.publishing.revision + 1 },
    };
    const html = renderToStaticMarkup(<PublishingDraftWorkspace view={view} />);
    expect(html).toContain("电脑还未保存");
    const notice = html.indexOf("另一端已有新版");
    expect(notice).toBeGreaterThan(-1);
    expect(notice).toBeLessThan(html.indexOf('data-publishing-surface="text"'));
    expect(notice).toBeLessThan(html.indexOf('data-publishing-surface="images"'));
    api.readData.storyId = 8;
    expect(renderToStaticMarkup(<PublishingDraftWorkspace view={view} />)).not.toContain("另一端已有新版");
  });

  it("keeps both surfaces mounted and hides only the inactive one", () => {
    story.publishingBuffers = { "7:xiaohongshu": {
      storyId: 7, platform: "xiaohongshu", versionId: "v1",
      content: { title: "未保存标题", body: "未保存正文", tags: [] }, updatedAt: 1,
    } };
    const writing = renderToStaticMarkup(<PublishingDraftWorkspace view="text" />);
    const images = renderToStaticMarkup(<PublishingDraftWorkspace view="images" />);
    expect(writing).toContain('<div hidden="" data-publishing-surface="images">');
    expect(writing).toContain("未保存正文");
    expect(images).toContain("文章图片制作");
    expect(images).toContain('<div class="hidden" data-publishing-surface="text">');
    expect(images).toContain('<div data-publishing-surface="images">');
    expect(images).toContain("未保存正文");
    expect(images).toContain("保存正文");
    expect(images).toContain("进入视频制作");
  });

  it("lets a first generated preview be adopted after editing, before any publishing draft exists", () => {
    const generated = { title: "雨天", body: "旧木架", tags: [] };
    api.textDraftHistory = { revision: 2, versions: [{ id: "text-1", status: "ready", conversationDelta: [], request: { platform: "xiaohongshu" }, generated }] };
    story.publishingBuffers = { "7:xiaohongshu": {
      storyId: 7, platform: "xiaohongshu", versionId: "v1", textDraftVersionId: "text-1",
      content: { ...generated, body: "修好旧木架" }, updatedAt: 1,
    } };
    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);
    const adoptButton = html.match(/<button[^>]*>.*?<\/button>/g)?.find(button => button.includes("保存"));
    expect(adoptButton).toBeDefined();
    expect(adoptButton).not.toContain('disabled=""');
    expect(html).toContain("文字历史 · 新版本 · 待保存");
    expect(html).toContain("保存文案，继续");
    expect(html).toMatch(/<textarea[^>]*>修好旧木架<\/textarea>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[^<]*<svg[^]*?生成封面<\/button>/);
  });

  it("does not infer adoption from an unrelated latest version", () => {
    api.textDraftHistory = { revision: 2, versions: [{ id: "other", status: "ready", conversationDelta: [], request: { platform: "xiaohongshu" }, generated: { title: "", body: "另一篇", tags: [] } }] };
    story.publishingBuffers = { "7:xiaohongshu": { storyId: 7, platform: "xiaohongshu", content: { title: "", body: "本地编辑", tags: [] }, updatedAt: 1 } };
    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);
    expect(html).not.toContain("采用文稿");
  });

  it("renders only an existing platform draft as an editable paper", () => {
    story.publishing = upsertPublishingPlatformDraft(
      emptyPublishingDraftState(1),
      {
        platform: "xiaohongshu",
        content: {
          title: "真正稀缺的不是 token",
          body: "人类的判断被浪费在莫名其妙的调用里。",
          tags: ["AI"],
        },
        now: 2,
      }
    );

    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    expect(html).toContain('id="publishing-title"');
    expect(html).toContain('id="publishing-body"');
    expect(html).toContain("真正稀缺的不是 token");
    expect(html).toContain("文字历史");
    expect(html).not.toContain("这版不对？直接告诉我");
    expect(html).not.toContain("少点矫情");
    expect(html).not.toContain("按要求重写");
    expect(html).not.toContain("只修格式");
    expect(html).toContain("复制文案");
    expect(html).not.toContain("应用修改");
    expect(html).toMatch(/role="status"[^>]*>[\s\S]*?已保存<\/span>/);
    expect(html.indexOf("复制文案")).toBeLessThan(html.indexOf('id="publishing-title"'));
    expect(html.match(/分享链接<\/button>/g)).toHaveLength(1);
    expect(html.match(/编辑封面<\/button>/g)).toHaveLength(1);
    expect(html.match(/aria-label="打开文字版本历史"/g)).toHaveLength(1);
    expect(html).not.toContain("继续选封面");
    expect(html).not.toContain("邀请他改写");
    expect(html).toContain("进入视频制作");
    expect(html).not.toContain("成品版本");
    expect(html).not.toContain("这次为什么要更新？");
    expect(html).not.toContain("保存文字新版");
    expect(html).not.toContain("把文章做成图片");
    expect(html).toContain("已有图片 0 张");
    expect(html).not.toContain("请选择封面");
    expect(html).not.toContain(">制作图片</button>");
    expect(html).toContain("本轮要求");
    expect(html).toContain("风格参考图（可选）");
    expect(html).toContain("仅参考画风，不复制人物和内容");
    expect(html).toContain("上传参考图");
    expect(html).not.toContain("先选一张，再修改");
    expect(html).not.toContain("AI 帮你整理结构和措辞");
    expect(html).not.toContain("主视觉为正方形");
    expect(html).not.toContain("X</button>");
  });

  it.each([
    [{ qualityCheckPendingUntil: Date.now() + 90_000 }, "质检中"],
    [{ qualityCheckUnavailable: true }, "质检未完成"],
  ])("keeps paid images selectable with an explicit advisory check state %j", (quality, label) => {
    story.publishing = upsertPublishingPlatformDraft(emptyPublishingDraftState(1), {
      platform: "xiaohongshu", content: { title: "自己的标题", body: "完整正文", tags: [] }, now: 2,
    });
    api.readData = { storyId: 7, storyRevision: 3, publishing: story.publishing, coverAsset: null,
      coverRounds: [{ id: "qa-round", platform: "xiaohongshu", sourceCoreRevision: 1,
        parentAssetId: null, feedback: "", assetIds: [91], createdAt: 3, ...quality,
        outputKind: "illustration", candidates: [{ id: 91, imageUrl: "/api/images/qa.png" }] }],
    };
    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);
    expect(html).toContain(label);
    expect(html).toMatch(/<button(?=[^>]*aria-label="选用插图：)(?![^>]*disabled)[^>]*>/);
  });

  it("shows one video-production entry point and keeps cover selection separate", () => {
    const state = upsertPublishingPlatformDraft(emptyPublishingDraftState(1), {
      platform: "xiaohongshu",
      content: {
        title: "真正稀缺的不是 token",
        body: "人的判断不该被浪费。",
        tags: [],
      },
      now: 2,
    });
    story.publishing = state;
    api.readData = {
      storyId: 7,
      storyRevision: 3,
      publishing: state,
      coverAsset: {
        id: 61,
        imageUrl: "/api/images/cover.png",
        imageKey: "cover.png",
        createdAt: new Date("2026-08-05T00:00:00Z"),
      },
      coverEstimate: {
        currency: "CNY",
        estimatedCny: 0.68,
        candidateCount: 4,
      },
      coverRounds: [],
    };

    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    expect(html.match(/进入视频制作/g)).toHaveLength(1);
    expect(html).not.toContain("用这张进入视频制作");
  });

  it("puts video-script progress on the video action without animating the cover action", () => {
    const state = upsertPublishingPlatformDraft(emptyPublishingDraftState(1), {
      platform: "xiaohongshu",
      content: {
        title: "真正稀缺的不是 token",
        body: "人的判断不该被浪费。",
        tags: [],
      },
      now: 2,
    });
    state.coverRounds = [
      {
        id: "round-1",
        platform: "xiaohongshu",
        sourceCoreRevision: 1,
        parentAssetId: null,
        feedback: "",
        assetIds: [51, 52, 53, 54],
        createdAt: 3,
      },
    ];
    story.publishing = state;
    api.readData = {
      storyId: 7,
      storyRevision: 3,
      publishing: state,
      coverAsset: null,
      coverEstimate: {
        currency: "CNY",
        estimatedCny: 0.68,
        candidateCount: 4,
      },
      coverRounds: [
        {
          ...state.coverRounds[0],
          candidates: [51, 52, 53, 54].map(id => ({
            id,
            imageUrl: `/api/images/candidate-${id}.png`,
            imageKey: `candidate-${id}.png`,
            createdAt: new Date("2026-08-05T00:00:00Z"),
          })),
        },
      ],
    };
    api.buildVideoStoryboardPending = true;

    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    expect(html).toContain("正在生成故事版…");
    expect(html.match(/正在生成故事版…/g)).toHaveLength(1);
    const videoButton = html.match(
      /<button[^>]*>(?:(?!<\/button>)[\s\S])*正在生成故事版…(?:(?!<\/button>)[\s\S])*<\/button>/
    )?.[0];
    const coverButton = html.match(
      /<button[^>]*>(?:(?!<\/button>)[\s\S])*编辑封面(?:(?!<\/button>)[\s\S])*<\/button>/
    )?.[0];

    expect(videoButton).toContain('disabled=""');
    expect(videoButton).toContain("animate-spin");
    expect(coverButton).toBeDefined();
    expect(coverButton).not.toContain("animate-spin");
  });

  it.each([false, true])("keeps unsaved changes actionable without claiming they are saved (saving=%s)", saving => {
    api.applyEditPending = saving;
    story.publishing = upsertPublishingPlatformDraft(
      emptyPublishingDraftState(1),
      {
        platform: "xiaohongshu",
        content: {
          title: "已应用标题",
          body: "已应用正文",
          tags: [],
        },
        now: 2,
      }
    );
    story.publishingBuffers = {
      "7:xiaohongshu": {
        storyId: 7,
        platform: "xiaohongshu",
        content: {
          title: "改写预览",
          body: "尚未应用的正文",
          tags: [],
        },
        updatedAt: 3,
      },
    };

    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    expect(html).toContain("改写预览");
    expect(html).toContain("放弃修改");
    expect(html).not.toContain("已保存");
    expect(html).toContain(saving ? "正在保存文案…" : "保存文案，继续");
    expect(html).not.toContain("请先保存当前文案，或等待正在进行的生成完成。");
    const saveButton = html.match(/<button[^>]*>.*?<\/button>/g)?.find(button => button.includes(saving ? "正在保存…" : "保存"));
    expect(saveButton).toBeDefined();
    if (saving) expect(saveButton).toContain('disabled=""');
    else expect(saveButton).not.toContain('disabled=""');
  });

  it("restores four paid candidates without selecting or adopting one", () => {
    const state = upsertPublishingPlatformDraft(emptyPublishingDraftState(1), {
      platform: "xiaohongshu",
      content: {
        title: "真正稀缺的不是 token",
        body: "人的判断不该被浪费。",
        tags: [],
      },
      now: 2,
    });
    state.coverRounds = [
      {
        id: "round-1",
        platform: "xiaohongshu",
        sourceCoreRevision: 1,
        parentAssetId: null,
        feedback: "",
        assetIds: [51, 52, 53, 54],
        createdAt: 3,
      },
    ];
    story.publishing = state;
    api.readData = {
      storyId: 7,
      storyRevision: 3,
      publishing: state,
      coverAsset: null,
      coverEstimate: {
        currency: "CNY",
        estimatedCny: 0.68,
        candidateCount: 4,
      },
      coverRounds: [
        {
          ...state.coverRounds[0],
          candidates: [51, 52, 53, 54].map(id => ({
            id,
            imageUrl: `/api/images/candidate-${id}.png`,
            imageKey: `candidate-${id}.png`,
            createdAt: new Date("2026-08-05T00:00:00Z"),
          })),
        },
      ],
    };

    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    expect(html).toContain("第 1 轮");
    expect(html).toContain("重新生成");
    expect(html.match(/第 [1-4] 张封面候选/g)).toHaveLength(8);
    const regenerateButton = html.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*重新生成(?:(?!<\/button>)[\s\S])*<\/button>/)?.[0];
    expect(regenerateButton).toBeDefined();
    expect(regenerateButton).not.toContain('disabled=""');
    expect(html).not.toContain("采用并进入视频");
  });

  it("explains a legacy round whose risky candidates were discarded", () => {
    const state = upsertPublishingPlatformDraft(emptyPublishingDraftState(1), {
      platform: "xiaohongshu",
      content: {
        title: "真正稀缺的不是 token",
        body: "人的判断不该被浪费。",
        tags: [],
      },
      now: 2,
    });
    state.coverRounds = [
      {
        id: "round-qa",
        platform: "xiaohongshu",
        sourceCoreRevision: 1,
        parentAssetId: null,
        feedback: "",
        assetIds: [51, 54],
        qualityRejectedCount: 2,
        qualityCheckedAt: 3,
        createdAt: 3,
      },
    ];
    story.publishing = state;
    api.readData = {
      storyId: 7,
      storyRevision: 3,
      publishing: state,
      coverAsset: null,
      coverEstimate: {
        currency: "CNY",
        estimatedCny: 0.68,
        candidateCount: 4,
      },
      coverRounds: [
        {
          ...state.coverRounds[0],
          candidates: [51, 54].map(id => ({
            id,
            imageUrl: `/api/images/candidate-${id}.png`,
            imageKey: `candidate-${id}.png`,
            createdAt: new Date("2026-08-05T00:00:00Z"),
          })),
        },
      ],
    };

    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    expect(html).toContain(
      "旧轮次有 2 张含字图片未保留。"
    );
    expect(html).not.toContain("这一轮有图片资产暂时不可用");
  });

  it("says plainly when a round was never inspected instead of implying it passed", () => {
    const state = upsertPublishingPlatformDraft(emptyPublishingDraftState(1), {
      platform: "xiaohongshu",
      content: {
        title: "真正稀缺的不是 token",
        body: "人的判断不该被浪费。",
        tags: [],
      },
      now: 2,
    });
    state.coverRounds = [
      {
        id: "round-unchecked",
        platform: "xiaohongshu",
        sourceCoreRevision: 1,
        parentAssetId: null,
        feedback: "",
        assetIds: [51, 52, 53, 54],
        qualityCheckUnavailable: true,
        qualityCheckedAt: 3,
        createdAt: 3,
      },
    ];
    story.publishing = state;
    api.readData = {
      storyId: 7,
      storyRevision: 3,
      publishing: state,
      coverAsset: null,
      coverEstimate: {
        currency: "CNY",
        estimatedCny: 0.34,
        candidateCount: 4,
      },
      coverRounds: [
        {
          ...state.coverRounds[0],
          candidates: [51, 52, 53, 54].map(id => ({
            id,
            imageUrl: `/api/images/candidate-${id}.png`,
            imageKey: `candidate-${id}.png`,
            createdAt: new Date("2026-08-05T00:00:00Z"),
          })),
        },
      ],
    };

    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    expect(html).toContain("质检未完成");
    expect(html).toContain("请检查文字与水印");
    // No false reassurance and no phantom badges.
    expect(html).not.toContain("疑似文字");
    expect(html).not.toContain("疑似含字或水印，仍可采用");
  });

  it("shows every flagged candidate as selectable rather than hiding it", () => {
    const state = upsertPublishingPlatformDraft(emptyPublishingDraftState(1), {
      platform: "xiaohongshu",
      content: {
        title: "真正稀缺的不是 token",
        body: "人的判断不该被浪费。",
        tags: [],
      },
      now: 2,
    });
    state.coverRounds = [
      {
        id: "round-flagged",
        platform: "xiaohongshu",
        sourceCoreRevision: 1,
        parentAssetId: null,
        feedback: "",
        assetIds: [51, 52, 53, 54],
        qualityFlaggedAssetIds: [52, 53],
        qualityCheckedAt: 3,
        createdAt: 3,
      },
    ];
    story.publishing = state;
    api.readData = {
      storyId: 7,
      storyRevision: 3,
      publishing: state,
      coverAsset: null,
      coverEstimate: {
        currency: "CNY",
        estimatedCny: 0.68,
        candidateCount: 4,
      },
      coverRounds: [
        {
          ...state.coverRounds[0],
          candidates: [51, 52, 53, 54].map(id => ({
            id,
            imageUrl: `/api/images/candidate-${id}.png`,
            imageKey: `candidate-${id}.png`,
            createdAt: new Date("2026-08-05T00:00:00Z"),
          })),
        },
      ],
    };

    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    // All four paid images stay on screen and stay selectable.
    expect(html.match(/第 [1-4] 张封面候选/g)).toHaveLength(8);
    expect(html.match(/疑似文字/g)).toHaveLength(2);
    expect(html).toContain("2 张疑似含字或水印，仍可采用");
    expect(html).not.toContain("已自动隔离");
  });

  it("does not issue any publishing query without an active Story", () => {
    story.activeStoryId = null;
    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    expect(html).toContain("先从左侧打开一个故事");
    expect(html).not.toContain("生成 小红书 文字稿");
  });

  it("shows X thread length feedback without an unsupported title field", () => {
    story.publishing = upsertPublishingPlatformDraft(
      {
        ...emptyPublishingDraftState(1),
        activePlatform: "x",
        selectedPlatforms: ["x"],
      },
      {
        platform: "x",
        content: {
          title: "",
          body: "1/2 第一条\n\n2/2 第二条",
          tags: ["AI"],
        },
        now: 2,
      }
    );

    const html = renderToStaticMarkup(<PublishingDraftWorkspace />);

    expect(html).toContain("2 条 thread · 最长");
    expect(html).toContain("X 不使用独立标题");
    expect(html).not.toContain('id="publishing-title"');
  });
});
