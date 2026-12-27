import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryMaterialState } from "@shared/storyMaterial";

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-mock": "dialog" }, children),
  DialogContent: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) =>
    React.createElement(
      "div",
      { "data-testid": "mock-dialog-content", className },
      children
    ),
  DialogHeader: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => React.createElement("div", { className }, children),
  DialogTitle: ({ children }: { children: React.ReactNode }) =>
    React.createElement("h2", null, children),
  DialogDescription: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => React.createElement("p", { className }, children),
  DialogFooter: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => React.createElement("div", { className }, children),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    artSystems: {
      sceneBasis: {
        useQuery: () => ({ data: undefined }),
      },
      sceneConfirm: {
        useMutation: () => ({ isPending: false, mutateAsync: vi.fn() }),
      },
    },
    storyAgent: {
      planShotImageDrafts: {
        useMutation: () => ({ isPending: false, mutateAsync: vi.fn() }),
      },
    },
  },
}));

vi.mock("./InlineImagePrompt", () => ({
  InlineImagePrompt: React.forwardRef(function MockInlineImagePrompt(
    { label }: { label: string },
    _ref
  ) {
    return React.createElement("div", {
      "data-testid": "mock-inline-prompt",
      "aria-label": label,
    });
  }),
}));

import { ImageGenerationComposer } from "./ImageGenerationComposer";

function makeMaterial(): StoryMaterialState {
  return {
    storyId: 1226,
    shots: [
      {
        stableShotId: "shot-1",
        shotNo: 1,
        imageVersions: [
          {
            id: 101,
            storyId: 1226,
            shotIdentity: "shot-1",
            imageUrl: "/img/101.png",
            prompt: "城门外清晨远景",
          },
          {
            id: 102,
            storyId: 1226,
            shotIdentity: "shot-1",
            imageUrl: "/img/102.png",
            prompt: "城墙细节近景",
          },
        ],
        relatedImages: [],
        imageGenerationReferences: [],
      },
    ],
    unassignedImages: [],
    warehouseImages: [],
    keyframeFamilies: [],
  } as unknown as StoryMaterialState;
}

describe("ImageGenerationComposer layout & reference highlights", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as any).React = React;
  });

  afterEach(() => {
    delete (globalThis as any).React;
  });

  function renderComposer() {
    return renderToStaticMarkup(
      React.createElement(ImageGenerationComposer, {
        request: {
          label: "第 01 镜 · 马停了",
          instruction: "城门清晨远景，骑兵在城下停马",
          references: {
            imageIds: [101],
            assets: {},
          },
          material: makeMaterial(),
          estimatedCny: 0.86,
          language: "zh-CN",
          allowProviderSwitch: true,
          storyContext: {
            timeRangeLabel: "0.0s-4.0s",
            beat: "起势",
            emotion: "冷峻对峙",
            intensity: 44,
            trend: "蓄势",
            dialogue: "满城城门前，一封通牒送了上去。",
            pacingHint: "蓄势推进",
            intentSummary: "开场建立空间",
            promptContextBlock: "【时间轴剧情与情绪】开场建立空间",
            rhythmSummary: "缓慢推近，先交代城门与骑兵关系",
            defaultDraftSeed: "城门清晨远景，骑兵在城下停马",
          },
          spatialBlocking: {
            storyId: 1226,
            stableShotId: "shot-1",
            confirmedScene: "骑兵在城门左下，面向右上城头。",
          },
        },
        onResolve: () => {},
      })
    );
  }

  it("keeps description and warehouse side-by-side with independent scrolling above 520px", () => {
    const html = renderComposer();

    // Dialog container keeps viewport margins and overrides dialog sm:max-w-lg
    expect(html).toContain('data-testid="mock-dialog-content"');
    expect(html).toContain("w-[calc(100vw-1.5rem)]");
    expect(html).toContain("sm:max-w-5xl");

    // Outer split container
    expect(html).toContain('data-testid="image-composer-split"');
    expect(html).toContain("min-[520px]:grid-cols-[minmax(0,1fr)_210px]");
    expect(html).toContain("min-[520px]:overflow-hidden");

    // Independent scroll containers
    expect(html).toContain('data-testid="image-composer-description-pane"');
    expect(html).toContain("min-[520px]:overflow-y-auto");
    expect(html).toContain('data-testid="image-composer-warehouse-pane"');

    // Warehouse thumbnail grid uses full height flex-1 instead of fixed max-h-[49vh]
    expect(html).toContain("min-h-0 flex-1 auto-rows-max content-start grid-cols-2");
    expect(html).not.toContain("max-h-[49vh]");
  });

  it("places InlineImagePrompt before secondary story context and spatial blocking panels", () => {
    const html = renderComposer();

    const editorIdx = html.indexOf('data-testid="mock-inline-prompt"');
    const storyCtxIdx = html.indexOf('data-testid="composer-story-context"');
    const spatialIdx = html.indexOf('data-testid="composer-spatial-relations"');

    expect(editorIdx).toBeGreaterThan(-1);
    expect(storyCtxIdx).toBeGreaterThan(editorIdx);
    expect(spatialIdx).toBeGreaterThan(editorIdx);
  });

  it("highlights referenced warehouse thumbnails with 图1 badge and aria-pressed", () => {
    const html = renderComposer();

    const btn101Match = html.match(/<button[^>]*aria-label="插入[^"]*#101"[^>]*>.*?<\/button>/);
    const btn102Match = html.match(/<button[^>]*aria-label="插入[^"]*#102"[^>]*>.*?<\/button>/);

    expect(btn101Match).not.toBeNull();
    expect(btn102Match).not.toBeNull();

    expect(btn101Match![0]).toContain('aria-pressed="true"');
    expect(btn101Match![0]).toContain("border-primary bg-primary/5 ring-1 ring-primary/35");
    expect(btn101Match![0]).toContain(">图1<");

    expect(btn102Match![0]).toContain('aria-pressed="false"');
    expect(btn102Match![0]).not.toContain(">图2<");
  });

  it("renders keyframe version pills, AI draft button, and multi-frame checkboxes", () => {
    const mat = makeMaterial();
    mat.keyframeFamilies = [
      {
        rootId: 101,
        stableShotId: "shot-1",
        code: "0101",
        label: "起势",
        versions: [101, 102],
        latestImageId: 102,
      },
    ];
    const html = renderToStaticMarkup(
      React.createElement(ImageGenerationComposer, {
        request: {
          label: "第 01 镜 · 马停了",
          instruction: "城门清晨远景",
          initialFrameDescriptions: ["起势画面", "落点画面"],
          references: { imageIds: [102], assets: {} },
          material: mat,
          estimatedCny: 0.86,
          language: "zh-CN",
          allowProviderSwitch: true,
          spatialBlocking: { storyId: 1226, stableShotId: "shot-1" },
        },
        onResolve: () => {},
      })
    );
    expect(html).toContain('data-testid="composer-ai-plan-drafts"');
    expect(html).toContain("AI 拆图起草");
    expect(html).toContain('data-testid="composer-version-pills-0"');
    expect(html).toContain(">V01<");
    expect(html).toContain(">V02<");
    expect(html).toContain("新版 V03");
    expect(html).toContain('data-testid="composer-frame-check-0"');
    expect(html).toContain('data-testid="composer-frame-check-1"');
    // Slot 0 already has rendered versions -> full-area clickable image preview by default.
    expect(html).toContain('data-testid="composer-frame-image-preview-0"');
    expect(html).toContain("点击画面开始新版修改");
    // Slot 1 has no rendered versions yet -> inline prompt directly.
    expect(html).not.toContain('data-testid="composer-frame-image-preview-1"');
    expect(html).toContain('data-testid="mock-inline-prompt"');
    // Referenced image (#102) floats ahead of unreferenced image (#101) in warehouse grid.
    const pos102 = html.indexOf('aria-label="插入 第 01 镜 · 图1 · V02"');
    const pos101 = html.indexOf('aria-label="插入 第 01 镜 · 图1 · V01"');
    expect(pos102).toBeGreaterThan(-1);
    expect(pos101).toBeGreaterThan(-1);
    expect(pos102).toBeLessThan(pos101);
  });

  it("places currently referenced warehouse image ahead of higher-ID unreferenced images", () => {
    const html = renderComposer();
    const pos101 = html.indexOf('aria-label="插入 镜头 01 · #101"');
    const pos102 = html.indexOf('aria-label="插入 镜头 01 · #102"');
    expect(pos101).toBeGreaterThan(-1);
    expect(pos102).toBeGreaterThan(-1);
    expect(pos101).toBeLessThan(pos102);
    expect(html).not.toContain("支持把外部图片直接拖进此窗口或粘贴");
    expect(html).not.toContain("点击图片，插入到描述的光标位置");
    expect(html).not.toContain('<span class="block truncate px-2 py-1.5 text-[11px]">镜头 01 · #101</span>');
  });

  it("stacks previous step card above and next step card below the image composer card", () => {
    const mat = makeMaterial();
    const html = renderToStaticMarkup(
      React.createElement(ImageGenerationComposer, {
        request: {
          label: "第 01 镜 · 马停了",
          instruction: "城门清晨远景",
          references: { imageIds: [101], assets: {} },
          material: mat,
          estimatedCny: 0.86,
          language: "zh-CN",
        },
        studioSteps: [
          { id: "plan_image", order: 1, title: "1. 画面规划", status: "done", summary: "已完成" },
          { id: "render_image", order: 2, title: "2. 生成图片", status: "done", summary: "已有 2 张" },
          { id: "plan_video", order: 3, title: "3. 生成视频", status: "pending", summary: "选图并生成" },
          { id: "render_video", order: 4, title: "4. 成片上轨", status: "pending", summary: "预览与上轨" },
        ],
        activeStudioStep: "render_image",
        onSwitchStudioStep: () => {},
        onResolve: () => {},
      })
    );
    const prevIdx = html.indexOf('data-testid="studio-prev-step-card"');
    const mainIdx = html.indexOf('data-testid="image-composer-main-card"');
    const nextIdx = html.indexOf('data-testid="studio-next-step-card"');
    expect(prevIdx).toBeGreaterThan(-1);
    expect(mainIdx).toBeGreaterThan(prevIdx);
    expect(nextIdx).toBeGreaterThan(mainIdx);
    expect(html).toContain('data-step-id="plan_image"');
    expect(html).toContain('data-step-id="plan_video"');
    expect(html).toContain("1. 画面规划");
    expect(html).toContain("3. 生成视频");
    expect(html).not.toContain('data-testid="studio-step-cards"');
  });
});
