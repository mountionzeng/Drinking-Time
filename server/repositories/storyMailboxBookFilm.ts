import { access } from "node:fs/promises";
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { storyChapters } from "../../drizzle/schema";
import { findWechatWalletOwner } from "../services/accountIdentity";
import { localVideoDir } from "../services/videoMedia";
import { getDb, memoryState } from "./runtime";
import { getStoryById } from "./stories";
import { readStoryFinishedFilm, readVersionFilm } from "./storyFinishedFilm";
import type { StoryFinishedFilm } from "../../shared/storyFinishedFilm";
import { frozenExportStoryboard } from "../services/videoStoryboardManuscript";

export function bookFilmFile(storyId: number, stamp: number) {
  return path.join(localVideoDir(), `export-${storyId}-${stamp}.mp4`);
}

export function finishedExports(body: unknown, storyId: number): StoryFinishedFilm[] {
  const source = body as { latestTimelineExport?: unknown; videoWorkflow?: { versions?: unknown } } | undefined;
  const versions = source?.videoWorkflow?.versions;
  const exports = [readStoryFinishedFilm(source?.latestTimelineExport, storyId)];
  if (Array.isArray(versions)) {
    for (const version of versions) {
      if (!Array.isArray(version?.exports)) continue;
      for (const record of version.exports) {
        const film = readVersionFilm(record, storyId);
        if (film && !film.storyboard) {
          const pages = frozenExportStoryboard(body as Record<string, unknown>, version, record);
          if (pages.length) film.storyboard = pages;
        }
        exports.push(film);
      }
    }
  }
  return exports.filter((film): film is StoryFinishedFilm => Boolean(film));
}

/** The exact native story ID comes from a verified WeChat book-import receipt. */
export async function findNativeBookFilm(subject: string, nativeStoryId: string, exportedAt?: number) {
  const userId = await findWechatWalletOwner(subject);
  if (userId === null) return null;
  const db = await getDb();
  const imported = db
    ? await db.selectDistinct({ storyId: storyChapters.storyId }).from(storyChapters)
        .where(and(eq(storyChapters.userId, userId),
          sql`JSON_UNQUOTE(JSON_EXTRACT(${storyChapters.blocks}, '$.wechatImport.storyId')) = ${nativeStoryId}`))
    : memoryState.storyChapters.filter(c => c.userId === userId && c.blocks.wechatImport?.storyId === nativeStoryId);
  const storyIds = [...new Set(imported.map(chapter => chapter.storyId))];
  const candidates = (await Promise.all(storyIds.map(async storyId => {
    const story = await getStoryById(storyId, userId);
    return finishedExports(story?.body, storyId).map(film => ({ ...film, storyId, userId }));
  }))).flat().sort((a, b) => b.createdAt - a.createdAt);
  for (const film of candidates) {
    const present = await access(bookFilmFile(film.storyId, film.createdAt)).then(() => true, () => false);
    if (present && (exportedAt === undefined || film.createdAt === exportedAt)) return film;
  }
  return null;
}
