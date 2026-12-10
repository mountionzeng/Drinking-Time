import React, { createContext, Fragment, useContext, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { bookFieldStart, characterRect, pointAt, selectBookOffsets } from "./useBookTextRange";
import type { FrameAnchor } from "./bookFrameAnchor";
import { BookMotionTextEditor, motionTextOffset, motionTextPoint, type MotionTextEditing } from "./BookMotionTextEditor";

export const FRAME_DRAG_TYPE = "application/x-book-frame";
export type InlineFrame = {id:string; offset:number; replace?:number; chip:ReactNode};
export const BookFrameTextContext = createContext<{
  frames: ReadonlyMap<string, InlineFrame[]>;

  dragging(): string | null;
  drop(id: string, anchor: FrameAnchor): void;
} | null>(null);

export function inlineFrameText(text:string, start:number, frames:InlineFrame[]) {
  let cursor = 0;
  const result:ReactNode[] = [];
  function segment(end:number) {
    const from = cursor;
    cursor = end;
    return <span key={"words:"+from+":"+end} data-frame-words={start+from}>{text.slice(from,end)}</span>;
  }
  for (const frame of [...frames].sort((a,b)=>a.offset-b.offset)) {
    const end = Math.max(0, Math.min(text.length, frame.offset-start));
    if (cursor < end) result.push(segment(end));
    result.push(<Fragment key={frame.id}>{frame.chip}</Fragment>);
    cursor = Math.max(cursor, Math.min(text.length, end + (frame.replace ?? 0)));
  }
  result.push(segment(text.length));
  return result;
}

function visibleOffset(element: HTMLElement, x:number, y:number) {
  const doc = element.ownerDocument;
  const pos = doc.caretPositionFromPoint?.(x,y);
  const range = pos ? null : doc.caretRangeFromPoint?.(x,y);
  const node = pos?.offsetNode ?? (range && range.startContainer);
  const motion = element.querySelector<HTMLElement>("[data-book-motion-editor]");
  if (node && motion?.contains(node)) return Number(motion.dataset.bookTextStart) + motionTextOffset(motion, node, pos?.offset ?? range!.startOffset);
  const words = node && (node.nodeType === Node.TEXT_NODE ? node.parentElement : node as Element)?.closest<HTMLElement>("[data-frame-words]");
  if (words && element.contains(words)) return Number(words.dataset.frameWords) + (pos?.offset ?? (range && range.startOffset) ?? 0);
}

export function BookFrameText({id, text, start, style, children, motionEditing}:{
  id:string; text:string; start:number; style:CSSProperties; children:ReactNode; motionEditing?: MotionTextEditing;
}) {
  const scope = useContext(BookFrameTextContext);
  const [editing, setEditing] = useState(false);
  const caret = useRef<HTMLSpanElement>(null);
  const root = useRef<HTMLDivElement>(null);
  if (!scope) return children;
  const frames = scope.frames.get(id) ?? [];
  const direct = frames.length > 0 ? motionEditing : undefined;
  const show = frames.length > 0 && !editing;
  function readOffset(x:number, y:number) {
    const element = root.current;
    if (!element) return;
    if (direct || show) return visibleOffset(element,x,y);
    const field = element.querySelector("textarea");
    if (field) return pointAt(field,x,y).offset;
  }
  function validDrag(event:DragEvent) {
    return scope?.dragging() && event.dataTransfer.types.includes(FRAME_DRAG_TYPE);
  }
  function showCaret(offset:number) {
    const element = root.current, marker = caret.current;
    if (!element || !marker) return;
    let rect: DOMRect | undefined;
    const motion = element.querySelector<HTMLElement>("[data-book-motion-editor]");
    if (motion) {
      const range = motion.ownerDocument.createRange();
      range.setStart(...motionTextPoint(motion, offset - start)); range.collapse(true);
      rect = range.getBoundingClientRect();
    } else if (show) {
      for (const run of Array.from(element.querySelectorAll<HTMLElement>("[data-frame-words]"))) {
        const relative = offset - Number(run.dataset.frameWords);
        const node = run.firstChild;
        if (!node || relative<0 || relative>(node.textContent?.length ?? 0)) continue;
        const range = element.ownerDocument.createRange();
        range.setStart(node,relative); range.collapse(true);
        rect = range.getBoundingClientRect(); break;
      }
    } else {
      const field = element.querySelector("textarea");
      if (field) rect = characterRect(field,offset-bookFieldStart(field));
    }
    marker.hidden = !rect?.height;
    if (!rect?.height) return;
    const outer = element.getBoundingClientRect();
    Object.assign(marker.style,{left:(rect.left-outer.left)+"px",top:(rect.top-outer.top)+"px",height:rect.height+"px"});
  }
  return <div ref={root} className="relative h-full"
    onDragOver={event=>{
      if (!validDrag(event)) return;
      event.preventDefault(); event.dataTransfer.dropEffect = "move";
      const offset = readOffset(event.clientX,event.clientY);
      if (offset!=null) showCaret(offset); else if (caret.current) caret.current.hidden=true;
    }} onDragLeave={()=>{if (caret.current) caret.current.hidden=true;}}
    onDrop={event=>{
      if (caret.current) caret.current.hidden=true;
      if (!validDrag(event)) return;
      event.preventDefault(); event.stopPropagation();
      const frameId = event.dataTransfer.getData(FRAME_DRAG_TYPE);
      const offset = readOffset(event.clientX,event.clientY);
      if (offset != null && frameId === scope.dragging()) scope.drop(frameId,{moduleId:id,offset});
    }}>
    <span ref={caret} hidden aria-hidden="true" className="pointer-events-none absolute z-20 w-0.5 bg-primary"/>
    {direct ? <BookMotionTextEditor id={id} text={text} start={start} style={style} frames={frames} editing={direct}/> : <>{show && <div data-frame-prose={id} data-book-frame-preview={id}
      className="cursor-text whitespace-pre-wrap break-words px-1" style={style}
      onClick={event=>{
        if ((event.target as HTMLElement).closest("button,[data-book-frame]")) return;
        const offset = readOffset(event.clientX,event.clientY) ?? start;
        const field = root.current?.querySelector("textarea");
        field?.focus(); if (field) selectBookOffsets(field,offset);
      }}>{inlineFrameText(text,start,frames)}</div>}
    <div className={show ? "sr-only" : "h-full"} onFocus={event=>{if(event.target instanceof HTMLTextAreaElement)setEditing(true);}}
      onBlur={event=>{if(event.target instanceof HTMLTextAreaElement)setEditing(false);}}>{children}</div></>}
  </div>;
}

