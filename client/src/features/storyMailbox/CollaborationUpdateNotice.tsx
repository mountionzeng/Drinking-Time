import { useMemo, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { useCollaborationUpdates } from "./useCollaborationUpdates";
import {
  markCollaborationSeen,
  readSeenCollaborations,
  unseenCollaborations,
} from "./collaborationSeen";
import { CollaborationReviewDialog } from "./CollaborationReviewDialog";

/**
 * 故事编辑页顶部的协作提示。
 * 数据完全复用 `storyMailbox.collaborations`，不另建一套。
 */
export function CollaborationUpdateNotice({ storyId }: { storyId: number }) {
  const t = useUiText();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const { updates, markSeen: syncSeen } = useCollaborationUpdates(storyId, true);
  const [seenVersion, setSeenVersion] = useState(0);
  const [open, setOpen] = useState(false);
  const seen = useMemo(
    () => new Set(userId ? readSeenCollaborations(userId) : []),
    // seenVersion 让「查看/忽略」之后重新读本机状态。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, seenVersion]
  );
  const unseen = userId ? unseenCollaborations(updates, seen) : [];
  const latest = unseen[0];

  if (!latest || !userId) return null;

  const markSeen = () => {
    syncSeen(latest.entryId);
    markCollaborationSeen(
      userId,
      latest.entryId,
      new Set(updates.map(update => update.entryId))
    );
    setSeenVersion(value => value + 1);
  };
  const openReview = () => {
    setOpen(true);
  };

  return (
    <>
      <div
        role="status"
        data-testid="collaboration-update-notice"
        className="flex shrink-0 flex-wrap items-center gap-2 border-b border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-900 dark:text-emerald-200"
      >
        <span>
          {latest.filmOnly
            ? t(latest.joined ? "{0} 加入了成片共创" : "{0} 更新了成片协作版本", [latest.authorName])
            : latest.joined
            ? t("{0} 加入了协作，可以查看对照", [latest.authorName])
            : t("{0} 修改了这一章", [latest.authorName])}
        </span>
        <button
          type="button"
          className="underline underline-offset-2"
          onClick={openReview}
        >
          {t(latest.filmOnly ? "查看回信" : "查看对照")}
        </button>
        <span className="text-muted-foreground">
          <time dateTime={latest.savedAt}>
            {new Date(latest.savedAt).toLocaleString()}
          </time>
        </span>
      </div>
      <CollaborationReviewDialog
        storyId={storyId}
        entryId={latest.entryId}
        open={open}
        onOpenChange={next => { if (!next) markSeen(); setOpen(next); }}
        onIgnore={markSeen}
        fallbackAuthorName={latest.authorName}
        fallbackSavedAt={latest.savedAt}
      />
    </>
  );
}
