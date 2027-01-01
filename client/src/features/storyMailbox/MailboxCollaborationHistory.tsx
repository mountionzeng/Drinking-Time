import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { changeText } from "./mailboxPresentation";
import { useCollaborationUpdates } from "./useCollaborationUpdates";
import { CollaborationTextDiff } from "./CollaborationTextDiff";
import { FilmReviewSummary } from "./CollaborationReviewDialog";

export function MailboxCollaborationHistory({ storyId }: { storyId: number }) {
  const t = useUiText();
  const { updates } = useCollaborationUpdates(storyId, true);
  const utils = trpc.useUtils();
  const preferences = trpc.storyMailbox.collaborationPreferences.useQuery({storyId}, {retry:false,refetchOnWindowFocus:"always"});
  const change = trpc.storyMailbox.changeCollaborationPreference.useMutation({
    retry:false, onSuccess:async()=> {
      setEntryId("");
      await Promise.all([preferences.refetch(),utils.storyMailbox.collaborations.invalidate({storyId}),
        utils.storyMailbox.peerVideoTracks.invalidate({storyId})]);
    }
  });
  const [entryId, setEntryId] = useState("");
  const review = trpc.storyMailbox.reviewCollaboration.useQuery({ storyId, entryId }, { enabled: Boolean(entryId), retry: false });
  if (!updates.length && !preferences.data?.length) return null;

  return <section aria-label={t("协作版本")} className="space-y-3 rounded border p-3 text-sm">
    {preferences.data?.map(peer=><details key={peer.threadId}>
      <summary className="cursor-pointer">{peer.authorName} · {t("更新设置")}</summary>
      <div className="mt-2 flex flex-wrap gap-3">
        {(["push","receive"] as const).map(field=><label key={field} className="inline-flex items-center gap-2">
          <input type="checkbox" checked={peer[field]} disabled={change.isPending}
            onChange={e=>change.mutate({storyId,threadId:peer.threadId,field,enabled:e.target.checked})}/>
          {t(field==="push"?"推送我的更新":"接收对方更新")}
        </label>)}
      </div>
    </details>)}
    {change.isError && <p role="alert">{t("设置未保存，请重新打开后再试。")}</p>}
    <h3 className="font-medium">{t("协作版本")}</h3>
    {updates.map(update => <div key={update.threadId} className="space-y-1">
      <button type="button" className="text-left underline underline-offset-2"
        aria-expanded={entryId === update.entryId} onClick={() => setEntryId(entryId === update.entryId ? "" : update.entryId)}>
        {update.authorName} · {t(update.joined ? "加入了协作" : "更新了版本")}
      </button>
      <time className="ml-2 text-xs text-muted-foreground" dateTime={update.savedAt}>{new Date(update.savedAt).toLocaleString()}</time>
      {update.filmOnly ? <p className="text-xs text-muted-foreground">{t("成片共创")}</p>
        : update.changes.length > 0 && <p className="text-xs text-muted-foreground">{update.changes.map(change => changeText(change as never, t)).join(" · ")}</p>}
    </div>)}
    {entryId && <div className="space-y-3 border-t pt-3">
      <button type="button" className="text-xs underline" onClick={() => setEntryId("")}>{t("关闭")}</button>
      {review.isPending ? <p role="status">{t("正在读取…")}</p> : review.isError ? <p role="alert">{t("暂时无法读取这个协作版本。")}</p> : review.data && <>
        <p>{review.data.authorName} · <time dateTime={review.data.savedAt}>{new Date(review.data.savedAt).toLocaleString()}</time></p>
        {review.data.chapters.map(chapter => <details key={chapter.id} open>
          <summary className="cursor-pointer">{chapter.title}</summary>
          <div className="space-y-2 py-2">
            <CollaborationTextDiff before={chapter.before} after={chapter.after} />
            {chapter.mine !== undefined && <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground">{t("我的正文")}</summary>
              <p className="mt-1 max-h-64 overflow-y-auto whitespace-pre-wrap break-words">{chapter.mine}</p>
            </details>}
          </div>
        </details>)}
        {review.data.filmOnly ? <FilmReviewSummary seconds={review.data.returnedFilmSeconds} /> :
        <div className="grid grid-cols-2 gap-3 text-xs">
          {([["我的剪辑线", review.data.timeline.mine], ["好友剪辑线", review.data.timeline.friend]] as const).map(([label, shots]) =>
            <div key={label} className="min-w-0">
              <h4 className="font-medium">{t(label)}</h4>
              {shots.length ? <ol className="mt-1 max-h-56 space-y-1 overflow-y-auto">
                {shots.map(shot => <li key={shot.number} className={shot.change ? "font-semibold" : ""}>
                  {t("第 {0} 镜", [shot.number])} · {t("{0} 秒", [shot.start.toFixed(2)])} + {t("{0} 秒", [shot.duration.toFixed(2)])}
                  {shot.change && " · " + t("修改")}{!shot.included && " · " + t("未纳入剪辑")}
                </li>)}
              </ol> : <p>{t("暂无剪辑片段")}</p>}
            </div>)}
        </div>}
        {!review.data.filmOnly && !!review.data.timeline.removed.length && <p>{t("好友移除了镜头 {0}", [review.data.timeline.removed.join("、")])}</p>}
      </>}
    </div>}
  </section>;
}
