import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createSceneVisualHook, updateSceneStep } from "../sceneVisualHook";
import { SceneVisualHookTodoCard } from "./SceneVisualHookTodoCard";

vi.stubGlobal("React", React);

describe("SceneVisualHookTodoCard", () => {
  it("always renders swap button and inline editable gap duration controls", () => {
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
    const keyframeGaps = [
      {
        id: "clip-1__clip-2",
        left: syncedKeyframes[0],
        right: syncedKeyframes[1],
        intervalSec: 3,
        requestedDurationSec: 3,
        canBridge: true,
      },
    ];

    const html = renderToStaticMarkup(
      <SceneVisualHookTodoCard
        state={state}
        busy={false}
        syncedKeyframes={syncedKeyframes}
        keyframeGaps={keyframeGaps}
        warehouseImages={[
          { imageId: 2739, imageUrl: "/b.png", label: "03 · #2739", isCurrentShot: true },
        ]}
        onPlaceImageOnKeyframe={vi.fn()}
        onBridgeKeyframeGap={vi.fn()}
        onRenderGapDirectly={vi.fn()}
        existingGapTakes={{
          "clip-1__clip-2": { takeId: 1767, stableShotId: "transition-shot-abc" },
        }}
        onChangeGapDuration={vi.fn()}
        onEditImagePrompt={vi.fn()}
        onConfirmRenderImage={vi.fn()}
        onSelectCandidate={vi.fn()}
        onEditVideoPrompt={vi.fn()}
        onConfirmRenderVideo={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain('data-testid="swap-keyframe-btn-1"');
    expect(html).toContain("换一张");
    expect(html).toContain('data-testid="swap-keyframe-btn-2"');
    expect(html).toContain('data-testid="gap-range-label-1"');
    expect(html).toContain("19.5s → 22.5s");
    expect(html).not.toContain('data-testid="gap-duration-dec-1"');
    expect(html).not.toContain('data-testid="gap-duration-inc-1"');
    expect(html).toContain('data-testid="gap-duration-input-1"');
    expect(html).toContain('value="3"');
    expect(html).toContain('data-testid="gap-model-select-1"');
    expect(html).toContain("Wan 2.7 首尾帧");
    expect(html).toContain('data-testid="gap-existing-take-1"');
    expect(html).toContain("已有成片 #1767");
    expect(html).toContain("改好重渲");
    expect(html).toContain("1.38 算力");
  });

  it("shows single-image generate-shot button and hides unbridgeable gap cards", () => {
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
      {
        index: 2,
        clipId: "kf-placeholder",
        label: "第 2 张 · 落点画面",
        summary: "待放图",
        imagePrompt: "",
        timelineFrame: 1620,
        atSec: 54,
        onTimeline: false,
      },
    ];
    const keyframeGaps = [
      {
        id: "extracted-frame-1__kf-placeholder",
        left: syncedKeyframes[0],
        right: syncedKeyframes[1],
        intervalSec: 3.9,
        requestedDurationSec: 3,
        canBridge: false,
      },
    ];

    const html = renderToStaticMarkup(
      <SceneVisualHookTodoCard
        state={state}
        busy={false}
        syncedKeyframes={syncedKeyframes}
        keyframeGaps={keyframeGaps}
        onGenerateShotFromKeyframe={vi.fn()}
        onPlaceImageOnKeyframe={vi.fn()}
        onRenderGapDirectly={vi.fn()}
        onEditImagePrompt={vi.fn()}
        onConfirmRenderImage={vi.fn()}
        onSelectCandidate={vi.fn()}
        onEditVideoPrompt={vi.fn()}
        onConfirmRenderVideo={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain('data-testid="keyframe-generate-shot-btn-1"');
    expect(html).toContain("生成镜头");
    expect(html).not.toContain("先放好前后两张图到剪辑栏");
    expect(html).not.toContain('data-testid="bridge-gap-btn-1"');
  });

  it("renders streamlined compact video focus stage without redundant checklist or keyframe block", () => {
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
      endFrameCandidates: [
        { imageId: 2569, imageUrl: "/2569.png", label: "第 08 镜原图" },
      ],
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
        onEditImagePrompt={vi.fn()}
        onConfirmRenderImage={vi.fn()}
        onSelectCandidate={vi.fn()}
        onEditVideoPrompt={vi.fn()}
        onSelectEndFrame={vi.fn()}
        onConfirmRenderVideo={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain("第 08 镜 · 有人喊话 · 50.13s");
    expect(html).toContain("确认渲染并上轨 (¥0.81)");
    expect(html).toContain("<details");
    expect(html).toContain("切换尾帧（默认单首帧）");
    expect(html).not.toContain("<ol");
    expect(html).not.toContain('data-testid="synced-keyframe-track"');
  });
});
