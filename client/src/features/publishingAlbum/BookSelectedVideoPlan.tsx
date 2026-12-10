import { trpc } from "@/lib/trpc";
import { useState } from "react";
import {bookMotionModels,bookMotionProfiles,isBookMotionProfile,type BookMotionProfile} from "@shared/bookMotionModels";
import type { ChatMessage } from "@/features/storyAgent/types";
import type { VideoTakeAsset } from "@shared/videoAsset";
import { MediaPlayer } from "@/components/ui/media-player";
import { BookRenderAdoption } from "./BookRenderAdoption";
import { BookCutModelConfirmation, BookMotionReview } from "./BookCutModelConfirmation";
import { selectedBookVideoSource, type BookVideoCard } from "./bookVideoChanges";
import { revisedBookBeat } from "@shared/warehouseVideoSequence";
export { selectedBookVideoSource } from "./bookVideoChanges";

export function isBookSelectedVideoRequest(text:string) {
  return !/不想|不要|先别|不做|暂不/u.test(text) &&
    /(?:开始|继续|制作|生成|渲染|做).{0,14}视频/u.test(text);
}

type ReceiptFields = Pick<VideoTakeAsset,"id"|"status"|"videoUrl"|"parameterSnapshot"|"stableShotId"|"createdAt">;
export function selectedBookVideoResults<T extends ReceiptFields>(messages:readonly ChatMessage[], takes:readonly T[]) {
  const cards = messages.flatMap(message => {
    const source = selectedBookVideoSource(message);
    return source ? [{message,source}] : [];
  }).sort((a,b) => b.message.timestamp-a.message.timestamp);
  const receipts = new Set(messages.filter(message=>message.role==="assistant").map(message=>message.id));
  const results = new Map<string,T>();
  for (const take of takes) {
    if (take.status!=="available" || !take.videoUrl) continue;
    const acknowledged=receipts.has(`warehouse-video-${take.id}-ready`);
    if (take.parameterSnapshot?.bookEditTurnId) {
      const edit=messages.find(row=>row.role==="assistant" && row.id.startsWith("book-video-edit:") && row.id.endsWith(":"+take.parameterSnapshot?.bookEditTurnId));
      if(edit && acknowledged) results.set(edit.id,take);
      continue;
    }
    const ids = take.parameterSnapshot?.selectedBookImageIds;
    if (!Array.isArray(ids)) continue;
    const matches = cards.filter(({message,source}) => message.timestamp <= Date.parse(take.createdAt) &&
      (!source.stableShotId || source.stableShotId === take.stableShotId) &&
      source.imageIds.length===ids.length && source.imageIds.every((id,i)=>ids.length===2 ? ids.includes(id) : ids[i]===id));
    const root=take.parameterSnapshot?.bookPlanRoot;
    const card=root ? matches.find(m=>m.message.id.endsWith(":"+root)) : acknowledged || ids.length>2 && matches.length===1 ? matches[0] : undefined;
    if (card && (results.get(card.message.id)?.id ?? 0) < take.id) results.set(card.message.id,take);
  }
  return results;
}

export function CompletedBookVideo({take}:{take:Pick<VideoTakeAsset,"id"|"storyId"|"stableShotId"|"durationSec"|"videoUrl"|"parameterSnapshot">}) {
  return <section data-chat-result-preview className="mt-2 space-y-1">
    <p role="status">模型渲染已完成 · #{take.id} · {take.durationSec} 秒</p>
    <MediaPlayer kind="video" controls playsInline src={take.videoUrl!} className="max-h-56 w-full" />
    <BookRenderAdoption storyId={take.storyId} stableShotId={take.stableShotId} takeId={take.id}/>
    {Array.isArray(take.parameterSnapshot?.selectedBookImageIds) && take.parameterSnapshot.selectedBookImageIds.length>2 &&
      <BookMotionReview storyId={take.storyId} takeId={take.id}/>}
    <p className="text-xs text-muted-foreground">可以在对话里继续改，例如“前半段保留，后半段改为……”。</p>
  </section>;
}

export function BookSelectedVideoPlan({storyId,imageIds,stableShotId,messageId,card,superseded,onReady}:{
  storyId:number;imageIds:number[];stableShotId?:string;messageId?:string;card?:BookVideoCard;superseded?:boolean;onReady():void;
}) {
  const plan = trpc.warehouseVideoSequence.planBookSelection.useQuery({storyId,imageIds,stableShotId},{retry:false});
  const baseId=card?.dirty ? card.base : undefined;
  const originals=trpc.storyAgent.storyVideoAssets.useQuery({storyId},{enabled:!!baseId,
    refetchOnWindowFocus:true,
    retry:2,
    refetchInterval:query => query.state.data?.some(t=>t.id===baseId && ["processing","submitted"].includes(t.status)) ? 3000 : false});
  const original=baseId ? originals.data?.find(t=>t.id===baseId) : undefined;
  const modelKey = ["book-cut-model",storyId,...imageIds].join(":");
  const [preferredModel,setModel] = useState<BookMotionProfile | "vidu" | undefined>(()=>{
    try {const saved=localStorage.getItem(modelKey);return isBookMotionProfile(saved) || saved==="vidu" ? saved : undefined;} catch {return undefined;}
  });
  const alternativeModel=preferredModel ?? bookMotionProfiles.find(id=>bookMotionModels[id].model===original?.model) ?? "vidu";
  if (plan.isError) return <p role="alert" data-chat-message-text>{plan.error.message}</p>;
  if (!plan.data) return <p role="status" data-chat-message-text>正在根据选中的 {imageIds.length} 张图核对分镜时间线…</p>;
  if (baseId && originals.isError) return <p role="alert" data-chat-message-text>新要求已保存。暂时读不到原片 #{baseId}，请稍后刷新查看报价。</p>;
  if (baseId && (originals.isLoading || original && ["processing","submitted"].includes(original.status)))
    return <p role="status" data-chat-message-text>新要求已保存。原单 #{baseId} 回传后，将沿用另一段并更新报价。你可以继续修改。</p>;
  if (baseId && original?.status!=="available") return <p role="status" data-chat-message-text>暂时无法从原片 #{baseId} 取出要保留的一段。新要求已保存，可恢复原片后刷新，或在对话中说明整镜的改法。</p>;
  const {input,frames,beats,shotNo,title,proposedTiming,transitions} = plan.data;
  const edited=card?.turnId && input.bookCut ? {...input,bookCut:{...input.bookCut,
    onlySegment:card.base && card.dirty ? card.dirty : undefined,
    edit:{turnId:card.turnId,directions:card.directions,keepFromTakeId:original?.status==="available" ? baseId : undefined}}} : input;
  const model = edited.bookCut?.onlySegment ? alternativeModel : "vidu";
  const selected = model==="vidu" ? edited : {...edited,motionProfile:model};
  return <div className="space-y-1">
    <p data-chat-message-text>第 {String(shotNo).padStart(2,"0")} 镜 · {title}</p>
    {proposedTiming && !transitions && <p className="text-xs text-muted-foreground">建议在第 {input.segmentSeconds} 秒切换，确认前可核对顺序。</p>}
    {transitions ? <p className="text-xs">视频模型 · Vidu {transitions.some(t=>t.openingCut) ? "Q2 Pro Fast 开场，" : ""}Q2 Turbo 首尾帧衔接</p> : <label className="text-xs">视频模型 <select aria-label="本镜视频模型" value={model} onChange={e=>{
      const id=e.target.value;
      if(id==="vidu" || isBookMotionProfile(id)) {
        setModel(id);
        try {localStorage.setItem(modelKey,id);} catch { /* selection still applies to this session */ }
      }
    }}>
      <option value="vidu">Vidu Q2 Pro Fast · 720p</option>
      {edited.bookCut?.onlySegment && bookMotionProfiles.map(id=><option key={id} value={id}>{bookMotionModels[id].label} · 302 · 480p</option>)}
    </select></label>}
    <BookCutModelConfirmation key={JSON.stringify([messageId,transitions ? input : selected])} planRoot={card?.root} superseded={superseded} receiptKey={messageId && ["book-cut-order",storyId,messageId,transitions ? "sequence" : model].join(":")} input={transitions ? input : selected} transitions={transitions} placements={frames} beats={beats.map((beat,index)=>revisedBookBeat(beat,card?.directions[index]))} onReady={onReady} />
  </div>;
}
