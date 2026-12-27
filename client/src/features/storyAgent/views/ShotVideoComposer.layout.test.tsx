import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ShotVideoComposer } from "./ShotVideoComposer";

vi.mock("./InlineImagePrompt", () => ({
  InlineImagePrompt: React.forwardRef(function MockInlineImagePrompt(
    { initialValue, label }: { initialValue: string; label: string },
    _ref
  ) {
    return React.createElement(
      "div",
      { "data-testid": "mock-inline-prompt", "aria-label": label },
      initialValue
    );
  }),
}));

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

vi.stubGlobal("React", React);

describe("ShotVideoComposer layout & reference-chip interaction", () => {
  const sampleImages = [
    {
      imageId: 2814,
      imageUrl: "/2814.png",
      label: "第 08 镜 · 图1",
      description: "Edit strictly from the supplied reference image(s). 图1 is the base...",
      isCurrentShot: true,
    },
    {
      imageId: 2815,
      imageUrl: "/2815.png",
      label: "第 08 镜 · 图2",
      description: "Wide shot moving away in dusk light.",
      isCurrentShot: true,
    },
    {
      imageId: 2816,
      imageUrl: "/2816.png",
      label: "第 08 镜 · 图3",
      description: "Extra third frame.",
      isCurrentShot: true,
    },
  ];

  it("uses ImageGenerationComposer-matching min-[520px] split panes with independent scrolling", () => {
    const html = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "shot-8",
          label: "第 08 镜",
          images: sampleImages,
          takes: [],
          initialStartImageId: 2814,
          initialEndImageId: 2815,
          initialSummary: "彭正谟带队逼近",
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    expect(html).toContain("min-[520px]:grid-cols-[minmax(0,1fr)_210px]");
    expect(html).toContain("min-[520px]:overflow-hidden");
    expect(html).toContain("min-[520px]:overflow-y-auto");
    expect(html).not.toContain("md:grid-cols-[minmax(0,1fr)_300px]");
    expect(html).toContain('data-testid="video-composer-split"');
    expect(html).toContain('data-testid="video-composer-form-pane"');
    expect(html).toContain('data-testid="video-composer-warehouse-pane"');
  });

  it("replaces start/end slots with inline reference chips and 图N warehouse badges", () => {
    const html = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "shot-8",
          label: "第 08 镜",
          images: sampleImages,
          takes: [],
          initialStartImageId: 2814,
          initialEndImageId: 2815,
          initialSummary: "人物缓步推进",
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    expect(html).not.toContain('data-testid="video-slot-start"');
    expect(html).not.toContain('data-testid="video-slot-end"');
    expect(html).not.toContain("首尾帧");
    expect(html).toContain('data-testid="video-composer-model-refs"');
    expect(html).toContain("本次将发给模型：");
    expect(html).toContain('data-testid="mock-inline-prompt"');
    expect(html).toContain("图1");
    expect(html).toContain("图2");
    expect(html).toContain("2/7 张参考");
    expect(html).toContain('data-testid="video-library-img-2814"');
    expect(html).toContain('data-testid="video-library-img-2815"');
    expect(html).not.toContain("点击图片插入参考帧");
    expect(html).not.toContain('<span class="block truncate px-2 py-1.5 text-[11px]">第 08 镜 · 图1</span>');
  });

  it("marks only exceeded models aria-disabled per real provider caps (5 / 7 / 9)", () => {
    const tenImages = Array.from({ length: 10 }, (_, idx) => ({
      imageId: 3001 + idx,
      imageUrl: `/${3001 + idx}.png`,
      label: `第 08 镜 · 图${idx + 1}`,
      description: `Frame ${idx + 1}`,
      isCurrentShot: true,
    }));

    // 6 images: Wan 2.7 (≤5) is exceeded, Vidu (≤7) and Kling 4.5 (≤9) remain enabled.
    const sixHtml = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "shot-8",
          label: "第 08 镜",
          images: tenImages,
          takes: [],
          initialStartImageId: 3001,
          initialMiddleImageIds: [3002, 3003, 3004, 3005],
          initialEndImageId: 3006,
          initialSummary: "六张参考图测试",
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );
    expect(sixHtml).toContain("6/7 张参考");
    expect(sixHtml).not.toContain('data-testid="video-composer-limit-warning"');
    expect(sixHtml).toMatch(/data-testid="video-composer-model-wan-2\.7"[^>]*aria-disabled="true"/);
    expect(sixHtml).not.toMatch(/data-testid="video-composer-model-economy"[^>]*aria-disabled="true"/);
    expect(sixHtml).not.toMatch(/data-testid="video-composer-model-kling-4\.5-480p"[^>]*aria-disabled="true"/);

    // 10 images: all 4 models exceed their real caps (5 / 7 / 9).
    const tenHtml = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "shot-8",
          label: "第 08 镜",
          images: tenImages,
          takes: [],
          initialStartImageId: 3001,
          initialMiddleImageIds: [3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009],
          initialEndImageId: 3010,
          initialSummary: "十张参考图测试",
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );
    expect(tenHtml).toContain("10/7 张参考");
    expect(tenHtml).toContain('data-testid="video-composer-limit-warning"');
    expect(tenHtml).toContain("已达到图像上限");
    expect(tenHtml).toContain("已达上限");
    expect(tenHtml).toContain('aria-disabled="true"');
  });

  it("renders all 4 video model buttons directly with live quote and confirm button", () => {
    const html = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "shot-8",
          label: "第 08 镜",
          images: sampleImages,
          takes: [],
          initialStartImageId: 2814,
          initialSummary: "人物转身望向城墙",
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    expect(html).toContain('data-testid="video-composer-model-picker"');
    expect(html).toContain('data-testid="video-composer-model-economy"');
    expect(html).toContain('data-testid="video-composer-model-wan-2.7"');
    expect(html).toContain('data-testid="video-composer-model-kling-4.5-480p"');
    expect(html).toContain('data-testid="video-composer-model-kling-4.5-1080p"');
    expect(html).toContain("Vidu 经济");
    expect(html).toContain("Wan 2.7");
    expect(html).toContain("Kling 4.5 480p");
    expect(html).toContain("Kling 4.5 1080p");
    expect(html).toContain("≤7图");
    expect(html).toContain("≤5图");
    expect(html).toContain("≤9图");
    expect(html).toContain("算力");
    expect(html).toContain('data-testid="video-composer-submit-btn"');
    expect(html).toContain("确认费用并生成视频");
  });

  it("renders progress state and video preview cleanly inside the dialog", () => {
    const renderingHtml = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "shot-8",
          label: "第 08 镜",
          images: sampleImages,
          takes: [],
          initialStartImageId: 2814,
          initialSummary: "推进镜头",
          rendering: true,
          renderingTakeId: 1805,
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );
    expect(renderingHtml).toContain('data-testid="video-composer-rendering"');
    expect(renderingHtml).toContain("Take #1805");

    const previewHtml = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "shot-8",
          label: "第 08 镜",
          images: sampleImages,
          takes: [],
          initialStartImageId: 2814,
          initialSummary: "推进镜头",
          currentVideoUrl: "/1805.mp4",
          currentVideoTakeId: 1805,
          currentVideoAdopted: true,
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );
    expect(previewHtml).toContain('data-testid="video-composer-preview"');
    expect(previewHtml).toContain("<video");
    expect(previewHtml).toContain("✓ 已上 V2 轨（Take #1805）");
  });

  it("stacks adjacent prev/next cards around the video composer card for plan_video and takes views", () => {
    const steps = [
      { id: "plan_image" as const, order: 1 as const, title: "1. 画面规划", status: "done" as const, summary: "已完成" },
      { id: "render_image" as const, order: 2 as const, title: "2. 生成图片", status: "done" as const, summary: "已有 2 张" },
      { id: "plan_video" as const, order: 3 as const, title: "3. 生成视频", status: "done" as const, summary: "首帧 #2814" },
      { id: "render_video" as const, order: 4 as const, title: "4. 成片上轨", status: "done" as const, summary: "已上 V2 #1805" },
    ];
    const takes = [
      {
        id: 1805,
        status: "available",
        videoUrl: "/1805.mp4",
        durationSec: 5,
        isAdopted: true,
      },
    ];

    const planHtml = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "shot-8",
          label: "第 08 镜",
          images: sampleImages,
          takes,
          initialStartImageId: 2814,
          initialSummary: "推进镜头",
        }}
        studioSteps={steps}
        onSwitchStudioStep={vi.fn()}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );
    const planPrevIdx = planHtml.indexOf('data-testid="studio-prev-step-card"');
    const planMainIdx = planHtml.indexOf('data-testid="video-composer-main-card"');
    const planNextIdx = planHtml.indexOf('data-testid="studio-next-step-card"');
    expect(planPrevIdx).toBeGreaterThan(-1);
    expect(planMainIdx).toBeGreaterThan(planPrevIdx);
    expect(planNextIdx).toBeGreaterThan(planMainIdx);
    expect(planHtml).toContain('data-step-id="render_image"');
    expect(planHtml).toContain('data-step-id="render_video"');
    expect(planHtml).not.toContain('data-testid="studio-step-cards"');

    const takesHtml = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "shot-8",
          label: "第 08 镜",
          images: sampleImages,
          takes,
          initialStartImageId: 2814,
          initialSummary: "推进镜头",
        }}
        initialRightTab="takes"
        studioSteps={steps}
        onSwitchStudioStep={vi.fn()}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );
    expect(takesHtml).toContain('data-testid="studio-prev-step-card"');
    expect(takesHtml).toContain('data-step-id="plan_video"');
    expect(takesHtml).not.toContain('data-testid="studio-next-step-card"');
    expect(takesHtml).toContain("Take #1805");
    expect(takesHtml).toContain("当前已采用");
  });
});
