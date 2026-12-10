import { MediaPlayer } from "@/components/ui/media-player";
import { useEffect, useRef } from "react";
import { trpc } from "@/lib/trpc";
import type { ChatMessage } from "@/features/storyAgent/types";
import type { PictureShot } from "./ShotPictureVersions";
import { BookCutModelConfirmation } from "./BookCutModelConfirmation";
import { BookRenderAdoption } from "./BookRenderAdoption";

type CutReceipt = {
  shotNo: number;
  takeId: number;
  previousTail?: { takeId: number; endSec: number };
  revision?: { request: string; pushBeforeDissolve: boolean };
} | { shotNo: number; frameNo: number };

export function bookCutReceipt(message: ChatMessage): CutReceipt | undefined {
  if (message.role !== "assistant" || !/^book-(production|action):/.test(message.id)) return;
  const [header, ...notes] = message.content.split("\n");
  const join = /^第 (\d+) 镜的衔接渲染计划 · 预览 #(\d+) · 上一镜 #(\d+) · (\d+(?:\.\d+)?) 秒$/u.exec(header);
  if (join) {
    const request = notes.join("\n").replace(/^修改要求：/u,"").trim();
    return {shotNo:Number(join[1]),takeId:Number(join[2]),
      previousTail:{takeId:Number(join[3]),endSec:Number(join[4])},
      ...(request ? {revision:{request,pushBeforeDissolve:/(?:推近|推进).{0,12}(?:叠化|叠加|过渡)/u.test(request)}} : {}),
    };
  }
  const saved = /^第 (\d+) 镜(?:的切换预览 #(\d+) 已可播放。|已渲染完成。可播放切换预览 #(\d+)，确认后再放回书稿。)$/u.exec(message.content);
  if (saved) return { shotNo: Number(saved[1]), takeId: Number(saved[2] ?? saved[3]) };
  const legacy = /^第 (\d+) 镜已选第 (\d+) 张作起始画面，请核对视频报价。$/u.exec(message.content);
  if (legacy) return { shotNo: Number(legacy[1]), frameNo: Number(legacy[2]) };
}

/** Route concrete feedback on the latest joined render into a revised quote. */
export function bookCutRevisionReply(text: string, messages: readonly ChatMessage[]) {
  const request = text.trim();
  if (request.length > 500 || /^(?:先)?确认(?:渲染|生成|下单)/u.test(request)) return;
  const timing = /前(?:几|三|[0-9]+)秒|后(?:几|五|[0-9]+)秒|开场|叠加|叠化|结尾|运镜/u;
  const revision = /修改|调整|更真实|再|多走|没(?:有)?做|推进|推近|加快|放慢/u;
  if (!timing.test(request) || !revision.test(request)) return;
  const previous = messages.findLast(message => {
    const receipt = bookCutReceipt(message);
    return receipt && "takeId" in receipt && receipt.previousTail;
  });
  if (previous) return previous.content.split("\n",1)[0] + "\n修改要求：" + request;
}

export function BookCutReceipt({ storyId, receipt, shots, content, onReady, offerModel }: {
  storyId: number;
  receipt: CutReceipt;
  shots: readonly PictureShot[];
  content: string;
  onReady(): void;
  offerModel: boolean;
}) {
  const shot = shots[receipt.shotNo - 1];
  const placement = shot && "frameNo" in receipt ? shot.placements[receipt.frameNo - 1] : undefined;
  const history = trpc.bookMedia.latestVideo.useQuery({
    storyId, chapterId: shot?.chapterId ?? 0, moduleId: placement?.blockId ?? "",
    imageId: placement?.imageId ?? 0, localCutHistory: true,
  }, { enabled: Boolean(placement?.imageId), retry: false });
  const submitted = trpc.storyAgent.storyVideoAssets.useQuery({ storyId }, {
    enabled: "takeId" in receipt, retry: false,
  });
  const take = "takeId" in receipt
    ? submitted.data?.find(video => video.id === receipt.takeId && video.provider === "local-ffmpeg")
    : history.data;
  const playableUrl = take?.status === "available" ? take.videoUrl : null;
  const ready = useRef(onReady);
  ready.current = onReady;
  useEffect(() => { if (playableUrl) ready.current(); }, [playableUrl]);
  if (!take || !playableUrl) return <p data-chat-message-text>{content}</p>;
  const plan = take.parameterSnapshot as { atSec?: number; sourceImageIds?: [number, number] } | null;
  const frames = plan?.sourceImageIds;
  const first = shot?.placements[0];
  const previousTail = "takeId" in receipt ? receipt.previousTail : undefined;
  const revision = "takeId" in receipt ? receipt.revision : undefined;
  return <div className="space-y-1" data-book-cut-receipt={take.id}>
    {previousTail ? <p data-chat-message-text>第 {String(receipt.shotNo).padStart(2,"0")} 镜 · {revision ? "核对修改后的渲染计划" : "核对衔接渲染计划"}</p> : <>
    <p data-chat-message-text>{"frameNo" in receipt ? `切换预览已完成 · #${take.id}` : content}</p>
    <p className="text-xs text-muted-foreground">本地剪接预览 · 0 算力</p>
    {frames?.length === 2 && typeof plan?.atSec === "number" && take.durationSec && <p className="text-xs text-muted-foreground">
      0 秒 · #{frames[0]} 开场 → 第 {plan.atSec} 秒 · 硬切到 #{frames[1]} → 第 {take.durationSec} 秒 · 落在 #{frames[1]}
    </p>}
    <MediaPlayer kind="video" controls playsInline preload="none" src={playableUrl}
      aria-label={`第 ${String(receipt.shotNo).padStart(2,"0")} 镜切换预览 #${take.id}`}
      className="max-h-56 w-full rounded-md bg-black" />
    {take.stableShotId?.startsWith("book:") && <BookRenderAdoption storyId={storyId} stableShotId={take.stableShotId} takeId={take.id}/>}
    </>}
    {offerModel && shot && first && frames?.length === 2 && first.imageId === frames[0] &&
      typeof plan?.atSec === "number" && take.durationSec && take.prompt && take.stableShotId && (
      <BookCutModelConfirmation key={take.id + ":" + first.blockId}
        placements={shot.placements} onReady={previousTail ? onReady : undefined} input={{
        storyId, stableShotId:take.stableShotId, imageIds:frames, segmentSeconds:plan.atSec, prompt:take.prompt,
        bookCut:{chapterId:shot.chapterId,moduleId:first.blockId,durationSec:take.durationSec,sourceTakeId:take.id,previousTail,revision},
      }} />
    )}
  </div>;
}
