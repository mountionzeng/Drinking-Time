import { access } from "node:fs/promises";
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { storyChapters } from "../../drizzle/schema";
import { findWechatWalletOwner } from "../services/accountIdentity";
import { localVideoDir } from "../services/videoMedia";
import { getDb, memoryState } from "./runtime";
import { getStoryById, updateStoryBodyIfRevision } from "./stories";
import { persistedStoryBodyRevision } from "./storyValues";
import { normalizeStoryBrief, type StoryBrief } from "../../shared/storyBrief";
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

/** The mini app pushes its art style / aspect ratio here so every later web send carries it. */
export async function saveNativeStoryBrief(
  subject: string,
  nativeStoryId: string,
  brief: { artStyle?: string; aspectRatio?: string }
) {
  const normalized = normalizeStoryBrief(brief);
  if (!normalized) throw new Error("invalid_input");
  const resolved = await findNativeStory(subject, nativeStoryId);
  if (!resolved) throw new Error("story_unavailable");
  const story = await getStoryById(resolved.storyId, resolved.userId);
  if (!story) throw new Error("story_unavailable");
  const source = story.body && typeof story.body === "object" && !Array.isArray(story.body)
    ? (story.body as Record<string, unknown>) : {};
  const direction = source.artDirection && typeof source.artDirection === "object" && !Array.isArray(source.artDirection)
    ? (source.artDirection as Record<string, unknown>) : {};
  const recipe = direction.recipe && typeof direction.recipe === "object" && !Array.isArray(direction.recipe)
    ? (direction.recipe as Record<string, unknown>) : {};
  const system = recipe.system && typeof recipe.system === "object" && !Array.isArray(recipe.system)
    ? (recipe.system as Record<string, unknown>) : {};
  const nowMs = Date.now();
  const nextSystem = {
    ...system,
    ...(normalized.artStyle ? { name: normalized.artStyle } : {}),
    ...(normalized.aspectRatio ? { aspectRatio: normalized.aspectRatio } : {}),
    confirmedAt: nowMs,
    ...(typeof system.intent === "string" && system.intent ? {} : normalized.artStyle ? { intent: normalized.artStyle } : {}),
  };
  const nextBody = {
    ...source,
    _revision: persistedStoryBodyRevision(source) + 1,
    artDirection: { ...direction, phase: "locked", recipe: { ...recipe, system: nextSystem, updatedAt: nowMs } },
  };
  const saved = await updateStoryBodyIfRevision({
    id: resolved.storyId,
    userId: resolved.userId,
    expectedRevision: persistedStoryBodyRevision(source),
    body: nextBody,
  });
  if (!saved) throw new Error("story_changed");
  return { ok: true as const, storyId: resolved.storyId, brief: normalized };
}

/** The mini app records the owner's video idea on the linked web story for the existing conversion flow. */
export async function saveNativeStoryVideoIntent(
  subject: string,
  nativeStoryId: string,
  intent: { text: string; artStyle?: string; aspectRatio?: string }
) {
  const text = String(intent.text || "").trim().slice(0, 2000);
  if (!text) throw new Error("invalid_input");
  const brief: StoryBrief | undefined = normalizeStoryBrief({ artStyle: intent.artStyle, aspectRatio: intent.aspectRatio });
  const resolved = await findNativeStory(subject, nativeStoryId);
  if (!resolved) throw new Error("story_unavailable");
  const story = await getStoryById(resolved.storyId, resolved.userId);
  if (!story) throw new Error("story_unavailable");
  const source = story.body && typeof story.body === "object" && !Array.isArray(story.body)
    ? (story.body as Record<string, unknown>) : {};
  const previous = source.videoIntent && typeof source.videoIntent === "object" && !Array.isArray(source.videoIntent)
    ? (source.videoIntent as Record<string, unknown>) : {};
  const revision = (Number(previous.revision) || 0) + 1;
  const nextBody = {
    ...source,
    _revision: persistedStoryBodyRevision(source) + 1,
    videoIntent: {
      text,
      ...(brief?.artStyle ? { artStyle: brief.artStyle } : {}),
      ...(brief?.aspectRatio ? { aspectRatio: brief.aspectRatio } : {}),
      source: "mini",
      revision,
      updatedAtMs: Date.now(),
    },
  };
  const saved = await updateStoryBodyIfRevision({
    id: resolved.storyId,
    userId: resolved.userId,
    expectedRevision: persistedStoryBodyRevision(source),
    body: nextBody,
  });
  if (!saved) throw new Error("story_changed");
  return { ok: true as const, storyId: resolved.storyId, revision, text };
}
