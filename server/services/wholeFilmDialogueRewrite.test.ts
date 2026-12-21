import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invokeLLM: vi.fn(),
  getStoryById: vi.fn(),
  getStoryMaterialState: vi.fn(),
}));

vi.mock("../_core/llm", () => ({
  invokeLLM: mocks.invokeLLM,
}));
vi.mock("../repositories/stories", () => ({
  getStoryById: mocks.getStoryById,
}));
vi.mock("./storyMaterials", () => ({
  getStoryMaterialState: mocks.getStoryMaterialState,
}));

import {
  proposeWholeFilmDialogue,
  resolveDialogueRewriteScope,
  type DialogueRewriteShotSnapshot,
} from "./wholeFilmDialogueRewrite";

function makeSnapshots(): DialogueRewriteShotSnapshot[] {
  return [
    {
      shotNo: 1,
      stableShotId: "sh-1",
      title: "开场城墙",
      durationMs: 6000,
      startSec: 0,
      endSec: 6,
      oldDialogue: "城门紧闭。",
      subtitleText: "城门紧闭。",
      visualNote: "城墙远景",
      beatLabel: "开场",
      emotionLabel: "紧绷",
    },
    {
      shotNo: 2,
      stableShotId: "sh-2",
      title: "夜战",
      durationMs: 8000,
      startSec: 6,
      endSec: 14,
      oldDialogue: "枪声响起。",
      subtitleText: "枪声响起。",
      visualNote: "士兵冲锋",
      beatLabel: "高潮",
      emotionLabel: "焦灼",
    },
    {
      shotNo: 3,
      stableShotId: "sh-3",
      title: "合影",
      durationMs: 8000,
      startSec: 14,
      endSec: 22,
      oldDialogue: "这张合影里，最左是黄甫俊，最右是彭正谟。",
      subtitleText: "这张合影里，最左是黄甫俊，最右是彭正谟。",
      visualNote: "老照片合影",
      beatLabel: "收束",
      emotionLabel: "庄重",
    },
    {
      shotNo: 4,
      stableShotId: "sh-4",
      title: "尾声",
      durationMs: 10000,
      startSec: 22,
      endSec: 32,
      oldDialogue: "我们这一代恰好赶上了安稳。这份安稳不是凭空来的——前辈把勇气和智慧，用在了让枪声停下来这件事上。",
      subtitleText: "这份安稳不是凭空来的",
      visualNote: "安静街道",
      beatLabel: "收束",
      emotionLabel: "释怀",
    },
  ];
}

describe("resolveDialogueRewriteScope", () => {
  it("anchors '这段台词' onto the focused shot and its neighbor for smooth bridging", () => {
    const res = resolveDialogueRewriteScope({
      orderedShots: makeSnapshots(),
      instruction: "我觉得这段台词非常的僵硬",
      focus: { timeSec: 25 },
    });
    expect(res.scope).toBe("segment");
    expect(res.focusShotIds).toEqual(["sh-3", "sh-4"]);
  });

  it("expands neighbors when user specifies explicit shot number plus bridging intent", () => {
    const res = resolveDialogueRewriteScope({
      orderedShots: makeSnapshots(),
      instruction: "第 3 镜过渡有点硬，需要承前启后",
    });
    expect(res.scope).toBe("segment");
    expect(res.focusShotIds).toEqual(["sh-2", "sh-3", "sh-4"]);
  });

  it("switches to whole-film when explicitly requested", () => {
    const res = resolveDialogueRewriteScope({
      orderedShots: makeSnapshots(),
      instruction: "把全片台词重新顺一顺",
      focus: { timeSec: 25 },
    });
    expect(res.scope).toBe("whole-film");
    expect(res.focusShotIds).toEqual(["sh-1", "sh-2", "sh-3", "sh-4"]);
  });

  it("uses semantic-locate mode when user gives feelings without selecting a shot", () => {
    const res = resolveDialogueRewriteScope({
      orderedShots: makeSnapshots(),
      instruction: "我觉得这段台词非常的僵硬，希望承前启后体现和平稀有、前辈守住人性",
    });
    expect(res.scope).toBe("segment");
    expect(res.anchorMode).toBe("semantic-locate");
    expect(res.hardLocked).toBe(false);
    expect(res.focusShotIds).toEqual(["sh-1", "sh-2", "sh-3", "sh-4"]);
  });

  it("matches quoted subtitle text directly", () => {
    const res = resolveDialogueRewriteScope({
      orderedShots: makeSnapshots(),
      instruction: "「这份安稳不是凭空来的」这句太生硬",
    });
    expect(res.scope).toBe("segment");
    expect(res.focusShotIds).toEqual(["sh-3", "sh-4"]);
  });
});

describe("proposeWholeFilmDialogue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getStoryById.mockResolvedValue({
      id: 1226,
      body: {
        shots: [
          { stableShotId: "sh-1", shotNo: 1, dialogue: "城门紧闭。", action: "城墙远景", durationMs: 6000 },
          { stableShotId: "sh-2", shotNo: 2, dialogue: "枪声响起。", action: "士兵冲锋", durationMs: 8000 },
          { stableShotId: "sh-3", shotNo: 3, dialogue: "这张合影里，最左是黄甫俊，最右是彭正谟。", action: "老照片", durationMs: 8000 },
          { stableShotId: "sh-4", shotNo: 4, dialogue: "这份安稳不是凭空来的。", action: "安静街道", durationMs: 10000 },
        ],
      },
    });
    mocks.getStoryMaterialState.mockResolvedValue({
      timeline: {
        items: [
          { stableShotId: "sh-1", position: 0, timelineStartFrame: 0, durationFrames: 180, plannedDurationMs: 6000, included: true },
          { stableShotId: "sh-2", position: 1, timelineStartFrame: 180, durationFrames: 240, plannedDurationMs: 8000, included: true },
          { stableShotId: "sh-3", position: 2, timelineStartFrame: 420, durationFrames: 240, plannedDurationMs: 8000, included: true },
          { stableShotId: "sh-4", position: 3, timelineStartFrame: 660, durationFrames: 300, plannedDurationMs: 10000, included: true },
        ],
        extensions: {
          subtitleTracks: {
            tracks: [
              {
                id: "subtitle-main",
                cues: [
                  {
                    id: "cue-4",
                    startFrame: 690,
                    durationFrames: 150,
                    text: "C1 实际显示的结尾字幕",
                    textRevision: 2,
                    provenance: { kind: "shot-dialogue", stableShotId: "sh-4" },
                  },
                ],
              },
            ],
          },
        },
      },
    });
  });

  it("reads C1 subtitles and arc context, returns diagnosis + 2 options, and preserves non-focus shots", async () => {
    mocks.invokeLLM.mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: "已将结尾收束改成更自然的承前启后过渡",
              diagnosis: "原句直接喊结论略显生硬，少了从旧照片到今天日常的呼吸停顿。",
              options: [
                {
                  id: "opt-1",
                  label: "克制纪实",
                  rationale: "收着说，让安静本身更有分量",
                  shots: [
                    // Intentionally try modifying non-focus shot sh-1 to verify server guard
                    { stableShotId: "sh-1", newDialogue: "不该改的开头" },
                    { stableShotId: "sh-4", newDialogue: "翻过那些年的长夜，我们今天习以为常的安稳，其实从来都不多见。" },
                  ],
                },
                {
                  id: "opt-2",
                  label: "温情口语",
                  rationale: "像老友轻轻讲起这段往事",
                  shots: [
                    { stableShotId: "sh-4", newDialogue: "在那样冷硬的日子里，他们还是没丢掉人心里那点温热，才有了今天能安心睡去的夜晚。" },
                  ],
                },
              ],
            }),
          },
        },
      ],
    });

    const result = await proposeWholeFilmDialogue({
      storyId: 1226,
      userId: 1,
      instruction: "这段台词太僵硬，希望承前启后",
      focus: { timeSec: 25 },
      conversationContext: [{ role: "user", content: "我想让结尾更有余韵" }],
    });

    expect(result.scope).toBe("segment");
    expect(result.focusShotIds).toEqual(["sh-3", "sh-4"]);
    expect(result.diagnosis).toContain("呼吸停顿");
    expect(result.options).toHaveLength(2);
    expect(result.options[0].label).toBe("克制纪实");
    expect(result.options[1].label).toBe("温情口语");
    // Non-focus shot sh-1 must stay untouched even if LLM proposed editing it
    expect(result.proposals.find(p => p.stableShotId === "sh-1")?.newDialogue).toBe("城门紧闭。");
    expect(result.proposals.find(p => p.stableShotId === "sh-1")?.changed).toBe(false);
    expect(result.proposals.find(p => p.stableShotId === "sh-4")?.changed).toBe(true);

    // Ensure LLM prompt included actual C1 subtitle & conversation history
    const callArg = mocks.invokeLLM.mock.calls[0][0];
    const userMsg = String(callArg.messages[1].content);
    expect(userMsg).toContain("C1 实际显示的结尾字幕");
    expect(userMsg).toContain("我想让结尾更有余韵");
    expect(userMsg).toContain("[★焦点]");
  });

  it("semantically locates target shots when no focus is provided and preserves non-target shots", async () => {
    mocks.invokeLLM.mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: "已定位至第 3–4 镜并给出两套自然收尾方案",
              targetShotIds: ["sh-3", "sh-4"],
              locationReason: "已定位至第 03–04 镜：合影介绍后直接切入“安稳/前辈”结论，最贴合僵硬感与承前启后诉求。",
              diagnosis: "原句像提纲总结，缺少从往事到今天的停顿与情感落点。",
              options: [
                {
                  id: "opt-1",
                  label: "克制纪实",
                  rationale: "收着说，更有余韵",
                  shots: [
                    { stableShotId: "sh-1", newDialogue: "误改的开头" },
                    { stableShotId: "sh-4", newDialogue: "漫长的和平从来难得，他们守住的那点人心，才换来今天的安静。" },
                  ],
                },
                {
                  id: "opt-2",
                  label: "温情口语",
                  rationale: "娓娓道来",
                  shots: [
                    { stableShotId: "sh-4", newDialogue: "在最冷的年代里，他们依然没有丢掉善意，我们才能在安稳里长大。" },
                  ],
                },
              ],
            }),
          },
        },
      ],
    });
    const result = await proposeWholeFilmDialogue({
      storyId: 1226,
      userId: 1,
      instruction: "我觉得这段台词非常的僵硬",
    });
    expect(result.anchorMode).toBe("semantic-locate");
    expect(result.focusShotIds).toEqual(["sh-3", "sh-4"]);
    expect(result.locationReason).toContain("第 03–04 镜");
    expect(result.proposals.find(p => p.stableShotId === "sh-1")?.newDialogue).toBe("城门紧闭。");
    expect(result.proposals.find(p => p.stableShotId === "sh-4")?.changed).toBe(true);
    const userMsg = String(mocks.invokeLLM.mock.calls[0][0].messages[1].content);
    expect(userMsg).toContain("请先语义定位最匹配的目标镜头");
  });

  it("wraps legacy single-shot array responses cleanly", async () => {
    mocks.invokeLLM.mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: "已润色全片",
              shots: [{ stableShotId: "sh-4", newDialogue: "安静下来之后，日子才慢慢长出了温度。" }],
            }),
          },
        },
      ],
    });
    const result = await proposeWholeFilmDialogue({
      storyId: 1226,
      userId: 1,
      instruction: "把全片台词润色一下",
    });
    expect(result.scope).toBe("whole-film");
    expect(result.options).toHaveLength(1);
    expect(result.proposals.find(p => p.stableShotId === "sh-4")?.newDialogue).toBe(
      "安静下来之后，日子才慢慢长出了温度。"
    );
  });

  it("uses actual C1 subtitle span when it exceeds the visual clip duration (e.g. ending tail hold)", async () => {
    mocks.getStoryMaterialState.mockResolvedValue({
      timeline: {
        items: [
          { stableShotId: "sh-4", position: 0, timelineStartFrame: 0, durationFrames: 161, plannedDurationMs: 5367, included: true },
        ],
        extensions: {
          subtitleTracks: {
            tracks: [
              {
                id: "subtitle-main",
                cues: [
                  {
                    id: "cue-4a",
                    startFrame: 0,
                    durationFrames: 180,
                    text: "第一句字幕",
                    textRevision: 1,
                    provenance: { kind: "shot-dialogue", stableShotId: "sh-4" },
                  },
                  {
                    id: "cue-4b",
                    startFrame: 180,
                    durationFrames: 240,
                    text: "第二句延续到片尾留白",
                    textRevision: 1,
                    provenance: { kind: "shot-dialogue", stableShotId: "sh-4" },
                  },
                ],
              },
            ],
          },
        },
      },
    });
    mocks.invokeLLM.mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ summary: "ok", shots: [] }) } }],
    });
    const result = await proposeWholeFilmDialogue({
      storyId: 1226,
      userId: 1,
      instruction: "我觉得这段台词太僵硬",
    });
    const userMsg = String(mocks.invokeLLM.mock.calls[0][0].messages[1].content);
    expect(userMsg).toContain("画面 5秒 / 字幕可说区间 14秒");
    expect(result.proposals.find(p => p.stableShotId === "sh-4")?.durationMs).toBe(14000);
  });
});
