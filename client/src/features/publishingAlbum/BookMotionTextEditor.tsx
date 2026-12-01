import { useLayoutEffect, useMemo, useRef, type ClipboardEvent, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { InlineFrame } from "./BookFrameText";

// The manuscript stores the author's words at a chip, never the button label.
export function motionSourceText(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? "";
  if (node instanceof HTMLElement) {
    if (node.dataset.frameSource !== undefined) return node.dataset.frameSource;
    if (node.tagName === "BR") return "\n";
  }
  let text = "";
  for (const child of node.childNodes) {
    // Native mobile edits can leave line wrappers or a caret placeholder at the end.
    if (child.nodeName === "BR" && !child.nextSibling && node.nodeType === 1) break;
    if (child.previousSibling && /^(DIV|P)$/.test(child.nodeName)) text += "\n";
    text += motionSourceText(child);
  }
  return text;
}

export function motionTextOffset(root: HTMLElement, node: Node, offset: number) {
  const range = root.ownerDocument.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, offset);
  return motionSourceText(range.cloneContents()).length;
}

function selectionIn(root: HTMLElement) {
  const selection = root.ownerDocument.getSelection();
  if (!selection?.rangeCount || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return;
  return [motionTextOffset(root, selection.anchorNode!, selection.anchorOffset),
    motionTextOffset(root, selection.focusNode!, selection.focusOffset)] as const;
}

export function motionTextPoint(root: HTMLElement, offset: number): [Node, number] {
  let remaining = Math.max(0, offset);
  for (const [i, child] of Array.from(root.childNodes).entries()) {
    const length = motionSourceText(child).length;
    if (child.nodeType === 3 && remaining <= length) return [child, remaining];
    if (remaining < length) return [root, i + Number(remaining > 0)];
    remaining -= length;
  }
  return [root, root.childNodes.length];
}

export function selectMotionText(root: HTMLElement, anchor: number, focus = anchor) {
  root.ownerDocument.getSelection()?.setBaseAndExtent(...motionTextPoint(root, anchor), ...motionTextPoint(root, focus));
}

export type MotionTextEditing = {
  label: string; disabled: boolean;
  change(value: string, caret: number): boolean;
  select(from: number, to: number): void;
  rangeKey?(event: KeyboardEvent<HTMLElement>): boolean;
  replaceRange?(text: string): boolean;
  range?: {start: number; end: number};
};

/** The browser owns the editable text nodes. React owns only the controls inside each atom. */
export function BookMotionTextEditor({ id, text, start, frames, style, editing }: {
  id: string; text: string; start: number; frames: InlineFrame[]; style: CSSProperties; editing: MotionTextEditing;
}) {
  const editor = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const ordered = [...frames].sort((a,b) => a.offset - b.offset);
  const keys = JSON.stringify(ordered.map(f => f.id));
  const atoms = useMemo(() => typeof document === "undefined" ? [] : (JSON.parse(keys) as string[]).map(() => {
    const atom = document.createElement("span");
    atom.contentEditable = "false";
    return atom;
  }), [keys]);

  function sync() {
    const root = editor.current;
    if (!root || composing.current) return;
    const nodes: (Node | string)[] = [];
    const sources: string[] = [];
    let cursor = 0;
    for (const [i, frame] of ordered.entries()) {
      const at = Math.min(text.length, Math.max(cursor, frame.offset - start));
      if (cursor < at) nodes.push(text.slice(cursor, at));
      cursor = Math.min(text.length, at + (frame.replace ?? 0));
      sources.push(text.slice(at, cursor));
      nodes.push(atoms[i]);
    }
    if (cursor < text.length) nodes.push(text.slice(cursor));
    const matches = nodes.length === root.childNodes.length && nodes.every((node,i) => typeof node === "string"
      ? root.childNodes[i].nodeType === 3 && root.childNodes[i].textContent === node : root.childNodes[i] === node);
    if (matches && atoms.every((atom,i) => atom.dataset.frameSource === sources[i])) return;
    const selection = root.ownerDocument.activeElement === root ? selectionIn(root) : undefined;
    atoms.forEach((atom,i) => { atom.dataset.frameSource = sources[i]; });
    if (!matches) root.replaceChildren(...nodes);
    if (selection) selectMotionText(root, ...selection);
  }
  useLayoutEffect(sync);
  useLayoutEffect(() => {
    const root = editor.current;
    if (!root || !editing.range || typeof Highlight === "undefined" || !globalThis.CSS?.highlights) return;
    const range = root.ownerDocument.createRange();
    range.setStart(...motionTextPoint(root, editing.range.start - start));
    range.setEnd(...motionTextPoint(root, editing.range.end - start));
    const highlight = CSS.highlights.get("book-text-range") ?? new Highlight();
    highlight.add(range);
    CSS.highlights.set("book-text-range", highlight);
    return () => {
      highlight.delete(range);
      if (!highlight.size) CSS.highlights.delete("book-text-range");
    };
  }, [editing.range, start, text]);

  function remember() {
    const root = editor.current;
    if (!root || root.ownerDocument.activeElement !== root || composing.current) return;
    const selection = selectionIn(root);
    if (selection) editing.select(Math.min(...selection), Math.max(...selection));
  }
  function changed(input?: string | null) {
    if (!editor.current || composing.current || editing.disabled) return;
    const root = editor.current;
    const value = motionSourceText(root);
    if (editing.replaceRange && input != null) {
      if (!editing.replaceRange(input)) sync();
    } else if (value === text || !editing.change(value, selectionIn(root)?.[1] ?? value.length)) sync();
  }
  function insert(value: string) {
    const root = editor.current, selection = root?.ownerDocument.getSelection();
    if (editing.disabled || !root || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;
    range.deleteContents();
    const node = root.ownerDocument.createTextNode(value.replace(/\r\n?/g, "\n"));
    range.insertNode(node);
    selection.collapse(node, node.length);
    changed();
  }
  function copy(event: ClipboardEvent<HTMLDivElement>, cut = false) {
    if (editing.replaceRange) return; // The manuscript handles multi-paragraph selections.
    const selection = event.currentTarget.ownerDocument.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!event.currentTarget.contains(range.commonAncestorContainer)) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", motionSourceText(range.cloneContents()));
    if (cut) insert("");
  }
  return <><div ref={editor} role="textbox" aria-label={editing.label} aria-multiline="true" aria-readonly={editing.disabled}
    data-book-motion-editor={id} data-book-text-id={id} data-book-frame-preview={id} data-book-text-start={start}
    contentEditable={editing.disabled ? false : "plaintext-only"} className="min-h-[1.6em] cursor-text whitespace-pre-wrap break-words px-1 outline-none [&::highlight(book-text-range)]:bg-[#b4d7ff]" style={style}
    onFocus={remember} onPointerUp={remember} onKeyUp={remember}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={event => { composing.current = false; changed(event.data); }}
    onInput={event => changed((event.nativeEvent as InputEvent).data)} onKeyDown={event => {
      if (event.target !== event.currentTarget || composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (editing.rangeKey?.(event)) return;
      if (event.key === "Enter") { event.preventDefault(); insert("\n"); }
    }}
    onPaste={event => { if (!editing.replaceRange) { event.preventDefault(); insert(event.clipboardData.getData("text/plain")); } }}
    onCopy={event => copy(event)} onCut={event => copy(event, true)}
  />{ordered.map((frame, i) => atoms[i] && createPortal(frame.chip, atoms[i], frame.id))}</>;
}
