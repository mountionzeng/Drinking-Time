import type { BookModuleImageTask } from '@shared/bookModuleImageTask';
import { BOOK_COMPOSITION_MODEL, type CompositionProvider } from '@shared/bookImageComposition';
import { useUiText } from '@/features/uiLanguage/UiLanguage';
import type { IllustrationContext } from '@shared/bookImageComposition';

export const compositionStatus = (task: BookModuleImageTask | null, proposing=false) => proposing || !task ? '待确认'
  : ({preparing:'核对中',accepted:'生成中',unknown:'待核对',failed:'未完成',succeeded:'已生成'})[task.status];

export function compositionTargetLabel(shotNumbers: number[] | undefined, ui: ReturnType<typeof useUiText>, illustration?:IllustrationContext) {
  if (illustration) {
    const {paragraphNumbers, sourceParagraphNumbers} = illustration;
    if (paragraphNumbers.length) return ui('正文插图 · 第 {0} 段',[paragraphNumbers.join('、')]);
    if (sourceParagraphNumbers.length) {
      const first=sourceParagraphNumbers[0], last=sourceParagraphNumbers[sourceParagraphNumbers.length-1];
      const label=sourceParagraphNumbers.length>2 && last-first+1===sourceParagraphNumbers.length
        ? `${first}–${last}` : sourceParagraphNumbers.join('、');
      return ui('正文插图 · 取材第 {0} 段',[label]);
    }
    return ui('正文插图');
  }
  return shotNumbers?.length ? ui('第 {0} 镜', [shotNumbers.map(n => String(n).padStart(2,'0')).join(' / ')]) : ui('书稿图像 · 未关联镜头');
}

export function compositionModelDetails(provider: CompositionProvider, ui: ReturnType<typeof useUiText>, warehouseOnly = false) {
  return provider === 'midjourney'
    ? `Midjourney V7 · 3:2 · ${ui(warehouseOnly ? '4 张候选，保存到素材仓库' : '4 张候选，首张放入书稿')}`
    : `${BOOK_COMPOSITION_MODEL} · 1536 × 1024 · ${ui('高质量 · 1 张')}`;
}

export function BookImageCompositionCard({version,status,createdAt,instruction,summary,onOpen,onContinue,onRetry,receipt,disabled=false,shotNumbers,illustration}: {
  version:number;status:string;createdAt?:number;instruction:string;summary:string;
  shotNumbers?:number[];
  illustration?:IllustrationContext;
  onOpen():void;onContinue():void;onRetry?():void;receipt?:React.ReactNode;disabled?:boolean;
}) {
  const ui=useUiText();
  const title=`${compositionTargetLabel(shotNumbers,ui,illustration)} · ${ui('图像 V{0} · {1}',[version,ui(status)])}`;
  return <article className="my-2 rounded-lg border border-[var(--panel-border)] bg-transparent p-2 text-xs" aria-label={title}>
    <div className="flex items-center justify-between gap-2">
      <strong>{title}</strong>
      <span className="shrink-0 text-[10px] text-muted-foreground">{createdAt ? new Date(createdAt).toLocaleString() : ui('历史记录')}</span>
    </div>
    <p className="mt-1 whitespace-pre-wrap line-clamp-2">{ui(instruction || '根据所选素材创作一张图片')}</p>
    <p className="mt-1 text-muted-foreground line-clamp-2">{ui(summary)}</p>
    <div className="mt-2 flex flex-wrap gap-2">
      {onRetry && <button type="button" className="rounded-md border border-primary px-2 py-1 text-xs text-primary" onClick={onRetry}>{ui('换模型重新渲染')}</button>}
      {receipt}
      <button type="button" className="rounded-md border px-2 py-1 text-xs" onClick={onOpen}>{ui('打开方案与参数')}</button>
      <button type="button" className="rounded-md border px-2 py-1 text-xs disabled:opacity-40" disabled={disabled} onClick={onContinue}>{ui('继续讨论')}</button>
    </div>
  </article>;
}
