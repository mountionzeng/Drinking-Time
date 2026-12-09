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

export type OwnedNativeFilm = StoryFinishedFilm & {
  storyId: number;
  userId: number;
};

export function bookFilmFile(storyId: number, stamp: number) {
  return path.join(localVideoDir(), `export-${storyId}-${stamp}.mp4`);
}

export function finishedExports(
  body: unknown,
  storyId: number
): StoryFinishedFilm[] {
  const source = body as
    | { latestTimelineExport?: unknown; videoWorkflow?: { versions?: unknown } }
    | undefined;
  const versions = source?.videoWorkflow?.versions;
  const exports = [
    readStoryFinishedFilm(source?.latestTimelineExport, storyId),
  ];
  if (Array.isArray(versions)) {
    for (const version of versions) {
      if (!Array.isArray(version?.exports)) continue;
      for (const record of version.exports) {
        const film = readVersionFilm(record, storyId);
        if (film && !film.storyboard) {
          const pages = frozenExportStoryboard(
            body as Record<string, unknown>,
            version,
            record
          );
          if (pages.length) film.storyboard = pages;
        }
        exports.push(film);
      }
    }
  }
  return exports.filter((film): film is StoryFinishedFilm => Boolean(film));
}

/** Every rendered version the signed-in author can open, newest first. */
export async function findNativeBookFilms(
  subject: string,
  nativeStoryId: string
): Promise<OwnedNativeFilm[]> {
  const userId = await findWechatWalletOwner(subject);
  if (userId === null) return [];
  const db = await getDb();
  const imported = db
    ? await db
        .selectDistinct({ storyId: storyChapters.storyId })
        .from(storyChapters)
        .where(
          and(
            eq(storyChapters.userId, userId),
            sql`JSON_UNQUOTE(JSON_EXTRACT(${storyChapters.blocks}, '$.wechatImport.storyId')) = ${nativeStoryId}`
          )
        )
    : memoryState.storyChapters.filter(
        c =>
          c.userId === userId &&
          c.blocks.wechatImport?.storyId === nativeStoryId
      );
  const storyIds = [...new Set(imported.map(chapter => chapter.storyId))];
  const candidates = (
    await Promise.all(
      storyIds.map(async storyId => {
        const story = await getStoryById(storyId, userId);
        return finishedExports(story?.body, storyId).map(film => ({
          ...film,
          storyId,
          userId,
        }));
      })
    )
  )
    .flat()
    .sort((a, b) => b.createdAt - a.createdAt);
  const present: OwnedNativeFilm[] = [];
  for (const film of candidates) {
    if (
      await access(bookFilmFile(film.storyId, film.createdAt)).then(
        () => true,
        () => false
      )
    )
      present.push(film);
  }
  return present;
}

/** Resolve the author's story from the same verified import receipt, even before a film exists. */
export async function findNativeStory(subject: string, nativeStoryId: string) {
  const userId = await findWechatWalletOwner(subject);
  if (userId === null) return null;
  const db = await getDb();
  const imported = db
    ? await db.selectDistinct({ storyId: storyChapters.storyId }).from(storyChapters)
        .where(and(eq(storyChapters.userId, userId),
          sql`JSON_UNQUOTE(JSON_EXTRACT(${storyChapters.blocks}, '$.wechatImport.storyId')) = ${nativeStoryId}`))
    : memoryState.storyChapters.filter(c => c.userId === userId && c.blocks.wechatImport?.storyId === nativeStoryId);
  for (const storyId of [...new Set(imported.map(chapter => chapter.storyId))]) {
    const story = await getStoryById(storyId, userId);
    if (story) return { userId, storyId };
  }
  return null;
}

/** The exact native story ID comes from a verified WeChat book-import receipt. */
export async function findNativeBookFilm(
  subject: string,
  nativeStoryId: string,
  exportedAt?: number
) {
  const films = await findNativeBookFilms(subject, nativeStoryId);
  return (
    films.find(
      film => exportedAt === undefined || film.createdAt === exportedAt
    ) ?? null
  );
}
