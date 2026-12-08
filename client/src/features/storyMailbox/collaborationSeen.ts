import type { StoryTextDiffRow } from "@shared/storyTextDiff";
import { splitHighlight } from "@shared/storyTextDiff";

/**
 * 「看过哪些协作版本」只存在本机，和服务端是唯一真相的「分享回来提醒」保持同一口径：
 * 采用/忽略都由服务端或用户动作决定，红点只看本机 localStorage，按用户分开。
 */
const seenKey = (userId: number) => `dt:collab-review-seen:${userId}`;

export function readSeenCollaborations(userId: number): Set<string> {
  try {
    const raw = window.localStorage.getItem(seenKey(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === "string")
        : []
    );
  } catch {
    return new Set();
  }
}

export function writeSeenCollaborations(userId: number, ids: Iterable<string>) {
  try {
    window.localStorage.setItem(seenKey(userId), JSON.stringify([...ids]));
  } catch {
    // 隐私模式下写不进去时红点会再出现，不阻塞对照和采用。
  }
}

/** 只保留仍在更新列表里的 id，避免本机记录无限增长。 */
export function markCollaborationSeen(
  userId: number,
  entryId: string,
  live: ReadonlySet<string>
) {
  const kept = [...readSeenCollaborations(userId), entryId].filter(id =>
    live.has(id)
  );
  writeSeenCollaborations(userId, kept);
}

export function unseenCollaborations<
  T extends { entryId: string },
>(updates: readonly T[], seen: ReadonlySet<string>): T[] {
  return updates.filter(update => !seen.has(update.entryId));
}

/** 一段对照行里「修改前 / 修改后」的高亮分段，组件和测试共用。 */
export function diffRowSegments(row: StoryTextDiffRow) {
  return {
    before: splitHighlight(row.before, row.beforeChanged),
    after: splitHighlight(row.after, row.afterChanged),
  };
}
