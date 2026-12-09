import { describe, expect, it } from "vitest";
import {
  planFilmUpdate,
  readFilmEdits,
  type FilmEdit,
  type FilmShotDraft,
} from "./storyFilmUpdate";

const shot = (
  shotNo: number,
  extra: Partial<FilmShotDraft> = {}
): FilmShotDraft => ({
  shotId: `stable-${shotNo}`,
  shotNo,
  title: `第${shotNo}镜`,
  scriptText: `第${shotNo}镜的说明`,
  videoPrompt: `第${shotNo}镜运镜`,
  promptDraft: `第${shotNo}镜画面`,
  dialogue: `第${shotNo}镜台词`,
  sound: `第${shotNo}镜音效`,
  startMs: (shotNo - 1) * 3000,
  endMs: shotNo * 3000,
  ...extra,
});

const threeShots = [shot(1), shot(2), shot(3)];

describe("planFilmUpdate", () => {
  it("saves an explanation-only revision without rendering", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [{ shotId: "stable-2", field: "scriptText", value: "改过的说明" }],
    });
    expect(plan.status).toBe("ready");
    expect(plan.renderRequired).toBe(false);
    expect(plan.actions).toEqual([
      { kind: "manuscript", shotIds: ["stable-2"], fields: ["scriptText"] },
    ]);
    expect(plan.changedShotIds).toEqual(["stable-2"]);
    expect(plan.reusedShotIds).toEqual(["stable-1", "stable-3"]);
    expect(plan.generatedMedia).toEqual([]);
    expect(plan.requiresQuote).toBe(false);
  });

  it("rebuilds only the affected subtitle and reuses every take and image", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [{ shotId: "stable-2", field: "subtitle", value: "订正后的字幕" }],
    });
    expect(plan.actions).toEqual([{ kind: "subtitle", shotIds: ["stable-2"] }]);
    expect(plan.renderRequired).toBe(true);
    expect(plan.generatedMedia).toEqual([]);
    expect(plan.requiresQuote).toBe(false);
    expect(plan.reusedShotIds).toEqual(["stable-1", "stable-3"]);
  });

  it("regenerates voice and its subtitles when a line changes", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [{ shotId: "stable-2", field: "dialogue", value: "新的台词" }],
    });
    expect(plan.actions).toEqual([
      { kind: "voice", shotIds: ["stable-2"], includesSubtitle: true },
    ]);
    expect(plan.generatedMedia).toEqual(["voice"]);
    expect(plan.requiresQuote).toBe(true);
  });

  it("asks for media generation only on the target shot when the camera changes", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [
        { shotId: "stable-2", field: "videoPrompt", value: "从窗口缓慢推近" },
      ],
    });
    expect(plan.actions).toEqual([
      {
        kind: "picture",
        shotIds: ["stable-2"],
        fields: ["videoPrompt"],
        media: ["video"],
      },
    ]);
    expect(plan.changedShotIds).toEqual(["stable-2"]);
    expect(plan.reusedShotIds).toEqual(["stable-1", "stable-3"]);
    expect(plan.generatedMedia).toEqual(["video"]);
    expect(plan.requiresQuote).toBe(true);
  });

  it("requests both the start image and the video when the picture description and camera change", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [
        { shotId: "stable-2", field: "promptDraft", value: "新的主图" },
        { shotId: "stable-2", field: "videoPrompt", value: "新的运镜" },
      ],
    });
    expect(plan.actions).toEqual([
      {
        kind: "picture",
        shotIds: ["stable-2"],
        fields: ["videoPrompt", "promptDraft"],
        media: ["image", "video"],
      },
    ]);
    expect(plan.generatedMedia).toEqual(["image", "video"]);
    expect(plan.requiresQuote).toBe(true);
  });

  it("remixes audio without touching the picture", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [{ shotId: "stable-3", field: "sound", value: "雨声渐强" }],
    });
    expect(plan.actions).toEqual([{ kind: "audio", shotIds: ["stable-3"] }]);
    expect(plan.generatedMedia).toEqual([]);
    expect(plan.reusedShotIds).toEqual(["stable-1", "stable-2"]);
  });

  it("recomputes the timeline for order and duration edits", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [
        { shotId: "stable-2", field: "order", value: 1 },
        { shotId: "stable-2", field: "durationMs", value: 4200 },
      ],
    });
    expect(plan.actions).toEqual([
      {
        kind: "timeline",
        shotIds: ["stable-2"],
        fields: ["order", "durationMs"],
      },
    ]);
    expect(plan.renderRequired).toBe(true);
    expect(plan.changes.map(change => change.field)).toEqual([
      "order",
      "durationMs",
    ]);
  });

  it("targets the stable shot id after a reorder instead of the old position", () => {
    const reordered = [
      shot(1, { shotId: "stable-3" }),
      shot(2, { shotId: "stable-1" }),
      shot(3, { shotId: "stable-2" }),
    ];
    const plan = planFilmUpdate({
      shots: reordered,
      edits: [
        { shotId: "stable-2", field: "videoPrompt", value: "只改原来第二镜" },
      ],
    });
    expect(plan.changedShotIds).toEqual(["stable-2"]);
    expect(plan.reusedShotIds).toEqual(["stable-3", "stable-1"]);
  });

  it("merges several shots into one checked plan", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [
        { shotId: "stable-1", field: "subtitle", value: "字幕一" },
        { shotId: "stable-3", field: "videoPrompt", value: "拉远" },
      ],
    });
    expect(plan.actions.map(action => action.kind)).toEqual([
      "subtitle",
      "picture",
    ]);
    expect(plan.changedShotIds).toEqual(["stable-1", "stable-3"]);
    expect(plan.reusedShotIds).toEqual(["stable-2"]);
  });

  it("keeps the 31st shot addressable", () => {
    const longFilm = Array.from({ length: 31 }, (_, index) => shot(index + 1));
    const plan = planFilmUpdate({
      shots: longFilm,
      edits: [
        { shotId: "stable-31", field: "videoPrompt", value: "最后一镜推远" },
      ],
    });
    expect(plan.changedShotIds).toEqual(["stable-31"]);
    expect(plan.reusedShotIds).toHaveLength(30);
    expect(plan.actions[0]).toMatchObject({
      kind: "picture",
      shotIds: ["stable-31"],
    });
  });

  it("treats identical values as no work", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [{ shotId: "stable-2", field: "dialogue", value: "第2镜台词" }],
    });
    expect(plan.status).toBe("empty");
    expect(plan.actions).toEqual([]);
  });

  it("asks for clarification instead of guessing an unknown shot", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [{ shotId: "stable-99", field: "dialogue", value: "改一句话" }],
    });
    expect(plan.status).toBe("clarify");
    expect(plan.clarification).toContain("stable-99");
    expect(plan.actions).toEqual([]);
  });

  it("rejects an invalid duration before anything is written", () => {
    const plan = planFilmUpdate({
      shots: threeShots,
      edits: [{ shotId: "stable-2", field: "durationMs", value: 12 }],
    });
    expect(plan.status).toBe("clarify");
    expect(plan.changes).toEqual([]);
  });
});

describe("readFilmEdits", () => {
  it("accepts the bridge shape and rejects unknown fields or oversized batches", () => {
    const valid: FilmEdit[] = [
      { shotId: "stable-1", field: "dialogue", value: "你好" },
    ];
    expect(readFilmEdits(valid)).toEqual(valid);
    expect(
      readFilmEdits([{ shotId: "stable-1", field: "unknown", value: "x" }])
    ).toBeNull();
    expect(
      readFilmEdits([{ shotId: "bad id", field: "dialogue", value: "x" }])
    ).toBeNull();
    expect(
      readFilmEdits(Array.from({ length: 201 }, () => valid[0]))
    ).toBeNull();
  });
});
