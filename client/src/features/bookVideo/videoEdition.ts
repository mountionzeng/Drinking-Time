import type { ManuscriptReference } from "@shared/bookWorkflow";
import type { VideoWorkVersion } from "@shared/videoWorkflow";

type Source = ManuscriptReference | undefined;
type Saved = Pick<VideoWorkVersion, "id" | "number" | "manuscriptSource">;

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
