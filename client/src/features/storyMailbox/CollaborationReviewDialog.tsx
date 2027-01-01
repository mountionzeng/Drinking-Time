import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CollaborationTextDiff } from "./CollaborationTextDiff";

export function FilmReviewSummary({ seconds }: { seconds?: number }) {
  const t = useUiText();
  return <p className="text-sm text-muted-foreground">{seconds
    ? t("好友最近回传的成片为 {0} 秒，可在邮箱查看。", [seconds.toFixed(1)])
    : t("本次只共享成片，双方可以独立剪辑。")}</p>;
}

/**
 * 好友某个协作版本的对照弹窗：按句高亮「修改前 / 修改后」，逐章采用。
 * 顶部提示条和书稿「版本」下拉都复用同一个弹窗，避免两套对照。
 */
export function CollaborationReviewDialog({
  storyId,
  entryId,
  open,
  onOpenChange,
  onIgnore,
  fallbackAuthorName,
  fallbackSavedAt,
}: {
  storyId: number;
  entryId: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  onIgnore?(): void;
  fallbackAuthorName?: string;
  fallbackSavedAt?: string;
}) {
  const t = useUiText();
  const utils = trpc.useUtils();
  const review = trpc.storyMailbox.reviewCollaboration.useQuery(
    { storyId, entryId },
    { enabled: open && Boolean(entryId), retry: false }
  );
  const adopt = trpc.storyMailbox.adoptCollaborationText.useMutation({
    retry: false,
  });
  const adoptChapter = async (friendChapterId: number) => {
    try {
      const target=review.data?.chapters.find(c=>c.id===friendChapterId);
      if(target?.version===undefined)return;
      await adopt.mutateAsync({ storyId, entryId, friendChapterId,expectedVersion:target.version,scope:target.scope });
      toast.success(t("已采用好友的版本，原来的正文保留为一个版本。"));
      await Promise.all([
        utils.chapters.list.invalidate(),
        utils.chapters.get.invalidate(),
        utils.chapters.bookEntry.invalidate(),
        utils.publishingDraft.read.invalidate({storyId}),
        utils.storyAgent.storyMaterialState.invalidate({ storyId }),
        utils.storyMailbox.collaborations.invalidate({ storyId }),
      ]);
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t("暂时无法采用，请刷新后再试。")
      );
    }
  };
  const savedAt = review.data?.savedAt ?? fallbackSavedAt;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] grid-cols-1 overflow-y-auto [overflow-wrap:anywhere] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {t("{0} 的协作版本", [review.data?.authorName ?? fallbackAuthorName ?? ""])}
          </DialogTitle>
          <DialogDescription>
            {savedAt ? new Date(savedAt).toLocaleString() : t("协作版本")}
          </DialogDescription>
        </DialogHeader>
        {review.isPending ? (
          <p role="status">{t("正在读取…")}</p>
        ) : review.isError ? (
          <p role="alert">{t("暂时无法读取这个协作版本。")}</p>
        ) : (
          <div className="min-w-0 space-y-5">
            {review.data?.filmOnly ? (
              <FilmReviewSummary seconds={review.data.returnedFilmSeconds} />
            ) : (review.data?.chapters.length ?? 0) === 0 ? (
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
                    disabled={adopt.isPending || chapter.version===undefined || chapter.after===chapter.mine}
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
                onClick={() => {
                  onIgnore?.();
                  onOpenChange(false);
                }}
              >
                {t("忽略这次修改")}
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
