import { useEffect, useRef, useState, type HTMLAttributes } from "react";
import { createPortal } from "react-dom";

export const THUMBNAIL_PREVIEW_DELAY_MS = 550;

export function previewRect(anchor: Pick<DOMRect, "left" | "right" | "top" | "bottom" | "width" | "height">, aspect: number, width: number, height: number) {
  const gap = 12;
  const regions = [
    { x: anchor.right + gap, y: gap, w: width - anchor.right - 2 * gap, h: height - 2 * gap },
    { x: gap, y: gap, w: anchor.left - 2 * gap, h: height - 2 * gap },
    { x: gap, y: anchor.bottom + gap, w: width - 2 * gap, h: height - anchor.bottom - 2 * gap },
    { x: gap, y: gap, w: width - 2 * gap, h: anchor.top - 2 * gap },
  ];
  const [best] = regions.map(region => ({
    ...region,
    size: Math.min(region.w, region.h * aspect, 520, height * 0.72 * aspect),
  })).sort((a, b) => b.size - a.size);
  if (best.size <= 0) return;
  const previewWidth = best.size;
  const previewHeight = previewWidth / aspect;
  return {
    width: previewWidth,
    height: previewHeight,
    left: Math.max(best.x, Math.min(best.x + best.w - previewWidth, anchor.left + (anchor.width - previewWidth) / 2)),
    top: Math.max(best.y, Math.min(best.y + best.h - previewHeight, anchor.top + (anchor.height - previewHeight) / 2)),
  };
}

export function ThumbnailPreviewScope({ children, ...attributes }: HTMLAttributes<HTMLDivElement>) {
  const active = useRef<{ image: HTMLImageElement; trigger: Element; stillPointing: () => boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [preview, setPreview] = useState<{ src: string; style: NonNullable<ReturnType<typeof previewRect>> } | null>(null);
  const close = () => {
    window.clearTimeout(timer.current);
    active.current = null;
    setPreview(null);
  };
  function previewFor(image: HTMLImageElement) {
    const rect = image.getBoundingClientRect();
    if (!image.naturalWidth || rect.right <= 0 || rect.x >= innerWidth || rect.bottom <= 0 || rect.y >= innerHeight) return null;
    const style = previewRect(rect, image.naturalWidth / image.naturalHeight, innerWidth, innerHeight);
    return style ? { style, src: image.currentSrc || image.src } : null;
  }
  function schedule(image: HTMLImageElement, trigger: Element, stillPointing: () => boolean) {
    if (active.current?.image === image || image.closest("[data-thumbnail-preview-own],[data-book-photo-selecting],[data-picture-regions] [data-chat-image-id]") ||
        image.closest("[data-ref-key]") && !image.closest("[data-book-inline-preview]")) return;
    const rect = image.getBoundingClientRect();
    if (!image.closest("[data-thumbnail-trigger]") && (rect.width < 18 || rect.height < 18 || Math.max(rect.width, rect.height) > 320)) return;
    close();
    active.current = { image, trigger, stillPointing };
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      if (active.current?.image === image && image.isConnected && stillPointing()) setPreview(previewFor(image));
    }, THUMBNAIL_PREVIEW_DELAY_MS);
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    const onScroll = () => {
      const current = active.current;
      if (!current) return;
      if (!current.image.isConnected || !current.stillPointing()) close();
      else setPreview(preview => preview && previewFor(current.image));
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
  return <div {...attributes} data-thumbnail-preview-scope
    onPointerOverCapture={event => {
      if (event.pointerType !== "mouse" || event.buttons || !(event.target instanceof Element)) return;
      const trigger = event.target.closest("[data-thumbnail-trigger], [data-book-inline-preview] [data-ref-key]");
      const image = event.target instanceof HTMLImageElement ? event.target : trigger?.querySelector("img");
      if (image) {
        const anchor = trigger ?? image;
        schedule(image, anchor, () => anchor.matches(":hover"));
      }
    }}
    onPointerOutCapture={event => {
      const trigger = active.current?.trigger;
      if (trigger && event.target instanceof Node && trigger.contains(event.target) &&
          !(event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget))) close();
    }}
    onLoadCapture={event => {
      const current = active.current;
      if (current && current.image === event.target && timer.current === undefined && current.stillPointing()) setPreview(previewFor(current.image));
    }}
    onPointerDownCapture={() => { if (active.current) close(); }}
    onFocusCapture={event => {
      const target = event.target;
      if (!target.matches(":focus-visible")) return;
      const images = target.querySelectorAll("img");
      if (images.length === 1) schedule(images[0], target, () => document.activeElement === target);
    }}
    onBlurCapture={event => { if (active.current && event.target.contains(active.current.image)) close(); }}
    onDragStartCapture={() => { if (active.current) close(); }}>
    {children}
    {preview && createPortal(
      <div aria-hidden="true" data-testid="thumbnail-hover-preview" data-thumbnail-preview-own
        className="pointer-events-none fixed z-[300] overflow-hidden rounded-lg border border-border bg-background shadow-xl" style={preview.style}>
        <img src={preview.src} alt="" className="h-full w-full object-contain" />
      </div>, document.body)}
  </div>;
}
