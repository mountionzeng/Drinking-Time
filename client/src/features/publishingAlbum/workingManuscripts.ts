import type { useUiText } from "../uiLanguage/UiLanguage";
import { isSeparateStoryboard } from "@shared/bookShotFormat";

export function defaultManuscriptChapter<T extends { blocks: { shotTextOrigin?: unknown; standaloneStoryboard?: boolean } }>(chapters: readonly T[]) {
  return chapters.find(chapter => !isSeparateStoryboard(chapter.blocks)) ?? chapters[0];
}

type WorkingChapter = {
  id: number;
  title: string;
  blocks: { shotTextOrigin?: unknown; standaloneStoryboard?: boolean; writingStyle?: readonly { format: string }[] };
};

export function storyboardChapterChoices(chapters: readonly WorkingChapter[], ui: ReturnType<typeof useUiText>) {
  const main = defaultManuscriptChapter(chapters);
  if (!main) return [];
  const shotCount = (chapter: WorkingChapter) => chapter.blocks.writingStyle?.filter(row => row.format === "shot").length ?? 0;
  const filmShots = chapters.filter(chapter => !isSeparateStoryboard(chapter.blocks)).reduce((sum, chapter) => sum + shotCount(chapter), 0);
  return [main, ...chapters.filter(chapter => chapter.id !== main.id)].map(chapter => {
    const fullFilm = chapter === main && !isSeparateStoryboard(chapter.blocks);
    const name = fullFilm ? ui("全片工作稿") : chapter.title;
    const count = fullFilm ? filmShots : shotCount(chapter);
    return { id: chapter.id, value: "chapter/" + chapter.id, label: ui("分镜版 · {0} · {1} 镜", [name, count]) };
  });
}
