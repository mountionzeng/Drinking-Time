import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createSceneVisualHook, updateSceneStep } from "../sceneVisualHook";
import { SceneVisualHookTodoCard } from "./SceneVisualHookTodoCard";

vi.stubGlobal("React", React);

describe("SceneVisualHookTodoCard (streamlined chat card)", () => {
  it("shows swap button on keyframes and a single video studio launch bar without inline gap forms", () => {
    const state = {
      ...updateSceneStep(createSceneVisualHook("测试第 03 镜", "shot-3"), "plan_image", {
        status: "done",
      }),
      shotNo: 3,
      candidates: [],
    };
    const syncedKeyframes = [
      {
        index: 1,
        clipId: "clip-1",
        label: "首帧",
        summary: "起势",
        imagePrompt: "",
        timelineFrame: 585,
        atSec: 19.5,
        imageId: 2742,
        imageUrl: "/a.png",
        visualLayer: 1,
        onTimeline: true,
      },
      {
        index: 2,
        clipId: "clip-2",
        label: "尾帧",
        summary: "落点",
        imagePrompt: "",
        timelineFrame: 675,
        atSec: 22.5,
        imageId: 2739,
        imageUrl: "/b.png",
        visualLayer: 1,
        onTimeline: true,
      },
    ];

    const html = renderToStaticMarkup(
      <SceneVisualHookTodoCard
        state={state}
        busy={false}
        syncedKeyframes={syncedKeyframes}
        bridgeableGapCount={1}
        warehouseImages={[
          { imageId: 2739, imageUrl: "/b.png", label: "03 · #2739", isCurrentShot: true },
        ]}
        onPlaceImageOnKeyframe={vi.fn()}
        onOpenVideoComposer={vi.fn()}
        onEditImagePrompt={vi.fn()}
        onConfirmRenderImage={vi.fn()}
        onSelectCandidate={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain('data-testid="swap-keyframe-btn-1"');
    expect(html).toContain("换一张");
    expect(html).toContain('data-testid="scene-hook-video-studio-bar"');
    expect(html).toContain('data-testid="open-video-composer-btn"');
    expect(html).toContain("打开视频制作台");
    expect(html).toContain("有 1 段关键帧待衔接成视频");
    // Cluttered inline gap editors are removed from the narrow chat column
    expect(html).not.toContain('data-testid="gap-model-select-1"');
    expect(html).not.toContain('data-testid="gap-duration-input-1"');
    expect(html).not.toContain('data-testid="bridge-gap-btn-1"');
  });

  it("shows single-image generate-shot button cleanly", () => {
    const state = {
      ...updateSceneStep(createSceneVisualHook("生成第 08 镜", "shot-8"), "plan_image", {
        status: "done",
      }),
      shotNo: 8,
      title: "有人喊话",
      timelineSec: 50.13,
      candidates: [],
    };
    const syncedKeyframes = [
      {
        index: 1,
        clipId: "extracted-frame-1",
        label: "抽帧 · #2748",
        summary: "已在剪辑栏 50.13s 放好的图片（#2748）",
        imagePrompt: "",
        timelineFrame: 1504,
        atSec: 50.13,
        imageId: 2748,
        imageUrl: "/2748.png",
        visualLayer: 1,
        onTimeline: true,
      },
    ];

    const html = renderToStaticMarkup(
      <SceneVisualHookTodoCard
        state={state}
        busy={false}
        syncedKeyframes={syncedKeyframes}
        onGenerateShotFromKeyframe={vi.fn()}
        onPlaceImageOnKeyframe={vi.fn()}
        onEditImagePrompt={vi.fn()}
        onConfirmRenderImage={vi.fn()}
        onSelectCandidate={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain('data-testid="keyframe-generate-shot-btn-1"');
    expect(html).toContain("生成镜头");
  });

  it("renders streamlined compact video focus stage with a single launch button and no inline video form", () => {
    const base = createSceneVisualHook("生成镜头", "shot-8");
    const state = {
      ...updateSceneStep(
        updateSceneStep(
          updateSceneStep(base, "plan_image", { status: "done" }),
          "render_image",
          { status: "done" }
        ),
        "plan_video",
        { status: "awaiting_confirm" }
      ),
      shotNo: 8,
      title: "有人喊话",
      timelineSec: 50.13,
      selectedImageId: 2748,
      startImageUrl: "/2748.png",
      videoUserSummary: "战士仰脸喊话，镜头缓慢上移。",
      videoQuote: { estimatedCny: 0.81, durationSec: 9 },
      candidates: [],
    };

    const html = renderToStaticMarkup(
      <SceneVisualHookTodoCard
        state={state}
        busy={false}
        onOpenVideoComposer={vi.fn()}
        onEditImagePrompt={vi.fn()}
        onConfirmRenderImage={vi.fn()}
        onSelectCandidate={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain("第 08 镜 · 有人喊话 · 50.13s");
    expect(html).toContain('data-testid="open-video-composer-btn"');
    expect(html).toContain("首帧 #2748 · 单首帧 · 9s");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("<ol");
    expect(html).not.toContain('data-testid="synced-keyframe-track"');
  });
});
