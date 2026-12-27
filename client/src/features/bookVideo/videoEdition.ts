import type { ManuscriptReference } from "@shared/bookWorkflow";
import type { VideoWorkVersion } from "@shared/videoWorkflow";

type Source = ManuscriptReference | undefined;
type Saved = Pick<VideoWorkVersion, "id" | "number" | "manuscriptSource">;

/**
 * Determines whether the live editable timeline belongs to the currently active
 * working chapter, including after manual/transition/split shots are added in NLE.
 */
export function matchesWorkingTimeline(input: {
  workingShotIds: readonly string[];
  timelineDraftShotIds: readonly (string | undefined)[];
  hasBook: boolean;
  liveSource: Source;
  isMainWorkingChapter: boolean;
}): boolean {
  const {
    workingShotIds,
    timelineDraftShotIds,
    hasBook,
    liveSource,
    isMainWorkingChapter,
  } = input;
  if (
    workingShotIds.length > 0 &&
    workingShotIds.length === timelineDraftShotIds.length &&
    workingShotIds.every((id, i) => id === timelineDraftShotIds[i])
  ) {
    return true;
  }
  const linkedIds = new Set(
    timelineDraftShotIds.filter((id): id is string => Boolean(id))
  );
  if (workingShotIds.some(id => linkedIds.has(id))) return true;
  if (liveSource) return false;
  if (!hasBook) return true;
  if (!workingShotIds.length && linkedIds.size === 0) return true;
  if (
    isMainWorkingChapter &&
    timelineDraftShotIds.length > 0 &&
    linkedIds.size === 0
  ) {
    return true;
  }
  return false;
}

/** A book may have several cuts. An explicit video choice wins within its source edition. */
export function resolveVideoEdition(input: {
  videoId: string;
  bookId: string;
  reading: string;
  liveSource: Source;
  versions: readonly Saved[];
  workingMatches: boolean;
}): string {
  const { videoId, bookId, reading, liveSource, versions } = input;
  if (videoId) {
    const saved = versions.find(row => row.id === videoId);
    if (videoId !== "current" && !saved) return "missing";
    const source = saved ? saved.manuscriptSource : liveSource;
    if (!source || (!reading && (!bookId || source.id === bookId))) return videoId;
  }
  if (reading) return "manuscript";
  if (!bookId) return input.workingMatches ? "current" : "manuscript";
  if (liveSource?.id === bookId) return "current";
  const matches = versions.filter(row => row.manuscriptSource?.id === bookId);
  return matches.sort((a, b) => b.number - a.number)[0]?.id ?? "manuscript";
}
