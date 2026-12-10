import { and, asc, eq } from "drizzle-orm";
import {
  memoryCards,
  storyConversationMessages as messages,
  type Story,
} from "../../drizzle/schema";
import { storyMemoryImageContext, storyMemoryMarkdown } from "../../shared/storyMemoryDocument";
import type { ShotMemoryRef } from "../../shared/storyCreativeMemory";
import { ensureLocalPromptLineageLoaded, getDb, memoryState } from "./runtime";
import { adoptedMailboxMemories } from "./storyMailboxMemory";

/** "单独记一条" has explicit authorship and a source story. */
export async function listAuthoredStoryNotes(storyId: number, userId: number) {
  const db = await getDb();
  if (db)
    return db
      .select({ title: memoryCards.title, content: memoryCards.content })
      .from(memoryCards)
      .where(
        and(
          eq(memoryCards.userId, userId),
          eq(memoryCards.sourceStoryId, storyId),
          eq(memoryCards.archived, false),
          eq(memoryCards.origin, "note")
        )
      )
      .orderBy(asc(memoryCards.createdAt), asc(memoryCards.id));
  return memoryState.memoryCards
    .filter(
      note =>
        note.userId === userId &&
        note.sourceStoryId === storyId &&
        !note.archived &&
        note.origin === "note"
    )
    .sort(
      (a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.id.localeCompare(b.id)
    );
}

/** A conversation turn can commit separately from the archive on another device. */
async function storyMemoryTurns(story: Story) {
  const db = await getDb();
  if (db) {
    return db
      .select({
        clientMessageId: messages.clientMessageId,
        role: messages.role,
        content: messages.content,
        source: messages.source,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(
        and(eq(messages.storyId, story.id), eq(messages.userId, story.userId))
      )
      .orderBy(asc(messages.id));
  }
  await ensureLocalPromptLineageLoaded();
  return memoryState.promptLineage.messages.filter(
    m => m.storyId === story.id && m.userId === story.userId
  );
}

export async function readStoryImageMemory(story: Story, shot?: ShotMemoryRef) {
  const turns = await storyMemoryTurns(story).catch(() => {
    console.warn("[story-memory] durable turns unavailable; using the story archive");
    return [];
  });
  return storyMemoryImageContext(story.body, turns, shot);
}

export async function readStoryMemory(
  story: Story,
  compact = false,
  knownTurns?: readonly unknown[],
  extraTurns: readonly unknown[] = []
) {
  const [turns, notes, adopted] = await Promise.all([
    knownTurns ?? storyMemoryTurns(story),
    listAuthoredStoryNotes(story.id, story.userId),
    adoptedMailboxMemories(story.id, story.userId),
  ]);
  const markdown = storyMemoryMarkdown(
    story.body,
    [...turns, ...extraTurns],
    compact,
    notes,
    adopted
  );
  return markdown.replace(
    /^# 故事创作笔记/m,
    () => "# " + story.title.replace(/\s+/g, " ").trim() + " · 创作笔记"
  );
}
