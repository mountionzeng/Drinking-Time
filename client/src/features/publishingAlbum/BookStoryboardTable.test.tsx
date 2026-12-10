import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { BookStoryboardTable, storyboardTableBlocks } from "./BookStoryboardTable";
import { bookSourceCell, resolveBookSourceFocus } from "../bookVideo/bookSourceField";
import type { BookWritingStyle } from "@shared/bookWritingStyle";

beforeAll(() => {
  vi.stubGlobal("React", React);
});

describe("shared manuscript storyboard", () => {
  const format = (
    id: string,
    kind: BookWritingStyle[number]["format"],
    parentId: string | null,
    more: Partial<BookWritingStyle[number]> = {}
  ) => ({ id, format: kind, parentId, collapsed: false, ...more });
  const style = [
    format("intro", "text", null),
    format("shot-a", "shot", null),
    format("head", "text", "shot-a"),
    format("line1", "text", "shot-a", { videoRole: "dialogue", lineCount: 2 }),
    format("line2", "text", "shot-a", { videoRole: "dialogue" }),
    format("shot-b", "shot", null),
    format("note", "text", "shot-b"),
  ];
  const blocks = storyboardTableBlocks(
    "页前说明\n站台\n台词：第 2 秒开口\n第一句\n换行\n第二句\n雨停\n保留自由注释",
    style
  );

  it("retains identifiers and complete editable text for every source module", () => {
    const html = renderToStaticMarkup(
      <BookStoryboardTable preceding={3} blocks={blocks} onChange={() => {}} />
    );
    expect(blocks.map(b => b.id)).toEqual(style.map(b => b.id));
    for (const b of blocks) expect(html).toContain('data-storyboard-field="' + b.id + '"');
    expect(html).toContain("第一句\n换行");
    expect(html).toContain("第 04 镜");
    expect(html).toContain("第 05 镜");
    expect(html).toContain("页前说明");
    expect(html).toContain("保留自由注释");
  });

  it("renders an archived edition and unmapped legacy lines without editable fields", () => {
    const html = renderToStaticMarkup(<BookStoryboardTable blocks={blocks} />);
    expect(html).not.toContain("textarea");
    expect(html).toContain("台词：第 2 秒开口");
    expect(storyboardTableBlocks("一行\n\n一行").map(b => b.text)).toEqual(["一行", "", "一行"]);
  });

  it("opens only explicitly linked shot fields regardless of display numbering", () => {
    const link = { draftShotId: "book-shot-14-shot-a", sourceModuleIds: ["14:shot-a", "14:line1"] };
    expect(bookSourceCell(link, "dialogue")).toEqual({
      chapterId: 14,
      shotId: "shot-a",
      field: "voice",
    });
    expect(bookSourceCell(link, "transitionOut")).toBeUndefined();
    expect(bookSourceCell({ ...link, sourceModuleIds: ["23:shot-a"] }, "dialogue")).toBeUndefined();
  });

  it("follows the displayed picture within the linked chapter and shot, with a shot-level fallback for ambiguity", () => {
    const chapter = { id: 2, blocks: { writingStyle: [format("shot", "shot", null),
      format("roll", "text", "shot"), format("cup", "text", "shot")], body: "展柜\n画面｜第1张：画轴\n画面｜第2张：茶杯" } };
    const cell = { chapterId: 2, shotId: "shot", field: "picture" as const, picture: { text: "茶杯", sourceModuleIds: ["2:roll", "2:cup"] } };
    expect(resolveBookSourceFocus(chapter, cell)?.moduleId).toBe("cup");
    expect(resolveBookSourceFocus({ ...chapter, id: 3 }, cell)).toBeUndefined();
    expect(resolveBookSourceFocus(chapter, { ...cell, picture: { ...cell.picture, text: "画轴与茶杯" } })?.moduleId).toBe("shot");
    expect(resolveBookSourceFocus(chapter, { ...cell, picture: { ...cell.picture, sourceModuleIds: ["2:roll"] } })?.moduleId).toBe("shot");
    const removed = { ...chapter, blocks: { writingStyle: chapter.blocks.writingStyle.slice(0, 2), body: "展柜\n画面：画轴" } };
    expect(resolveBookSourceFocus(removed, cell)?.moduleId).toBe("shot");
    expect(resolveBookSourceFocus(removed, { ...cell, picture: { ...cell.picture, text: "画轴" } })?.moduleId).toBe("roll");
    chapter.blocks.body = chapter.blocks.body.replace("画轴", "茶杯");
    expect(resolveBookSourceFocus(chapter, cell)?.moduleId).toBe("shot");
  });
});
