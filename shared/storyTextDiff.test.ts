import { describe, expect, it } from "vitest";
import {
  compareStoryText,
  inlineChangeRange,
  splitHighlight,
  splitStorySentences,
  storyTextChanged,
} from "./storyTextDiff";

describe("storyTextDiff", () => {
  it("splits Chinese sentences and keeps the punctuation", () => {
    expect(splitStorySentences("飞机穿过窗边。天亮了！走吗？")).toEqual([
      "飞机穿过窗边。",
      "天亮了！",
      "走吗？",
    ]);
    expect(splitStorySentences("第一行\n第二行")).toEqual(["第一行", "第二行"]);
    expect(splitStorySentences("   ")).toEqual([]);
  });

  it("marks the changed characters inside one sentence", () => {
    const range = inlineChangeRange("飞机穿过窗边。", "飞机掠过窗边。");
    expect(range).toEqual({ beforeChanged: [2, 3], afterChanged: [2, 3] });
    expect(splitHighlight("飞机穿过窗边。", range.beforeChanged)).toEqual([
      "飞机",
      "穿",
      "过窗边。",
    ]);
  });

  it("pairs a rewritten sentence side by side", () => {
    const rows = compareStoryText("飞机穿过窗边。天亮了。", "飞机掠过窗边。天亮了。");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ kind: "changed", before: "飞机穿过窗边。", after: "飞机掠过窗边。" });
    expect(rows[1]).toMatchObject({ kind: "same", before: "天亮了。" });
  });

  it("keeps unchanged sentences as one merged row between changes", () => {
    const rows = compareStoryText("开场。中间。结尾。", "开场。中间。新的结尾。");
    expect(rows.map(row => row.kind)).toEqual(["same", "changed"]);
    expect(rows[0].before).toBe("开场。中间。");
    expect(rows[1]).toMatchObject({ before: "结尾。", after: "新的结尾。" });
  });

  it("shows pure additions and removals on one side", () => {
    const added = compareStoryText("开场。", "开场。多出来的一句。");
    expect(added.at(-1)).toMatchObject({ kind: "changed", before: "", after: "多出来的一句。" });
    const removed = compareStoryText("开场。删掉的一句。", "开场。");
    expect(removed.at(-1)).toMatchObject({ kind: "changed", before: "删掉的一句。", after: "" });
  });

  it("returns a single unchanged row for equal text", () => {
    expect(compareStoryText("一样。", "一样。")).toEqual([
      { kind: "same", before: "一样。", after: "一样。" },
    ]);
  });

  it("ignores whitespace-only differences in storyTextChanged", () => {
    expect(storyTextChanged("开场。", "开场。 ")).toBe(false);
    expect(storyTextChanged("开场。", "开场！")).toBe(true);
  });
});
