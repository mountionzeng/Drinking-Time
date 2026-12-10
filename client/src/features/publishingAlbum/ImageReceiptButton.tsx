import { useRef, useState } from "react";
import type { ImageReceiptAction } from "@shared/imageReceiptAction";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { trpc } from "@/lib/trpc";
import { storySpineStore } from "@/features/storyAgent/spine/storySpine";
import { WarehouseArchivedPreviewRetry } from "@/features/creationEditor/views/WarehouseArchivedPreviewRetry";
import { BookCompositionRetry } from "./BookCompositionRetry";

type Check = Extract<ImageReceiptAction, {kind:"check-composition" | "check-archived"}>;
function CheckReceipt({storyId, action}: {storyId:number; action:Check}) {
  const ui = useUiText();
  const utils = trpc.useUtils();
  const lock = useRef(false);
  const [message,setMessage] = useState("");
  async function check() {
    if (lock.current || storySpineStore.getState().activeStoryId !== storyId) return;
    lock.current = true;
    try {
      let complete: boolean;
      if (action.kind === "check-archived") {
        const result = await utils.client.storyAgent.recoverStoryboardImage.mutate({storyId,requestId:action.requestId});
        complete = result.status === "ok";
        await Promise.all([utils.artSystems.previewRead.invalidate({storyId}),utils.storyAgent.warehouseImageAttempts.invalidate({storyId})]);
      } else {
        const tasks = await utils.client.bookMedia.compositionHistory.query({storyId});
        const task = tasks.find(t => t.id === action.id);
        if (!task?.composition) throw new Error(ui("未找到原版插图方案。"));
        const result = await utils.client.bookMedia.refreshComposition.mutate({storyId,chapterId:task.chapterId,
          moduleIds:task.composition.sources.map(source => source.id),taskId:task.id});
        complete = result?.status === "succeeded";
        await utils.bookMedia.compositionHistory.invalidate({storyId});
      }
      if (complete) await utils.storyAgent.storyMaterialState.invalidate({storyId});
      setMessage(ui(complete ? "已生成 / Ready" : "已查询原任务，请核对最新回执。"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : ui("暂未取得进度"));
    } finally { lock.current = false; }
  }
  return <><button type="button" className="text-xs text-primary underline" title={ui("这个图位还有待核对的回执，请先查看原任务。")} onClick={()=>void check()}>{ui("查看进度")}</button>
    {message && <span role="status" className="text-xs">{message}</span>}</>;
}

export function ImageReceiptButton({storyId,action, label}: {storyId:number;action:ImageReceiptAction;label?:string}) {
  const ui = useUiText();
  const [opened,setOpened] = useState<{storyId:number;action:ImageReceiptAction}>();
  const selected = opened?.storyId === storyId ? opened.action : undefined;
  const close = () => setOpened(undefined);
  return <>
    {action.kind === "check-composition" || action.kind === "check-archived"
      ? <CheckReceipt storyId={storyId} action={action}/>
      : <button type="button" className="text-xs text-primary underline underline-offset-2"
          onClick={()=>setOpened({storyId,action})}>{ui(label ?? "重新渲染")}</button>}
    {selected?.kind === "retry-composition" && <BookCompositionRetry storyId={storyId} id={selected.id} onClose={close}/>}
    {selected?.kind === "retry-archived" && <WarehouseArchivedPreviewRetry storyId={storyId} offer={selected.offer} onClose={close}/>}
  </>;
}
