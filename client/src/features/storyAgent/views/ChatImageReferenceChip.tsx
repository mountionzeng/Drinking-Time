import { pictureRegionLabel } from "@shared/chatPictureRegion";
import { useEffect, useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useUiLanguage } from "@/features/uiLanguage/UiLanguage";
import { useShotImageName } from "./shotImageNames";
import { X } from "lucide-react";

/** The original URL is used at both sizes; previewing never changes the reference. */
export function ChatImageReferenceChip({ imageId, imageUrl, onReference, onChooseBase, onRemove, note, caption, removeLabel, movable }: { imageId: number; imageUrl: string; note?: string; caption?: string; removeLabel?: string; movable?:boolean; onReference?: () => void; onChooseBase?: () => void; onRemove?: () => void }) {
  const { language } = useUiLanguage();
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelClose = () => clearTimeout(closeTimer.current);
  const closeSoon = () => { cancelClose(); closeTimer.current = setTimeout(() => setOpen(false), 120); };
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  const name = useShotImageName()(imageId);
  const label = name ?? `${language === "en" ? "Image" : "图片"} #${imageId}`;
  const selectImage = onChooseBase ?? onReference;
  const chip = <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <button type="button" aria-label={onChooseBase ? (language === "en" ? `Edit ${label}` : `修改${label}`) : onReference ? (language === "en" ? `Reference ${label} in chat` : `引用${label}到聊天`) : label}
        draggable={movable || undefined} data-ref-key={movable ? "image:"+imageId : undefined} data-region-note={movable ? note : undefined}
        style={movable ? {cursor:"grab",verticalAlign:"middle"} : undefined}
        onClick={selectImage ? event => { event.preventDefault(); setOpen(false); selectImage(); } : undefined} data-testid="chat-image-reference-chip" data-chat-image-id={imageId} data-thumbnail-trigger
        className="inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-md border border-border bg-muted/50 p-1 pr-2 text-[11px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        onPointerEnter={event => { if (event.pointerType === "mouse" && !event.currentTarget?.closest("[data-picture-regions],[data-thumbnail-preview-scope]")) { cancelClose(); setOpen(true); } }}
        onPointerLeave={closeSoon} onFocus={event => {
          cancelClose();
          const target = event.currentTarget;
          if (target.closest("[data-cue-slot]")) return;
          if (target.closest("[data-picture-regions]") ? !selectImage || target.matches(":focus-visible") : !target.closest("[data-thumbnail-preview-scope]")) setOpen(true);
        }} onBlur={closeSoon}>
        <img src={imageUrl} alt="" draggable={false} className="h-7 w-7 rounded object-contain" />
        <span className="max-w-[16ch] truncate">{note ? pictureRegionLabel(note, language === "en") : name ?? caption ?? label}</span>
      </button>
    </PopoverTrigger>
    <PopoverContent side="top" align="start" sideOffset={8} collisionPadding={12}
      aria-label={`${language === "en" ? "Preview" : "预览"} ${label}`}
      className="z-[200] w-[420px] max-w-[calc(100vw-24px)] p-2"
      onPointerEnter={cancelClose} onPointerLeave={closeSoon}
      onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}>
      <img src={imageUrl} alt={label} className="max-h-[55vh] w-full rounded object-contain" />
      <p className="mt-1 text-[11px] text-muted-foreground">{label}</p>
    </PopoverContent>
  </Popover>;
  if (!onRemove) return chip;
  return <span className="group/ref relative inline-flex shrink-0">{chip}
    <button type="button" aria-label={removeLabel ?? `从本次改图移除 ${name ?? "#"+imageId}`}
      className="absolute left-0 top-0 z-10 grid size-4 place-items-center rounded-full border bg-background text-foreground opacity-0 shadow-sm group-hover/ref:opacity-100 group-focus-within/ref:opacity-100 [@media(hover:none)]:opacity-100"
      onClick={onRemove}><X size={11} aria-hidden="true" /></button>
  </span>;
}
