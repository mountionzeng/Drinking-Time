import { describe, expect, it } from "vitest";
import * as consistency from "./startEndFrameConsistency";

describe("start/end frame consistency", () => {
  it.each(["从图二到图一", "图2到图1", "图二→图一", "从第二张到第一张", "由图2向图1", "start from image 2 to image 1, "])("honors %s before passing the action to the provider", prefix => {
    expect(consistency.resolveStartEndFrameOrder({ prompt: `${prefix}相机跟踪战士骑马`, firstImageId: 2831, lastImageId: 2832 })).toEqual({ prompt: "相机跟踪战士骑马", firstImageId: 2832, lastImageId: 2831, swapped: true });
  });
  it("recommends the revised frame regardless of attachment order and walks indirect lineage", () => {
    const first = { id: 2832, parentImageId: 2840, prompt: "保留城墙，地面增加防御工事，场景再广一点" };
    const last = { id: 2831, parentImageId: null, prompt: "城门前的碎石地" };
    expect(consistency.inspectStartEndFrameMetadata(first, last, [first, last, { id: 2840, parentImageId: 2831 }])).toEqual({ risk: "high-risk-static-mutation", suggestedImageId: 2832 });
  });
  it("does not confuse a different camera angle with a static scene edit", () => {
    const first = { id: 1 };
    const last = { id: 2, parentImageId: 1, prompt: "换机位俯拍，保留城墙和工事" };
    expect(consistency.inspectStartEndFrameMetadata(first, last, [first, last])).toBeNull();
  });
  it("offers both on-demand risk choices around the revised frame", () => {
    expect(consistency.startEndFrameRiskChoices(null)).toBeNull();
    const choices = consistency.startEndFrameRiskChoices({ risk: "high-risk-static-mutation", suggestedImageId: 2832 });
    expect(choices?.singleImageLabel).toBe("仅用 #2832 单图运镜");
    expect(choices?.sameSceneAngleLabel).toBe("基于 #2832 补同场景机位");
    expect(choices?.sameSceneAngleInstruction).toContain("#2832");
    expect(choices?.sameSceneAngleInstruction).toContain("严禁物件消失或凭空增删");
  });
});
