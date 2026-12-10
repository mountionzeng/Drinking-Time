import { useEffect, useState } from "react";
import { MediaPlayer } from "@/components/ui/media-player";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { BOOK_TAIL_DISSOLVE_SECONDS, BOOK_TAIL_PUSH_SECONDS, type WarehouseVideoSequenceInput } from "@shared/warehouseVideoSequence";
import { fromYuan } from "@shared/computeMoney";
import { X } from "lucide-react";
import { toast } from "sonner";
import { useBookModuleActions } from "./bookModuleActions";
import { referenceBookPictureForEdit } from "./bookMediaSession";
import { BookRenderAdoption } from "./BookRenderAdoption";
import { BookVideoRetryButton } from "./BookVideoRetryButton";
import { BookSequenceRecovery } from "./BookSequenceRecovery";

export function BookCutRecovery(props: Omit<Parameters<typeof BookSequenceRecovery>[0], "renderAlternative">) {
  return <BookSequenceRecovery {...props} renderAlternative={(input, id) =>
    <BookCutModelConfirmation input={input} placements={[]} boundRequestId={id} />} />;
}

export function BookMotionReview({storyId,takeId}:{storyId:number;takeId:number}) {
  const review=trpc.warehouseVideoSequence.reviewMotion.useQuery({storyId,takeId},{staleTime:300000,retry:false,refetchOnWindowFocus:false});
  return <>{review.data?.map(note=><p key={note} role="status">{note}</p>)}</>;
}

export function BookCutModelConfirmation({ input, placements, beats, transitions, onReady, receiptKey, superseded, planRoot, onSubmitting, boundRequestId }: {
  input: WarehouseVideoSequenceInput;
  placements: readonly {imageId?:number;url:string;blockId?:string}[];
  beats?: readonly {camera:string;performance:string;ending:string}[];
  transitions?: readonly {from:number;to:number;start:number;end:number;openingCut:boolean}[];
  onReady?(): void;
  receiptKey?: string;
  boundRequestId?: string;
  superseded?:boolean;
  planRoot?:string;
  onSubmitting?(busy:boolean):void;
}) {
  const { mutate: quoteModel, data: quote, error: quoteError } = trpc.warehouseVideoSequence.quote.useMutation();
  const submit = trpc.warehouseVideoSequence.submit.useMutation();
  const { mutate: refreshModel } = trpc.creationAgent.refreshShotVideoStatus.useMutation();
  const balance = trpc.computeAccount.balance.useQuery(undefined, { enabled: quote?.requiresBalance === true });
  const [take, setTake] = useState<RouterOutputs["warehouseVideoSequence"]["submit"]["take"]>();
  const [removed, setRemoved] = useState<number[]>([]);
  const key = JSON.stringify(input);
  const quoted = quote;
  // Same confirmed quote resolves to the same server receipt across reloads and tabs.
  const fingerprint = quoted?.fingerprint;
  const quoteRequestId = boundRequestId ?? (fingerprint && [
    fingerprint.slice(0,8), fingerprint.slice(8,12), "4" + fingerprint.slice(13,16),
    "8" + fingerprint.slice(17,20), fingerprint.slice(20,32),
  ].join("-"));
  // A saved chat card continues to resolve its original order after a book or editor update.
  const [savedOrder, setSavedOrder] = useState<string | null>(() => {
    try { return receiptKey ? localStorage.getItem(receiptKey) : null; } catch { return null; }
  });
  const requestId = savedOrder || quoteRequestId;
  const recovery = trpc.warehouseVideoSequence.status.useQuery(
    { storyId: input.storyId, requestId: requestId ?? "" }, { enabled: Boolean(requestId), retry: false },
  );
  const current = take ?? recovery.data?.take;
  useEffect(() => {
    if (!current || !receiptKey || !requestId) return;
    try { localStorage.setItem(receiptKey,requestId); } catch { /* The open card still has its receipt. */ }
    setSavedOrder(requestId);
  }, [current?.id,receiptKey,requestId]);
  const canSubmit = recovery.isSuccess && !recovery.isFetching && requestId === quoteRequestId;
  const confirmationReady = Boolean(quote && (recovery.isSuccess || recovery.isError) || quoteError);
  useEffect(() => {
    if (confirmationReady) onReady?.();
  }, [confirmationReady,onReady]);
  useEffect(() => {
    quoteModel(input);
  }, [key, quoteModel]);
  useEffect(() => {
    if (!current || !["submitted","processing"].includes(current.status)) return;
    const timer = window.setInterval(() => refreshModel({takeId:current.id}, {
      onSuccess: result => { if (result.status === "ok") setTake(result.take); },
    }), 5000);
    return () => window.clearInterval(timer);
  }, [current?.id,current?.status,refreshModel]);
  const insufficient = quoted?.requiresBalance &&
    (balance.data?.availableMinor ?? 0) < fromYuan(quoted.totalCny);
  function confirm() {
    if (superseded || !quoted || !requestId || removed.length || insufficient || current || submit.isPending || !canSubmit) return;
    onSubmitting?.(true);
    submit.mutate({...input,requestId,planRoot,fingerprint:quoted.fingerprint,
      costConfirmation:{accepted:true,estimatedCny:quoted.totalCny}}, {
      onSettled: () => onSubmitting?.(false),
      onSuccess: result => setTake(result.take),
      onError: () => { void recovery.refetch(); },
    });
  }
  function editImage(imageId: number, url: string, label: string) {
    const editor = useBookModuleActions.getState().session;
    const placement = placements.find(frame => frame.imageId === imageId && frame.url === url);
    try {
      if (placement?.blockId && editor?.storyId === input.storyId && editor.chapterId === input.bookCut?.chapterId && editor.editPicture) {
        editor.editPicture({blockId:placement.blockId,imageId,url});
      } else referenceBookPictureForEdit(input.storyId,{imageId,imageUrl:url,label});
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "暂时无法打开这张图。");
    }
  }
  const previousTail = input.bookCut?.previousTail;
  const revision = input.bookCut?.revision;
  const zoomSeconds = revision?.pushBeforeDissolve ? BOOK_TAIL_PUSH_SECONDS : 0;
  const seconds = input.bookCut?.durationSec ?? quoted?.totalSeconds;
  return <section aria-label="模型渲染确认" data-chat-result-preview={previousTail || input.bookCut?.fromSelection ? "" : undefined} className="mt-2 space-y-2 rounded-md border p-2 text-xs">
    {!input.bookCut?.coverageFrames && !input.bookCut?.fallbackFromTakeId && <><p className="font-medium">{revision ? "模型渲染方案 · 修改版" : "模型渲染方案"}</p>
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {previousTail && <div className="flex items-center gap-2">
        <img className="size-8 rounded-md object-contain" alt="上一镜实际尾帧"
          src={`/api/video-frames/${previousTail.takeId}?atSec=${previousTail.endSec.toFixed(3)}&before=1`} />
        <p>0 秒 · 上一镜实际尾帧<span className="block text-muted-foreground">#{previousTail.takeId} · 源视频 {previousTail.endSec} 秒</span></p>
      </div>}
      {input.imageIds.map((id,index) => {
        const label = transitions ? "第 "+(index+1)+" 张" : index === 0 ? "开场画面" :
          input.bookCut?.fromSelection ? "硬切后的画面" : "切换与结束画面";
        const time = transitions ? (transitions[index]?.start ?? seconds)+" 秒" : index === 0 ? `${previousTail ? Number((BOOK_TAIL_DISSOLVE_SECONDS + zoomSeconds).toFixed(1)) : 0}–${input.segmentSeconds} 秒` : `${input.segmentSeconds}–${seconds} 秒`;
        const url = quoted?.images.find(frame => frame.id === id)?.imageUrl ??
          placements.find(frame => frame.imageId === id)?.url;
        return <div key={id} className="flex min-w-0 items-center gap-2">
          {removed.includes(id) ? <button type="button" className="grid size-8 shrink-0 place-items-center rounded-md border border-dashed text-[10px] text-muted-foreground hover:bg-muted"
            aria-label={`恢复${label}`} onClick={() => setRemoved(ids => ids.filter(value => value !== id))}>恢复</button> :
            <div className="relative size-8 shrink-0">
              {url && <button type="button" className="block size-8 overflow-hidden rounded-md focus-visible:ring-2"
                aria-label={`在聊聊修改${label}`} onClick={() => editImage(id,url,label)}>
                <img src={url} alt={label} className="size-8 object-cover" />
              </button>}
              {!current && !submit.isPending && <button type="button" aria-label={`移除${label}`}
                className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-background/95 shadow-sm hover:bg-muted"
                onClick={() => setRemoved(ids => [...ids,id])}><X className="size-3" aria-hidden="true" /></button>}
            </div>}
          <p className="text-muted-foreground">{time}<span className="block">{label}{input.bookCut?.fromSelection && ` #${id}`}</span></p>
        </div>;
      })}
      {input.bookCut?.sameSceneShot && placements[0] && <figure className="flex items-center gap-2">
        <span className="size-8 overflow-hidden rounded"><img src={placements[0].url} alt="后一段的近景首帧"
          className="size-8 object-cover" style={{transform:"scale("+1/0.7+")"}}/></span>
        <figcaption>{input.segmentSeconds}–{seconds} 秒 · 近景首帧 #{input.imageIds[0]}</figcaption>
      </figure>}
    </div>
    {beats && <ol aria-label="逐段运镜和人物动作" className="space-y-2">
      {beats.map((beat,index) => <li key={index}>
        <p className="font-medium">第 {index + 1} 段 · {transitions ? `${transitions[index].start}–${transitions[index].end}` : index === 0 ? `0–${input.segmentSeconds}` : `${input.segmentSeconds}–${seconds}`} 秒 {transitions && (transitions[index].openingCut ? `· #${transitions[index].from} 开场` : `· #${transitions[index].from} → #${transitions[index].to}`)}</p>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
          <dt className="text-muted-foreground">机位与方向</dt><dd>{beat.camera}</dd>
          <dt className="text-muted-foreground">人物动作</dt><dd>{beat.performance}</dd>
          <dt className="text-muted-foreground">结束画面</dt><dd>{beat.ending}</dd>
        </dl>
      </li>)}
    </ol>}
    {previousTail && <p>{zoomSeconds ? `从实际尾帧开始，先推近 ${zoomSeconds} 秒，再用 ${BOOK_TAIL_DISSOLVE_SECONDS} 秒叠化到第一张图。`
      : `开场前 ${BOOK_TAIL_DISSOLVE_SECONDS} 秒由本地叠化接入第一段。`}</p>}
    {revision && <p className="whitespace-pre-wrap">本轮动作 · {revision.request}</p>}
    {!transitions && <p>第 {input.segmentSeconds} 秒硬切，{input.bookCut?.sameSceneShot ? "同一场景收紧取景，继续人物动作。" : revision || input.bookCut?.fromSelection ? "第二张图开出后一段，结尾延续该画面里的动作。" : "最后落在第二张图的构图。"}</p>}
    <details><summary className="cursor-pointer">核对运镜和动作</summary><p className="mt-1 whitespace-pre-wrap">{input.bookCut?.edit && beats
      ? beats.map((beat,index)=>""+(index+1)+". "+[beat.camera,beat.performance,beat.ending].join("。")).join("\n")
      : input.prompt}</p></details>
    </>}
    {quoted && <p>{input.bookCut?.coverageFrames ? input.bookCut.coverageFrames.length+" 段共 " : transitions ? transitions.length+" 段共 " : input.bookCut?.onlySegment ? `只渲染第 ${input.bookCut.onlySegment} 段 · ` : "两段共 "}{quoted.totalSeconds} 秒 · 报价 ¥{quoted.totalCny.toFixed(2)}
      {input.bookCut?.fromSelection && quoted.segmentCosts?.length > 1 && <span className="block text-muted-foreground">
        {quoted.segmentCosts.map((cost,i)=>`第 ${i+1} 段 ${quoted.durations[i]} 秒 ¥${cost.toFixed(2)}`).join(" + ")}
      </span>}</p>}
    {input.bookCut?.edit?.keepFromTakeId && <p>沿用原片 #{input.bookCut.edit.keepFromTakeId} 的{input.bookCut.onlySegment===2 ? "前" : "后"}半段，合成 {seconds} 秒候选。</p>}
    {superseded && !current && <p role="status">后面的消息已更新本次方案。</p>}
    {insufficient && <p role="status">当前可用算力不足，模型任务尚未提交。</p>}
    {removed.length > 0 && <p role="status">本次方案需要全部 {input.imageIds.length} 张图。可恢复移除的图，或在书稿换图后重新制作。</p>}
    {!quoted && !quoteError && <p role="status">正在核对图位和模型报价…</p>}
    {quoteError && !current && <p role="alert">{quoteError.message}{" "}
      <button type="button" className="underline" onClick={() => quoteModel(input)}>重新报价</button></p>}
    {recovery.isError && <p role="alert">暂时读不到原任务状态。<button type="button" className="underline" onClick={() => void recovery.refetch()}>重新查询</button></p>}
    {!current && !superseded && quoted && <button type="button" data-chat-result-action={previousTail || input.bookCut?.fromSelection ? "" : undefined} className="rounded-md bg-primary px-2 py-1 text-primary-foreground disabled:opacity-50"
      disabled={Boolean(removed.length || insufficient || submit.isPending || !canSubmit)} onClick={confirm}>
      {submit.isPending ? "正在提交…" : input.bookCut?.fallbackFromTakeId ? `确认用万相渲染 · ¥${quoted.totalCny.toFixed(2)}` : "确认渲染"}
    </button>}
    {submit.isError && !current && <div role="alert">
      <p>这次提交没有返回订单。先查询提交记录，再决定是否重试。{" "}
        <button type="button" className="underline" disabled={recovery.isFetching} onClick={() => void recovery.refetch()}>查询提交记录</button></p>
      {recovery.isSuccess && !recovery.isFetching && !recovery.data.take && <p>当前未查到这笔订单，可以按原报价再次确认。</p>}
      <details><summary className="cursor-pointer">查看提交详情</summary>{submit.error.message}</details>
    </div>}
    {current?.status === "submitted" && <p role="status">{input.bookCut?.onlySegment ? "正在提交第 "+input.bookCut.onlySegment+" 段" : "正在提交模型任务"} · #{current.id}</p>}
    {current?.status === "processing" && <p role="status">模型已受理，正在渲染 · #{current.id}</p>}
    {current && (current.status==="unfollowable" || current.status==="timeout" || current.status==="failed")
      ? <BookCutRecovery key={current.id} storyId={input.storyId} takeId={current.id} uncertain={current.status!=="failed"}
          input={input} superseded={superseded} onUpdate={setTake}/>
      : current?.errorMessage && <p role="alert" className="whitespace-pre-line">{current.errorMessage}</p>}
    {!superseded && current?.status==="failed" && <BookVideoRetryButton storyId={input.storyId} take={current} hasFeedback/>}
    {current?.status === "available" && current.videoUrl && <>
      <p role="status">模型渲染已完成 · #{current.id}</p>
      <MediaPlayer kind="video" controls playsInline src={current.videoUrl} className="max-h-56 w-full" />
      {input.bookCut && <BookRenderAdoption storyId={input.storyId} stableShotId={current.stableShotId} takeId={current.id}/>}
      {transitions && <BookMotionReview storyId={input.storyId} takeId={current.id}/>}
    </>}
  </section>;
}
