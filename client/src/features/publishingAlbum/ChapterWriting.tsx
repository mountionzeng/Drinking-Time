import { useStudioDraftState } from "@/features/storyAgent/studioDraftState";
import { BookSoundMenu } from "./BookSoundMenu";
import { newWritingBlock, restoreStyledBlocks, blockBody } from "./chapterBlockTree";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { registerDraftRecovery, readRecoveredDraft, clearRecoveredDraft, updateRecoveredDraft } from "@/features/appVersion/draftRecovery";
import { sameWritingStyle } from "@shared/bookWritingStyle";
import { restoreWritingBlocks, writingStyleOf } from "./chapterBlockTree";
import { ChapterTextModules } from "./ChapterTextModules";
import { compactGeneratedBody, type TextPosition } from "./moduleTextEditing";
import { DesktopWritingContext } from "@/features/writingCompanion/DesktopWritingContext";
import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import type { Chapter } from "./useChapters";
import type { BookShotEditTarget } from "./BookShotDocument";

import type { LayoutModuleContext } from "@shared/layoutModuleContext";

import type { WritingComparison } from "./WritingComparison";
import { restoreChapterWritingDraft, draftNeedsVersionReview, type ChapterWritingDraft } from './chapterWritingDraft';

import { matchesSavedPictureSource, type PictureSelection } from "./savedPictureSource";

type Draft = ChapterWritingDraft;
export type ChapterWritingHandle = { prepare(allowReviewed?: boolean): Promise<void>; insertImage(url: string): void; snapshot(): Draft; releaseCleanDraft(latest: Chapter): boolean };

/** Comparison keeps this editor mounted; view switches save before opening the other editor. */
export function ChapterWriting({ storyboard = false, table = false, showScenes = false, shotTarget, onShotFocused, precedingShots, chapter, scope, handle, save, readLatest, readBase, onChange, disabled, comparison, reviewedVersion, titleEditor, renderHeader, footerActions }: {
  storyboard?: boolean;
  table?: boolean;
  showScenes?: boolean;
  shotTarget?: BookShotEditTarget | null; onShotFocused?(): void;
  precedingShots?: number;
  footerActions?: ReactNode;
  renderHeader?: (changeNote: ReactNode, draft: ChapterWritingDraft) => ReactNode;
  titleEditor?: ReactNode;
  comparison?: WritingComparison;
  reviewedVersion?: number;
  chapter: Chapter; scope: string; handle: MutableRefObject<ChapterWritingHandle | null>;
  readBase?(version: number): Promise<Pick<Chapter,"title" | "blocks">>;
  readLatest?(): Promise<Chapter>;
  save(draft: Omit<Draft, 'baseVersion'> & { autosave?: boolean }): Promise<unknown>; onChange(draft: Draft): void; disabled: boolean;
}) {
  const _ui = useDesktopUiText();
  const module = useRef<LayoutModuleContext | null>(null);
  const contextScope = `${scope}:chapter:${chapter.id}`;
  const onContextChange = useCallback((context: LayoutModuleContext | null) => {
    module.current = context;
    if (!context) selection.current = null;
    window.dispatchEvent(new Event('dt:writing-selection-change'));
  }, []);
  const selection = useRef<TextPosition | null>(null);
  const key = `chapter-writing:${scope}:${chapter.id}`;
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const restored=restoreChapterWritingDraft(readRecoveredDraft(scope, chapter.id) ?? localStorage.getItem(key), {title:chapter.title,body:chapter.blocks.body,version:chapter.version,writingStyle:chapter.blocks.writingStyle});
      // Migrate a matching legacy local format only when the server has no formatting yet.
      if (!restored.writingStyle && !chapter.blocks.writingStyle && restored.body===chapter.blocks.body) {
        const raw=JSON.parse(localStorage.getItem(`chapter-block-formats:${scope}:${chapter.id}`) ?? 'null');
        if (raw?.body===restored.body && Array.isArray(raw.blocks)) {
          const blocks=restoreWritingBlocks(restored.body,raw);
          if(blocks.some(block=>block.format!=='text'||block.emphasis==='bright'||block.backdrop||block.book)) restored.writingStyle=writingStyleOf(blocks);
        }
      }
      return restored;
    } catch { /* An unavailable browser cache does not prevent writing. */ }
    return { title: chapter.title, body: chapter.blocks.body, baseVersion: chapter.version,writingStyle:chapter.blocks.writingStyle };
  });
  const [error, setError] = useState('');
  const [backupError, setBackupError] = useState('');
  const [saving, setSaving] = useState(false);
  const acknowledged = useRef(chapter);
  if (chapter.version > acknowledged.current.version) acknowledged.current = chapter;
  const pending = useRef<Promise<void> | null>(null);
  const draftRef = useRef(draft); draftRef.current = draft;
  // On opening an editor, a local copy that is provably an already-saved revision
  // has no pending edits. A later update to an open editor still requires review.
  useEffect(() => {
    const cached = draftRef.current;
    const saved = { title: chapter.title, body: chapter.blocks.body, version: chapter.version, writingStyle: chapter.blocks.writingStyle };
    if (!readBase || !cached.baseVersion || cached.baseVersion >= saved.version || cached.changeNote?.trim() ||
        !draftNeedsVersionReview(cached, saved)) return;
    let active = true;
    void readBase(cached.baseVersion).then(base => {
      if (!active || draftRef.current !== cached || pending.current || acknowledged.current.version !== saved.version ||
          base.title !== cached.title || base.blocks.body !== cached.body || !sameWritingStyle(base.blocks.writingStyle, cached.writingStyle)) return;
      const fresh = restoreChapterWritingDraft(null, saved);
      draftRef.current = fresh;
      setDraft(fresh);
    }).catch(() => { /* Missing history leaves the recoverable draft in review. */ });
    return () => { active = false; };
  }, [chapter.id, scope]);
  useEffect(() => registerDraftRecovery(() => ({ scope, chapterId: chapter.id, storyId: chapter.storyId, raw: JSON.stringify(draftRef.current) })), [scope, chapter.id, chapter.storyId]);
  const dirty = draft.title !== chapter.title || draft.body !== chapter.blocks.body || !sameWritingStyle(draft.writingStyle,chapter.blocks.writingStyle) || Boolean(draft.changeNote?.trim());
  useStudioDraftState(chapter.storyId, dirty || saving || Boolean(error));
  function prepare(autosave = false, picture?: PictureSelection, allowReviewed = false): Promise<void> {
    if (pending.current) return pending.current.then(() => prepare(autosave, picture, allowReviewed));
    const current = draftRef.current;
    const saved = acknowledged.current;
    if (current.title === saved.title && current.body === saved.blocks.body && sameWritingStyle(current.writingStyle,saved.blocks.writingStyle) && !current.changeNote?.trim()) return Promise.resolve();
    if (picture && readLatest && draftNeedsVersionReview(current, {
      title: saved.title, body: saved.blocks.body, version: saved.version, writingStyle: saved.blocks.writingStyle,
    })) {
      return readLatest().then(latest => {
        if (latest.id !== chapter.id || latest.storyId !== chapter.storyId ||
            !matchesSavedPictureSource(picture, draftRef.current, latest.blocks))
          throw new Error('这段画面描述与已保存的文章不同。请关闭出图窗口，点「查看并接收」对照两稿。');
      });
    }
    if (draftNeedsVersionReview(current, {title:saved.title,body:saved.blocks.body,version:saved.version,writingStyle:saved.blocks.writingStyle}) && !(allowReviewed && reviewedVersion !== undefined && reviewedVersion >= saved.version)) {
      return Promise.reject(new Error('这份本机草稿来自较早或未知版本。请打开“版本”与最新稿对照，再保存；两份内容都还保留着。'));
    }
    const recoveryAtSave = readRecoveredDraft(scope, chapter.id);
    setSaving(true);
    const task = save({title:current.title, body:current.body, ...(autosave ? {autosave:true} : {}), ...(current.writingStyle ? {writingStyle:current.writingStyle} : {}), ...(current.changeNote !== undefined ? {changeNote:current.changeNote} : {})}).then(result => {
      const savedChapter = result as Chapter | undefined;
      if (savedChapter?.version) {
        acknowledged.current = savedChapter;
        // Typing during the request belongs to the next save, never to the acknowledged snapshot.
        const next = {...draftRef.current,baseVersion:savedChapter.version};
        if (next.changeNote === current.changeNote) delete next.changeNote;
        draftRef.current=next; setDraft(next);
      }
      setError('');
      setBackupError('');
      try {
        if (recoveryAtSave) clearRecoveredDraft(scope, chapter.id, recoveryAtSave);
        updateRecoveredDraft(scope, chapter.id, JSON.stringify(draftRef.current));
        const cached = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (cached?.title === current.title && cached?.body === current.body && cached?.changeNote === current.changeNote && sameWritingStyle(cached?.writingStyle,current.writingStyle)) localStorage.removeItem(key);
        else if (savedChapter?.version && cached?.title === draftRef.current.title && cached?.body === draftRef.current.body && sameWritingStyle(cached?.writingStyle,draftRef.current.writingStyle)) localStorage.setItem(key,JSON.stringify(draftRef.current));
      } catch { /* Saved server copy is authoritative; other tabs' drafts remain untouched. */ }
    }).finally(() => { pending.current = null; setSaving(false); });
    pending.current = task;
    return task;
  }

  const prepareRef = useRef(prepare); prepareRef.current = prepare;
  useEffect(() => {
    if (!dirty || disabled || saving || error || draftNeedsVersionReview(draft,{title:chapter.title,body:chapter.blocks.body,version:chapter.version,writingStyle:chapter.blocks.writingStyle})) return;
    const timer=setTimeout(()=>{void prepareRef.current(true).catch(cause=>setError(cause instanceof Error ? cause.message : '自动保存失败，请重试'));},1500);
    return ()=>clearTimeout(timer);
  },[draft,dirty,disabled,saving,error,chapter.version]);
  useEffect(()=>{
    const retry=()=>{if(!disabled) void prepareRef.current(true).catch(cause=>setError(cause instanceof Error ? cause.message : 'Save failed'));};
    window.addEventListener('online',retry);
    return ()=>window.removeEventListener('online',retry);
  },[disabled]);
  useEffect(()=>{
    if(draft.writingStyle || chapter.blocks.writingStyle || draft.body!==chapter.blocks.body) return;
    try {
      const raw=JSON.parse(localStorage.getItem(`chapter-block-formats:${scope}:${chapter.id}`) ?? 'null');
      if(raw?.body!==draft.body || !Array.isArray(raw.blocks)) return;
      const blocks=restoreWritingBlocks(draft.body,raw);
      if(blocks.some(block=>block.format!=='text'||block.emphasis==='bright'||block.backdrop||block.book)) update({...draftRef.current,writingStyle:writingStyleOf(blocks)});
    } catch { /* Legacy cache remains optional; the server manuscript is never replaced here. */ }
  },[chapter.id,chapter.blocks.writingStyle,draft.body,draft.writingStyle,scope]);
  const insertImage = useRef<((url: string) => void) | null>(null);
  useEffect(() => { handle.current = { prepare: (allowReviewed = false) => prepare(false, undefined, allowReviewed), insertImage: url => insertImage.current?.(url), snapshot: () => draftRef.current, releaseCleanDraft: latest => {
    const current = draftRef.current;
    const matches = (saved: Chapter) => current.title === saved.title && current.body === saved.blocks.body && sameWritingStyle(current.writingStyle,saved.blocks.writingStyle);
    if (pending.current || (!matches(chapter) && !matches(latest)) || current.changeNote?.trim()) return false;
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? 'null');
      // Another tab may have newer unsaved writing in the shared cache. Do not erase it.
      if (stored && (stored.title !== current.title || stored.body !== current.body || stored.changeNote?.trim() || !sameWritingStyle(stored.writingStyle,current.writingStyle))) return false;
      if (stored) localStorage.removeItem(key);
      return true;
    } catch { return false; }
  } }; return () => { handle.current = null; }; });
  useEffect(() => { onChange(draft); }, [draft, onChange]);
  useEffect(() => {
    const prevent = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', prevent); return () => window.removeEventListener('beforeunload', prevent);
  }, [dirty]);
  function update(next: Draft) {
    // Event handlers can still close over pre-save props/draft. The live draft
    // owns its base; only an exact match to the acknowledged copy can rebase it.
    const current = draftRef.current;
    const saved = acknowledged.current;
    const matchesSaved = current.title === saved.title && current.body === saved.blocks.body && sameWritingStyle(current.writingStyle,saved.blocks.writingStyle);
    next = {...next,baseVersion:matchesSaved ? saved.version : current.baseVersion};
    draftRef.current = next; setDraft(next);
    try { localStorage.setItem(key, JSON.stringify(next)); localStorage.setItem(`chapter-last-edit:${scope}`, String(chapter.id)); updateRecoveredDraft(scope, chapter.id, JSON.stringify(next)); setError(''); setBackupError(''); }
    catch { setError(''); setBackupError('本机备份暂不可用，正在尝试保存到账号。'); }
  }
  const changeNote = <details className={renderHeader ? "min-w-0 flex-1" : undefined}><summary className={`cursor-pointer text-xs text-muted-foreground${renderHeader ? ' py-2' : ''}`}>{_ui("修改说明（选填）")}</summary><textarea aria-label={_ui("修改说明（选填）")} maxLength={500} disabled={disabled} className="mt-2 w-full rounded border bg-transparent p-2 text-sm" value={draft.changeNote ?? ""} onChange={e => update({ ...draftRef.current, changeNote: e.target.value })} placeholder={_ui("由你自己填写；留空就不显示。")} /></details>;
  return <>{renderHeader?.(changeNote, draft)}<section aria-label={_ui("章节写作")} className="space-y-4">
    <DesktopWritingContext storyId={chapter.storyId} applyGenerated={async (body, expected) => {
      const assertUnchanged = () => {
        if (disabled || expected.scope !== contextScope || draftRef.current.body !== expected.draft)
          throw new Error('书稿已变化，新稿仍在文字历史中，请对照后采用。');
      };
      assertUnchanged();
      // Save the current manuscript first, so an unsaved original also has a version.
      await prepare();
      assertUnchanged();
      update({ ...draftRef.current, body: compactGeneratedBody(body), writingStyle: undefined });
      await prepare();
    }} getSnapshot={() => {
      const body = draftRef.current.body;
      const currentModule = module.current?.scope === contextScope ? module.current : undefined;
      const start = currentModule ? selection.current?.start ?? body.length : body.length;
      const end = selection.current?.end ?? start;
      return { chapterId: String(chapter.id), chapterTitle: draftRef.current.title, chapterVersion: draftRef.current.baseVersion ?? undefined, manuscriptKind: chapter.blocks.manuscriptKind ?? (draftRef.current.writingStyle?.some(block => block.format === "shot") ? "storyboard" : "text"), draft: body, module: currentModule, cursor: start, ...(currentModule && end > start ? { selection: { start, end } } : {}), scope: contextScope };
    }} />
    <span role="status" className="sr-only">{saving ? _ui("正在自动保存") : dirty ? _ui("等待自动保存") : _ui("已保存")}</span>
    {titleEditor ?? <input aria-label={_ui("章节标题")} maxLength={200} disabled={disabled} className="w-full border-b bg-transparent py-2 text-xl outline-none" value={draft.title} onChange={e => update({ ...draft, title: e.target.value })} />}
    {!comparison && <BookSoundMenu storyId={chapter.storyId} chapterId={chapter.id} kind={chapter.blocks.manuscriptKind ?? (draft.writingStyle?.some(block => block.format === "shot") ? "storyboard" : "text")} disabled={disabled} onInsert={async texts => {
      await prepare();
      const existing = (draftRef.current.writingStyle ? restoreStyledBlocks(draftRef.current.body, draftRef.current.writingStyle) : restoreWritingBlocks(draftRef.current.body, null));
      const additions = texts.filter(text => !existing.some(block => block.text === text)).map(text => newWritingBlock(text));
      const blocks = [...additions, ...existing];
      update({ ...draftRef.current, body: blockBody(blocks), writingStyle: writingStyleOf(blocks) });
      await prepare();
    }} />}
    <ChapterTextModules manuscriptKind={chapter.blocks.manuscriptKind ?? (draft.writingStyle?.some(b=>b.format==="shot")?"storyboard":"text")} storyboard={storyboard} table={table} showScenes={showScenes} shotTarget={shotTarget} onShotFocused={onShotFocused} reviewMedia={Boolean(chapter.blocks.shotTextOrigin)} precedingShots={precedingShots} footerActions={footerActions} importedChapterIds={chapter.blocks.wechatImport?.modules.filter(module => !module.sourceBlockId).map(module => module.id)} prepareMedia={picture => prepare(false, picture)} writingStyle={draft.writingStyle} onFormattedChange={(body,writingStyle)=>update({...draftRef.current,body,writingStyle})} imageInsert={insertImage} comparison={comparison} contextSource={{ storyId: chapter.storyId, scope: contextScope, chapterId: String(chapter.id) }} onContextChange={onContextChange} formatScope={`${scope}:${chapter.id}`} value={draft.body} selection={selection} disabled={disabled} onChange={body => update({ ...draft, body })} />
    {!renderHeader && changeNote}
    {(error || backupError) && <p role="alert" className="text-sm text-destructive">{error || backupError} <button type="button" className="underline" onClick={()=>void prepare().catch(cause=>setError(cause instanceof Error ? cause.message : '保存失败'))}>{_ui("重试保存")}</button></p>}

  </section></>;
}
