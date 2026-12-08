import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCollaborationUpdates } from "./useCollaborationUpdates";
import {
  markCollaborationSeen,
  readSeenCollaborations,
  unseenCollaborations,
} from "./collaborationSeen";
import { CollaborationTextDiff } from "./CollaborationTextDiff";

/**
 * 故事编辑页顶部的「某某修改了这一章 · 查看对照」。
 * 数据完全复用 `storyMailbox.collaborations`，不另建一套。
 */
export function CollaborationUpdateNotice({ storyId }: { storyId: number }) {
  const t = useUiText();
  const utils = trpc.useUtils();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const { updates } = useCollaborationUpdates(storyId, true);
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
  const review = trpc.storyMailbox.reviewCollaboration.useQuery(
    { storyId, entryId: latest?.entryId ?? "" },
    { enabled: open && Boolean(latest), retry: false }
  );
  const adopt = trpc.storyMailbox.adoptCollaborationText.useMutation({
    retry: false,
  });

  if (!latest || !userId) return null;

  const markSeen = () => {
    markCollaborationSeen(
      userId,
      latest.entryId,
      new Set(updates.map(update => update.entryId))
    );
    setSeenVersion(value => value + 1);
  };
  const openReview = () => {
    markSeen();
    setOpen(true);
  };
  const ignore = () => {
    markSeen();
    setOpen(false);
  };
  const adoptChapter = async (friendChapterId: number) => {
    try {
      await adopt.mutateAsync({
        storyId,
        entryId: latest.entryId,
        friendChapterId,
      });
      toast.success(t("已采用好友的版本，原来的正文保留为一个版本。"));
      await Promise.all([
        utils.chapters.list.invalidate(),
        utils.chapters.get.invalidate(),
        utils.chapters.bookEntry.invalidate(),
        utils.storyAgent.storyMaterialState.invalidate({ storyId }),
        utils.storyMailbox.collaborations.invalidate({ storyId }),
      ]);
      setOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t("暂时无法采用，请刷新后再试。")
      );
    }
  };

  return (
    <>
      <div
        role="status"
        data-testid="collaboration-update-notice"
        className="flex shrink-0 flex-wrap items-center gap-2 border-b border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-900 dark:text-emerald-200"
      >
        <span>
          {latest.joined
            ? t("{0} 加入了协作，可以查看对照", [latest.authorName])
            : t("{0} 修改了这一章", [latest.authorName])}
        </span>
        <button
          type="button"
          className="underline underline-offset-2"
          onClick={openReview}
        >
          {t("查看对照")}
        </button>
        <span className="text-muted-foreground">
          <time dateTime={latest.savedAt}>
            {new Date(latest.savedAt).toLocaleString()}
          </time>
        </span>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t("{0} 的协作版本", [review.data?.authorName ?? latest.authorName])}
            </DialogTitle>
            <DialogDescription>
              {review.data
                ? new Date(review.data.savedAt).toLocaleString()
                : new Date(latest.savedAt).toLocaleString()}
            </DialogDescription>
          </DialogHeader>
          {review.isPending ? (
            <p role="status">{t("正在读取…")}</p>
          ) : review.isError ? (
            <p role="alert">{t("暂时无法读取这个协作版本。")}</p>
          ) : (
            <div className="space-y-5">
              {(review.data?.chapters.length ?? 0) === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("这次保存没有改动可对照的正文。")}
                </p>
              ) : null}
              {review.data?.chapters.map(chapter => (
                <section key={chapter.id} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-medium">{chapter.title}</h4>
                    <button
                      type="button"
                      disabled={adopt.isPending}
                      className="inline-flex min-h-8 items-center rounded-md border border-emerald-600/40 px-3 text-xs text-emerald-800 transition-colors hover:bg-emerald-500/10 disabled:opacity-45 dark:text-emerald-300"
                      onClick={() => void adoptChapter(chapter.id)}
                    >
                      {t("采用这一章")}
                    </button>
                  </div>
                  <CollaborationTextDiff before={chapter.before} after={chapter.after} />
                  {chapter.mine !== undefined ? (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-muted-foreground">
                        {t("我的正文")}
                      </summary>
                      <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">
                        {chapter.mine}
                      </p>
                    </details>
                  ) : null}
                </section>
              ))}
              <div className="flex justify-end border-t pt-3">
                <button
                  type="button"
                  className="inline-flex min-h-8 items-center rounded-md border px-3 text-xs text-muted-foreground transition-colors hover:bg-muted"
                  onClick={ignore}
                >
                  {t("忽略这次修改")}
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
