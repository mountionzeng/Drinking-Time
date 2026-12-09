import { and, eq } from "drizzle-orm";
import * as s from "../../drizzle/schema";
import { projectStoryTimelineDocument } from "../services/storyMaterials";
import { encodeStoryTimelinePayload } from "./timelineCodec";
import { memoryState, nextMemoryId } from "./runtime";
import type { MailboxSql } from "./storyMailboxPackage";

/**
 * 采用好友片段时，作者自己那条剪辑线。
 *
 * 有的故事（例如刚建、只在编辑器里看过）还没有落库的剪辑线：客户端手里的
 * 时间线是服务端按故事投影出来的，版本是 0。旧实现把它当成「剪辑线已被别处
 * 更新」直接报冲突，作者只会看到一句误导的提示，怎么刷新都拖不进去。
 *
 * 这里改成和普通保存剪辑线一致：版本 0 且没有记录时，按同一份投影补一条
 * 记录；版本不为 0 时不猜，仍然报冲突。返回值里 created 用来区分「补建的
 * 记录」和「本来就有的记录」，避免把补建当成一次并发修改。
 */
export async function authorTimelineForAdopt(
  story: s.Story,
  expectedVersion: number,
  sql: MailboxSql | null,
  undo: Array<() => void>
): Promise<{ timeline: s.StoryTimeline; created: boolean } | null> {
  const [existing] = sql
    ? await sql
        .select()
        .from(s.storyTimelines)
        .where(
          and(
            eq(s.storyTimelines.storyId, story.id),
            eq(s.storyTimelines.userId, story.userId)
          )
        )
        .for("update")
    : memoryState.storyTimelines.filter(
        row => row.storyId === story.id && row.userId === story.userId
      );
  if (existing)
    return existing.version === expectedVersion
      ? { timeline: existing, created: false }
      : null;
  if (expectedVersion !== 0) return null;
  const projected = projectStoryTimelineDocument(story, null);
  const items = encodeStoryTimelinePayload({
    items: projected.items,
    overlays: projected.overlays,
    visualLayerState: projected.visualLayerState,
  });
  const at = new Date();
  if (sql) {
    const [inserted] = await sql
      .insert(s.storyTimelines)
      .values({
        storyId: story.id,
        userId: story.userId,
        version: 1,
        items,
        createdAt: at,
        updatedAt: at,
      });
    const timeline = {
      id: Number(inserted.insertId),
      storyId: story.id,
      userId: story.userId,
      version: 1,
      items,
      createdAt: at,
      updatedAt: at,
    } as s.StoryTimeline;
    return { timeline, created: true };
  }
  const timeline: s.StoryTimeline = {
    id: nextMemoryId("storyTimeline"),
    storyId: story.id,
    userId: story.userId,
    version: 1,
    items,
    createdAt: at,
    updatedAt: at,
  };
  memoryState.storyTimelines.push(timeline);
  undo.push(() => {
    memoryState.storyTimelines = memoryState.storyTimelines.filter(
      row => row.id !== timeline.id
    );
  });
  return { timeline, created: true };
}
