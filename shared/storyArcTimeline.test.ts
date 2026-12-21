import { describe, expect, it } from "vitest";
import {
  buildShotFrameDescriptionsBlock,
  buildStoryArcTimeline,
  storyArcCoreBeat,
  STORY_ARC_BEATS,
  STORY_ARC_CORE_BEATS,
  defaultFrameRoleLabel,
  extractImageFrameDescription,
  formatIntensityAsEmotionCharge,
  formatShotFrameTag,
  parseEmotionChargeToIntensity,
  resolveTimelineShotContext,
  SHOT_FRAME_DESCRIPTION_MARKER,
  STORY_CONTEXT_MARKER,
  VIDEO_ARC_PACING_MARKER,
} from "./storyArcTimeline";

function makeManchengFixture() {
  const shots = [
    {
      shotNo: 1,
      stableShotId: "book-shot-21-1",
      dialogue: "日本宣布投降已经一个月了。满城城门前，一封通牒送上去，被城头挥手挡了回来。",
      emotion: "未标",
      beat: "起势",
    },
    {
      shotNo: 2,
      stableShotId: "book-shot-21-2",
      dialogue: "新二团和满城县委、县政府一连送了几次，守军始终拒降。",
      emotion: "未标",
      beat: "起势",
    },
    {
      shotNo: 4,
      stableShotId: "book-shot-21-4",
      dialogue: "守军拒降，上级决定攻城。",
      emotion: "未标",
      beat: "起势",
    },
    {
      shotNo: 5,
      stableShotId: "book-shot-21-5",
      dialogue: "同一时间，副攻队伍也趁着暮色向城下靠近。",
      emotion: "未标",
      beat: "起势",
    },
    {
      shotNo: 7,
      stableShotId: "book-shot-21-7",
      dialogue: "九月十七日黄昏，南门强攻受挫，一人牺牲，三人负伤。",
      emotion: "未标",
      beat: "起势",
    },
    {
      shotNo: 8,
      stableShotId: "book-shot-21-8",
      dialogue: "西城墙下，战士们一边打，一边朝城头喊话。",
      emotion: "未标",
      beat: "起势",
    },
    {
      shotNo: 9,
      stableShotId: "manual-sh09-mxt2lq34-7pvkw8",
      subject: "新增镜头",
      dialogue: "",
      emotion: "未标",
      beat: "补充镜头",
    },
    {
      shotNo: 10,
      stableShotId: "book-shot-21-10",
      dialogue: "战士们攻进监狱，打开牢门，把关在里面的人放了出来。",
      emotion: "未标",
      beat: "起势",
    },
    {
      shotNo: 12,
      stableShotId: "book-shot-21-12",
      dialogue: "我们这一代恰好赶上了安稳。前辈把勇气和智慧，用在了让枪声停下来这件事上。",
      emotion: "未标",
      beat: "起势",
    },
  ];

  const timeline = {
    items: [
      { stableShotId: "book-shot-21-1", visualLayer: 0, timelineStartFrame: 0, durationFrames: 300, position: 0 },
      { stableShotId: "book-shot-21-2", visualLayer: 0, timelineStartFrame: 300, durationFrames: 240, position: 1 },
      { stableShotId: "book-shot-21-4", visualLayer: 0, timelineStartFrame: 540, durationFrames: 240, position: 2 },
      { stableShotId: "book-shot-21-5", visualLayer: 0, timelineStartFrame: 780, durationFrames: 240, position: 3 },
      { stableShotId: "book-shot-21-7", visualLayer: 0, timelineStartFrame: 1020, durationFrames: 330, position: 4 },
      { stableShotId: "book-shot-21-8", visualLayer: 0, timelineStartFrame: 1350, durationFrames: 270, position: 5 },
      // V2 overlay shot overlapping Shot 8 (50.13s–53.13s)
      { stableShotId: "manual-sh09-mxt2lq34-7pvkw8", visualLayer: 1, timelineStartFrame: 1504, durationFrames: 90, position: 6 },
      { stableShotId: "book-shot-21-10", visualLayer: 0, timelineStartFrame: 1620, durationFrames: 300, position: 7 },
      { stableShotId: "book-shot-21-12", visualLayer: 0, timelineStartFrame: 1920, durationFrames: 300, position: 8 },
    ],
    extensions: {
      subtitleTracks: {
        tracks: [
          {
            id: "subtitle",
            cues: [
              { id: "c1", startFrame: 60, durationFrames: 180, text: "满城城门前，一封通牒送上去，被城头挥手挡了回来。" },
              { id: "c7", startFrame: 1050, durationFrames: 270, text: "九月十七日黄昏，南门强攻受挫，一人牺牲，三人负伤。" },
              { id: "c8", startFrame: 1440, durationFrames: 240, text: "西城墙下，战士们一边打，一边朝城头喊话。" },
              { id: "c12", startFrame: 1950, durationFrames: 240, text: "我们这一代恰好赶上了安稳。" },
            ],
          },
        ],
      },
    },
  };

  return {
    body: {
      shots,
      storyCreativeMemory: {
        decisions: [
          { kind: "artStyle", value: "暖色墨线插画" },
          { kind: "format", value: "竖屏短片" },
        ],
      },
    },
    timeline,
  };
}

describe("storyArcTimeline", () => {
  it("infers a dynamic emotional arc for unmarked legacy shots instead of a flat line", () => {
    const { body, timeline } = makeManchengFixture();
    const arc = buildStoryArcTimeline({ body, timeline });

    expect(arc.points).toHaveLength(8);
    expect(arc.points.every(p => p.source === "inferred")).toBe(true);
    const intensities = arc.points.map(p => p.intensity);
    expect(Math.max(...intensities) - Math.min(...intensities)).toBeGreaterThanOrEqual(35);

    const shot7 = arc.points.find(p => p.stableShotId === "book-shot-21-7");
    // 「强攻受挫、一人牺牲」是受挫，不再笼统记成转折；节奏上仍归在转折一类。
    expect(shot7?.beat).toBe("受挫");
    expect(storyArcCoreBeat(shot7!.beat)).toBe("转折");
    expect(shot7?.emotion).toBe("沉重受挫");
    expect(shot7?.intensity).toBeGreaterThanOrEqual(75);

    const shot12 = arc.points.find(p => p.stableShotId === "book-shot-21-12");
    expect(shot12?.beat).toBe("收束");
    expect(shot12?.intensity).toBeLessThan(shot7!.intensity);
  });

  it("aligns overlapping subtitle dialogue and emotion context for V2 inserted shots", () => {
    const { body, timeline } = makeManchengFixture();
    const ctx = resolveTimelineShotContext({
      body,
      timeline,
      stableShotId: "manual-sh09-mxt2lq34-7pvkw8",
      shotNo: 9,
    });

    expect(ctx.alignedDialogue).toBe("西城墙下，战士们一边打，一边朝城头喊话。");
    expect(ctx.arcPoint?.beat).toBe("高潮");
    expect(ctx.imageContext.promptContextBlock).toContain(STORY_CONTEXT_MARKER);
    expect(ctx.imageContext.promptContextBlock).toContain("西城墙下，战士们一边打，一边朝城头喊话。");
    expect(ctx.imageContext.defaultDraftSeed).toContain("西城墙下，战士们一边打，一边朝城头喊话。");
    expect(ctx.videoDirectorBlock).toContain(VIDEO_ARC_PACING_MARKER);
    expect(ctx.videoDirectorBlock).toContain("重叠台词：西城墙下");
    expect(ctx.previousPoint?.stableShotId).toBe("book-shot-21-7");
  });

  it("preserves manual shot overrides and never overwrites them", () => {
    const { body, timeline } = makeManchengFixture();
    const shot7 = body.shots.find(s => s.stableShotId === "book-shot-21-7")!;
    shot7.beat = "转折";
    shot7.emotion = "沉重压抑";
    (shot7 as Record<string, unknown>).emotionCharge = "82/100";
    (shot7 as Record<string, unknown>).emotionDelta = "从受挫低谷缓慢凝聚力量";

    const arc = buildStoryArcTimeline({ body, timeline });
    const p = arc.points.find(pt => pt.stableShotId === "book-shot-21-7");
    expect(p?.source).toBe("manual");
    expect(p?.emotion).toBe("沉重压抑");
    expect(p?.intensity).toBe(82);
    expect(p?.pacingHint).toBe("从受挫低谷缓慢凝聚力量");
  });

  it("reflects creationEmotion story and shot layers", () => {
    const { body, timeline } = makeManchengFixture();
    (body as Record<string, unknown>).creationEmotion = {
      schemaVersion: 1,
      revision: 2,
      history: [
        {
          revision: 1,
          scope: { kind: "story" },
          intent: { raw: "整体克制怀念，收尾慢慢释怀", mediumDirections: {} },
          reading: null,
          createdAt: "2026-12-19T08:00:00.000Z",
          userId: 1,
        },
        {
          revision: 2,
          scope: { kind: "shot", id: "book-shot-21-1" },
          intent: { raw: "压抑紧张", mediumDirections: {} },
          reading: null,
          createdAt: "2026-12-19T08:01:00.000Z",
          userId: 1,
        },
      ],
    };

    const arc = buildStoryArcTimeline({ body, timeline });
    expect(arc.intentSummary).toContain("整体克制怀念");
    const shot1 = arc.points.find(p => p.stableShotId === "book-shot-21-1");
    expect(shot1?.source).toBe("creation-emotion");
    expect(shot1?.emotion).toBe("压抑紧张");
  });

  it("round-trips emotionCharge intensity formatting cleanly", () => {
    expect(parseEmotionChargeToIntensity(formatIntensityAsEmotionCharge(72))).toBe(72);
    expect(parseEmotionChargeToIntensity("80%")).toBe(80);
    expect(parseEmotionChargeToIntensity("8")).toBe(80);
    expect(parseEmotionChargeToIntensity("爆发")).toBe(92);
    expect(parseEmotionChargeToIntensity("克制")).toBe(35);
    expect(parseEmotionChargeToIntensity("")).toBeNull();
  });

  it("extracts and formats shot frame descriptions while stripping boilerplate", () => {
    expect(defaultFrameRoleLabel(0, 3)).toBe("起势");
    expect(defaultFrameRoleLabel(1, 3)).toBe("推进");
    expect(defaultFrameRoleLabel(2, 3)).toBe("落点");
    expect(formatShotFrameTag(2, 3, "推进")).toBe("【分帧 2/3 · 推进】");

    const stored = [
      "历史修改要求（请继续保留未改动的设定）：",
      "1. [#2745] 忽略旧描述",
      "",
      "本轮新增修改要求：",
      "【分帧 1/3 · 起势】战士俯身隐蔽在城墙阴影下，眼神紧盯城头",
      "",
      "【时间轴剧情与情绪】",
      "时间位置：50.1s–53.1s",
      "",
      "参考图片按图1至图1的顺序提供，仅使用描述中要求的内容。",
    ].join("\n");
    expect(extractImageFrameDescription(stored)).toBe(
      "【分帧 1/3 · 起势】战士俯身隐蔽在城墙阴影下，眼神紧盯城头"
    );
    expect(extractImageFrameDescription("时间线抽帧 · 45333ms")).toBe("");
    expect(extractImageFrameDescription("本地只调亮度")).toBe("");

    const doublyNested = [
      "历史修改要求（请继续保留未改动的设定）：",
      "1. [第 09 镜 · 图3 · V01] 旧轮次",
      "",
      "本轮新增修改要求：",
      "【分帧 1/2 · 起势】历史修改要求（请继续保留未改动的设定）：",
      "1. [第 06 镜 · 图1 · V01] 更旧轮次",
      "",
      "本轮新增修改要求：",
      "图1 战士们一起朝城头冲锋",
      "",
      "参考图片按图1至图2的顺序提供，仅使用描述中要求的内容。",
      "",
      "【时间轴剧情与情绪】",
      "时间位置：50.1s–53.1s",
      "",
      "【人-物空间关系与朝向】",
      "定向动作「朝城头喊话」",
      "",
      "参考图片按图1至图2的顺序提供，仅使用描述中要求的内容。",
    ].join("\n");
    expect(extractImageFrameDescription(doublyNested)).toBe("图1 战士们一起朝城头冲锋");

    const serverCompiled = [
      "Compose a NEW camera angle, shot scale, and spatial layout using the supplied reference image(s) for visual continuity ONLY.",
      "图1 provides ONLY art style, color palette, costume/character design.",
      "",
      "Create exactly one cinematic key frame for SH09.",
      "【分帧 1/2 · 起势】图1 把场景拉得更广，显示大家都在战斗",
      "",
      "【时间轴剧情与情绪】",
      "时间位置：50.1s–53.1s",
      "Director intent: 承接上一镜",
    ].join("\n");
    expect(extractImageFrameDescription(serverCompiled)).toBe(
      "【分帧 1/2 · 起势】图1 把场景拉得更广，显示大家都在战斗"
    );

    const oldPreambleWithPrecedence = [
      "Compose one new image from the supplied reference images.",
      "图1 is the base: its aspect ratio carries over.",
      "",
      "Create exactly one cinematic key frame for SH09.",
      "历史修改要求（请继续保留未改动的设定）：",
      "1. [第 09 镜 · 图2 · V01] 旧要求",
      "",
      "本轮新增修改要求（如改变了景别、机位、距离或人物动作状态，一律以本轮为准，覆写历史构图）：",
      "【分帧 1/2 · 起势】图1 全员冲锋",
    ].join("\n");
    expect(extractImageFrameDescription(oldPreambleWithPrecedence)).toBe(
      "【分帧 1/2 · 起势】图1 全员冲锋"
    );

    const block = buildShotFrameDescriptionsBlock([
      { imageId: 2748, role: "首帧", label: "起势", rawPrompt: stored },
      { imageId: 2748, role: "重复", description: "应该去重" },
      { imageId: 2750, role: "中间参考帧", label: "推进", description: "战士抬手朝城头喊话" },
      { imageId: 2751, role: "尾帧", label: "落点", description: "城头守军探出头神情动摇" },
    ]);
    expect(block).toContain(SHOT_FRAME_DESCRIPTION_MARKER);
    expect(block).toContain("- 首帧 #2748（起势）：【分帧 1/3 · 起势】战士俯身隐蔽");
    expect(block).toContain("- 中间参考帧 #2750（推进）：战士抬手朝城头喊话");
    expect(block).toContain("- 尾帧 #2751（落点）：城头守军探出头神情动摇");
    expect(block).not.toContain("应该去重");
  });

  describe("plot beats beyond the original five", () => {
    const beatFor = (dialogue: string, total = 6, index = 2) => {
      const shots = Array.from({ length: total }, (_, i) => ({
        stableShotId: `s${i + 1}`,
        shotNo: i + 1,
        subject: "",
        dialogue: i === index ? dialogue : "",
      }));
      const timeline = {
        items: shots.map((shot, i) => ({
          stableShotId: shot.stableShotId, included: true, position: i, plannedDurationMs: 4000,
          timelineStartFrame: i * 120, durationFrames: 120, visualLayer: 0,
        })),
      };
      const arc = buildStoryArcTimeline({ body: { shots }, timeline });
      return arc.points[index]!.beat;
    };

    it("keeps every original beat and maps each new beat back to one of them", () => {
      for (const core of STORY_ARC_CORE_BEATS) expect(STORY_ARC_BEATS).toContain(core);
      for (const beat of STORY_ARC_BEATS) expect(STORY_ARC_CORE_BEATS).toContain(storyArcCoreBeat(beat));
      expect(storyArcCoreBeat("悬念")).toBe("起势");
      expect(storyArcCoreBeat("反转")).toBe("转折");
      expect(storyArcCoreBeat("释然")).toBe("收束");
    });

    it.each([
      ["原来他一直在骗我们，真相是这样的。", "反转"],
      ["队伍溃败，被迫撤退。", "受挫"],
      ["双方在门口激烈争执，互不让步。", "冲突"],
      ["指挥部决定明天凌晨行动，开始部署。", "铺垫"],
      ["门后到底是谁，没有人知道，大家只能等着。", "悬念"],
      ["两人终于和解，紧紧拥抱。", "释然"],
    ])("reads %s as %s", (dialogue, expected) => {
      expect(beatFor(dialogue)).toBe(expected);
    });

    it("reads a closing reflection on the last shot as an afterglow", () => {
      expect(beatFor("多年以后，这里成了纪念馆。", 6, 5)).toBe("余韵");
    });

    it("never overrides a beat the user wrote by hand, including new beat names", () => {
      const shots = [
        { stableShotId: "a", shotNo: 1, dialogue: "队伍溃败，被迫撤退。", beat: "悬念", emotion: "紧张", emotionCharge: "70/100" },
        { stableShotId: "b", shotNo: 2, dialogue: "", beat: "高潮", emotion: "紧张", emotionCharge: "90/100" },
      ];
      const timeline = {
        items: shots.map((shot, i) => ({
          stableShotId: shot.stableShotId, included: true, position: i, plannedDurationMs: 4000,
          timelineStartFrame: i * 120, durationFrames: 120, visualLayer: 0,
        })),
      };
      const arc = buildStoryArcTimeline({ body: { shots }, timeline });
      expect(arc.points.map(p => p.beat)).toEqual(["悬念", "高潮"]);
      expect(arc.points.every(p => p.source === "manual")).toBe(true);
    });

    it("gives the new beats their own pacing guidance", () => {
      const shots = [{ stableShotId: "a", shotNo: 1, dialogue: "", beat: "悬念", emotion: "紧张", emotionCharge: "56/100" }];
      const timeline = { items: [{ stableShotId: "a", included: true, position: 0, plannedDurationMs: 4000, timelineStartFrame: 0, durationFrames: 120, visualLayer: 0 }] };
      const arc = buildStoryArcTimeline({ body: { shots }, timeline });
      expect(arc.points[0]!.pacingHint).toContain("悬念");
    });
  });
});
