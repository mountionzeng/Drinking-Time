import { expect, it } from "vitest";
import {
  createDialogueHookPipeline,
  editProposalText,
  evaluateTimelineAlignment,
  extractBookShotTarget,
  isWholeFilmDialogueRewriteRequest,
  withDraftProposals,
} from "./dialogueHookPipeline";

it("detects whole-film dialogue rewrite requests without hijacking single-shot edits", () => {
  expect(
    isWholeFilmDialogueRewriteRequest(
      "本的台词不流畅，两位主角的名字只需要出现一次就好了"
    )
  ).toBe(true);
  expect(isWholeFilmDialogueRewriteRequest("帮我把全片台词重新改顺一点")).toBe(true);
  expect(isWholeFilmDialogueRewriteRequest("第 3 镜的台词改成明天见")).toBe(false);
  expect(isWholeFilmDialogueRewriteRequest("把第 2 镜放大一点")).toBe(false);
});

it("tracks Todo step transitions and inline proposal edits cleanly", () => {
  const initial = createDialogueHookPipeline("台词不流畅", "hook-1");
  expect(initial.steps.map(s => s.status)).toEqual([
    "in_progress",
    "pending",
    "pending",
    "pending",
    "pending",
  ]);
  const drafted = withDraftProposals(initial, "已去重人名", [
    {
      shotNo: 1,
      stableShotId: "book-shot-21-abc",
      title: "马停了",
      durationMs: 10000,
      oldDialogue: "旧台词",
      newDialogue: "新台词",
      changed: true,
    },
  ]);
  expect(drafted.steps[0].status).toBe("awaiting_confirm");
  const edited = editProposalText(drafted, "book-shot-21-abc", "手动微调台词");
  expect(edited.proposals[0].newDialogue).toBe("手动微调台词");
  expect(extractBookShotTarget("book-shot-21-abc")).toEqual({
    chapterId: 21,
    moduleId: "abc",
  });
});

it("detects blank visual slots, blank gaps, and V1-vs-subtitle misalignment by real timelineStartFrame", () => {
  const rows = evaluateTimelineAlignment({
    items: [
      { stableShotId: "s1", timelineStartFrame: 0, plannedDurationMs: 5000 },
      // 3-second blank gap between 150 and 240, and s2 has no visual asset
      { stableShotId: "s2", timelineStartFrame: 240, plannedDurationMs: 5000 },
      // s3 has visual, but subtitle at 390 belongs to s4 (misaligned!)
      { stableShotId: "s3", timelineStartFrame: 390, plannedDurationMs: 5000 },
    ],
    shotVisualIds: new Set(["s1", "s3"]),
    subtitleCues: [
      { startFrame: 30, provenance: { kind: "shot-dialogue", stableShotId: "s1" } },
      { startFrame: 420, provenance: { kind: "shot-dialogue", stableShotId: "s4" } },
    ],
    narrationClips: [{ timelineStartFrame: 30, durationFrames: 90 }],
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
    "blank", // gap 5.0s-8.0s
    "blank", // s2 without visual
    "misaligned", // s3 cue mismatch
  ]);
  expect(rows[0].status).toBe("ok");
  expect(rows[1].note).toContain("空白");
  expect(rows[2].note).toContain("空白");
  expect(rows[3].note).toContain("错位");
});
