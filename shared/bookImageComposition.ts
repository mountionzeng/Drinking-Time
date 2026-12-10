import { readBookImage } from './bookImageBlock';
import { readBookAudio } from './bookAudioBlock';
import { isReviewFailure } from './imageFailureDescription';
import { requestsStrictReferenceFidelity } from './shotImageRender';
import { estimateStoryboardImageCost } from './imageRenderCost';
import type { BookModuleImageTask } from './bookModuleImageTask';

export const BOOK_COMPOSITION_MODEL = 'gpt-image-2.5-sunburst' as const;
export const BOOK_SCENE_MAX_CNY = 0.06;
export type CompositionProvider = BookModuleImageTask['provider'];
export type CompositionSource = { id: string; text: string };
type IllustrationBlock = CompositionSource & {format?:string;pictureTextAnchor?:{moduleId:string}};
export function illustrationParagraphs(blocks:readonly IllustrationBlock[]) {
  return blocks.filter(b=>(!b.format || b.format==='text') && b.text.trim() && !readBookImage(b.text) && !readBookAudio(b.text));
}
export function illustrationContext(blocks:readonly IllustrationBlock[], sources:readonly CompositionSource[], urls:readonly string[]=[]) {
  const sourceIds=new Set(sources.map(s=>s.id)), candidates=new Set(urls);
  const anchors=new Set(blocks.filter(b=>candidates.has(readBookImage(b.text)?.url ?? '')).map(b=>b.pictureTextAnchor?.moduleId));
  const paragraphs=illustrationParagraphs(blocks);
  return {paragraphNumbers:paragraphs.flatMap((b,i)=>anchors.has(b.id)?[i+1]:[]),
    sourceParagraphNumbers:paragraphs.flatMap((b,i)=>sourceIds.has(b.id)?[i+1]:[])};
}
export type IllustrationContext = ReturnType<typeof illustrationContext>;
export type BookImageComposition = {
  retrySourceId?: string;
  textOnlyRetry?: true;
  sources: CompositionSource[];
  articleContext?: CompositionSource[];
  sceneMaxCny?: number;
  sceneFallback?: 'rate_limit';
  scenePreparation?: { model: string; maxCny: number; chargeMinor?: number; operationId?: string };
  instructions: string[];
  previousTaskId: string | null;
  estimatedCny: number;
  billingOperationId: string | null;
  compiledPrompt?: string;
  /** Render profile frozen at submission (see shared/renderProfiles.ts). */
  renderProfile?: import('./renderProfiles').RenderProfileSnapshot;
};

/** Resolve actual shot links, never infer a shot from creative prose or reference-image contents. */
export function compositionShotNumbers(task: BookModuleImageTask, tasks: BookModuleImageTask[], shots: unknown[], images: { id: number; shotIdentity: string | null; shotNo: string | null }[]): number[] {
  const related = tasks.filter(t => t.chapterId === task.chapterId && t.moduleId === task.moduleId);
  const chain = new Set([task.id]);
  let size = 0;
  while (size !== chain.size) {
    size = chain.size;
    for (const t of related) {
      const previous = t.composition?.previousTaskId;
      if (previous && (chain.has(t.id) || chain.has(previous))) { chain.add(t.id); chain.add(previous); }
    }
  }
  const candidateIds = new Set(related.filter(t => chain.has(t.id)).flatMap(t => t.candidates.map(i => i.imageId)));
  const sourceIds = new Set(task.composition?.sources.map(s => `${task.chapterId}:${s.id}`));
  const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? v as Record<string, unknown> : {};
  return [...new Set(shots.flatMap(raw => {
    const shot = record(raw), source = record(shot.publishingVideo);
    const shotNo = Number(shot.shotNo), identity = shot.stableShotId || shot.shotIdentity;
    if (!Number.isInteger(shotNo) || shotNo < 1) return [];
    const moduleMatch = Array.isArray(source.sourceModuleIds) && source.sourceModuleIds.some(id => sourceIds.has(String(id)));
    const resultMatch = Array.isArray(source.referenceImageIds) && source.referenceImageIds.some(id => candidateIds.has(Number(id)));
    const assigned = images.some(i => candidateIds.has(i.id) && (i.shotIdentity
      ? i.shotIdentity === identity
      : /^(?:SH)?0*\d+$/i.test(i.shotNo ?? '') && Number(i.shotNo!.replace(/^SH/i, '')) === shotNo));
    return moduleMatch || resultMatch || assigned ? [shotNo] : [];
  }))].sort((a, b) => a - b);
}

export function compositionSources(blocks: CompositionSource[], ids?: readonly string[]) {
  const selected = ids?.length ? blocks.filter(b => ids.includes(b.id)) : blocks;
  if (ids?.some(id => !blocks.some(b => b.id === id))) throw new Error('所选模块已变化，请重新选择');
  if (selected.some(b => readBookAudio(b.text))) throw new Error('请只选择图片和文字模块；音频暂不能合并为图像');
  const sources = selected.filter(b => b.text.trim()).map(({ id, text }) => ({ id, text }));
  if (!sources.length) throw new Error('请先写下想法，或选择图片、文字模块');
  if (sources.length > 200 || sources.reduce((n, b) => n + b.text.length, 0) > 30000)
    throw new Error('内容较多，请选中这次想整合的模块后再生成');
  if (new Set(sources.map(b => readBookImage(b.text)?.url).filter(Boolean)).size > 15)
    throw new Error('一次最多整合 15 张参考图，请缩小选择范围');
  return sources;
}

export function compositionReferences(sources: CompositionSource[], latestUrl?: string) {
  return [...new Set([latestUrl, ...sources.map(b => readBookImage(b.text)?.url)].filter((s): s is string => Boolean(s)))];
}

export function isLocalImageEdit(instruction: string) {
  return requestsStrictReferenceFidelity(instruction) || /(?:^|[，。；,;\s])(?:请|帮我)?(?:(?:只|仅)(?:修改|调整|更换|替换|改|换)|only (?:change|replace|edit)\b)/iu.test(instruction);
}

/** A single illustration inherits prose from its own section. Explicit multi-selections stay exact. */
export function compositionArticleContext(blocks: (CompositionSource & { parentId?: string | null; format?: string; pictureTextAnchor?: {moduleId: string} })[], sources: CompositionSource[]) {
  if (sources.length !== 1 || !readBookImage(sources[0].text)) return [];
  const image = blocks.find(b => b.id === sources[0].id);
  const prose = (b: CompositionSource) => b.text.trim() && !readBookImage(b.text) && !readBookAudio(b.text);
  const anchor = blocks.find(b => b.id === image?.pictureTextAnchor?.moduleId && prose(b));
  if (anchor) return [{ id: anchor.id, text: anchor.text }];
  return blocks.filter(b => b.parentId === image?.parentId && (!b.format || b.format === 'text') && prose(b))
    .map(({ id, text }) => ({ id, text }));
}

export function useCompositionPreviousImage(prior: BookModuleImageTask | null, context: CompositionSource[], instruction: string, prepareScene = false) {
  if (prior?.status !== 'succeeded') return false;
  if (isLocalImageEdit(instruction)) return true;
  if (prepareScene && !instruction && !prior.composition?.scenePreparation) return false;
  if (/(?:跑题|偏题|与.{0,8}无关|跟.{0,12}没.{0,4}关系|重新构图|从头重画|start over|off.topic)/iu.test(instruction)) return false;
  return JSON.stringify(prior.composition?.articleContext ?? []) === JSON.stringify(context);
}

export function compositionPrompt(sources: CompositionSource[], instructions: string[], revision: boolean) {
  const text = sources.filter(b => !readBookImage(b.text)).map(b => b.text).join('\n\n');
  return [
    '根据用户提供的素材和创作要求制作一张完整图片。',
    revision ? '图1是上一轮结果，其余图片是最初素材。只根据本轮反馈修改，保留已经确认的内容；原始素材始终作为造型和风格依据。' : '参考图按书稿中的顺序提供。将所选素材按照以下想法整合成一个画面，不要把整张素材简单拼成联系表。',
    text ? `所选文字与想法：\n${text}` : '',
    ...instructions.map((s, i) => `${i === instructions.length - 1 ? '本轮要求' : '此前要求'}：${s}`),
  ].filter(Boolean).join('\n\n');
}

/** Product quote using the project's existing 302 token rates/conversion. Not a supplier invoice. */
export function compositionQuote(sources: CompositionSource[], instructions: string[], revision: boolean, provider: CompositionProvider = 'gpt-image') {
  if (provider === 'midjourney') return estimateStoryboardImageCost().estimatedCny;
  const images = compositionReferences(sources).length + (revision ? 1 : 0);
  const prompt = compositionPrompt(sources, instructions, revision);
  const ptc = (images * 2048 * 8 + (prompt.length * 2 + 256) * 5 + 6500 * 30) / 1_000_000;
  return Math.ceil(ptc * (0.35 / 0.052) * 100) / 100;
}

/** Keep the references and instructions of the clicked receipt, including its revision base. */
export function compositionRetryPlan(tasks: readonly BookModuleImageTask[], id: string, provider: CompositionProvider, adjustment = '', withoutImages?: boolean, missingReference = false) {
  const clicked = tasks.find(t => t.id === id);
  if (!clicked?.composition || clicked.status !== 'failed') throw new Error('这条记录没有可重绘的失败插图。');
  const chain = tasks.filter(t => t.chapterId === clicked.chapterId && t.moduleId === clicked.moduleId && t.composition);
  const original = clicked.composition.retrySourceId ? chain.find(t => t.id === clicked.composition!.retrySourceId) : clicked;
  if (!original?.composition) throw new Error('未找到原版插图方案。');
  const {sources, articleContext = []} = clicked.composition;
  const {previousTaskId} = original.composition;
  const instructions = [...clicked.composition.instructions, ...[adjustment.trim()].filter(Boolean)];
  const parent = chain.find(t => t.id === previousTaskId) ?? null;
  const last = instructions.at(-1) ?? '';
  const savedBase = useCompositionPreviousImage(parent, original.composition.articleContext ?? [], original.composition.instructions.at(-1) ?? '', !!original.composition.sceneMaxCny)
    ? parent?.candidates[0]?.imageUrl : undefined;
  const textOnly = withoutImages ?? Boolean(clicked.composition.textOnlyRetry);
  const canUseTextOnly = (missingReference || isReviewFailure(clicked.error) || !!clicked.composition.textOnlyRetry) && !isLocalImageEdit(last) &&
    illustrationParagraphs([...sources,...articleContext]).length > 0 && compositionReferences(sources,savedBase).length > 0;
  if (textOnly && !canUseTextOnly) throw new Error('本轮要求需要参考图，请保留参考图或调整要求。');
  const previousImage = textOnly ? undefined : savedBase;
  const materials = [...sources, ...articleContext].filter(s=>!textOnly || !readBookImage(s.text));
  const prepareScene = provider === 'midjourney' && !isLocalImageEdit(last) && materials.some(s => !readBookImage(s.text));
  const latest = chain[chain.length - 1];
  return {sourceId:original.id, sources, instructions, articleContext, previousImage, latest, canUseTextOnly, textOnly,
    sceneMaxCny:prepareScene ? BOOK_SCENE_MAX_CNY : undefined,
    estimatedCny:compositionQuote(materials, instructions, Boolean(previousImage), provider)};
}

/** Explicit creation requests only: a discussion about images must remain ordinary chat. */
export function isBookImageCreationIntent(text: string) {
  if (/(不要|别|不想|不用|无需|不需要).{0,8}(生成|画|做|合并|创作)/.test(text)) return false;
  return /(?:生成|创作|绘制|画|做|合并|整合|合成).{0,12}(?:图片|图像|插画|插图|一张图|张图|幅图)|(?:generate|create|draw|make|combine).{0,30}(?:image|picture|illustration)/i.test(text);
}
