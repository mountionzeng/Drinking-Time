import { expect, it } from "vitest";
import { defaultManuscriptChapter, storyboardChapterChoices } from "./workingManuscripts";
import { translateUi } from "../uiLanguage/UiLanguage";
import { bookProductionChapters } from "@shared/bookShotFormat";

it("gives a standalone one-shot chapter its own choice even without a trial marker", () => {
  const chapter = (id: number, count: number, title: string, trial = false, standalone = false) => ({
    id, title, blocks: {
      body: title, standaloneStoryboard: standalone, shotTextOrigin: trial ? { shotNo: 1 } : undefined,
      writingStyle: Array.from({ length: count }, () => ({ format: "shot" })),
    },
  });
  const chapters = [chapter(7, 1, "第一镜试稿", true), chapter(8, 6, "上篇"), chapter(9, 1, "第三镜试样", false, true), chapter(10, 4, "下篇")];
  expect(defaultManuscriptChapter(chapters)?.id).toBe(8);
  const choices = storyboardChapterChoices(chapters, (text, values) => translateUi("zh", text, values));
  expect(choices.map(c => c.id)).toEqual([8, 7, 9, 10]);
  expect(choices[0].label).toContain("全片工作稿 · 10 镜");
  expect(choices[2].label).toContain("第三镜试样 · 1 镜");
  expect(new Set(choices.map(c => c.value)).size).toBe(4);
  expect(bookProductionChapters(chapters, 8).map(c => c.id)).toEqual([8, 10]);
  expect(bookProductionChapters(chapters, 9).map(c => c.id)).toEqual([9]);
  expect(defaultManuscriptChapter(chapters.slice(0, 1))?.id).toBe(7);
  expect(storyboardChapterChoices([], text => text)).toEqual([]);
});
