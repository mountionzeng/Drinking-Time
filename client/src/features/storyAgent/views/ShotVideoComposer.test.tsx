import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ShotVideoComposer } from "./ShotVideoComposer";

vi.stubGlobal("React", React);
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div {...props}>{children}</div>
  ),
  DialogHeader: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div {...props}>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children, ...props }: React.HTMLAttributes<HTMLParagraphElement>) => (
    <p {...props}>{children}</p>
  ),
  DialogFooter: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div {...props}>{children}</div>
  ),
}));

describe("ShotVideoComposer", () => {
  it("renders unified 2-column video studio with context, frame slots, descriptions, motion editor, library tabs, and quote", () => {
    const html = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "manual-sh09",
          label: "第 09 镜 · 西城墙下",
          timelineSec: 50.13,
          storyContext: {
            timeRangeLabel: "50.1s–53.1s",
            beat: "高潮",
            emotion: "激烈喊话",
            intensity: 88,
            trend: "顶点",
            dialogue: "西城墙下，战士们一边打，一边朝城头喊话。",
            intentSummary: "暖色墨线插画",
            rhythmSummary: "均衡叙事节奏",
            pacingHint: "情绪高点：动作有力度、机位克制推进",
            defaultDraftSeed: "",
            promptContextBlock: "【时间轴剧情与情绪】",
          },
          spatialBlocking: {
            confirmedScene: "前景战士抬头面向城头",
          },
          images: [
            {
              imageId: 2755,
              imageUrl: "/2755.png",
              label: "第 09 镜 · 起势",
              description: "群像拉广全员战斗",
              isCurrentShot: true,
            },
            {
              imageId: 2754,
              imageUrl: "/2754.png",
              label: "第 09 镜 · 落点",
              description: "城头俯视士兵喊话",
              isCurrentShot: true,
            },
          ],
          takes: [
            {
              id: 1801,
              status: "available",
              videoUrl: "/1801.mp4",
              durationSec: 5,
              prompt: "测试历史 Take",
              isAdopted: true,
            },
          ],
          initialStartImageId: 2755,
          initialEndImageId: 2754,
          initialSummary: "从全景群像缓慢推进并切到城头俯视长焦喊话。",
          initialPrompt: "Start with a wide ensemble shot and push toward the parapet shout.",
          initialDurationSec: 5,
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        onDerivePlan={vi.fn()}
      />
    );

    expect(html).toContain("镜头视频制作台");
    expect(html).toContain("第 09 镜 · 西城墙下 · 50.13s");
    expect(html).toContain("50.1s–53.1s");
    expect(html).toContain("激烈喊话 · 88/100 · 顶点");
    expect(html).toContain("群像拉广全员战斗");
    expect(html).toContain("城头俯视士兵喊话");
    expect(html).toContain("制作内容与运镜要求（可直接修改）");
    expect(html).toContain('data-testid="video-composer-chinese-content"');
    expect(html).toContain("AI 重新推导整理");
    expect(html).toContain('data-testid="video-composer-raw-prompt-details"');
    expect(html).toContain("查看 / 微调底层视频提示词（英文）");
    expect(html).toContain("Wan 2.7 720p（推荐）");
    expect(html).toContain("Vidu 经济模式");
    expect(html).toContain("图片 2");
    expect(html).toContain("已有视频 1");
    expect(html).toContain("确认费用并生成视频");
    expect(html).toContain("算力");
  });

  it("renders visible error alert inside dialog when submission fails", () => {
    const html = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "manual-sh09",
          label: "第 09 镜",
          images: [],
          takes: [],
          error: "首帧图不存在或不属于当前镜头",
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    expect(html).toContain('data-testid="video-composer-error"');
    expect(html).toContain("首帧图不存在或不属于当前镜头");
  });

  it("renders shared-space camera plan breakdown covering middle frames with summed quote", () => {
    const html = renderToStaticMarkup(
      <ShotVideoComposer
        request={{
          storyId: 1226,
          stableShotId: "manual-sh09",
          label: "第 09 镜",
          images: [
            { imageId: 2755, imageUrl: "/2755.png", label: "图1", description: "城下全景", isCurrentShot: true },
            { imageId: 2752, imageUrl: "/2752.png", label: "图2", description: "城下中景", isCurrentShot: true },
            { imageId: 2754, imageUrl: "/2754.png", label: "图3", description: "城头俯拍", isCurrentShot: true },
          ],
          takes: [],
          initialStartImageId: 2755,
          initialMiddleImageIds: [2752],
          initialEndImageId: 2754,
          initialSummary: "同一城墙战场空间内的推近与反打。",
          initialDurationSec: 8,
        }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        onDerivePlan={vi.fn()}
      />
    );

    expect(html).toContain('data-testid="video-composer-camera-plan"');
    expect(html).toContain('data-testid="camera-plan-seg-1"');
    expect(html).toContain('data-testid="camera-plan-seg-2"');
    expect(html).toContain("#2755 → #2752");
    expect(html).toContain("#2754");
    expect(html).toContain("物体：");
    expect(html).toContain("相机：");
    expect(html).toContain("2 段共 8s（自动拼接上 V2 轨）");
    expect(html).toContain('data-testid="video-composer-model-capability"');
    expect(html).toContain("单次最多接收 2 张图");
    expect(html).toContain("超长由 AI 自动精炼");
  });
});
