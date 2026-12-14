import { expect, it } from "vitest";
import {
  buildKeyframeGaps,
  classifyActiveSceneChatMessage,
  createSceneVisualHook,
  explainRenderFailure,
  isSceneVisualRequest,
  parkSceneVisualHook,
  planGapDurationAdjustment,
  reconcileKeyframesWithTimeline,
  resumeSceneVisualHook,
  updateSceneStep,
} from "./sceneVisualHook";

it("recognizes scene visualization requests while ignoring dialogue/speed/audio commands", () => {
  expect(
    isSceneVisualRequest("这一幕我希望看到双方打仗的情景", true)
  ).toBe(true);
  expect(
    isSceneVisualRequest("这一幕我希望看到双方打仗的情景", false)
  ).toBe(true);
  expect(
    isSceneVisualRequest("我想在这个地方再加一个镜头", true)
  ).toBe(true);
  expect(
    isSceneVisualRequest("我想在这个地方再加一个镜头", false)
  ).toBe(true);
  expect(isSceneVisualRequest("05的图像慢了一点", true)).toBe(false);
  expect(
    isSceneVisualRequest("这版台词不流畅，两位主角的名字只需要出现一次就好了", true)
  ).toBe(false);
  expect(isSceneVisualRequest("把这一幕配乐换温柔一点", true)).toBe(false);
});

it("creates a 4-step image-to-video Todo state cleanly", () => {
  const s = createSceneVisualHook("这一幕我希望看到双方打仗的情景", "sh-1");
  expect(s.steps.map(x => x.id)).toEqual([
    "plan_image",
    "render_image",
    "plan_video",
    "render_video",
  ]);
  const next = updateSceneStep(s, "plan_image", {
    status: "awaiting_confirm",
    detail: "已整理人话方案",
  });
  expect(next.steps[0].status).toBe("awaiting_confirm");
  const explained = explainRenderFailure("请先确认本轮发送画风参考的缩图，本次未提交生成。");
  expect(explained.reason).toContain("画风参考图");
  expect(explained.solution).toContain("打开生图界面并重渲");
  expect(explained.canRetryTextStyleOnly).toBe(true);

  const missingReq = explainRenderFailure("请先填写图片要求");
  expect(missingReq.reason).toContain("explicitInstruction");
  expect(missingReq.solution).toContain("打开生图界面并重渲");
});

it("routes chat feedback to specific candidate, full rethink, or other topics", () => {
  const active = {
    ...updateSceneStep(createSceneVisualHook("双方打仗"), "render_image", {
      status: "awaiting_confirm",
    }),
    shotNo: 5,
    stableShotId: "shot-5",
    candidates: [
      { imageId: 2725, imageUrl: "/api/images/a.png", index: 0 },
      { imageId: 2726, imageUrl: "/api/images/b.png", index: 1 },
    ],
  };

  const candHit = classifyActiveSceneChatMessage("第2张城墙不错，加点硝烟", active);
  expect(candHit.kind).toBe("refine_candidate");
  if (candHit.kind === "refine_candidate") {
    expect(candHit.candidate.imageId).toBe(2726);
  }

  const rethink = classifyActiveSceneChatMessage("都不满意，太静态了，要双方交火的感觉", active);
  expect(rethink.kind).toBe("refine_all");

  expect(classifyActiveSceneChatMessage("第08镜我想加一个俯拍", active).kind).toBe("other_topic");
  expect(classifyActiveSceneChatMessage("全片台词不流畅，主角名字只出现一次", active).kind).toBe("other_topic");
  expect(classifyActiveSceneChatMessage("05的图像慢了一点", active).kind).toBe("other_topic");

  const parked = parkSceneVisualHook([], active);
  expect(parked).toHaveLength(1);
  const resumed = resumeSceneVisualHook(parked, active.id);
  expect(resumed.target?.shotNo).toBe(5);
  expect(resumed.remaining).toHaveLength(0);
});

it("reconciles planned multi-keyframes with live timeline imageClips and builds bridgeable gaps", () => {
  const synced = reconcileKeyframesWithTimeline({
    stableShotId: "shot-3",
    shotStartFrame: 570,
    shotDurationFrames: 240,
    plannedFrames: [
      {
        index: 1,
        clipId: "kf-shot-3-1",
        label: "第 1 张 · 起势",
        summary: "黄埔俊指向地图",
        imagePrompt: "prompt 1",
        timelineFrame: 570,
        atSec: 19,
      },
      {
        index: 2,
        clipId: "kf-shot-3-2",
        label: "第 2 张 · 推进",
        summary: "部队集结出征",
        imagePrompt: "prompt 2",
        timelineFrame: 690,
        atSec: 23,
      },
      {
        index: 3,
        clipId: "kf-shot-3-3",
        label: "第 3 张 · 落点",
        summary: "夜色城墙火光",
        imagePrompt: "prompt 3",
        timelineFrame: 780,
        atSec: 26,
      },
    ],
    timelineClips: [
      {
        clipId: "kf-shot-3-1",
        ownerStableShotId: "shot-3",
        imageId: 2739,
        imageUrl: "/api/images/2739.png",
        label: "第 1 张 · 起势",
        timelineFrame: 576,
        atSec: 19.2,
        visualLayer: 1,
      },
      {
        clipId: "kf-shot-3-2",
        ownerStableShotId: "shot-3",
        imageId: 2497,
        imageUrl: "/api/images/2497.png",
        label: "第 2 张 · 推进",
        timelineFrame: 696,
        atSec: 23.2,
        visualLayer: 1,
      },
      // A clip placed directly on the editing timeline (not in plannedFrames)
      {
        clipId: "manual-clip-99",
        ownerStableShotId: "shot-3",
        imageId: 2737,
        imageUrl: "/api/images/2737.png",
        label: "剪辑栏手放图",
        timelineFrame: 636,
        atSec: 21.2,
        visualLayer: 1,
      },
    ],
  });

  // Timeline timestamps win and all 4 items are sorted chronologically
  expect(synced.map(k => k.clipId)).toEqual([
    "kf-shot-3-1",
    "manual-clip-99",
    "kf-shot-3-2",
    "kf-shot-3-3",
  ]);
  expect(synced[0]).toMatchObject({ onTimeline: true, imageId: 2739, atSec: 19.2 });
  expect(synced[1]).toMatchObject({ onTimeline: true, imageId: 2737, atSec: 21.2 });
  expect(synced[2]).toMatchObject({ onTimeline: true, imageId: 2497, atSec: 23.2 });
  expect(synced[3]).toMatchObject({ onTimeline: false, atSec: 26 });

  const gaps = buildKeyframeGaps(synced);
  expect(gaps).toHaveLength(3);
  expect(gaps[0]).toMatchObject({ canBridge: true, requestedDurationSec: 2 });
  expect(gaps[1]).toMatchObject({ canBridge: true, requestedDurationSec: 2 });
  // Third gap has an unplaced right frame, so cannot bridge yet
  expect(gaps[2]).toMatchObject({ canBridge: false });
});

it("plans gap duration edits with 1-8s clamping and downstream non-overlapping shifts", () => {
  const kf1 = {
    index: 1,
    clipId: "c1",
    label: "第 1 张",
    summary: "",
    imagePrompt: "",
    timelineFrame: 585,
    atSec: 19.5,
    imageId: 2742,
    imageUrl: "/a.png",
    visualLayer: 1,
    onTimeline: true,
  };
  const kf2 = {
    index: 2,
    clipId: "c2",
    label: "第 2 张",
    summary: "",
    imagePrompt: "",
    timelineFrame: 704,
    atSec: 23.47,
    imageId: 2739,
    imageUrl: "/b.png",
    visualLayer: 1,
    onTimeline: true,
  };
  const kf3 = {
    index: 3,
    clipId: "c3",
    label: "第 3 张",
    summary: "",
    imagePrompt: "",
    timelineFrame: 750,
    atSec: 25,
    imageId: 2740,
    imageUrl: "/c.png",
    visualLayer: 1,
    onTimeline: true,
  };
  const keyframes = [kf1, kf2, kf3];
  const [gap1] = buildKeyframeGaps(keyframes);
  expect(gap1.requestedDurationSec).toBe(3);

  const plan5 = planGapDurationAdjustment(keyframes, gap1, 5);
  expect(plan5.durationSec).toBe(5);
  expect(plan5.newRightFrame).toBe(735);
  expect(plan5.newRightAtSec).toBe(24.5);
  expect(plan5.updates.map(u => [u.slot.clipId, u.nextTimelineFrame, u.nextAtSec])).toEqual([
    ["c2", 735, 24.5],
    ["c3", 781, 26.03],
  ]);

  expect(planGapDurationAdjustment(keyframes, gap1, 0).durationSec).toBe(1);
  expect(planGapDurationAdjustment(keyframes, gap1, 12)).toMatchObject({
    durationSec: 8,
    newRightFrame: 825,
    newRightAtSec: 27.5,
  });
});
