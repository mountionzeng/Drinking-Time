import { X, Play } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { SelectionQuote } from "../types";

export function isWarehouseVideoReference(quote: SelectionQuote | null | undefined, storyId: number | null) {
  return !!storyId && quote?.storyId === storyId && quote.sourceType === "animatic-video" && !!quote.videoTakeId &&
    quote.sourceId === String(quote.videoTakeId) && quote.objectVersion === "video:" + quote.videoTakeId;
}

export function WarehouseVideoReference({ takeId, url, onClear }: {
  takeId: number; url?: string | null; onClear?: () => void;
}) {
  return <span data-warehouse-video-reference={takeId} className="inline-flex w-fit items-center gap-1 rounded-md border bg-background text-xs">
    <Popover><PopoverTrigger asChild><button type="button" className="inline-flex items-center gap-1.5 pr-1"
      aria-label={"预览引用的视频 #" + takeId}>
      <span className="relative grid size-8 place-items-center overflow-hidden rounded bg-muted">
        <img loading="lazy" alt="" src={`/api/video-frames/${takeId}?atSec=0.000`} className="size-full object-cover"/>
        <Play size={12} className="absolute rounded bg-black/60 text-white"/>
      </span>视频 #{takeId}
    </button></PopoverTrigger><PopoverContent className="w-72 p-2">
      {url ? <video controls playsInline preload="metadata" src={url} className="max-h-60 w-full object-contain"/> : <p>暂时无法读取这条视频。</p>}
    </PopoverContent></Popover>
    {onClear && <button type="button" aria-label={"移除视频引用 #" + takeId} className="p-1" onClick={onClear}><X size={13}/></button>}
  </span>;
}
