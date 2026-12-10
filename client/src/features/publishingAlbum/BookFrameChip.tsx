import { createContext, useContext, useEffect, useRef, useState, type DragEvent } from "react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { STORY_TIMELINE_FPS } from "@shared/storyMaterial";
import type { RouterOutputs } from "@/lib/trpc";
import { ImageIcon } from "lucide-react";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import type { MotionPicture } from "./bookMotionPictures";
import { displayedBookFrame } from "./bookVideoFrames";
import { PictureCharacterChips } from "./BookCharacterReview";
import ImageRefToggleButton from "../storyAgent/views/ImageRefToggleButton";
import { useStorySpine } from "../storyAgent/spine/storySpine";
import { useBookPictureFocus } from "./bookPictureNavigation";

type PictureShot = RouterOutputs["chapters"]["shotPictures"][number] & {
  durationFrames?: number;
  placements?: { blockId: string; url: string; imageId?: number; name?: string; authoredAtFrame?: number; atFrame?: number }[];
};

export const BookFrameCatalog = createContext<readonly PictureShot[]>([]);

export type BookPictureChatSource = { blockId?: string; url: string; imageId?: number };

export function MotionPictureChip({ picture, onOpen, onEditImage, chapterId, currentEdition, compact }: {
  picture: MotionPicture; onOpen?: () => void; onEditImage?(source: BookPictureChatSource): void; chapterId?: number; currentEdition?:boolean; compact?:boolean;
}) {
  const ui = useUiText();
  const storyId = useStorySpine(state => state.activeStoryId);
  const catalog = useContext(BookFrameCatalog);
  const shot = currentEdition && chapterId === undefined ? undefined :
    catalog.find(s => s.moduleId === picture.shotId && (chapterId === undefined || s.chapterId === chapterId));
  const epoch = useStorySpine(s => s.storyScopeEpoch);
  const focus = useBookPictureFocus(s => s.at?.storyId === storyId && s.at?.epoch === epoch &&
    s.at.chapterId === shot?.chapterId && s.at.moduleId === picture.moduleId ? s.at : null);
  const cue = useRef<HTMLButtonElement & HTMLSpanElement>(null);
  useEffect(() => {
    if (!focus) return;
    const frame = requestAnimationFrame(() => {
      if (cue.current?.getClientRects().length) cue.current.scrollIntoView({block:"center",inline:"nearest"});
    });
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  const slot = currentEdition && chapterId ? shot?.plan?.find(slot=>slot.moduleId===picture.moduleId) : undefined;
  const placedUrl = slot ? slot.url : picture.url;
  const {url, displayed, isCandidate} = displayedBookFrame(shot, picture.partIds, placedUrl);
  const label = picture.beat || picture.description;
  const reference = storyId && displayed ? <ImageRefToggleButton showLabel storyId={storyId} imageId={displayed.id}
    imageUrl={displayed.url} label={label || displayed.name}/> : null;
  const hint = ui(isCandidate ? "候选图，尚未采用" : url ? "画面内容" : "渲染成画面");
  const caption = compact ? ui("第 {0} 张",[picture.number]) : label.trim() || hint;
  const thumbnail = url && <img src={url} alt={displayed ? hint+" #"+displayed.id : hint} loading="lazy" draggable={false} className="h-8 max-w-16 shrink-0 rounded-sm object-contain"/>;
  const edit = url && onEditImage ? <button type="button" aria-label={ui("在对话中编辑第 {0} 张图片",[picture.number])}
    data-book-edit-image data-book-cut-picture={picture.placementId} data-thumbnail-preview-own className="ml-1 inline-flex shrink-0 rounded align-middle focus-visible:outline"
    onClick={event => {
      event.stopPropagation();
      const placements = shot?.placements?.filter(p => p.url === placedUrl);
      const blockId = placedUrl && (placements?.length === 1 ? placements[0].blockId : picture.placementId) || undefined;
      onEditImage({ blockId, url, imageId: displayed ? displayed.id : undefined });
    }}>{thumbnail}</button> : null;
  const contents = <>{url ? (edit ? null : thumbnail) :
    <ImageIcon aria-hidden="true" size={15} className="shrink-0 text-muted-foreground"/>}<span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{isCandidate && <small className="mr-1 text-muted-foreground">{ui("候选图")}</small>}{caption}</span></>;
  const style = "mx-1 inline-flex max-w-[min(36em,calc(100%_-_0.5rem))] items-center gap-1.5 rounded-md border border-[var(--panel-border)] bg-background px-2 py-1 align-middle text-left text-sm leading-snug";
  const activeStyle = focus ? " ring-2 ring-[var(--nayin-accent)]" : "";
  if (!onOpen) return <>{edit}<span ref={cue} data-book-picture-cue={picture.moduleId} data-book-cut-picture={picture.placementId} aria-current={focus ? true : undefined} className={style+activeStyle} title={label}>{contents}</span>{reference}</>;
  return <>{edit}<Tooltip><TooltipTrigger asChild><button type="button" ref={cue} aria-current={focus ? true : undefined} className={style + activeStyle + " min-w-0 hover:border-current focus-visible:outline"}
    data-book-picture-cue={picture.moduleId} data-book-cut-picture={picture.placementId} aria-label={hint + " · " + label} aria-haspopup="dialog"
    onKeyDown={event => { if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); event.stopPropagation(); } }}
    onClick={event => { event.stopPropagation(); onOpen(); }}>{contents}</button></TooltipTrigger>
    <TooltipContent collisionPadding={8} className="max-h-[var(--radix-tooltip-content-available-height)] max-w-[min(24rem,90vw)] overflow-y-auto whitespace-pre-wrap break-words">{label}</TooltipContent></Tooltip>
    {reference}<PictureCharacterChips chapterId={chapterId} moduleId={picture.moduleId} description={label}/></>;
}
const seconds = (frame: number) => String(Number((frame / STORY_TIMELINE_FPS).toFixed(3)));

type Props = {
  blockId: string; url: string; index: number; shotId?: string; name?: string;
  atFrame?: number; durationFrames?: number; usedFrames?: (number | undefined)[];
  onRemove?(): void; onTime?(frame: number | null): void; onEdit?(): void;
  onDragStart?(event:DragEvent):void; onDragEnd?():void; openTiming?:number; onTimingShown?():void;
  primary?:boolean; versions?: {id:number;name:string;url:string}[]; onVersion?(version:{id:number;url:string}):void;
};

export function BookFrameChip(props: Props) {
  const ui = useUiText();
  const catalog = useContext(BookFrameCatalog);
  const shot = catalog.find(s => s.moduleId === props.shotId);
  const placement = shot?.placements?.find(p => p.blockId === props.blockId && p.url === props.url);
  const choice = shot?.choices.find(c => c.url === props.url);
  const canTime = !props.shotId || placement?.imageId || choice || catalog.some(s=>s.choices.some(c=>c.url===props.url));
  const atFrame = placement && placement.authoredAtFrame === props.atFrame ? placement.atFrame : props.atFrame;
  const name = props.name ?? placement?.name ?? choice?.name;
  const label = !name ? "图 " + (props.index + 1) : /^V\d+$/.test(name) ? "图 " + (props.index + 1) + " · " + name : name;
  const timing = atFrame == null ? (props.primary || shot?.currentUrl===props.url && props.index===0 ? "主图" : "素材") : seconds(atFrame) + " 秒";
  const code = name?.match(/^(\d+) · V\d+$/)?.[1];
  const versions = (props.versions ?? shot?.choices)?.filter(c=>code && c.name.startsWith(code+" · V"));
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  function toggle(value: boolean) {
    setOpen(value); setError("");
    setDraft(atFrame == null ? "" : seconds(atFrame));
  }
  useEffect(()=>{ if(props.openTiming) { toggle(true); props.onTimingShown?.(); } },[props.openTiming]);
  function saveTime() {
    const frame = draft.trim() ? Math.round(Number(draft) * STORY_TIMELINE_FPS) : null;
    const duration = props.durationFrames ?? shot?.durationFrames;
    const occupied = props.usedFrames ?? shot?.placements?.filter(p=>p.blockId!==props.blockId).map(p=>p.atFrame);
    if (frame != null && (!Number.isSafeInteger(frame) || Number(draft) < 0 || frame > 108000 ||
      (duration != null && frame >= duration) || occupied?.includes(frame))) {
      setError("请选择镜头时长内尚未使用的时间点。"); return;
    }
    props.onTime?.(frame); toggle(false);
  }
  const thumbnail = <img src={props.url} alt="" loading="lazy" draggable={false} className="size-7 rounded object-contain"/>;
  const drag = { draggable: Boolean(props.onDragStart), onDragStart: props.onDragStart, onDragEnd: props.onDragEnd };
  return <span className="inline-flex shrink-0 self-start items-center rounded-md border bg-background text-[11px] leading-none text-foreground" data-book-frame={props.blockId}
    onKeyDown={e=>{
      if(props.onRemove && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && ["Delete","Backspace"].includes(e.key)) {
        e.preventDefault(); e.stopPropagation(); props.onRemove();
      }
    }}>
    {props.onEdit && <button type="button" data-book-edit-image data-book-image-ref={props.blockId} {...drag}
      aria-label={ui("在对话中编辑图片 {0}", [label])}
      className="shrink-0 rounded p-1 focus-visible:outline"
      onClick={e=>{e.stopPropagation();toggle(false);props.onEdit?.();}}>{thumbnail}</button>}
    <Popover open={open} onOpenChange={toggle}><PopoverTrigger asChild>
      <button type="button" data-book-image-ref={props.blockId} aria-label={label+"，"+timing}
        {...drag} title={props.onDragStart ? "拖到文字中间，设置画面出场位置" : undefined}
        className={"inline-flex items-center gap-1.5 rounded p-1 text-left focus-visible:outline"+(props.onDragStart ? " cursor-grab active:cursor-grabbing" : "")}>
        {!props.onEdit && thumbnail}
        <span className="whitespace-nowrap">{label}<small className="mt-1 block text-muted-foreground">{timing}</small></span>
      </button></PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8} className="z-[201] w-auto max-w-[calc(100vw-16px)] p-2 text-sm"
        onOpenAutoFocus={e=>e.preventDefault()}
        onKeyDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} onFocusCapture={e=>e.stopPropagation()}>
        <img src={props.url} alt={label} data-thumbnail-preview-own className="mx-auto max-h-[65dvh] max-w-full object-contain"/>
        {props.onTime && !canTime && <p className="mt-2">这张图仅作参考。加入本镜素材后可设置出场秒数。</p>}
        {props.onTime && canTime && <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={e=>{e.preventDefault();saveTime();}}>
          <label>出场（秒） <input type="number" min="0" step="any" placeholder="仅作素材" value={draft} onChange={e=>setDraft(e.target.value)} className="w-24 rounded border px-2 py-1"/></label>
          <button type="submit" className="rounded border px-2 py-1">保存</button>
        </form>}
        {error && <p role="alert">{error}</p>}
        {props.onVersion && versions && versions.length>1 && <label className="mt-2 block">图片版本 <select value={name}
          onChange={e=>{const v=versions.find(v=>v.name===e.target.value);if(v)props.onVersion?.(v);toggle(false);}}>
          {versions.map(v=><option key={v.id} value={v.name}>{v.name}</option>)}</select></label>}
        {props.onEdit && <button type="button" className="mt-2 underline" onClick={()=>{toggle(false);props.onEdit?.();}}>编辑图片</button>}
      </PopoverContent>
    </Popover>
    {props.onRemove && <button type="button" aria-label={"从本镜移除 "+label} title="从本镜移除"
      className="self-stretch rounded px-1.5 text-muted-foreground hover:text-destructive" onClick={e=>{e.stopPropagation();props.onRemove?.();}}>×</button>}
  </span>;
}
