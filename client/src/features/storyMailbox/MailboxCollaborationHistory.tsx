import { useEffect, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { changeText } from "./mailboxPresentation";

export function MailboxCollaborationHistory({ storyId }: { storyId: number }) {
  const t = useUiText();
  const utils = trpc.useUtils();
  const updates = trpc.storyMailbox.collaborations.useQuery({ storyId }, { retry: false, refetchOnWindowFocus: true, refetchInterval: 15000 });
  const [entryId, setEntryId] = useState("");
  const review = trpc.storyMailbox.reviewCollaboration.useQuery({ storyId, entryId }, { enabled: Boolean(entryId), retry: false });
  const participants = updates.data?.length ?? 0;
  useEffect(() => {
    if (!participants) return;
    let running = false;
    let active = true;
    async function sync() {
      if (running || document.hidden) return;
      running = true;
      try {
        const next = await utils.client.storyMailbox.refreshCollaborations.mutate({ storyId });
        if (active) utils.storyMailbox.collaborations.setData({ storyId }, next);
      } catch {
        // Keep the last saved collaboration available while the network is down.
      } finally {
        running = false;
      }
    }
    void sync();
    const timer = window.setInterval(sync, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [storyId, participants, utils]);
  if (!participants) return null;

  return <section aria-label={t("协作版本")} className="space-y-3 rounded border p-3 text-sm">
    <h3 className="font-medium">{t("协作版本")}</h3>
    {updates.data?.map(update => <div key={update.threadId} className="space-y-1">
      <button type="button" className="text-left underline underline-offset-2"
        aria-expanded={entryId === update.entryId} onClick={() => setEntryId(entryId === update.entryId ? "" : update.entryId)}>
        {update.authorName} · {t(update.joined ? "加入了协作" : "更新了版本")}
      </button>
      <time className="ml-2 text-xs text-muted-foreground" dateTime={update.savedAt}>{new Date(update.savedAt).toLocaleString()}</time>
      {update.changes.length > 0 && <p className="text-xs text-muted-foreground">{update.changes.map(change => changeText(change, t)).join(" · ")}</p>}
    </div>)}
    {entryId && <div className="space-y-3 border-t pt-3">
      <button type="button" className="text-xs underline" onClick={() => setEntryId("")}>{t("关闭")}</button>
      {review.isPending ? <p role="status">{t("正在读取…")}</p> : review.isError ? <p role="alert">{t("暂时无法读取这个协作版本。")}</p> : review.data && <>
        <p>{review.data.authorName} · <time dateTime={review.data.savedAt}>{new Date(review.data.savedAt).toLocaleString()}</time></p>
        {review.data.chapters.map(chapter => <details key={chapter.id}>
          <summary className="cursor-pointer">{chapter.title}</summary>
          <div className="grid gap-3 py-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
            {chapter.mine !== undefined && <div className="min-w-0"><strong>{t("我的正文")}</strong><p className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words">{chapter.mine}</p></div>}
            <div className="min-w-0"><strong>{t("好友修改前")}</strong><p className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words">{chapter.before}</p></div>
            <div className="min-w-0"><strong>{t("好友修改后")}</strong><p className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words">{chapter.after}</p></div>
          </div>
        </details>)}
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
        </div>
        {!!review.data.timeline.removed.length && <p>{t("好友移除了镜头 {0}", [review.data.timeline.removed.join("、")])}</p>}
      </>}
    </div>}
  </section>;
}
