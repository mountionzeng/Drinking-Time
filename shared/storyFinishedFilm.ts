export type FinishedFilmShot = {
  shotNo: number;
  startMs: number;
  endMs: number;
  description?: string;
  /**
   * Stable story shot identity frozen with this export. Old exports carry only
   * `shotNo`, which is a display position and cannot safely target an update;
   * those films stay read-only until the author re-exports or binds them.
   */
  shotId?: string;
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

export type FilmStoryboardPage = {
  id: string;
  shotId: string;
  title: string;
  text: string;
};

/**
 * What the current viewer may do with the selected film. Capabilities are
 * computed on the server from the verified story relationship, never inferred
 * from fields the client happens to receive.
 */
export type FilmCapabilities = {
  canPlay: boolean;
  canEdit: boolean;
  canGenerate: boolean;
  canShare: boolean;
};

export const READ_ONLY_FILM_CAPABILITIES: FilmCapabilities = Object.freeze({
  canPlay: true,
  canEdit: false,
  canGenerate: false,
  canShare: false,
});

export function filmCapabilities(
  overrides: Partial<FilmCapabilities> = {}
): FilmCapabilities {
  return { ...READ_ONLY_FILM_CAPABILITIES, ...overrides };
}

export function readFilmCapabilities(
  value: unknown
): FilmCapabilities | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const raw = value as Record<string, unknown>;
  if (typeof raw.canPlay !== "boolean") return;
  return filmCapabilities({
    canPlay: raw.canPlay,
    canEdit: raw.canEdit === true,
    canGenerate: raw.canGenerate === true,
    canShare: raw.canShare === true,
  });
}

const shotIdPattern = /^[A-Za-z0-9:_-]{1,96}$/;

/** Stable IDs are opaque strings; only reject values that could not round-trip. */
export function readFinishedFilmShotId(value: unknown): string | undefined {
  return typeof value === "string" && shotIdPattern.test(value)
    ? value
    : undefined;
}

export function readFilmStoryboard(
  value: unknown
): FilmStoryboardPage[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > 2000) return;
  const pages: FilmStoryboardPage[] = [];
  for (const page of value) {
    if (
      !page ||
      !/^[a-f0-9]{64}$/.test(page.id) ||
      typeof page.shotId !== "string" ||
      !page.shotId ||
      typeof page.title !== "string" ||
      typeof page.text !== "string" ||
      !page.text.trim()
    )
      return;
    pages.push({
      id: page.id,
      shotId: page.shotId,
      title: page.title,
      text: page.text,
    });
  }
  return pages;
}

export function readFinishedFilmShotRanges(
  value: unknown,
  durationSec: number
) {
  if (!Array.isArray(value) || value.length > 2000) return;
  const ranges: FinishedFilmShot[] = [];
  let previousEnd = 0;
  for (const range of value) {
    if (
      !range ||
      !Number.isSafeInteger(range.shotNo) ||
      range.shotNo < 1 ||
      !Number.isFinite(range.startMs) ||
      !Number.isFinite(range.endMs) ||
      range.startMs < previousEnd ||
      range.endMs <= range.startMs ||
      range.endMs > durationSec * 1000 + 1
    )
      return;
    const description =
      typeof range.description === "string"
        ? range.description.trim().slice(0, 180)
        : "";
    const shotId = readFinishedFilmShotId(range.shotId);
    ranges.push({
      shotNo: range.shotNo,
      startMs: range.startMs,
      endMs: range.endMs,
      ...(description ? { description } : {}),
      ...(shotId ? { shotId } : {}),
    });
    previousEnd = range.endMs;
  }
  return ranges;
}
