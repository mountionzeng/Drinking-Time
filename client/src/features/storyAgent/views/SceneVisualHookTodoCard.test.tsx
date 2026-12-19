import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createSceneVisualHook, updateSceneStep } from "../sceneVisualHook";
import { SceneVisualHookTodoCard } from "./SceneVisualHookTodoCard";

vi.stubGlobal("React", React);

describe("SceneVisualHookTodoCard (pure 4-step interactive todo list)", () => {
  it("renders 4 clickable steps and zero candidate grids, swap pickers, or inline textareas", () => {
    const base = createSceneVisualHook("制作第 09 镜", "shot-9");
    const state = {
      ...updateSceneStep(
        updateSceneStep(base, "plan_image", { status: "done", detail: "已完成分帧规划" }),
        "render_image",
        { status: "done" }
      ),
      shotNo: 9,
      selectedImageId: 2755,
      endImageId: 2754,
      videoQuote: { estimatedCny: 0.9, durationSec: 5 },
      candidates: [
        { imageId: 2755, imageUrl: "/2755.png", index: 0 },
        { imageId: 2754, imageUrl: "/2754.png", index: 1 },
      ],
    };

    const html = renderToStaticMarkup(
      <SceneVisualHookTodoCard
        state={state}
        busy={false}
        onOpenImageComposer={vi.fn()}
        onOpenVideoComposer={vi.fn()}
        onParkCurrent={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain("第 09 镜 · 制作清单");
    expect(html).toContain("2/4");
    expect(html).toContain('data-testid="scene-hook-todo-list"');
    expect(html).toContain('data-testid="todo-step-plan_image"');
    expect(html).toContain('data-testid="todo-step-render_image"');
    expect(html).toContain('data-testid="todo-step-plan_video"');
    expect(html).toContain('data-testid="todo-step-render_video"');
    expect(html).toContain("已生成 2 张（最新 #2755）");
    expect(html).toContain("首帧 #2755 → 尾帧 #2754 · 5s");
    expect(html).toContain('data-testid="scene-hook-next-step-bar"');
    expect(html).toContain('data-testid="open-video-composer-btn"');
    expect(html).toContain("打开视频制作台");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("<img");
    expect(html).not.toContain('data-testid="synced-keyframe-track"');
    expect(html).not.toContain('data-testid="swap-keyframe-btn-1"');
  });

  it("guides user to the image composer before images are ready and shows compact error line", () => {
    const state = {
      ...createSceneVisualHook("规划第 03 镜", "shot-3"),
      shotNo: 3,
      candidates: [],
      error: "生图服务繁忙，请稍后重试",
    };

    const html = renderToStaticMarkup(
      <SceneVisualHookTodoCard
        state={state}
        busy={false}
        onOpenImageComposer={vi.fn()}
        onOpenVideoComposer={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain('data-testid="open-image-composer-btn"');
    expect(html).toContain("打开生图工作台");
    expect(html).toContain('data-testid="scene-hook-inline-error"');
    expect(html).toContain("生图服务繁忙，请稍后重试");
    expect(html).not.toContain("<textarea");
  });

  it("reflects adopted video status and offers preview button", () => {
    const base = createSceneVisualHook("第 08 镜成片", "shot-8");
    const state = {
      ...updateSceneStep(
        updateSceneStep(
          updateSceneStep(
            updateSceneStep(base, "plan_image", { status: "done" }),
            "render_image",
            { status: "done" }
          ),
          "plan_video",
          { status: "done" }
        ),
        "render_video",
        { status: "done" }
      ),
      shotNo: 8,
      selectedImageId: 2748,
      videoTakeId: 1805,
      videoUrl: "/1805.mp4",
      videoAdopted: true,
      candidates: [],
    };

    const html = renderToStaticMarkup(
      <SceneVisualHookTodoCard
        state={state}
        busy={false}
        onOpenImageComposer={vi.fn()}
        onOpenVideoComposer={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain("✓ 已上 V2 轨 Take #1805");
    expect(html).toContain("预览视频");
    expect(html).toContain('data-testid="open-video-composer-btn"');
  });
});
