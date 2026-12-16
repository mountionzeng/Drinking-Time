import { getStoryById, updateStoryBodyIfRevision } from "./stories";
import { persistedStoryBodyRevision } from "./storyValues";
import type { StoryBrief } from "../../shared/storyBrief";

export type StoryVideoIntent = {
  text: string;
  artStyle?: string;
  aspectRatio?: string;
  source: "mini" | "web";
  revision: number;
  updatedAtMs: number;
  consumedAtMs?: number;
  consumedRevision?: number;
};

export function readVideoIntentFromBody(body: unknown): StoryVideoIntent | undefined {
  const source = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const raw = source.videoIntent && typeof source.videoIntent === "object" && !Array.isArray(source.videoIntent)
    ? (source.videoIntent as Record<string, unknown>) : undefined;
  const text = typeof raw?.text === "string" ? raw.text.trim().slice(0, 2000) : "";
  if (!raw || !text) return undefined;
  const revision = Number(raw.revision);
  const updatedAtMs = Number(raw.updatedAtMs);
  const consumedAtMs = Number(raw.consumedAtMs);
  const consumedRevision = Number(raw.consumedRevision);
  return {
    text,
    ...(typeof raw.artStyle === "string" && raw.artStyle.trim() ? { artStyle: raw.artStyle.trim().slice(0, 80) } : {}),
    ...(typeof raw.aspectRatio === "string" ? { aspectRatio: raw.aspectRatio } : {}),
    source: raw.source === "web" ? "web" : "mini",
    revision: Number.isSafeInteger(revision) && revision > 0 ? revision : 1,
    updatedAtMs: Number.isFinite(updatedAtMs) && updatedAtMs > 0 ? updatedAtMs : 0,
    ...(Number.isFinite(consumedAtMs) && consumedAtMs > 0 ? { consumedAtMs } : {}),
    ...(Number.isSafeInteger(consumedRevision) && consumedRevision > 0 ? { consumedRevision } : {}),
  };
}

export async function readStoryVideoIntent(userId: number, storyId: number) {
  const story = await getStoryById(storyId, userId);
  if (!story) return undefined;
  return readVideoIntentFromBody(story.body);
}

/** Marks the intent as handed to the generation UI; CAS keeps concurrent edits safe. */
export async function consumeStoryVideoIntent(userId: number, storyId: number, revision: number) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const story = await getStoryById(storyId, userId);
    if (!story) return undefined;
    const current = readVideoIntentFromBody(story.body);
    if (!current) return undefined;
    if (current.consumedRevision && current.consumedRevision >= revision) return current;
    if (current.revision !== revision) return current;
    const source = (story.body ?? {}) as Record<string, unknown>;
    const nextBody = {
      ...source,
      _revision: persistedStoryBodyRevision(source) + 1,
      videoIntent: { ...(source.videoIntent as Record<string, unknown>), consumedAtMs: Date.now(), consumedRevision: revision },
    };
    if (await updateStoryBodyIfRevision({ id: storyId, userId,
      expectedRevision: persistedStoryBodyRevision(source), body: nextBody }))
      return readVideoIntentFromBody(nextBody);
  }
  return undefined;
}

export function storyBriefFromVideoIntent(intent: StoryVideoIntent | undefined): StoryBrief | undefined {
  return intent && (intent.artStyle || intent.aspectRatio)
    ? { ...(intent.artStyle ? { artStyle: intent.artStyle } : {}),
        ...(intent.aspectRatio ? { aspectRatio: intent.aspectRatio as StoryBrief["aspectRatio"] } : {}) }
    : undefined;
}
