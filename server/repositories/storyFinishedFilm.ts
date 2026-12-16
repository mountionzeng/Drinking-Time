import { getStoryById, updateStoryBodyIfRevision } from "./stories";

import { readFilmStoryboard, readFinishedFilmShotRanges, type StoryFinishedFilm } from "../../shared/storyFinishedFilm";

export function readStoryFinishedFilm(value: unknown, storyId?: number, roundingAllowanceSec = 0): StoryFinishedFilm | undefined {
  if (!value || typeof value !== "object") return;
  const { videoUrl, durationSec, createdAt, shotRanges } = value as Partial<StoryFinishedFilm>;
  const file = typeof videoUrl === "string" && /^\/api\/videos\/export-(\d+)-(\d+)\.mp4$/.exec(videoUrl);
  if (!file || (storyId !== undefined && Number(file[1]) !== storyId) ||
      typeof durationSec !== "number" || !Number.isFinite(durationSec) || durationSec <= 0 ||
      typeof createdAt !== "number" || !Number.isSafeInteger(createdAt) || createdAt !== Number(file[2])) return;
  const storyboard = readFilmStoryboard((value as StoryFinishedFilm).storyboard);
  return { videoUrl: videoUrl!, durationSec, createdAt, shotRanges: readFinishedFilmShotRanges(shotRanges, durationSec + roundingAllowanceSec),
    ...(storyboard ? { storyboard } : {}) };
}

/**
 * A finished film is a shared artifact. Publishing it to every thread this author
 * already shares keeps recipients on the newest version without a manual re-send.
 * Failures here must never roll back the export receipt itself.
 */
async function publishFinishedFilmToThreads(userId: number, storyId: number) {
  try {
    const { mailboxThreads } = await import("./storyMailbox");
    const { refreshMailboxThread } = await import("./storyMailboxActions");
    const threads = (await mailboxThreads(userId)).filter(
      thread => thread.senderId === userId && thread.sourceStoryId === storyId
    );
    for (const thread of threads) {
      await refreshMailboxThread(userId, thread.id).catch(() => {});
    }
  } catch {
    // The export is already durable; sharing refreshes are best-effort.
  }
}

export async function rememberStoryFinishedFilm(userId: number, storyId: number, film: StoryFinishedFilm) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const story = await getStoryById(storyId, userId);
    if (!story) throw new Error("Story is no longer available for the finished film");
    const body = (story.body ?? {}) as Record<string, unknown>;
    const previous = readStoryFinishedFilm(body.latestTimelineExport, storyId);
    if (previous && previous.createdAt >= film.createdAt) return;
    const revision = typeof body._revision === "number" ? body._revision : 0;
    if (await updateStoryBodyIfRevision({ id: storyId, userId, expectedRevision: revision,
      body: { ...body, latestTimelineExport: film, _revision: revision + 1 } })) {
      await publishFinishedFilmToThreads(userId, storyId);
      return;
    }
  }
  throw new Error("Unable to record converged timeline export");
}

/** A frozen version has its own ready receipt and does not replace the current editing timeline. */
export function readVersionFilm(value: unknown, storyId?: number) {
  if (!value || typeof value !== "object") return;
  const record = value as { status?: unknown; videoUrl?: unknown; durationSec?: unknown; shotRanges?: unknown };
  if (record.status !== "ready" || typeof record.videoUrl !== "string") return;
  const createdAt = Number(/-(\d+)\.mp4$/.exec(record.videoUrl)?.[1]);
  return readStoryFinishedFilm({ ...record, createdAt }, storyId, 0.05);
}
