import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMocks = vi.hoisted(() => ({
  getStoryById: vi.fn(),
  updateStoryTimeline: vi.fn(),
}));

vi.mock("../db", () => dbMocks);

const materialMocks = vi.hoisted(() => ({
  getStoryMaterialState: vi.fn(),
}));

vi.mock("./storyMaterials", () => materialMocks);

const imageAssetMocks = vi.hoisted(() => ({
  getStoryImageAssets: vi.fn(),
}));

vi.mock("./imageAssets", () => imageAssetMocks);

const agentMocks = vi.hoisted(() => ({
  runJsonAgent: vi.fn(),
}));

vi.mock("./agentRuntime", () => agentMocks);

const videoTimelineMocks = vi.hoisted(() => ({
  adoptVideoTake: vi.fn(),
  appendVideoTakeToTimeline: vi.fn(),
}));

vi.mock("./videoTimeline", () => videoTimelineMocks);

import {
  proposeExtractedFrameTransition,
  proposeGapTransition,
  runTimelineEditCommand,
} from "./timelineEditAgent";

function item(stableShotId: string, position: number) {
  return {
    stableShotId,
    included: true,
    position,
    plannedDurationMs: 3000,
    transform: {
      cropX: 0,
      cropY: 0,
      cropWidth: 1,
      cropHeight: 1,
      zoom: 1,
      panX: 0,
      panY: 0,
    },
  };
}

function agentSays(payload: unknown) {
  agentMocks.runJsonAgent.mockResolvedValue({
    parsed: payload,
    modelLabel: "test",
    rawText: JSON.stringify(payload),
  });
}

function currentImage(id: number, imageUrl: string, prompt: string) {
  return { id, imageUrl, prompt, availability: "available" };
}

function currentVideo(id: number, durationSec = 4) {
  return {
    id,
    status: "available",
    videoUrl: `/api/videos/take-${id}.mp4`,
    videoKey: `take-${id}.mp4`,
    durationSec,
    ranges: [],
    selectedRangeId: null,
    selectedSelectionType: "full_take",
    updatedAt: "2026-07-14T00:00:00.000Z",
    subtitle: `Take ${id}`,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  dbMocks.getStoryById.mockResolvedValue({ id: 7 });
  dbMocks.updateStoryTimeline.mockResolvedValue({});
  videoTimelineMocks.adoptVideoTake.mockResolvedValue({});
  videoTimelineMocks.appendVideoTakeToTimeline.mockResolvedValue({
    beforeItems: [item("shot-a", 0), item("shot-b", 1), item("shot-c", 2)],
    timeline: { version: 4, items: [] },
    clip: { id: "append-1" },
  });
  materialMocks.getStoryMaterialState.mockResolvedValue({
    timeline: {
      version: 3,
      items: [item("shot-a", 0), item("shot-b", 1), item("shot-c", 2)],
    },
    shots: [
      {
        stableShotId: "shot-a",
        shotNo: 1,
        currentVideo: { subtitle: "我害怕所有的事情" },
        currentImage: currentImage(
          101,
          "https://example.com/a.png",
          "女人回头"
        ),
      },
      {
        stableShotId: "shot-b",
        shotNo: 2,
        currentVideo: null,
        currentImage: currentImage(
          102,
          "https://example.com/b.png",
          "画框中的背影"
        ),
      },
      {
        stableShotId: "shot-c",
        shotNo: 3,
        currentVideo: null,
        currentImage: currentImage(
          103,
          "https://example.com/c.png",
          "红色树林"
        ),
      },
    ],
  });
});

describe("runTimelineEditCommand", () => {
  it("选中镜头说衔接时锁定当前与下一镜，只返回确认提案而不改时间轴", async () => {
    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "让这个镜头快速转场到下一镜，人物转身后直接切过去",
      selectionContext: { stableShotId: "shot-a", shotNo: 1 },
    });

    expect(result.handled).toBe(true);
    if (!result.handled || !("proposal" in result) || !result.proposal) return;
    expect(result.appliedCount).toBe(0);
    expect(result.proposal).toMatchObject({
      storyId: 7,
      source: {
        stableShotId: "shot-a",
        shotNo: 1,
        imageId: 101,
        imageUrl: "https://example.com/a.png",
      },
      target: {
        stableShotId: "shot-b",
        shotNo: 2,
        imageId: 102,
        imageUrl: "https://example.com/b.png",
      },
      instruction: "让这个镜头快速转场到下一镜，人物转身后直接切过去",
      durationSec: 2,
      resolution: "720p",
      cutAtSec: 1.4,
      estimatedCredits: 10,
      estimatedCny: 0.35,
      expectedTimelineVersion: 3,
    });
    expect(result.proposal.candidateId).toMatch(/^transition-[a-f0-9]{16}$/);
    expect(result.proposal.provisionalStableShotId).toBe(
      result.proposal.candidateId.replace("transition-", "transition-shot-")
    );
    expect(result.proposal.prompt).toContain("人物转身后直接切过去");
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
  });

  it("只有采用视频时取前镜有效末帧和后镜首帧，并优先于旧主图", async () => {
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: {
        version: 3,
        items: [item("shot-a", 0), item("shot-b", 1)],
      },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 14,
          currentVideo: currentVideo(1260, 5.2),
          currentImage: currentImage(
            101,
            "https://example.com/old-a.png",
            "旧图"
          ),
        },
        {
          stableShotId: "shot-b",
          shotNo: 15,
          currentVideo: currentVideo(1261, 8),
          currentImage: null,
        },
      ],
    });

    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "让这个镜头和下一镜快速衔接",
      selectionContext: { stableShotId: "shot-a", shotNo: 14 },
    });

    expect(result.handled).toBe(true);
    if (!result.handled || !("proposal" in result) || !result.proposal) return;
    expect(result.proposal.source).toMatchObject({
      mediaKind: "video",
      videoTakeId: 1260,
      selectionType: "full_take",
      rangeId: null,
    });
    expect(result.proposal.source.imageUrl).toContain(
      "/api/video-frames/1260?atSec=2.967"
    );
    expect(result.proposal.target).toMatchObject({
      mediaKind: "video",
      videoTakeId: 1261,
      atSec: 0,
    });
    expect(result.proposal.target.imageUrl).toContain(
      "/api/video-frames/1261?atSec=0.000"
    );
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
  });

  it("锁定的相邻镜头缺当前主图时明确拒绝，但仍视为已处理且不落库", async () => {
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: {
        version: 3,
        items: [item("shot-a", 0), item("shot-b", 1)],
      },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 1,
          cueCode: "0101",
          currentVideo: null,
          currentImage: currentImage(101, "https://example.com/a.png", "首帧"),
        },
        {
          stableShotId: "shot-b",
          shotNo: 2,
          cueCode: "0102",
          currentVideo: null,
          currentImage: null,
        },
      ],
    });

    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "把这两个镜头做一个衔接",
      selectionContext: { stableShotId: "shot-a", shotNo: 1 },
    });

    expect(result.handled).toBe(true);
    if (!result.handled) return;
    expect(result.appliedCount).toBe(0);
    expect("proposal" in result && result.proposal).toBeFalsy();
    expect(result.reply).toContain("0102");
    expect(result.reply).not.toContain("SH02");
    expect(result.reply).toContain("不会调用模型或改时间轴");
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
  });

  it("规则没有直接命中时允许 JSON agent 补充相邻镜头提案", async () => {
    agentSays({
      isEditCommand: true,
      operations: [],
      transitionProposal: {
        sourceEntry: 2,
        targetEntry: 3,
        prompt: "用一次快速甩镜完成画面承接",
      },
      reply: "先确认第二段到第三段的承接",
    });

    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "让第二段自然接上第三段",
    });

    expect(result.handled).toBe(true);
    if (!result.handled || !("proposal" in result) || !result.proposal) return;
    expect(result.proposal.source.stableShotId).toBe("shot-b");
    expect(result.proposal.target.stableShotId).toBe("shot-c");
    expect(result.proposal.prompt).toContain("快速甩镜");
    expect(agentMocks.runJsonAgent).toHaveBeenCalledOnce();
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
  });

  it("不是剪辑意图时交还给普通聊天，不落库", async () => {
    agentSays({ isEditCommand: false });
    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "今天有点难过",
    });
    expect(result.handled).toBe(false);
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
  });

  it("move+setDuration 组合：按序执行并以进场编号定位", async () => {
    agentSays({
      isEditCommand: true,
      operations: [
        { op: "move", entry: 3, toPosition: 1 },
        { op: "setDuration", entry: 1, seconds: 2.5 },
      ],
      reply: "把第三镜挪到开头，第一镜改成 2.5 秒",
    });
    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "第三镜放最前面，第一镜给 2.5 秒",
    });
    expect(result.handled).toBe(true);
    if (!result.handled) return;
    expect(result.appliedCount).toBe(2);
    expect("proposal" in result && result.proposal).toBeFalsy();
    const call = dbMocks.updateStoryTimeline.mock.calls[0][0];
    expect(call.expectedVersion).toBe(3);
    const items = call.items as Array<{
      stableShotId: string;
      position: number;
      plannedDurationMs: number;
    }>;
    expect(items.map(i => i.stableShotId)).toEqual([
      "shot-c",
      "shot-a",
      "shot-b",
    ]);
    expect(items.map(i => i.position)).toEqual([0, 1, 2]);
    // entry=1 指进场编号的第一镜（shot-a），不受 move 影响
    expect(
      items.find(i => i.stableShotId === "shot-a")?.plannedDurationMs
    ).toBe(2500);
  });

  it("带“切到”的明确移位表达仍走原 move 操作，不误判为转场", async () => {
    agentSays({
      isEditCommand: true,
      operations: [{ op: "move", entry: 2, toPosition: 1 }],
      reply: "把第二镜移到第一镜前面",
    });
    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "把第二镜切到第一镜前面",
      selectionContext: { stableShotId: "shot-b", shotNo: 2 },
    });

    expect(result.handled).toBe(true);
    if (!result.handled) return;
    expect(result.appliedCount).toBe(1);
    expect("proposal" in result && result.proposal).toBeFalsy();
    expect(dbMocks.updateStoryTimeline).toHaveBeenCalledOnce();
    expect(
      dbMocks.updateStoryTimeline.mock.calls[0][0].items.map(
        (entry: { stableShotId: string }) => entry.stableShotId
      )
    ).toEqual(["shot-b", "shot-a", "shot-c"]);
  });

  it("remove 只翻 included，不物理删除；时长下限收口到 100ms", async () => {
    agentSays({
      isEditCommand: true,
      operations: [
        { op: "remove", entry: 2 },
        { op: "setDuration", entry: 3, seconds: 0.01 },
      ],
      reply: "删掉第二镜",
    });
    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "第二镜不要了，第三镜越短越好",
    });
    expect(result.handled).toBe(true);
    const items = dbMocks.updateStoryTimeline.mock.calls[0][0].items as Array<{
      stableShotId: string;
      included: boolean;
      plannedDurationMs: number;
    }>;
    expect(items.find(i => i.stableShotId === "shot-b")?.included).toBe(false);
    expect(items).toHaveLength(3);
    expect(
      items.find(i => i.stableShotId === "shot-c")?.plannedDurationMs
    ).toBe(100);
  });

  it("非法序号跳过并写进回复；全部无效时不落库", async () => {
    agentSays({
      isEditCommand: true,
      operations: [{ op: "remove", entry: 99 }],
      reply: "删掉那一镜",
    });
    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "删掉第 99 镜",
    });
    expect(result.handled).toBe(true);
    if (!result.handled) return;
    expect(result.appliedCount).toBe(0);
    expect(result.reply).toContain("已跳过");
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
  });

  it("reorder 序号不完整时整步跳过", async () => {
    agentSays({
      isEditCommand: true,
      operations: [{ op: "reorder", order: [2, 1] }],
      reply: "重排",
    });
    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "倒过来放",
    });
    expect(result.handled).toBe(true);
    if (!result.handled) return;
    expect(result.appliedCount).toBe(0);
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
  });

  it("选中主视频后直接执行倍速和倒放，不调用通用 JSON agent", async () => {
    const take = {
      ...currentVideo(51, 4),
      isTimelineSelected: true,
      stableShotId: "shot-a",
    };
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: { version: 3, items: [item("shot-a", 0)] },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 1,
          currentVideo: take,
          videoTakes: [take],
          currentImage: null,
        },
      ],
    });

    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "把选中的视频改成 0.5 倍并倒放",
      selectionContext: {
        sourceType: "animatic-video",
        sourceId: "51",
        stableShotId: "shot-a",
        shotNo: 1,
        videoTakeId: 51,
        rangeId: null,
        selection: { kind: "time", startSec: 0, endSec: 4 },
      },
    });

    expect(result).toMatchObject({ handled: true, appliedCount: 1 });
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
    const saved = dbMocks.updateStoryTimeline.mock.calls[0][0].items[0];
    expect(saved.plannedDurationMs).toBe(8_000);
    expect(saved.primaryVideoEdit).toMatchObject({
      takeId: 51,
      sourceStartSec: 0,
      sourceEndSec: 4,
      effects: { playbackRate: 0.5, reverse: true },
    });
  });

  it("选中主视频后把心跳运动写入时间线，而不是误当成倍速", async () => {
    const take = {
      ...currentVideo(52, 4),
      isTimelineSelected: true,
      stableShotId: "shot-a",
    };
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: { version: 3, items: [item("shot-a", 0)] },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 1,
          currentVideo: take,
          videoTakes: [take],
          currentImage: null,
        },
      ],
    });

    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "我想把选中的视频的运动频率改成一个心跳的频率",
      selectionContext: {
        sourceType: "animatic-video",
        sourceId: "52",
        stableShotId: "shot-a",
        shotNo: 1,
        videoTakeId: 52,
        rangeId: null,
        selection: { kind: "time", startSec: 0, endSec: 4 },
      },
    });

    expect(result).toMatchObject({ handled: true, appliedCount: 1 });
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
    const saved = dbMocks.updateStoryTimeline.mock.calls[0][0].items[0];
    expect(saved.primaryVideoEdit.effects).toMatchObject({
      motionPreset: { kind: "heartbeat", bpm: 72, scaleAmount: 0.06 },
    });
    // 该镜头原本按时间线时长适配了播放速度；心跳指令不额外改它。
    expect(saved.primaryVideoEdit.effects.playbackRate).toBeCloseTo(4 / 3);
  });

  it("心跳指令接受明确 BPM", async () => {
    const take = {
      ...currentVideo(53, 4),
      isTimelineSelected: true,
      stableShotId: "shot-a",
    };
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: { version: 3, items: [item("shot-a", 0)] },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 1,
          currentVideo: take,
          videoTakes: [take],
          currentImage: null,
        },
      ],
    });

    await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "让选中的视频按 90 BPM 心跳缩放",
      selectionContext: {
        sourceType: "animatic-video",
        sourceId: "53",
        stableShotId: "shot-a",
        shotNo: 1,
        videoTakeId: 53,
        rangeId: null,
      },
    });

    expect(
      dbMocks.updateStoryTimeline.mock.calls[0][0].items[0].primaryVideoEdit
        .effects.motionPreset
    ).toMatchObject({ kind: "heartbeat", bpm: 90 });
  });

  it("选中视频后可直接追加到指定 cue 镜头并保留撤销快照", async () => {
    const take = {
      ...currentVideo(71, 4),
      stableShotId: "shot-a",
      isTimelineSelected: true,
    };
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: {
        version: 3,
        items: [item("shot-a", 0), item("shot-b", 1)],
      },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 1,
          cueCode: "0101",
          currentVideo: take,
          videoTakes: [take],
          currentImage: null,
        },
        {
          stableShotId: "shot-b",
          shotNo: 2,
          cueCode: "0201",
          currentVideo: null,
          videoTakes: [],
          currentImage: null,
        },
      ],
    });
    videoTimelineMocks.appendVideoTakeToTimeline.mockResolvedValueOnce({
      beforeItems: [item("shot-a", 0), item("shot-b", 1)],
      timeline: { version: 4, items: [] },
      clip: { id: "append-71" },
    });

    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "把这个视频多添到0201后面",
      selectionContext: {
        sourceType: "animatic-video",
        sourceId: "71",
        stableShotId: "shot-a",
        shotNo: 1,
        videoTakeId: 71,
        selection: { kind: "time", startSec: 0.5, endSec: 2.5 },
      },
    });

    expect(result).toMatchObject({
      handled: true,
      appliedCount: 1,
      undoSnapshot: [{ stableShotId: "shot-a" }, { stableShotId: "shot-b" }],
    });
    expect(videoTimelineMocks.appendVideoTakeToTimeline).toHaveBeenCalledWith(
      expect.objectContaining({
        storyId: 7,
        sourceTakeId: 71,
        targetStableShotId: "shot-b",
        sourceStartSec: 0.5,
        sourceEndSec: 2.5,
        expectedTimelineVersion: 3,
      }),
      1
    );
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
  });

  it("选中时间线切片后只修改该切片并向后波纹移动", async () => {
    const timelineItem = {
      ...item("shot-a", 0),
      plannedDurationMs: 4_000,
      visualClipsReplacePrimary: true,
      visualClips: [
        {
          id: "clip-a",
          takeId: 61,
          rangeId: 1,
          sourceStableShotId: "shot-a",
          videoUrl: "/api/videos/61",
          label: "前段",
          sourceStartSec: 0,
          sourceEndSec: 2,
          offsetMs: 0,
          durationMs: 2_000,
        },
        {
          id: "clip-b",
          takeId: 61,
          rangeId: 2,
          sourceStableShotId: "shot-a",
          videoUrl: "/api/videos/61",
          label: "后段",
          sourceStartSec: 2,
          sourceEndSec: 4,
          offsetMs: 2_000,
          durationMs: 2_000,
        },
      ],
    };
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: { version: 3, items: [timelineItem] },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 1,
          currentVideo: null,
          videoTakes: [],
          currentImage: null,
        },
      ],
    });

    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "这段改成 2 倍速并静音",
      selectionContext: {
        sourceType: "timeline-range",
        sourceId: "clip-a",
        stableShotId: "shot-a",
        shotNo: 1,
        videoTakeId: 61,
        rangeId: 1,
        selection: { kind: "time", startSec: 0, endSec: 2 },
      },
    });

    expect(result).toMatchObject({ handled: true, appliedCount: 1 });
    const saved = dbMocks.updateStoryTimeline.mock.calls[0][0].items[0];
    expect(saved.plannedDurationMs).toBe(3_000);
    expect(saved.visualClips).toMatchObject([
      {
        id: "clip-a",
        durationMs: 1_000,
        effects: { playbackRate: 2, muted: true },
      },
      { id: "clip-b", offsetMs: 1_000, durationMs: 2_000 },
    ]);
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
  });

  it("选中视频后可用聊天修改右侧面板未提供的旋转与镜像", async () => {
    const take = {
      ...currentVideo(81, 4),
      isTimelineSelected: true,
      stableShotId: "shot-a",
    };
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: { version: 3, items: [item("shot-a", 0)] },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 1,
          currentVideo: take,
          videoTakes: [take],
          currentImage: null,
        },
      ],
    });

    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction:
        "把选中的视频旋转 180 度，水平翻转，放大到 120%，向右移动 10%",
      selectionContext: {
        sourceType: "animatic-video",
        sourceId: "81",
        stableShotId: "shot-a",
        shotNo: 1,
        videoTakeId: 81,
      },
    });

    expect(result).toMatchObject({
      handled: true,
      appliedCount: 1,
      undoSnapshot: [{ stableShotId: "shot-a" }],
    });
    const saved = dbMocks.updateStoryTimeline.mock.calls[0][0].items[0];
    expect(saved.transform).toMatchObject({
      rotationDeg: 180,
      flipX: true,
      zoom: 1.2,
      panX: 0.1,
    });
    expect(saved.primaryVideoEdit.effects.playbackRate).toBeCloseTo(4 / 3);
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
  });

  it("选中当前图片后可用聊天修改构图并保留撤销快照", async () => {
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: { version: 3, items: [item("shot-a", 0)] },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 1,
          currentVideo: null,
          videoTakes: [],
          currentImage: currentImage(
            101,
            "https://example.com/a.png",
            "女人回头"
          ),
        },
      ],
    });

    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "把这张图向左旋转 90 度，垂直位置到 -20%",
      selectionContext: {
        sourceType: "storyboard-image",
        sourceId: "101",
        stableShotId: "shot-a",
        shotNo: 1,
        imageId: 101,
      },
    });

    expect(result).toMatchObject({
      handled: true,
      appliedCount: 1,
      undoSnapshot: [{ stableShotId: "shot-a" }],
    });
    const saved = dbMocks.updateStoryTimeline.mock.calls[0][0].items[0];
    expect(saved.transform).toMatchObject({
      rotationDeg: -90,
      panY: -0.2,
    });
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
  });

  it("候选图片已不是当前主图时不误改时间线", async () => {
    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "把这张图水平翻转",
      selectionContext: {
        sourceType: "storyboard-image",
        sourceId: "999",
        stableShotId: "shot-a",
        shotNo: 1,
        imageId: 999,
      },
    });

    expect(result).toMatchObject({ handled: true, appliedCount: 0 });
    if (result.handled) expect(result.reply).toContain("已经不是这张图片");
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
  });

  it("不选素材也可以直接按 cue 镜头号修改整镜构图", async () => {
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: {
        version: 3,
        items: [item("shot-a", 0), item("shot-b", 1)],
      },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 1,
          cueCode: "0101",
          currentVideo: null,
          videoTakes: [],
          currentImage: currentImage(101, "/a.png", "A"),
        },
        {
          stableShotId: "shot-b",
          shotNo: 2,
          cueCode: "0102",
          currentVideo: null,
          videoTakes: [],
          currentImage: currentImage(102, "/b.png", "B"),
        },
      ],
    });

    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "把 0102 旋转 180 度并放大到 125%",
    });

    expect(result).toMatchObject({ handled: true, appliedCount: 1 });
    const saved = dbMocks.updateStoryTimeline.mock.calls[0][0].items;
    expect(saved[0].transform.rotationDeg).toBeUndefined();
    expect(saved[1].transform).toMatchObject({
      rotationDeg: 180,
      zoom: 1.25,
    });
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
  });

  it("未指明镜头的构图命令会要求定位而不猜测", async () => {
    const result = await runTimelineEditCommand({
      storyId: 7,
      userId: 1,
      instruction: "把画面旋转 90 度",
    });

    expect(result).toMatchObject({ handled: true, appliedCount: 0 });
    if (result.handled) expect(result.reply).toContain("还不知道要改哪一镜");
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
  });
});

describe("proposeGapTransition", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("直接建提案，不经过自然语言解析", async () => {
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: {
        version: 5,
        items: [item("shot-a", 0), item("shot-b", 1)],
      },
      shots: [
        {
          stableShotId: "shot-a",
          shotNo: 1,
          cueCode: "0101",
          currentVideo: null,
          currentImage: currentImage(101, "https://example.com/a.png", "首帧"),
        },
        {
          stableShotId: "shot-b",
          shotNo: 2,
          cueCode: "0102",
          currentVideo: null,
          currentImage: currentImage(102, "https://example.com/b.png", "尾帧"),
        },
      ],
    });

    const result = await proposeGapTransition({
      storyId: 7,
      userId: 1,
      beforeStableShotId: "shot-a",
      afterStableShotId: "shot-b",
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.proposal.source.stableShotId).toBe("shot-a");
    expect(result.proposal.target.stableShotId).toBe("shot-b");
    expect(result.proposal.expectedTimelineVersion).toBe(5);
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
  });

  it("两侧故事顺序不相邻时拒绝，不生成提案", async () => {
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: {
        version: 1,
        items: [item("shot-a", 0), item("shot-b", 1), item("shot-c", 2)],
      },
      shots: [
        { stableShotId: "shot-a", shotNo: 1, currentVideo: null, currentImage: currentImage(1, "u", "p") },
        { stableShotId: "shot-b", shotNo: 2, currentVideo: null, currentImage: currentImage(2, "u", "p") },
        { stableShotId: "shot-c", shotNo: 3, currentVideo: null, currentImage: currentImage(3, "u", "p") },
      ],
    });

    const result = await proposeGapTransition({
      storyId: 7,
      userId: 1,
      beforeStableShotId: "shot-a",
      afterStableShotId: "shot-c",
    });

    expect(result.status).toBe("blocked");
    if (result.status !== "blocked") return;
    expect(result.reply).toContain("不相邻");
  });

  it("缺当前画面时拒绝并说明原因", async () => {
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: {
        version: 1,
        items: [item("shot-a", 0), item("shot-b", 1)],
      },
      shots: [
        { stableShotId: "shot-a", shotNo: 1, currentVideo: null, currentImage: currentImage(1, "u", "p") },
        { stableShotId: "shot-b", shotNo: 2, currentVideo: null, currentImage: null },
      ],
    });

    const result = await proposeGapTransition({
      storyId: 7,
      userId: 1,
      beforeStableShotId: "shot-a",
      afterStableShotId: "shot-b",
    });

    expect(result.status).toBe("blocked");
    if (result.status !== "blocked") return;
    expect(result.reply).toContain("还没有可用的当前画面");
  });

  it("镜头不在时间轴里时拒绝", async () => {
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: { version: 1, items: [item("shot-a", 0)] },
      shots: [
        { stableShotId: "shot-a", shotNo: 1, currentVideo: null, currentImage: currentImage(1, "u", "p") },
      ],
    });

    const result = await proposeGapTransition({
      storyId: 7,
      userId: 1,
      beforeStableShotId: "shot-a",
      afterStableShotId: "shot-missing",
    });

    expect(result.status).toBe("blocked");
  });
});

describe("proposeExtractedFrameTransition", () => {
  const image = (id: number, atMs: number, shotIdentity: string, shotNo: string) => ({
    id,
    imageUrl: `https://example.com/${id}.png`,
    prompt: `时间线抽帧 · ${atMs}ms`,
    assignment: "shot",
    availability: "available",
    shotIdentity,
    canonicalShotNo: shotNo,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    materialMocks.getStoryMaterialState.mockResolvedValue({
      timeline: { version: 7, items: [
        { ...item("shot-a", 0), imageClips: [{ id: "clip-left", imageId: 11, imageUrl: "https://example.com/11.png", label: "left", offsetFrames: 30, timelineStartFrame: 30, durationFrames: 1, visualLayer: 1 }] },
        { ...item("shot-b", 1), imageClips: [{ id: "clip-right", imageId: 12, imageUrl: "https://example.com/12.png", label: "right", offsetFrames: 42, timelineStartFrame: 132, durationFrames: 1, visualLayer: 2 }] },
      ] },
      shots: [
        { stableShotId: "shot-a", shotNo: 1 },
        { stableShotId: "shot-b", shotNo: 2 },
      ],
    });
    imageAssetMocks.getStoryImageAssets.mockResolvedValue([
      image(11, 1_000, "shot-a", "SH01"),
      image(12, 4_400, "shot-b", "SH02"),
    ]);
  });

  it("builds a no-side-effect three-second overlay proposal from two real extracted images", async () => {
    const result = await proposeExtractedFrameTransition({
      storyId: 7,
      userId: 1,
      leftImageId: 11,
      rightImageId: 12,
      leftClipId: "clip-left",
      rightClipId: "clip-right",
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.proposal).toMatchObject({
      durationSec: 3,
      cutAtSec: null,
      expectedTimelineVersion: 7,
      placement: {
        kind: "story-shot",
        left: { clipId: "clip-left", imageId: 11, timelineFrame: 30, visualLayer: 1 },
        right: { clipId: "clip-right", imageId: 12, timelineFrame: 132, visualLayer: 2 },
      },
    });
    expect(dbMocks.updateStoryTimeline).not.toHaveBeenCalled();
  });

  it("keeps the user's complete visual description and amplitude in the canonical proposal", async () => {
    const visualDescription =
      "场景快速的变暗镜头推向女主上面的眼睛眼睛变异，并且睁开眼睛的瞬间看见红色的血腥森林";
    const result = await proposeExtractedFrameTransition({
      storyId: 7,
      userId: 1,
      leftImageId: 11,
      rightImageId: 12,
      leftClipId: "clip-left",
      rightClipId: "clip-right",
      instruction: visualDescription,
      movementAmplitude: "medium",
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.proposal.instruction).toBe(visualDescription);
    expect(result.proposal.movementAmplitude).toBe("medium");
    expect(result.proposal.prompt).toContain("中幅度");
    expect(result.proposal.prompt).toContain(
      `用户完整画面描述（最高优先级）：${visualDescription}`
    );
    expect(result.proposal.prompt).toContain(
      "用户明确要求的新场景、物体、人物动作、形变和光线变化必须实现"
    );
    expect(result.proposal.prompt).not.toContain("不新增人物、物体");
  });

  it("binds duplicate warehouse image ids to the explicitly selected clip", async () => {
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: { version: 7, items: [
        { ...item("shot-a", 0), imageClips: [
          { id: "clip-left-copy", imageId: 11, imageUrl: "https://example.com/11.png", label: "copy", offsetFrames: 5, timelineStartFrame: 5, durationFrames: 1, visualLayer: 4 },
          { id: "clip-left", imageId: 11, imageUrl: "https://example.com/11.png", label: "left", offsetFrames: 30, timelineStartFrame: 30, durationFrames: 1, visualLayer: 1 },
        ] },
        { ...item("shot-b", 1), imageClips: [{ id: "clip-right", imageId: 12, imageUrl: "https://example.com/12.png", label: "right", offsetFrames: 42, timelineStartFrame: 132, durationFrames: 1, visualLayer: 2 }] },
      ] },
      shots: [{ stableShotId: "shot-a", shotNo: 1 }, { stableShotId: "shot-b", shotNo: 2 }],
    });
    const result = await proposeExtractedFrameTransition({ storyId: 7, userId: 1, leftImageId: 11, rightImageId: 12, leftClipId: "clip-left", rightClipId: "clip-right" });
    expect(result).toMatchObject({ status: "ok", proposal: { placement: { kind: "story-shot", left: { clipId: "clip-left", timelineFrame: 30, visualLayer: 1 } } } });
  });

  it("blocks sub-second pairs and anchored target ranges before payment", async () => {
    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: { version: 7, items: [
        { ...item("shot-a", 0), imageClips: [{ id: "clip-left", imageId: 11, imageUrl: "https://example.com/11.png", label: "left", offsetFrames: 30, timelineStartFrame: 30, durationFrames: 1, visualLayer: 1 }] },
        { ...item("shot-b", 1), imageClips: [{ id: "clip-right", imageId: 12, imageUrl: "https://example.com/12.png", label: "right", offsetFrames: 27, timelineStartFrame: 57, durationFrames: 1, visualLayer: 2 }] },
      ] },
      shots: [{ stableShotId: "shot-a", shotNo: 1 }, { stableShotId: "shot-b", shotNo: 2 }],
    });
    imageAssetMocks.getStoryImageAssets.mockResolvedValueOnce([
      image(11, 1_000, "shot-a", "SH01"),
      image(12, 1_900, "shot-b", "SH02"),
    ]);
    expect(
      await proposeExtractedFrameTransition({
        storyId: 7,
        userId: 1,
        leftImageId: 11,
        rightImageId: 12,
        leftClipId: "clip-left",
        rightClipId: "clip-right",
      })
    ).toMatchObject({ status: "blocked" });

    materialMocks.getStoryMaterialState.mockResolvedValueOnce({
      timeline: {
        version: 7,
        items: [
          { ...item("shot-a", 0), imageClips: [{ id: "clip-left", imageId: 11, imageUrl: "https://example.com/11.png", label: "left", offsetFrames: 30, timelineStartFrame: 30, durationFrames: 1, visualLayer: 1 }] },
          {
            ...item("shot-b", 1),
            timelineStartFrame: 60,
            imageClips: [{ id: "clip-right", imageId: 12, imageUrl: "https://example.com/12.png", label: "right", offsetFrames: 72, timelineStartFrame: 132, durationFrames: 1, visualLayer: 2 }],
            anchors: [
              { id: "lock", timelineFrame: 70, sourceType: "image", sourceId: "i", sourceTimeSec: null },
            ],
          },
        ],
      },
      shots: [
        { stableShotId: "shot-a", shotNo: 1 },
        { stableShotId: "shot-b", shotNo: 2 },
      ],
    });
    expect(
      await proposeExtractedFrameTransition({
        storyId: 7,
        userId: 1,
        leftImageId: 11,
        rightImageId: 12,
        leftClipId: "clip-left",
        rightClipId: "clip-right",
      })
    ).toMatchObject({ status: "blocked", reply: expect.stringContaining("锚点") });
  });

  it("also accepts regular warehouse or generated images placed as timeline imageClips", async () => {
    imageAssetMocks.getStoryImageAssets.mockResolvedValueOnce([
      {
        id: 11,
        imageUrl: "https://example.com/11.png",
        prompt: "黄埔俊站在指挥部地图前，暖色墨线插画",
        assignment: "shot",
        availability: "available",
        shotIdentity: "shot-a",
        canonicalShotNo: "SH01",
      },
      {
        id: 12,
        imageUrl: "https://example.com/12.png",
        prompt: "战士们举起火把夜行冲向城墙",
        assignment: "warehouse",
        availability: "available",
        shotIdentity: "shot-b",
        canonicalShotNo: "SH02",
      },
    ]);
    const result = await proposeExtractedFrameTransition({
      storyId: 7,
      userId: 1,
      leftImageId: 11,
      rightImageId: 12,
      leftClipId: "clip-left",
      rightClipId: "clip-right",
      instruction: "从指挥部地图前缓慢推镜过渡到夜行冲锋",
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.proposal.durationSec).toBe(3);
    expect(result.proposal.placement).toMatchObject({
      kind: "story-shot",
      left: { clipId: "clip-left", imageId: 11, timelineFrame: 30 },
      right: { clipId: "clip-right", imageId: 12, timelineFrame: 132 },
    });
  });
});
