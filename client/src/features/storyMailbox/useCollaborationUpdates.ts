import { useEffect } from "react";
import { trpc } from "@/lib/trpc";

export type CollaborationUpdate = {
  threadId: string;
  entryId: string;
  authorName: string;
  savedAt: string;
  changes: readonly { kind: string; added?: number; removed?: number; names?: readonly string[] }[];
  joined: boolean;
};

/**
 * 作者视角的协作更新：先取一次更新列表，再每 15 秒请服务端把双方最新保存
 * 形成一次不可变记录（`refreshCollaborations`）。
 *
 * 和历史面板不同，这里即使还没有更新也先刷新一次，避免「好友第一次保存
 * 却因为列表为空而永远不刷新」的死循环。
 */
export function useCollaborationUpdates(
  storyId: number | null | undefined,
  enabled = true
) {
  const scope = storyId ?? 0;
  const active = enabled && scope > 0;
  const utils = trpc.useUtils();
  const query = trpc.storyMailbox.collaborations.useQuery(
    { storyId: scope },
    {
      enabled: active,
      retry: false,
      refetchOnWindowFocus: true,
      refetchInterval: 15_000,
    }
  );
  const updates = (active ? query.data ?? [] : []) as CollaborationUpdate[];
  const hasUpdates = updates.length > 0;
  useEffect(() => {
    if (!active) return;
    let running = false;
    let live = true;
    async function sync() {
      if (running || document.hidden) return;
      running = true;
      try {
        const next = await utils.client.storyMailbox.refreshCollaborations.mutate(
          { storyId: scope }
        );
        if (live)
          utils.storyMailbox.collaborations.setData({ storyId: scope }, next);
      } catch {
        // 网络或权限失败时保留上一次可用的对照，不影响正文编辑。
      } finally {
        running = false;
      }
    }
    void sync();
    if (!hasUpdates) return () => {
      live = false;
    };
    const timer = window.setInterval(sync, 15_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [active, scope, hasUpdates, utils]);
  return { updates, isError: query.isError };
}
