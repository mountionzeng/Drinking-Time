import { expect, it } from "vitest";
import {
  buildKeyframeGaps,
  classifyActiveSceneChatMessage,
  createSceneVisualHook,
  explainRenderFailure,
  extractContinuationAnchorShotNo,
  extractInlineImageRefIds,
  formatSyncedClipLabel,
  isSceneVisualRequest,
  isSingleImageNewShotRequest,
  isTrailingContinuationOrGapShotRequest,
  parkSceneVisualHook,
  planGapDurationAdjustment,
  reconcileKeyframesWithTimeline,
  resolveShotAtTimelineFrame,
  resumeSceneVisualHook,
  stripInlineImageRefTokens,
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

it("sanitizes stale extracted-frame timestamps after timeline move", () => {
  expect(formatSyncedClipLabel("抽帧 45333ms", 2748, 50.13)).toBe("抽帧 · #2748");
  expect(formatSyncedClipLabel("抽帧 45333ms", 2748, 45.33)).toBe("抽帧 45333ms");
  expect(formatSyncedClipLabel("自定义命名", 2748, 50.13)).toBe("自定义命名");
  expect(formatSyncedClipLabel("", 2748, 50.13)).toBe("时间线图 #2748");
});

it("resolves timeline frame to the authoritative V1 shot before upper overlays", () => {
  const timeline = [
    { stableShotId: "shot-7", timelineStartFrame: 1080, durationFrames: 330, visualLayer: 0 },
    { stableShotId: "overlay-6", timelineStartFrame: 1080, durationFrames: 300, visualLayer: 1 },
    { stableShotId: "shot-8", timelineStartFrame: 1410, durationFrames: 270, visualLayer: 0 },
  ];
  expect(resolveShotAtTimelineFrame(timeline, 1504)).toEqual({
    stableShotId: "shot-8",
    shotNo: 3,
    shotStartFrame: 1410,
    shotDurationFrames: 270,
  });
  expect(resolveShotAtTimelineFrame(timeline, 1200)).toMatchObject({
    stableShotId: "shot-7",
    shotNo: 1,
  });
});

it("excludes moved clips outside the shot span and hides inverted empty placeholders", () => {
  const movedClip = {
    clipId: "extracted-frame-e0af39",
    ownerStableShotId: "shot-7",
    imageId: 2748,
    imageUrl: "/api/images/2748.png",
    label: "抽帧 45333ms",
    timelineFrame: 1504,
    atSec: 50.13,
    visualLayer: 1,
  };
  // Shot 7 span (1080..1410) must NOT pull in #2748 at 1504 despite stale ownerStableShotId
  expect(
    reconcileKeyframesWithTimeline({
      plannedFrames: [],
      timelineClips: [movedClip],
      stableShotId: "shot-7",
      shotStartFrame: 1080,
      shotDurationFrames: 330,
    })
  ).toEqual([]);

  // Shot 8 span (1410..1680) includes #2748 with sanitized label and drops earlier unplaced 落点画面 (45.5s)
  const shot8Synced = reconcileKeyframesWithTimeline({
    plannedFrames: [
      {
        index: 2,
        clipId: "kf-shot-8-2",
        label: "第 2 张 · 落点画面",
        summary: "落点",
        imagePrompt: "",
        timelineFrame: 1365,
        atSec: 45.5,
      },
    ],
    timelineClips: [movedClip],
    stableShotId: "shot-8",
    shotStartFrame: 1410,
    shotDurationFrames: 270,
  });
  expect(shot8Synced).toHaveLength(1);
  expect(shot8Synced[0]).toMatchObject({
    clipId: "extracted-frame-e0af39",
    label: "抽帧 · #2748",
    atSec: 50.13,
    onTimeline: true,
  });
});

it("detects single-image new-shot chat intent while rejecting multi-ref, dialogue, or image-only tweaks", () => {
  expect(isSingleImageNewShotRequest("就这一张图从新的再生成一个镜头出来", 1)).toBe(true);
  expect(isSingleImageNewShotRequest("用这张图重新生成一个镜头", 1)).toBe(true);
  expect(isSingleImageNewShotRequest("就这一张图让它动起来做成视频", 1)).toBe(true);
  expect(isSingleImageNewShotRequest("就这一张图从新的再生成一个镜头出来", 0)).toBe(false);
  expect(isSingleImageNewShotRequest("就这一张图从新的再生成一个镜头出来", 2)).toBe(false);
  expect(isSingleImageNewShotRequest("改这张图的帽子颜色", 1)).toBe(false);
  expect(isSingleImageNewShotRequest("05的图像慢了一点", 1)).toBe(false);
});

it("extracts deduplicated inline image refs and recognizes new-shot prompts with chip captions", () => {
  const msg =
    "按照这个场景，结合台词，重新给我生成一个镜头\n[[ref:image%3A2748]][[ref:image%3A2748]] 07 · 时间线图片";
  const ids = extractInlineImageRefIds(msg);
  expect(ids).toEqual([2748]);
  expect(stripInlineImageRefTokens(msg)).toBe(
    "按照这个场景，结合台词，重新给我生成一个镜头"
  );
  expect(isSingleImageNewShotRequest(msg, ids.length)).toBe(true);
});

it("recognizes trailing-gap continuation intents without hijacking single-image or audio edits", () => {
  expect(
    isTrailingContinuationOrGapShotRequest("我希望就这个角度开始制作后面的镜头")
  ).toBe(true);
  expect(
    isTrailingContinuationOrGapShotRequest("继续开始做后面的空白")
  ).toBe(true);
  expect(
    isTrailingContinuationOrGapShotRequest("顺着这个画面往后做下一镜")
  ).toBe(true);
  expect(
    isSingleImageNewShotRequest("我希望就这个角度开始制作后面的镜头", 1)
  ).toBe(false);
  expect(
    isTrailingContinuationOrGapShotRequest("把这一段配乐换温柔一点")
  ).toBe(false);
  expect(
    isTrailingContinuationOrGapShotRequest("第08镜放慢一点")
  ).toBe(false);
  expect(
    isTrailingContinuationOrGapShotRequest("顺着这个画面往后加一个镜头，表现守军举白旗")
  ).toBe(true);
  expect(
    isTrailingContinuationOrGapShotRequest("按这张图的视角接着拍下一镜")
  ).toBe(true);
  expect(
    isTrailingContinuationOrGapShotRequest("基于这一帧继续做后面的内容")
  ).toBe(true);
  expect(extractContinuationAnchorShotNo("顺着第08镜往后做")).toBe(8);
  expect(extractContinuationAnchorShotNo("我希望就这个角度开始制作后面的镜头")).toBeNull();
});

it("extracts explicit destination shot numbers and detects single-image creation requests", async () => {
  const { extractExplicitTargetShotNo } = await import("./sceneVisualHook");
  expect(extractExplicitTargetShotNo("先出一张风景图，我想放在第一个镜头里面")).toBe(1);
  expect(extractExplicitTargetShotNo("参考第 7 镜的色调，放在第一个镜头里面")).toBe(1);
  expect(extractExplicitTargetShotNo("放到第 03 镜")).toBe(3);
  expect(extractExplicitTargetShotNo("放到片头")).toBe(1);
  expect(extractExplicitTargetShotNo("画面再亮一点")).toBeNull();
  expect(isSceneVisualRequest("先出一张风景图，我想放在第一个镜头里面", false)).toBe(true);
});
