import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { inlineChatImageIds, inlineImageToken } from '@shared/inlineChatImages';
import { chatPictureParts, pictureRegionLabel } from '@shared/chatPictureRegion';
import { useUiLanguage } from '@/features/uiLanguage/UiLanguage';
import { readImagePrompt, type ComposerImage } from './imageGenerationDraft';
import type { WarehouseSelectedImage } from '../../creationEditor/views/WarehouseImageSelection';
import { ChatImageReferenceChip } from './ChatImageReferenceChip';
import { getRememberedFrameSeekDetail } from '@/features/creationEditor/frameNavigation';

export type InlineChatComposerHandle = { insert: (image: ComposerImage, note?: string) => boolean;
  movePicture: (text:string, offset:number, imageId:number) => boolean;
  selectRegion: (image: ComposerImage, note: string) => ((recognizedNote: string) => void) | undefined; focus: () => void };
function atom(imageId: number, image?: ComposerImage, note?: string, en = false, draggable = false) {
  const span = document.createElement('span');
  span.contentEditable = 'false'; span.dataset.refKey = `image:${imageId}`;
  if (draggable) {span.draggable = true; span.style.cursor = 'grab';}
  const name = image?.label ?? (en ? 'Loading image' : '图片载入中');
  span.title = name;
  span.tabIndex = 0; span.setAttribute('role', 'img'); span.setAttribute('aria-label', name);
  span.className = 'inline-flex items-center gap-1 mx-0.5 px-1 rounded border border-primary/20 bg-primary/5 align-middle text-[10px] select-none cursor-pointer';
  if (image) {
    const img = document.createElement('img'); img.src = image.imageUrl; img.alt = ''; img.draggable = false;
    img.className = 'h-6 w-7 rounded object-contain'; span.append(img);
  }
  const label = document.createElement('span');
  label.className = 'inline-block max-w-[24ch] truncate align-middle';
  label.textContent = note ? pictureRegionLabel(note, en) : name;
  span.append(label);
  if (note) {
    span.dataset.regionNote = note;
    span.title = `${name} · ${label.textContent}`;
    span.setAttribute('aria-label', span.title);
  }
  return span;
}

/** DOM owns typing/IME/undo; external changes are applied only when the value actually differs. */
export const InlineChatComposer = forwardRef<InlineChatComposerHandle, {
  attachedFrame?: ReactNode; label?: string; sharedThumbnailPreview?: boolean;
  filmDraft?:boolean; value: string; images: ComposerImage[]; warehouseImages?: WarehouseSelectedImage[]; onRemoveWarehouseImage?: (id: number) => void; placeholder: string; disabled?: boolean;
  /** 返回 true 时回车被拦下（比如引用播放头帧），不再提交。 */
  onEnterBeforeSubmit?: () => boolean;
  onChange: (value: string) => void; onSubmit?: () => void; onError: (message: string) => void;
}>(function InlineChatComposer({ filmDraft,value, images, warehouseImages, onRemoveWarehouseImage, attachedFrame, label, sharedThumbnailPreview, placeholder, disabled, onEnterBeforeSubmit, onChange, onSubmit, onError }, ref) {
  const { language } = useUiLanguage();
  const en = language === "en";
  const root = useRef<HTMLDivElement>(null);
  const range = useRef<Range | null>(null);
  const composing = useRef(false);
  const lastInput = useRef<string | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [preview, setPreview] = useState<{ image: ComposerImage; rect: DOMRect } | null>(null);
  const remember = () => {
    const selected = window.getSelection();
    if (selected?.rangeCount && root.current?.contains(selected.getRangeAt(0).commonAncestorContainer))
      range.current = selected.getRangeAt(0).cloneRange();
  };
  const changed = () => {
    setPreview(null); remember(); const text = readImagePrompt(root.current!);
    lastInput.current = text; onChange(text);
  };
  useLayoutEffect(() => {
    document.addEventListener('selectionchange', remember);
    return () => { document.removeEventListener('selectionchange', remember); clearTimeout(closeTimer.current); };
  }, []);
  useLayoutEffect(() => {
    const editor = root.current!;
    if (value === "") {
      composing.current = false;
    }
    if (composing.current || lastInput.current === value) {
      // Material may arrive after the draft. Refresh only the atoms, never the text/caret.
      editor.querySelectorAll<HTMLElement>('[data-ref-key]').forEach(chip => {
        const image = images.find(i => i.key === chip.dataset.refKey);
        if (!image) return;
        const note = chip.dataset.regionNote;
        const title = note ? image.label + ' · ' + pictureRegionLabel(note, en) : image.label;
        if (chip.title === title && chip.querySelector('img')) return;
        const updated = atom(image.imageId!, image, note, en, sharedThumbnailPreview);
        chip.replaceChildren(...Array.from(updated.childNodes));
        chip.title = title;
        chip.setAttribute('aria-label', title);
      });
      return;
    }
    try { editor.replaceChildren(...chatPictureParts(value).map(p => p.imageId ? atom(p.imageId, images.find(i => i.imageId === p.imageId), p.note, en, sharedThumbnailPreview) : document.createTextNode(p.text))); }
    catch { editor.textContent = value; }
    lastInput.current = value; range.current = null;
    // A restored/voice draft must show its current end, not a clipped first line.
    if (document.activeElement === editor) {
      const end = document.createRange(); end.selectNodeContents(editor); end.collapse(false);
      const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(end); remember();
    }
    editor.scrollTop = filmDraft && document.activeElement !== editor ? 0 : editor.scrollHeight;
  }, [value, images, en, sharedThumbnailPreview, filmDraft]);
  const insert = (image: ComposerImage, note?: string) => {
    const editor = root.current;
    if (!editor || disabled || composing.current || !image.imageId) return;
    try { if(!filmDraft) inlineChatImageIds(readImagePrompt(editor) + inlineImageToken(image.imageId)); }
    catch (error) { onError((error as Error).message); return; }
    const key = `[data-ref-key="image:${image.imageId}"]`;
    const existing = Array.from(editor.querySelectorAll<HTMLElement>(key));
    const previous = existing.at(-1);
    const saved = range.current && editor.contains(range.current.commonAncestorContainer) ? range.current.cloneRange() : null;
    const insertion = saved?.cloneRange() ?? document.createRange();
    const replace = previous && (note || previous.dataset.regionNote);
    if (replace) insertion.selectNode(previous);
    else if (!saved) { insertion.selectNodeContents(editor); insertion.collapse(false); }
    else insertion.collapse(false);
    const chip = atom(image.imageId, image, note, en, sharedThumbnailPreview);
    editor.focus({ preventScroll: true });
    const selection = window.getSelection();
    selection?.removeAllRanges(); selection?.addRange(insertion);
    if (!document.execCommand('insertHTML', false, chip.outerHTML + (replace ? '' : '&nbsp;'))) return;
    const inserted = Array.from(editor.querySelectorAll<HTMLElement>(key)).find(node => !existing.includes(node));
    if (replace && saved && editor.contains(saved.commonAncestorContainer)) {
      saved.collapse(false); selection?.removeAllRanges(); selection?.addRange(saved);
    } else if (inserted) {
      // Chrome can leave the caret in the text that was split to insert the chip.
      const after = document.createRange();
      const next = inserted.nextSibling;
      if (next instanceof Text && /^[\u00a0 ]/.test(next.data)) after.setStart(next, 1);
      else after.setStartAfter(inserted);
      after.collapse(true);
      selection?.removeAllRanges(); selection?.addRange(after);
    }
    changed();
    // Native editing inserts a clone. Bind the background read to this exact occurrence.
    return inserted;
  };
  useImperativeHandle(ref, () => ({
    focus: () => root.current?.focus({ preventScroll: true }),
    movePicture: (text, offset, imageId) => {
      const editor=root.current;
      if (!editor || disabled || composing.current) return false;
      const parts=chatPictureParts(text);
      const fragment=document.createElement("div");
      for (const part of parts) {
        if (part.imageId) fragment.append(atom(part.imageId,images.find(i=>i.imageId===part.imageId),part.note,en,true));
        else fragment.append(document.createTextNode(part.text));
      }
      // Use one native edit so undo restores the whole pre-drag draft.
      const selection=window.getSelection();
      if (!selection) return false;
      editor.focus({preventScroll:true});
      const all=document.createRange(); all.selectNodeContents(editor);
      selection.removeAllRanges(); selection.addRange(all);
      if (!document.execCommand("insertHTML",false,fragment.innerHTML)) return false;
      const index=text.slice(0,offset).split(inlineImageToken(imageId)).length-1;
      const chip=editor.querySelectorAll('[data-ref-key="image:'+imageId+'"]')[index];
      if (chip) {
        const caret=document.createRange(); caret.setStartAfter(chip); caret.collapse(true);
        selection.removeAllRanges(); selection.addRange(caret);
      }
      changed(); return true;
    },
    insert: (image, note) => Boolean(insert(image, note)),
    selectRegion: (image, note) => {
      const chip = insert(image, note);
      if (!chip) return;
      return recognizedNote => {
        if (!root.current?.contains(chip) || chip.dataset.regionNote !== note || recognizedNote === note) return;
        const label = chip.lastElementChild;
        if (!label) return;
        label.textContent = pictureRegionLabel(recognizedNote, en);
        chip.dataset.regionNote = recognizedNote;
        chip.title = `${image.label} · ${label.textContent}`;
        chip.setAttribute('aria-label', chip.title);
        // No focus or selection change, even while the user types elsewhere.
        if (!composing.current) changed();
      };
    },
  }));
  const closeSoon = () => { clearTimeout(closeTimer.current); closeTimer.current = setTimeout(() => setPreview(null), 120); };
  const show = (target: EventTarget | null) => {
    if (sharedThumbnailPreview) return;
    const chip = target instanceof Element ? target.closest<HTMLElement>('[data-ref-key]') : null;
    const image = images.find(i => i.key === chip?.dataset.refKey);
    if (chip && image) { clearTimeout(closeTimer.current); setPreview({ image, rect: chip.getBoundingClientRect() }); }
    else closeSoon();
  };
  return <>
    <div className="flex w-full flex-wrap items-center gap-x-1 rounded-lg border px-2 py-1 focus-within:ring-2 focus-within:ring-primary/30" data-testid="chat-input-with-references"
      onMouseDown={event => {
        // 输入框不再撑满整行（见下方 textbox 的宽度），点到空白处也要把光标放回文字末尾。
        if (event.target !== event.currentTarget || !root.current || disabled) return;
        event.preventDefault();
        root.current.focus();
        const end = document.createRange();
        end.selectNodeContents(root.current);
        end.collapse(false);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(end);
        remember();
      }}>
    {warehouseImages?.filter(image => !value.includes(inlineImageToken(image.id))).map(image =>
      <span key={image.id} title={image.label}><ChatImageReferenceChip imageId={image.id} imageUrl={image.imageUrl}
        caption={images.find(i => i.imageId === image.id)?.label.match(/^\d+ · V\d+/)?.[0]}
        onRemove={onRemoveWarehouseImage && (() => onRemoveWarehouseImage(image.id))}
        removeLabel={(en ? 'Remove ' : '移除本条消息的') + (images.find(i => i.imageId === image.id)?.label ?? image.label)} /></span>)}
    <div ref={root} role="textbox" aria-label={label ?? "消息输入框"} aria-multiline="true" aria-disabled={disabled} data-book-inline-preview={sharedThumbnailPreview || undefined}
      contentEditable={!disabled} suppressContentEditableWarning data-placeholder={placeholder} data-testid={filmDraft ? "film-plan-composer" : "inline-chat-composer"}
      className={`inline-chat-composer min-w-[9em] ${attachedFrame ? "max-w-full flex-initial [width:fit-content]" : "flex-1"} min-h-8 max-h-40 overflow-y-auto px-1 py-1 text-xs leading-6 whitespace-pre-wrap break-words outline-none empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground`}
      onClick={event => {
        // Clicking an image/frame chip jumps the editor playhead to where that frame or image sits.
        const chip = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-ref-key]') : null;
        const id = Number(chip?.dataset.refKey?.replace('image:', ''));
        if (chip && Number.isFinite(id)) {
          const detail = getRememberedFrameSeekDetail(id) ?? { imageId: id };
          window.dispatchEvent(new CustomEvent('dt:chat-chip-seek', { detail }));
        }
      }}
      onInput={changed} onKeyUp={remember} onMouseUp={remember} onBlur={remember}
      onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; changed(); }}
      onKeyDown={event => {
        if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
        const chip = event.target instanceof Element ? event.target.closest('[data-ref-key]') : null;
        if (chip && ['Backspace', 'Delete'].includes(event.key)) {
          event.preventDefault(); const r = document.createRange(); r.selectNode(chip);
          const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r); document.execCommand('delete'); changed(); setPreview(null);
        } else if (event.key === 'Enter' && !event.shiftKey) {
          // 输入框里有文字时，回车优先引用播放头这一帧（见 usePausedFrameChat），再按一次才发送。
          if (onEnterBeforeSubmit?.()) { event.preventDefault(); return; }
          if (onSubmit) { event.preventDefault(); onSubmit(); }
        }
      }}
      onPaste={event => { event.preventDefault(); document.execCommand('insertText', false, event.clipboardData.getData('text/plain')); changed(); }}
      onDrop={event => event.preventDefault()} onMouseOver={event => { if (!event.currentTarget.closest("[data-picture-regions]")) show(event.target); }} onMouseLeave={closeSoon}
      onFocusCapture={event => { if (!event.currentTarget.closest("[data-picture-regions]")) show(event.target); }} onBlurCapture={closeSoon}
    />
    {/* 「引用 Ns 画面」跟在文字后面：输入框按内容宽度，按钮紧贴光标所在的文字末尾；
        文字长到换行时，按钮自然落到下一行。 */}
    {attachedFrame}
    </div>
    {preview && createPortal(<div role="tooltip" aria-label={`预览 ${preview.image.label}`}
      className="fixed z-[220] w-[360px] max-w-[calc(100vw-24px)] rounded-lg border bg-popover p-2 shadow-lg"
      style={{ left: Math.max(12, Math.min(preview.rect.left, window.innerWidth - 372)), bottom: Math.max(12, window.innerHeight - preview.rect.top + 8) }}
      onMouseEnter={() => clearTimeout(closeTimer.current)} onMouseLeave={closeSoon}>
      <img src={preview.image.imageUrl} alt={preview.image.label} className="w-full max-h-[40vh] rounded object-contain" />
    </div>, document.body)}
  </>;
});
