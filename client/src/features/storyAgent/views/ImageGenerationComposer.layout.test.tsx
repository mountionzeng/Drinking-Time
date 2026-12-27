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
});
