export type FinishedFilmShot = {
  shotNo: number;
  startMs: number;
  endMs: number;
  description?: string;
};

export type StoryFinishedFilm = {
  videoUrl: string;
  durationSec: number;
  createdAt: number;
  /** Absent on exports made before scene timing was recorded. */
  shotRanges?: FinishedFilmShot[];
  /** Book text frozen with the rendered frames. Never expose it through an older video-only grant. */
  storyboard?: FilmStoryboardPage[];
};

export type FilmStoryboardPage = { id: string; shotId: string; title: string; text: string };

export function readFilmStoryboard(value: unknown): FilmStoryboardPage[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > 2000) return;
  const pages: FilmStoryboardPage[] = [];
  for (const page of value) {
    if (!page || !/^[a-f0-9]{64}$/.test(page.id) || typeof page.shotId !== "string" || !page.shotId ||
        typeof page.title !== "string" || typeof page.text !== "string" || !page.text.trim()) return;
    pages.push({ id: page.id, shotId: page.shotId, title: page.title, text: page.text });
  }
  return pages;
}

export function readFinishedFilmShotRanges(value: unknown, durationSec: number) {
  if (!Array.isArray(value) || value.length > 2000) return;
  const ranges: FinishedFilmShot[] = [];
  let previousEnd = 0;
  for (const range of value) {
    if (!range || !Number.isSafeInteger(range.shotNo) || range.shotNo < 1 ||
        !Number.isFinite(range.startMs) || !Number.isFinite(range.endMs) ||
        range.startMs < previousEnd || range.endMs <= range.startMs ||
        range.endMs > durationSec * 1000 + 1) return;
    const description = typeof range.description === "string" ? range.description.trim().slice(0, 180) : "";
    ranges.push({ shotNo: range.shotNo, startMs: range.startMs, endMs: range.endMs, ...(description ? { description } : {}) });
    previousEnd = range.endMs;
  }
  return ranges;
}
