import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { trpc } from "@/lib/trpc";
import { reviewedVideoRetryProfile } from "@shared/bookMotionModels";
import { formatCny, fromYuan } from "@shared/computeMoney";

type RetryTake = Parameters<typeof reviewedVideoRetryProfile>[0] & { id: number; storyId: number };

export function BookVideoRetryButton({ take, storyId }: { take: RetryTake; storyId: number }) {
  const [open, setOpen] = useState(false);
  const ui = useUiText();
  if (take.storyId !== storyId || !reviewedVideoRetryProfile(take)) return null;
  return <span onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <button type="button" className="rounded border border-primary/50 px-2 py-1 text-xs text-primary hover:bg-primary/10"
      onClick={() => setOpen(true)}>{ui("换模型重新渲染")}</button>
    {open && <RetryDialog key={storyId + ":" + take.id} storyId={storyId} takeId={take.id} onClose={() => setOpen(false)} />}
  </span>;
}

function RetryDialog({ storyId, takeId, onClose }: { storyId: number; takeId: number; onClose(): void }) {
  const ui = useUiText();
  const target = { storyId, takeId };
  const quote = trpc.bookMedia.quoteVideoRetry.useQuery(target, { retry: false, refetchOnMount: "always",
    refetchInterval: query => ["submitted", "processing"].includes(query.state.data?.receipt?.status ?? "") ? 5000 : false });
  const submit = trpc.bookMedia.submitVideoRetry.useMutation({ retry: false });
  const utils = trpc.useUtils();
  const locked = useRef(false);
  const terms = quote.data;
  const receipt = terms?.receipt ?? submit.data?.take;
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
      <DialogHeader><DialogTitle>{ui("换模型重新渲染")}</DialogTitle>
        <DialogDescription>{ui("原任务 #{0}", [takeId])}</DialogDescription></DialogHeader>
      {terms && <div className="space-y-2 text-sm">
        <p className="font-medium">{ui("第 {0} 镜", [String(terms.shotNo).padStart(2, "0")])} · {terms.title}</p>
        <p>{terms.previousModel} → 302 · {terms.model}</p>
        <p>{ui("首图 #{0} · {1} 秒 · 480p", [terms.imageId, terms.durationSec])}</p>
        <details><summary className="cursor-pointer text-muted-foreground">{ui("查看原运镜要求")}</summary>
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
