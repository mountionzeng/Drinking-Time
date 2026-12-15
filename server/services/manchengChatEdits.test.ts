import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMocks = vi.hoisted(() => ({
  getStoryById: vi.fn(),
  updateStoryTimeline: vi.fn(),
}));
vi.mock("../db", () => dbMocks);
// timelineBridgeEdit 改为直接从 repositories/timelines 导入（不新增 server/db.ts 直连），同一份 mock 覆盖两条路径。
vi.mock("../repositories/timelines", () => dbMocks);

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

const shotPatchMocks = vi.hoisted(() => ({
  applyStoryShotFieldPatch: vi.fn(),
}));
vi.mock("./storyShotFieldPatch", () => shotPatchMocks);

const narrationMocks = vi.hoisted(() => ({
  quoteStoryNarration: vi.fn(),
  generateStoryNarrationCandidate: vi.fn(),
}));
vi.mock("./storyNarration", () => narrationMocks);

import { runTimelineEditCommand } from "./timelineEditAgent";

function makeTransform() {
  return {
    cropX: 0,
    cropY: 0,
    cropWidth: 1,
    cropHeight: 1,
    zoom: 1,
    panX: 0,
    panY: 0,
  };
}

function makeManchengFixture() {
  const shot8Id = "publishing-v1-790fe29a1b6a6286c71f";
  const shot9Id = "publishing-v1-da203ee465fc770e93f9";
  const shot10Id = "publishing-v1-76baa3b4b16b39b1b7ec";
  const shot11Id = "publishing-v1-e63213ca62204c8ea50f";
  const shot12Id = "book-shot-21-bc92ec5b-eb17-4099-9ffc-4322bae0a6c1";

  return {
    story: {
      id: 1226,
      userId: 1,
      title: "满城",
      body: {
        shots: [
          { shotNo: 8, stableShotId: shot8Id, durationMs: 9000, subject: "落地的一声", dialogue: "" },
          { shotNo: 9, stableShotId: shot9Id, durationMs: 8000, subject: "城墙", dialogue: "" },
          { shotNo: 10, stableShotId: shot10Id, durationMs: 9000, subject: "满城解放", dialogue: "" },
          { shotNo: 11, stableShotId: shot11Id, durationMs: 10000, subject: "和平年代", dialogue: "中国历史上和平的年代并不多，我们这一代恰好赶上了。" },
          { shotNo: 12, stableShotId: shot12Id, durationMs: 10000, subject: "尾声", dialogue: "" },
        ],
      },
    },
    material: {
      storyId: 1226,
      timeline: {
        version: 106,
        items: [
          {
            stableShotId: shot8Id,
            included: true,
            position: 7,
            plannedDurationMs: 9000,
            durationFrames: 270,
            timelineStartFrame: 1890,
            stackOrder: 7,
            transform: makeTransform(),
            primaryVideoEdit: null,
          },
          {
            stableShotId: shot9Id,
            included: true,
            position: 8,
            plannedDurationMs: 8000,
            durationFrames: 240,
            timelineStartFrame: 2160,
            stackOrder: 8,
            transform: makeTransform(),
            primaryVideoEdit: null,
          },
          {
            stableShotId: shot10Id,
            included: true,
            position: 9,
            plannedDurationMs: 9000,
            durationFrames: 270,
            timelineStartFrame: 2400,
            stackOrder: 9,
            transform: makeTransform(),
            primaryVideoEdit: null,
          },
          // Intentional 9s visual gap between 2670 (89s) and 2940 (98s)
          {
            stableShotId: shot11Id,
            included: true,
            position: 10,
            plannedDurationMs: 10000,
            durationFrames: 300,
            timelineStartFrame: 2940,
            stackOrder: 10,
            transform: makeTransform(),
            primaryVideoEdit: null,
          },
          {
            stableShotId: shot12Id,
            included: true,
            position: 11,
            plannedDurationMs: 10000,
            durationFrames: 300,
            timelineStartFrame: 3240,
            stackOrder: 11,
            transform: makeTransform(),
            primaryVideoEdit: {
              takeId: 1687,
              sourceStartSec: 0,
              sourceEndSec: 10,
              effects: { playbackRate: 1, reverse: false, volume: 1, muted: false },
            },
          },
        ],
        extensions: {
          subtitleTracks: {
            tracks: [
              {
                id: "subtitle",
                kind: "subtitle",
                cues: [
                  {
                    id: "cue-20",
                    startFrame: 2400,
                    durationFrames: 90,
                    text: "九月十八日，满城解放。",
                    textRevision: 1,
                    provenance: { kind: "shot-dialogue", stableShotId: shot10Id },
                  },
                  {
                    id: "cue-21",
                    startFrame: 2490,
                    durationFrames: 180,
                    text: "今天我还想问那位长辈，您平时怎么称呼彭正谟？",
                    textRevision: 1,
                    provenance: { kind: "shot-dialogue", stableShotId: shot10Id },
                  },
                  {
                    id: "cue-22",
                    startFrame: 2670,
                    durationFrames: 270,
                    text: "前辈把勇气和智慧用在了让枪声停下来这件事上。",
                    textRevision: 1,
                    provenance: { kind: "shot-dialogue", stableShotId: "publishing-v1-deleted" },
                  },
                  {
                    id: "cue-23",
                    startFrame: 2940,
                    durationFrames: 208,
                    text: "中国历史上和平的年代并不多，我们这一代恰好赶上了。",
                    textRevision: 1,
                    provenance: { kind: "shot-dialogue", stableShotId: shot11Id },
                  },
                ],
              },
            ],
          },
          audioTracks: {
            tracks: [
              {
                kind: "narration",
                clips: [
                  { id: "nar-5", assetId: 29, timelineStartFrame: 2415, durationFrames: 215 },
                  { id: "nar-6", assetId: 31, timelineStartFrame: 2670, durationFrames: 130 },
                  { id: "nar-7", assetId: 30, timelineStartFrame: 2955, durationFrames: 244 },
                ],
              },
              {
                kind: "music",
                clips: [
                  { id: "m-1", assetId: 47, timelineStartFrame: 3240, durationFrames: 300 },
                ],
              },
            ],
          },
        },
      },
      shots: [
        { stableShotId: shot8Id, shotNo: 8, currentVideo: null, currentImage: null, videoTakes: [] },
        { stableShotId: shot9Id, shotNo: 9, currentVideo: null, currentImage: null, videoTakes: [] },
        {
          stableShotId: shot10Id,
          shotNo: 10,
          currentVideo: null,
          currentImage: { id: 2346, imageUrl: "/img/2346.png", prompt: "满城解放" },
          videoTakes: [],
        },
        {
          stableShotId: shot11Id,
          shotNo: 11,
          currentVideo: null,
          currentImage: { id: 2414, imageUrl: "/img/2414.png", prompt: "和平年代" },
          videoTakes: [],
        },
        {
          stableShotId: shot12Id,
          shotNo: 12,
          currentVideo: {
            id: 1687,
            status: "available",
            videoUrl: "/api/videos/take-1687.mp4",
            durationSec: 10,
            ranges: [],
            selectedRangeId: null,
            selectedSelectionType: "full_take",
            isTimelineSelected: true,
          },
          currentImage: { id: 2434, imageUrl: "/img/2434.png", prompt: "尾声" },
          videoTakes: [
            {
              id: 1687,
              status: "available",
              videoUrl: "/api/videos/take-1687.mp4",
              durationSec: 10,
              ranges: [],
              selectedRangeId: null,
              selectedSelectionType: "full_take",
              isTimelineSelected: true,
            },
          ],
        },
      ],
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  const fixture = makeManchengFixture();
  dbMocks.getStoryById.mockResolvedValue(fixture.story);
  materialMocks.getStoryMaterialState.mockResolvedValue(fixture.material);
  dbMocks.updateStoryTimeline.mockResolvedValue({ version: 107 });
  shotPatchMocks.applyStoryShotFieldPatch.mockResolvedValue({
    status: "ok",
    story: fixture.story,
  });
  narrationMocks.quoteStoryNarration.mockResolvedValue({
    renderContext: ["情绪：庄重怀念", "全片位置：第10/22镜"],
    quoteToken: "tok-narration-test-1234567890123456789012345678901234567890",
    storyId: 1226,
    subtitleCueId: "cue-22",
    textRevision: 2,
    provider: "minimax",
    voice: "danya_xuejie",
    currency: "CNY",
    estimatedCny: 0.04,
    expiresAt: Date.now() + 300_000,
  });
});

describe("Mancheng conversational timeline edits (A & B)", () => {
  it("A: fixes 89-98s visual gap, updates subtitle & shot dialogue, and quotes narration without calling paid TTS", async () => {
    const result = await runTimelineEditCommand({
      storyId: 1226,
      userId: 1,
      instruction: "在93秒那里加一句承接，把两个名字放到最后",
    });

    expect(result.handled).toBe(true);
    if (!result.handled) return;
    expect(result.appliedCount).toBeGreaterThan(0);

    // 1. Timeline updated: Shot 10 extended 80-89s -> 80-98s (540 frames / 18000ms), Shot 11 stays at 2940 (98s)
    expect(dbMocks.updateStoryTimeline).toHaveBeenCalledTimes(1);
    const tlCall = dbMocks.updateStoryTimeline.mock.calls[0][0];
    const shot10 = tlCall.items.find(
      (i: { stableShotId: string }) =>
        i.stableShotId === "publishing-v1-76baa3b4b16b39b1b7ec"
    );
    const shot11 = tlCall.items.find(
      (i: { stableShotId: string }) =>
        i.stableShotId === "publishing-v1-e63213ca62204c8ea50f"
    );
    expect(shot10.durationFrames).toBe(540);
    expect(shot10.plannedDurationMs).toBe(18000);
    expect(shot11.timelineStartFrame).toBe(2940);

    // 2. Subtitle cue-22 updated with causal bridge & names at end, revision bumped
    const updatedCues = tlCall.extensions.subtitleTracks.tracks[0].cues;
    const cue22 = updatedCues.find((c: { id: string }) => c.id === "cue-22");
    expect(cue22.textRevision).toBe(2);
    expect(cue22.text).not.toBe("前辈把勇气和智慧用在了让枪声停下来这件事上。");
    expect(cue22.text).toContain("彭正谟");

    // 3. Story shot dialogue patched so right-side storyboard table shows the new text
    expect(shotPatchMocks.applyStoryShotFieldPatch).toHaveBeenCalledTimes(1);
    expect(shotPatchMocks.applyStoryShotFieldPatch.mock.calls[0][0]).toMatchObject({
      storyId: 1226,
      stableShotId: "publishing-v1-76baa3b4b16b39b1b7ec",
      patch: { dialogue: cue22.text },
    });

    // 4. Narration TTS quoted (FREE), NEVER executed (paid)
    expect(narrationMocks.quoteStoryNarration).toHaveBeenCalledTimes(1);
    expect(narrationMocks.generateStoryNarrationCandidate).not.toHaveBeenCalled();
    expect(result.reply).toContain("89");
    expect(result.reply).toContain("98");
    expect(result.reply).toMatch(/算力|报价/);
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
  });

  it("B1: slows down a video-backed shot (Shot 12) via playbackRate without requiring pre-selected video", async () => {
    const result = await runTimelineEditCommand({
      storyId: 1226,
      userId: 1,
      instruction: "第12镜画面放慢一点，和旁白对齐",
    });

    expect(result.handled).toBe(true);
    if (!result.handled) return;
    expect(result.appliedCount).toBe(1);
    expect(dbMocks.updateStoryTimeline).toHaveBeenCalledTimes(1);
    const tlCall = dbMocks.updateStoryTimeline.mock.calls[0][0];
    const shot12 = tlCall.items.find(
      (i: { stableShotId: string }) =>
        i.stableShotId === "book-shot-21-bc92ec5b-eb17-4099-9ffc-4322bae0a6c1"
    );
    expect(shot12.primaryVideoEdit.effects.playbackRate).toBe(0.75);
    expect(shot12.plannedDurationMs).toBe(13333);
    expect(shot12.durationFrames).toBe(400);
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
  });

  it("B2: slows down Shot 8 (no video take yet) by extending timeline duration + story durationMs cleanly without overlap", async () => {
    const result = await runTimelineEditCommand({
      storyId: 1226,
      userId: 1,
      instruction: "第8镜画面放慢一点，和旁白对齐",
    });

    expect(result.handled).toBe(true);
    if (!result.handled) return;
    expect(result.appliedCount).toBe(1);
    expect(dbMocks.updateStoryTimeline).toHaveBeenCalledTimes(1);
    const tlCall = dbMocks.updateStoryTimeline.mock.calls[0][0];
    const shot8 = tlCall.items.find(
      (i: { stableShotId: string }) =>
        i.stableShotId === "publishing-v1-790fe29a1b6a6286c71f"
    );
    const shot9 = tlCall.items.find(
      (i: { stableShotId: string }) =>
        i.stableShotId === "publishing-v1-da203ee465fc770e93f9"
    );
    expect(shot8.plannedDurationMs).toBe(12000);
    expect(shot8.durationFrames).toBe(360);
    // Shot 9 ripples right to avoid overlapping Shot 8 (1890 + 360 = 2250)
    expect(shot9.timelineStartFrame).toBe(2250);
    expect(shotPatchMocks.applyStoryShotFieldPatch).toHaveBeenCalledWith(
      expect.objectContaining({
        storyId: 1226,
        stableShotId: "publishing-v1-790fe29a1b6a6286c71f",
        metadata: { durationMs: 12000 },
      })
    );
    expect(result.reply).toContain("12");
    expect(agentMocks.runJsonAgent).not.toHaveBeenCalled();
  });
});
