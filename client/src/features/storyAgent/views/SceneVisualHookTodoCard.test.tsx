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
});
