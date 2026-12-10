import { useEffect, useRef, type RefObject } from "react";
import { inlineImageToken } from "@shared/inlineChatImages";
import { readImagePrompt } from "./imageGenerationDraft";

const zones =
  "[data-book-message-drag], [contenteditable][data-book-inline-preview]";
const key = "application/x-book-picture";
type Location = {
  root: HTMLElement;
  range: Range;
  x: number;
  y: number;
  height: number;
};

// Serialize the caret through the same DOM reader that will serialize the message.
// A marker in a clone also preserves offsets inside wrapped text and multiline drafts.
function caretOffset(root: HTMLElement, range: Range) {
  let node = range.startContainer;
  const path: number[] = [];
  while (node !== root) {
    const parent = node.parentNode;
    if (!parent) return -1;
    path.unshift(Array.prototype.indexOf.call(parent.childNodes, node));
    node = parent;
  }
  const clone = root.cloneNode(true) as HTMLElement;
  const at = path.reduce((p: Node, i) => p.childNodes[i], clone);
  const pos = document.createRange();
  pos.setStart(at, range.startOffset);
  const marker = crypto.randomUUID();
  pos.insertNode(document.createTextNode(marker));
  return readImagePrompt(clone).indexOf(marker);
}

export function moveInlinePicture(
  text: string,
  token: string,
  from: number | undefined,
  to: number
) {
  if (to < 0 || to > text.length) return;
  if (from !== undefined) {
    if (from < 0 || text.slice(from, from + token.length) !== token) return;
    if (to >= from && to <= from + token.length) return;
    text = text.slice(0, from) + text.slice(from + token.length);
    if (to > from) to -= token.length;
  }
  return { text: text.slice(0, to) + token + text.slice(to), offset: to };
}

function dropPoint(event: DragEvent): Location | undefined {
  const target = event.target instanceof Element ? event.target : null;
  const root = target?.closest<HTMLElement>(zones);
  if (!root || root.getAttribute("aria-disabled") === "true") return;
  const position = document.caretPositionFromPoint?.(
    event.clientX,
    event.clientY
  );
  let range = position
    ? document.createRange()
    : document.caretRangeFromPoint?.(event.clientX, event.clientY);
  if (position && range) {
    range.setStart(position.offsetNode, position.offset);
    range.collapse(true);
  }
  const caretNode = range?.startContainer;
  const caretElement =
    caretNode instanceof Element ? caretNode : caretNode?.parentElement;
  const chip =
    target?.closest<HTMLElement>("[data-ref-key]") ??
    caretElement?.closest<HTMLElement>("[data-ref-key]");
  if (chip && root.contains(chip)) {
    const rect = chip.getBoundingClientRect();
    const before = event.clientX < rect.left + rect.width / 2;
    const range = document.createRange();
    if (before) range.setStartBefore(chip);
    else range.setStartAfter(chip);
    range.collapse(true);
    return {
      root,
      range,
      x: before ? rect.left : rect.right,
      y: rect.top,
      height: rect.height,
    };
  }
  if (
    (!range || !root.contains(range.startContainer)) &&
    !readImagePrompt(root)
  ) {
    range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(true);
  }
  if (!range || !root.contains(range.startContainer)) return;
  const rect = range.getBoundingClientRect();
  const box = root.getBoundingClientRect();
  return {
    root,
    range,
    x: rect.height ? rect.left : box.left + 4,
    y: rect.height ? rect.top : box.top + 4,
    height: rect.height || 20,
  };
}

export function useBookImageDrag(
  rootRef: RefObject<HTMLDivElement | null>,
  scope: string | undefined,
  onDraft: (
    next: string,
    messageId: string | undefined,
    offset: number,
    imageId: number,
    previous: string
  ) => void
) {
  const update = useRef(onDraft);
  update.current = onDraft;
  const guide = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const panel = rootRef.current;
    if (!panel || !scope) return;
    let source:
      | { root: HTMLElement; chip: HTMLElement; token: string; imageId: number }
      | undefined;
    const hide = () => {
      if (guide.current) guide.current.hidden = true;
    };
    const finish = () => {
      source = undefined;
      hide();
    };
    const start = (e: DragEvent) => {
      const chip =
        e.target instanceof Element &&
        e.target.closest<HTMLElement>("[draggable=true][data-ref-key]");
      const root = chip && chip.closest<HTMLElement>(zones);
      if (!root || !chip || !e.dataTransfer) return;
      const id = Number(chip.dataset.refKey?.split(":")[1]);
      if (!Number.isSafeInteger(id) || id <= 0) return;
      const token =
        inlineImageToken(id) +
        (chip.dataset.regionNote ? " " + chip.dataset.regionNote : "");
      source = { root, chip, token, imageId: id };
      e.dataTransfer.effectAllowed = "copyMove";
      e.dataTransfer.setData(key, String(id));
    };
    function handle(e: DragEvent) {
      if (!source || !e.dataTransfer || !e.dataTransfer.types.includes(key))
        return;
      e.preventDefault();
      e.stopPropagation();
      const at = dropPoint(e);
      if (
        !at ||
        !source.chip.isConnected ||
        (at.root.dataset.bookMessageDrag && at.root !== source.root)
      ) {
        e.dataTransfer.dropEffect = "none";
        hide();
        return;
      }
      e.dataTransfer.dropEffect = at.root === source.root ? "move" : "copy";
      if (e.type === "dragover") {
        if (guide.current) {
          Object.assign(guide.current.style, {
            left: at.x + "px",
            top: at.y + "px",
            height: at.height + "px",
          });
          guide.current.hidden = false;
        }
        return;
      }
      const { token, imageId, chip } = source;
      if (e.dataTransfer.getData(key) !== String(imageId)) {
        finish();
        return;
      }
      const text = readImagePrompt(at.root);
      let from: number | undefined;
      const existing =
        source.root === at.root
          ? chip
          : Array.from(
              at.root.querySelectorAll<HTMLElement>(
                '[data-ref-key="image:' + imageId + '"]'
              )
            ).find(node => node.dataset.regionNote === chip.dataset.regionNote);
      if (existing) {
        const old = document.createRange();
        old.setStartBefore(existing);
        old.collapse(true);
        from = caretOffset(at.root, old);
      }
      const next = moveInlinePicture(
        text,
        token,
        from,
        caretOffset(at.root, at.range)
      );
      finish();
      if (next)
        update.current(
          next.text,
          at.root.dataset.bookMessageDrag,
          next.offset,
          imageId,
          text
        );
    }
    const leave = (e: DragEvent) => {
      if (
        !(e.relatedTarget instanceof Element) ||
        !e.relatedTarget.closest(zones)
      )
        hide();
    };
    panel.addEventListener("dragstart", start, true);
    panel.addEventListener("dragover", handle, true);
    panel.addEventListener("drop", handle, true);
    panel.addEventListener("dragleave", leave, true);
    window.addEventListener("dragend", finish, true);
    window.addEventListener("blur", finish);
    return () => {
      finish();
      panel.removeEventListener("dragstart", start, true);
      panel.removeEventListener("dragover", handle, true);
      panel.removeEventListener("drop", handle, true);
      panel.removeEventListener("dragleave", leave, true);
      window.removeEventListener("dragend", finish, true);
      window.removeEventListener("blur", finish);
    };
  }, [rootRef, scope]);
  return guide;
}
