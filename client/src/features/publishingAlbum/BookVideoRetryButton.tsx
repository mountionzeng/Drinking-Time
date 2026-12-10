import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FeedbackDialog } from "@/features/computeAccount/FeedbackDialog";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { trpc } from "@/lib/trpc";
import { bookVideoRetryAction } from "@shared/bookMotionModels";
import { formatCny, fromYuan } from "@shared/computeMoney";

type RetryTake = Parameters<typeof bookVideoRetryAction>[0] & { id: number; storyId: number };

export function BookVideoRetryButton({ take, storyId, hasFeedback }: { take: RetryTake; storyId: number; hasFeedback?: boolean }) {
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const ui = useUiText();
  const action = bookVideoRetryAction(take);
  if (take.storyId !== storyId || !action) return null;
  return <span className="inline-flex flex-wrap items-center gap-2" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    {action === "改用万相" && !hasFeedback && <button type="button" data-chat-result-action className="text-xs text-primary underline" onClick={() => setReporting(true)}>{ui("反馈问题")}</button>}
    <button type="button" data-chat-result-action className="rounded border border-primary/50 px-2 py-1 text-xs text-primary hover:bg-primary/10"
      onClick={() => setOpen(true)}>{ui(action)}</button>
    {open && <RetryDialog key={storyId + ":" + take.id} title={ui(action)} storyId={storyId} takeId={take.id} onClose={() => setOpen(false)} />}
    {reporting && <FeedbackDialog issue={{title:ui("{0}渲染失败", ["Vidu"]), content:ui("Vidu 视频生成失败。")}} onDismiss={() => setReporting(false)}/>}
  </span>;
}

function RetryDialog({ storyId, takeId, title, onClose }: { storyId: number; takeId: number; title: string; onClose(): void }) {
  const ui = useUiText();
  const target = { storyId, takeId };
  const quote = trpc.bookMedia.quoteVideoRetry.useQuery(target, { retry: false, refetchOnMount: "always",
    refetchInterval: query => ["submitted", "processing"].includes(query.state.data?.receipt?.status ?? "") ? 5000 : false });
  const submit = trpc.bookMedia.submitVideoRetry.useMutation({ retry: false });
  const utils = trpc.useUtils();
  const locked = useRef(false);
  const terms = quote.data;
  const receipt = terms?.receipt ?? submit.data?.take;
  const activeId = receipt && ["submitted", "processing", "unfollowable"].includes(receipt.status) ? receipt.id : null;
  useEffect(() => {
    if (!activeId) return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll(id: number) {
      try {
        const result = await utils.client.creationAgent.refreshShotVideoStatus.mutate({ takeId: id });
        if (closed) return;
        if (result.status === "ok") {
          const take = result.take;
          utils.bookMedia.quoteVideoRetry.setData({ storyId, takeId }, old => old && ({
            ...old, receipt: { id: take.id, status: take.status, error: take.errorMessage },
          }));
          if (take.status === "available" || take.status === "failed") {
            void utils.storyAgent.storyVideoAssets.invalidate({ storyId });
            void utils.storyAgent.storyMaterialState.invalidate({ storyId });
            void utils.bookMedia.latestVideo.invalidate({ storyId });
            return;
          }
        }
      } catch { /* A lost status reply can be queried again using the same Take. */ }
      if (!closed) timer = setTimeout(() => void poll(id), 5000);
    }
    void poll(activeId);
    return () => { closed = true; clearTimeout(timer); };
  }, [activeId, storyId, takeId, utils]);
  async function confirm() {
    if (!terms || quote.isFetching || quote.error || receipt || locked.current) return;
    locked.current = true;
    try {
      await submit.mutateAsync({ ...target, fingerprint: terms.fingerprint, estimatedCny: terms.estimatedCny, accepted: true });
    } catch {
      // Recover a lost response using the same order.
    } finally {
      await Promise.all([
        quote.refetch(),
        utils.storyAgent.storyMaterialState.invalidate({ storyId }),
        utils.storyAgent.storyVideoAssets.invalidate({ storyId }),
        utils.bookMedia.latestVideo.invalidate({ storyId }),
      ]);
      locked.current = false;
    }
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-w-sm">
      <DialogHeader><DialogTitle>{title}</DialogTitle>
        <DialogDescription>{ui("原任务 #{0}", [takeId])}</DialogDescription></DialogHeader>
      {terms && <div className="space-y-2 text-sm">
        <p className="font-medium">{ui("第 {0} 镜", [String(terms.shotNo).padStart(2, "0")])} · {terms.title}</p>
        <p>{terms.previousModel} → 302 · {terms.model}</p>
        {"frames" in terms && terms.frames ? <div>
          {terms.frames.map((frame,index) => <p key={frame.imageId}>{ui("第 {0} 段 · 首图 #{1} · {2} 秒 · {3}", [index+1,frame.imageId,frame.seconds,formatCny(fromYuan(frame.cost))])}</p>)}
          <p>{ui("合成 {0} 秒整镜候选 · 480p 分段",[terms.durationSec])}</p>
          {terms.directionChanged && <p>{ui("书稿运镜已更新，两段将按当前分镜生成。")}</p>}
        </div> : <p>{ui("首图 #{0} · {1} 秒 · 480p", [terms.imageId, terms.durationSec])}</p>}
        {"originalDurationSec" in terms && terms.originalDurationSec && <p>{ui("原片计划 {0} 秒，万相最短生成 4 秒。",[terms.originalDurationSec])}</p>}
        {"segment" in terms && terms.segment && <p>{ui("仅补第 {0} 段，保留视频 #{1}。回片后合成 {2} 秒整镜候选。",[terms.segment.part,terms.segment.keptTakeId,terms.segment.wholeSeconds])}</p>}
        <details><summary className="cursor-pointer text-muted-foreground">{ui("directionChanged" in terms && terms.directionChanged ? "查看当前运镜要求" : "查看原运镜要求")}</summary>
          <p className="mt-1 whitespace-pre-line break-words">{terms.prompt}</p></details>
        <p>{ui("预计费用 {0}，生成后保存为新候选。", [formatCny(fromYuan(terms.estimatedCny))])}</p>
      </div>}
      {quote.isLoading && <p role="status">{ui("正在核对原任务和报价…")}</p>}
      {quote.error && <p role="alert">{quote.error.message} <button type="button" className="underline" onClick={() => void quote.refetch()}>{ui("重新查询")}</button></p>}
      {submit.error && !receipt && <p role="alert">{submit.error.message}</p>}
      {receipt && <p role="status">{ui("新任务 #{0}", [receipt.id])} · {receipt.error || ui(receipt.status === "available" ? "已保存到仓库" : receipt.status === "processing" || receipt.status === "submitted" ? "正在渲染" : "请查看任务回执")}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="rounded border px-3 py-1.5" onClick={onClose}>{ui(receipt || submit.isPending ? "关闭" : "取消")}</button>
        {terms && !receipt && <button type="button" className="rounded bg-primary px-3 py-1.5 text-primary-foreground disabled:opacity-40"
          disabled={submit.isPending || quote.isFetching || quote.isError} onClick={() => void confirm()}>
          {ui(submit.isPending ? "正在提交…" : "确认重新渲染")} · {formatCny(fromYuan(terms.estimatedCny))}</button>}
      </div>
    </DialogContent>
  </Dialog>;
}
