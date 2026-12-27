import { expect, it } from "vitest";
import {
  createDialogueHookPipeline,
  distributeDialogueAcrossCues,
  editProposalText,
  evaluateTimelineAlignment,
  extractBookShotTarget,
  isContextualSubtitleOrDialogueWriteRequest,
  isDialogueHookFollowUp,
  isWholeFilmDialogueRewriteRequest,
  resolveNarrationGenerateResult,
  selectProposalOption,
  withDraftProposals,
} from "./dialogueHookPipeline";

it("detects subjective feeling, bridging, and whole-film dialogue requests without hijacking literal edits", () => {
  expect(
    isWholeFilmDialogueRewriteRequest(
      "本的台词不流畅，两位主角的名字只需要出现一次就好了"
    )
  ).toBe(true);
  expect(isWholeFilmDialogueRewriteRequest("帮我把全片台词重新改顺一点")).toBe(true);
  expect(isWholeFilmDialogueRewriteRequest("我觉得这段台词非常的僵硬")).toBe(true);
  expect(
    isWholeFilmDialogueRewriteRequest(
      "我觉得这段台词非常的僵硬，希望承前启后体现和平稀有、前辈守住人性"
    )
  ).toBe(true);
  expect(
    isWholeFilmDialogueRewriteRequest(
      "我希望这个承前启后的关系是“在人类历史中长期的和平是非常稀有的”“我们的前辈在那个残酷的世界里守住了人性”但是该怎么组织文字应该是咱们系统的能力。"
    )
  ).toBe(true);
  expect(isWholeFilmDialogueRewriteRequest("第 10 镜台词太生硬了")).toBe(true);
  expect(isWholeFilmDialogueRewriteRequest("这几句话缺过渡，接不上")).toBe(true);
  expect(isWholeFilmDialogueRewriteRequest("第 3 镜的台词改成明天见")).toBe(false);
  expect(isWholeFilmDialogueRewriteRequest("把第 2 镜放大一点")).toBe(false);
});

it("recognizes follow-up guidance while excluding explicit visual/audio/speed/placement commands", () => {
  expect(isDialogueHookFollowUp("我希望这个承前启后的关系是和平很稀有")).toBe(true);
  expect(isDialogueHookFollowUp("再克制一点，不要太像口号")).toBe(true);
  expect(isDialogueHookFollowUp("帮我重新画这一帧")).toBe(false);
  expect(isDialogueHookFollowUp("把第 3 镜放慢一点")).toBe(false);
  expect(isDialogueHookFollowUp("换一段背景音乐")).toBe(false);
  expect(isDialogueHookFollowUp("[[ref:image%3A2712]] 这张图放在02和03之间")).toBe(false);
  expect(isDialogueHookFollowUp("这张图放在02和03之间")).toBe(false);
  expect(isDialogueHookFollowUp("把这张图作为单独镜头")).toBe(false);
  expect(isDialogueHookFollowUp("我希望就这个角度开始制作后面的镜头")).toBe(false);
  expect(isDialogueHookFollowUp("在08和09之间再加一个镜头")).toBe(false);
});

it("detects subtitle-selected and standalone dialogue writing requests", () => {
  expect(isContextualSubtitleOrDialogueWriteRequest("太书面了，改得口语自然一点", true)).toBe(true);
  expect(isContextualSubtitleOrDialogueWriteRequest("精简一点", true)).toBe(true);
  expect(isContextualSubtitleOrDialogueWriteRequest("语气再沉稳些", true)).toBe(true);
  expect(isContextualSubtitleOrDialogueWriteRequest("精简一点", false)).toBe(false);
  expect(isContextualSubtitleOrDialogueWriteRequest("给第8镜后面写一句台词", false)).toBe(true);
  expect(isContextualSubtitleOrDialogueWriteRequest("帮我写一段旁白词", false)).toBe(true);
  expect(isContextualSubtitleOrDialogueWriteRequest("把这里的字幕润色一下", false)).toBe(true);
  expect(isContextualSubtitleOrDialogueWriteRequest("第 3 镜的台词改成明天见", false)).toBe(false);
  expect(isContextualSubtitleOrDialogueWriteRequest("[[ref:image%3A2712]] 改图", true)).toBe(false);
});

it("distributes rewritten dialogue evenly across existing C1 cues and clears short leftovers", () => {
  expect(distributeDialogueAcrossCues("只有一句。", 1)).toEqual(["只有一句。"]);
  expect(
    distributeDialogueAcrossCues("枪声终于停了下来，漫长的和平其实罕见，前辈在黑夜里守住了人性。", 3)
  ).toEqual(["枪声终于停了下来，", "漫长的和平其实罕见，", "前辈在黑夜里守住了人性。"]);
  expect(
    distributeDialogueAcrossCues("枪声停下来了，世界慢慢安静，但这份安稳从来不是理所当然，而是前辈守住了人性。", 2)
  ).toEqual(["枪声停下来了，世界慢慢安静，", "但这份安稳从来不是理所当然，而是前辈守住了人性。"]);
  // Long unpunctuated sentence splits across slots instead of dumping everything into cue 0
  const unpunctuated = distributeDialogueAcrossCues("我们这一代人习惯了安静生活却很少想起这份安稳来之不易", 2);
  expect(unpunctuated).toHaveLength(2);
  expect(unpunctuated[0].length).toBeGreaterThan(0);
  expect(unpunctuated[1].length).toBeGreaterThan(0);
  expect(unpunctuated.join("")).toBe("我们这一代人习惯了安静生活却很少想起这份安稳来之不易");
  // Very short replacement returns empty trailing slot so caller can delete stale cue
  expect(distributeDialogueAcrossCues("安稳。", 3)).toEqual(["安稳。", "", ""]);
});

it("tracks Todo step transitions, option switching, and inline proposal edits cleanly", () => {
  const initial = createDialogueHookPipeline("台词不流畅", "hook-1");
  expect(initial.steps.map(s => s.status)).toEqual([
    "in_progress",
    "pending",
    "pending",
    "pending",
    "pending",
  ]);
  const opt1Proposals = [
    {
      shotNo: 1,
      stableShotId: "book-shot-21-abc",
      title: "马停了",
      durationMs: 10000,
      oldDialogue: "旧台词",
      newDialogue: "克制版新台词",
      changed: true,
    },
  ];
  const opt2Proposals = [
    {
      shotNo: 1,
      stableShotId: "book-shot-21-abc",
      title: "马停了",
      durationMs: 10000,
      oldDialogue: "旧台词",
      newDialogue: "温情版新台词",
      changed: true,
    },
  ];
  const drafted = withDraftProposals(initial, "已整理两套方案", opt1Proposals, {
    diagnosis: "原台词像口号，缺少情绪铺垫。",
    scope: "segment",
    focusShotIds: ["book-shot-21-abc"],
    options: [
      { id: "opt-1", label: "克制纪实", rationale: "收着说更耐听", proposals: opt1Proposals },
      { id: "opt-2", label: "温情口语", rationale: "拉近与观众距离", proposals: opt2Proposals },
    ],
  });
  expect(drafted.steps[0].status).toBe("awaiting_confirm");
  expect(drafted.diagnosis).toBe("原台词像口号，缺少情绪铺垫。");
  expect(drafted.activeOptionId).toBe("opt-1");
  expect(drafted.proposals[0].newDialogue).toBe("克制版新台词");

  const switched = selectProposalOption(drafted, "opt-2");
  expect(switched.activeOptionId).toBe("opt-2");
  expect(switched.proposals[0].newDialogue).toBe("温情版新台词");

  const edited = editProposalText(switched, "book-shot-21-abc", "手动微调台词");
  expect(edited.proposals[0].newDialogue).toBe("手动微调台词");
  expect(edited.options?.find(o => o.id === "opt-2")?.proposals[0].newDialogue).toBe("手动微调台词");
  expect(edited.options?.find(o => o.id === "opt-1")?.proposals[0].newDialogue).toBe("克制版新台词");
  expect(extractBookShotTarget("book-shot-21-abc")).toEqual({
    chapterId: 21,
    moduleId: "abc",
  });
});

it("detects blank visual slots, speech-subtitle misalignment, and long mechanical speech gaps while allowing cross-cut narration", () => {
  const rows = evaluateTimelineAlignment({
    items: [
      { stableShotId: "s1", timelineStartFrame: 0, plannedDurationMs: 5000 },
      { stableShotId: "s2", timelineStartFrame: 240, plannedDurationMs: 5000 },
      { stableShotId: "s3", timelineStartFrame: 390, plannedDurationMs: 5000 },
    ],
    shotVisualIds: new Set(["s1", "s3"]),
    subtitleCues: [
      // Aligned with s1 narration even though narration runs past the s1 video cut (L-cut)
      { startFrame: 30, durationFrames: 180, provenance: { kind: "shot-dialogue", stableShotId: "s1" } },
      // Missing subtitle matching s3 narration at [420, 510)
    ],
    narrationClips: [
      { timelineStartFrame: 30, durationFrames: 180 },
      { timelineStartFrame: 420, durationFrames: 90 },
    ],
    musicClips: [
      { timelineStartFrame: 0, durationFrames: 150 },
      { timelineStartFrame: 240, durationFrames: 150 },
      { timelineStartFrame: 390, durationFrames: 150 },
    ],
    titleById: new Map([
      ["s1", "马停了"],
      ["s2", "空画面镜"],
      ["s3", "错位镜"],
    ]),
  });

  expect(rows.map(r => r.visualStatus)).toEqual([
    "matched",
    "blank",
    "blank",
    "misaligned",
  ]);
  expect(rows[0].status).toBe("ok");
  expect(rows[0].note).toContain("跨镜连贯");
  expect(rows[1].note).toContain("空白");
  expect(rows[2].note).toContain("空白");
  expect(rows[3].note).toContain("未对齐");
});

it("resolves narration generation results cleanly across ready, error, unknown, pending, and malformed payloads", () => {
  expect(
    resolveNarrationGenerateResult(
      { status: "candidate-ready", candidate: { assetId: 88 } },
      11
    )
  ).toEqual({ ok: true, assetId: 88 });

  expect(
    resolveNarrationGenerateResult(
      { status: "error", message: "302 语音生成失败（HTTP 400）" },
      11
    )
  ).toEqual({
    ok: false,
    submissionUnknown: false,
    message: "第 11 镜：302 语音生成失败（HTTP 400）",
  });

  expect(
    resolveNarrationGenerateResult({ status: "error" }, 11)
  ).toEqual({
    ok: false,
    submissionUnknown: false,
    message: "第 11 镜：旁白生成失败",
  });

  expect(
    resolveNarrationGenerateResult(
      { status: "submission-unknown", message: "请求超时，结果未确认" },
      11
    )
  ).toEqual({
    ok: false,
    submissionUnknown: true,
    message: "第 11 镜：请求超时，结果未确认",
  });

  expect(
    resolveNarrationGenerateResult(
      { status: "pending", message: "仍在后台生成" },
      11
    )
  ).toEqual({
    ok: false,
    submissionUnknown: true,
    message: "第 11 镜：仍在后台生成",
  });

  expect(
    resolveNarrationGenerateResult(
      { status: "candidate-ready", candidate: {} },
      11
    )
  ).toEqual({
    ok: false,
    submissionUnknown: false,
    message: "第 11 镜未返回音频素材编号",
  });

  expect(resolveNarrationGenerateResult(null, 11)).toEqual({
    ok: false,
    submissionUnknown: false,
    message: "第 11 镜未返回音频素材编号",
  });
});
