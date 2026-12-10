import { bookModuleEmotion } from "./creationEmotion";
import { compositionReceiptAction } from "../../shared/imageReceiptAction";
import { activeArtSystemRecipe } from '../../shared/artSystem';
import { normalizeStoryArtDirection } from '../../shared/artDirection';
import { readBookImage } from '../../shared/bookImageBlock';
import { createHash, randomUUID } from 'node:crypto';
import { compositionSources, compositionArticleContext, compositionReferences, compositionPrompt, compositionQuote, compositionShotNumbers, isLocalImageEdit, useCompositionPreviousImage, BOOK_COMPOSITION_MODEL, type CompositionSource } from '../../shared/bookImageComposition';
import { getStoryGeneratedImages } from '../repositories/images';
import type { BookModuleImageTask } from '../../shared/bookModuleImageTask';
import { writingModuleTexts } from '../../shared/bookWritingStyle';
import { illustrationContext, compositionRetryPlan } from '../../shared/bookImageComposition';
import type { ManuscriptKind } from '../../shared/bookWorkflow';
import { getChapter } from '../repositories/chapters';
import { getStoryById } from '../repositories/stories';
import { jsonRecord } from '../repositories/storyValues';
import { moduleImageTasks, mutateModuleImageTasks } from '../repositories/bookModuleImageTasks';
import { getStoryImageAssets } from './imageAssets';
import { bookMjReceiptLookup, editImage, generateImage, resume302GptImageTask, resume302MidjourneyTask, type ImageGenResult } from './imageGen';
import { submitBookMj } from './bookMjRender';
import { isLegnextReceipt, resumeLegnextImage } from './legnextImage';
import { bookMjLatency } from './bookMjLatency';
import { needsProviderImageCopy } from '../../shared/providerImageUrl';
import { openPreviewCoverCopy, preparePreviewCoverCopy } from './previewCoverCopy';
import type { RenderProfileId } from '../../shared/renderProfiles';
import { buildRenderSnapshot } from './render/snapshot';
import { reservePublishingCoverRender, publishingCoverOperationId, finishPublishingCoverBilling } from './publishingCoverBilling';
import { mediaBillingEnabled } from './mediaComputeBilling';
import { renderViaGate } from './renderGate';
import { BOOK_SCENE_MAX_CNY } from '../../shared/bookImageComposition';
import { fromYuan } from '../../shared/computeMoney';
import { invokeImagePromptCompiler } from './imagePromptCompiler';
import { InferenceError } from '../_core/inferenceOrchestrator';
import { MIDJOURNEY_DEFAULT_NEGATIVE_TERMS, withMidjourneyNegativeTerms } from './render/adapters/midjourney302';

type Target = { userId: number; storyId: number; chapterId: number; moduleIds: string[] };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const key = (target: Target) => `composition:${hash([...new Set(target.moduleIds)].sort()).slice(0, 40)}`;
const matches = (t: BookModuleImageTask, target: Target) => t.chapterId === target.chapterId && t.moduleId === key(target) && Boolean(t.composition);
const pending = (t: BookModuleImageTask) => !['failed', 'succeeded'].includes(t.status);
async function owned(target: Target) {
  const [story, chapter] = await Promise.all([getStoryById(target.storyId, target.userId), getChapter(target.chapterId, target.userId)]);
  if (!story || chapter?.storyId !== target.storyId) throw new Error('文章不存在或无权访问');
  return { story, chapter };
}
export async function listBookImageCompositions(input: {storyId:number;userId:number}) {
  const story=await getStoryById(input.storyId,input.userId);
  if(!story) throw new Error('故事不存在或无权访问');
  const tasks=moduleImageTasks(story.body).filter(task=>Boolean(task.composition));
  const body=(story.body ?? {}) as Record<string,unknown>;
  const shots=Array.isArray(body.shots)?body.shots:[];
  const chapters = new Map(await Promise.all([...new Set(tasks.map(t=>t.chapterId))].map(async id=>{
    const chapter = await getChapter(id,input.userId);
    if (!chapter || chapter.storyId !== input.storyId) return [id,undefined] as const;
    const style = chapter.blocks.writingStyle ?? [];
    const texts = writingModuleTexts(chapter.blocks.body,style);
    const kind:ManuscriptKind = chapter.blocks.manuscriptKind ?? (style.some(b=>b.format==='shot')?'storyboard':'text');
    return [id,{kind,blocks:style.map((b,i)=>({...b,text:texts[i]??''}))}] as const;
  })));
  const images = tasks.some(t=>chapters.get(t.chapterId)?.kind!=='text') ? await getStoryGeneratedImages(input.storyId,input.userId) : [];
  const latestByGroup = new Map(tasks.map(task => [task.chapterId + ":" + task.moduleId, task]));
  return tasks.map((task,index)=>{
    const chapter=chapters.get(task.chapterId);
    return {...task,version:index+1,manuscriptKind:chapter?.kind,
      receiptAction:compositionReceiptAction(task, latestByGroup.get(task.chapterId + ":" + task.moduleId)),
      illustration:chapter?.kind==='text' ? illustrationContext(chapter.blocks,task.composition!.sources,task.candidates.map(c=>c.imageUrl)) : undefined,
      shotNumbers:chapter?.kind==='text'?[]:compositionShotNumbers(task,tasks,shots,images)};
  });
}
export async function readBookImageComposition(target: Target) {
  const { story } = await owned(target);
  return moduleImageTasks(story.body).filter(t => matches(t, target)).at(-1) ?? null;
}
function retryReferenceMissing(tasks: BookModuleImageTask[], id: string, assets: Awaited<ReturnType<typeof getStoryImageAssets>>) {
  const plan = compositionRetryPlan(tasks, id, 'gpt-image', '', false);
  const references = compositionReferences(plan.sources, plan.previousImage);
  return references.some(url => !assets.some(a => a.imageUrl === url && a.availability !== 'missing'));
}
export async function readCompositionRetryBasis(input: {storyId:number; userId:number; id:string}) {
  const story = await getStoryById(input.storyId, input.userId);
  if (!story) throw new Error('文章不存在或无权访问');
  const all = moduleImageTasks(story.body).filter(t => t.composition);
  const clicked = all.find(t => t.id === input.id);
  if (!clicked) throw new Error('未找到原版插图方案。');
  const tasks = all.filter(t => t.chapterId === clicked.chapterId && t.moduleId === clicked.moduleId);
  const [chapter, assets] = await Promise.all([getChapter(clicked.chapterId, input.userId), getStoryImageAssets(input.storyId, input.userId)]);
  if (!chapter || chapter.storyId !== input.storyId) throw new Error('文章不存在或无权访问');
  return {tasks, version:all.indexOf(clicked)+1, chapterVersion:chapter.version, missingReference:retryReferenceMissing(tasks, input.id, assets)};
}
async function sourcesFor(target: Target, expected: CompositionSource[], retryFromId?: string, provider: BookModuleImageTask['provider'] = 'gpt-image', adjustment = '', withoutImages?: boolean, expectedChapterVersion?:number) {
  const { story, chapter } = await owned(target);
  if (retryFromId && expectedChapterVersion !== undefined && chapter.version !== expectedChapterVersion)
    throw new Error('稿件已变化，请重新打开失败记录核对报价。');
  const texts = writingModuleTexts(chapter.blocks.body, chapter.blocks.writingStyle);
  const blocks = (chapter.blocks.writingStyle ?? []).map((b, i) => ({ ...b, text: texts[i] ?? '' }));
  const assets = await getStoryImageAssets(target.storyId, target.userId);
  const tasks = retryFromId ? moduleImageTasks(story.body).filter(t => matches(t,target)) : [];
  const retry = retryFromId ? compositionRetryPlan(tasks, retryFromId, provider, adjustment, withoutImages,
    retryReferenceMissing(tasks, retryFromId, assets)) : undefined;
  const sources = retry?.sources ?? compositionSources(blocks, target.moduleIds);
  if (hash(sources) !== hash(expected)) throw new Error('原模块已变化，请重新选择；已有结果保留在仓库');
  if (!retry?.textOnly && compositionReferences(sources, retry?.previousImage).some(url => !assets.some(a => a.imageUrl === url && a.availability !== 'missing')))
    throw new Error('参考图尚未保存到仓库，请先保存文章');
  const body = jsonRecord(story.body);
  const direction = normalizeStoryArtDirection(body.artDirection);
  const artDirection = activeArtSystemRecipe(body) ?? (direction.phase === 'locked' && !direction.recipe?.system ? direction.recipe : undefined);
  const context = retry?.articleContext ?? compositionArticleContext(blocks, sources);
  return { sources, assets, artDirection, context, body, retry };
}
async function saveResult(target: Target, id: string, result: ImageGenResult) {
  const task = await mutateModuleImageTasks(target, async (tasks, store) => {
    const task = tasks.find(t => t.id === id && matches(t, target));
    if (!task) throw new Error('图像方案不存在');
    if (task.status === 'succeeded' || task.status === 'failed') return task;
    const images = result.candidates?.length ? result.candidates : result.imageUrl ? [{ imageUrl: result.imageUrl, imageKey: result.imageKey }] : [];
    if (result.status === 'ok' && images.length) {
      task.candidates = await store(images.map(image => ({ ...image, prompt: task.composition!.compiledPrompt ?? '' })));
      task.status = 'succeeded'; delete task.error;
    } else if (task.providerTaskId || result.providerTaskId) {
      task.providerTaskId ||= result.providerTaskId;
      task.status = result.providerConfirmedFailure ? 'failed' : 'accepted';
      task.error = result.message;
    } else {
      task.status = result.submissionUncertain ? 'unknown' : 'failed';
      task.error = result.message || '生成未完成';
    }
    return task;
  });
  await settle(task);
  return task;
}
async function settle(task: BookModuleImageTask) {
  if (task.status === 'succeeded') await finishPublishingCoverBilling(task.composition!.billingOperationId, 'succeeded');
  else if (task.status === 'failed') await finishPublishingCoverBilling(task.composition!.billingOperationId, 'definite_failure');
  else if (task.status === 'unknown') await finishPublishingCoverBilling(task.composition!.billingOperationId, 'uncertain');
}

export async function generateBookImageComposition(input: Target & {
  retryFromId?: string; mjGateway?: '302' | 'legnext'; withoutImages?: boolean; expectedChapterVersion?:number;
  sources: CompositionSource[]; articleContext?: CompositionSource[]; sceneMaxCny?:number; instruction: string; previousTaskId: string | null; estimatedCny: number; provider?: BookModuleImageTask['provider'];
}) {
  if (input.withoutImages && !input.retryFromId) throw new Error('请先选择原版插图。');
  const { sources, assets, artDirection, context, body, retry } = await sourcesFor(input, input.sources, input.retryFromId, input.provider, input.instruction, input.withoutImages, input.expectedChapterVersion);
  const prior = await readBookImageComposition(input);
  if (prior && (pending(prior) || prior.id !== input.previousTaskId)) {
    if (retry) throw new Error('图像方案已有新回执，请重新核对。');
    return prior;
  }
  if (!prior && input.previousTaskId) throw new Error('图像方案已变化，请重新打开');
  const instructions = retry?.instructions ?? [...(prior?.composition?.instructions ?? []), input.instruction.trim()].filter(Boolean);
  const request = instructions.at(-1) ?? '';
  const articleContext = retry ? retry.articleContext : isLocalImageEdit(request) ? [] : context;
  if (hash(articleContext) !== hash(input.articleContext ?? [])) throw new Error('正文已变化，请重新打开方案并核对正文');
  const materials = compositionSources([...sources, ...articleContext].filter(source=>!retry?.textOnly || !readBookImage(source.text)));
  const creationEmotion = bookModuleEmotion(body, input.chapterId, materials.map(b => b.id));
  const prepareScene = input.sceneMaxCny !== undefined;
  if (retry && retry.sceneMaxCny !== input.sceneMaxCny) throw new Error('画面提炼报价已变化，请重新打开方案');
  if (prepareScene && (input.sceneMaxCny !== BOOK_SCENE_MAX_CNY || input.provider !== 'midjourney' || isLocalImageEdit(request) || !materials.some(b => !readBookImage(b.text))))
    throw new Error('画面提炼报价已变化，请重新打开方案');
  const previousImage = retry ? retry.previousImage : useCompositionPreviousImage(prior, articleContext, request, prepareScene) ? prior?.candidates[0]?.imageUrl : undefined;
  if (instructions.join('\n').length > 10000) throw new Error('修改说明较长，请重新选择素材开始新方案');
  const prompt = compositionPrompt(materials, instructions, Boolean(previousImage));
  if (prompt.length > (compositionReferences(sources, previousImage).length ? 11000 : 5000))
    throw new Error('素材文字较长，请缩小选择范围；本次不会截断你的要求或提交生成');
  const provider = input.provider ?? 'gpt-image';
  const estimatedCny = compositionQuote(materials, instructions, Boolean(previousImage), provider);
  if (Math.abs(input.estimatedCny - estimatedCny) > 0.001) throw new Error('方案费用已更新，请重新确认');
  // One durable successor per revision, even across tabs and different request bodies.
  const requestId = `composition:${hash([input.chapterId, key(input), prior?.id ?? 'first'])}`;
  const operationId = mediaBillingEnabled() ? publishingCoverOperationId(input.userId, input.storyId, requestId) : null;
  const id = randomUUID();
  const task = await mutateModuleImageTasks(input, tasks => {
    const current = tasks.filter(t => matches(t, input)).at(-1);
    if (current && (pending(current) || current.id !== input.previousTaskId)) {
      if (retry) throw new Error('图像方案已有新回执，请重新核对。');
      return current;
    }
    const replay = tasks.find(t => matches(t, input) && t.requestId === requestId);
    if (replay) return replay;
    const next: BookModuleImageTask = { id, createdAt:Date.now(), requestId, chapterId: input.chapterId, moduleId: key(input), sourceHash: hash(sources), provider, status: 'preparing', candidates: [], composition: { sources, instructions, previousTaskId: prior?.id ?? null, estimatedCny, billingOperationId: operationId } };
    if (retry) next.composition!.retrySourceId = retry.sourceId;
    if (retry?.textOnly) next.composition!.textOnlyRetry = true;
    if (articleContext.length) next.composition!.articleContext = articleContext;
    if (prepareScene) next.composition!.sceneMaxCny = BOOK_SCENE_MAX_CNY;
    tasks.push(next); return next;
  });
  if (task.id !== id) return task;
  let submitted = false;
  try {
    const isMj = provider === 'midjourney';
    const reservation = await reservePublishingCoverRender({ ...input, operationToken: requestId, provider: isMj ? provider : BOOK_COMPOSITION_MODEL, serverEstimateCny: estimatedCny });
    if (reservation.billed && reservation.replayed) throw new Error('已存在费用记录，请核对原任务，不能重新提交');
    const references = retry?.textOnly ? [] : compositionReferences(sources, previousImage);
    const options = { provider: 'gpt-image' as const, gptImageModel: BOOK_COMPOSITION_MODEL, fidelity: 'final' as const,
      aspectRatio: '3:2', gptSubmitOnly: true, gptTimeoutMs: 90000,
      onProviderTaskAccepted: async (providerTaskId: string) => {
        await mutateModuleImageTasks(input, tasks => {
          const current = tasks.find(t => t.id === id)!;
          current.providerTaskId = providerTaskId; current.status = 'accepted';
        });
      },
    };
    const gptProfileId = references.length ? 'image.gpt-image-2.5.edit' as const : 'image.gpt-image-2.5.generate' as const;
    const mjReferences = isMj ? await Promise.all(references.map(async url => {
      if (!needsProviderImageCopy(url)) return url;
      const asset = assets.find(a => a.imageUrl === url && a.availability !== 'missing');
      if (!asset) throw new Error('参考图已经变化，请重新选择。');
      const scope = { userId: input.userId, storyId: input.storyId, imageId: asset.id, roundId: id, reuseHostedThumbnail: true };
      const copy = await preparePreviewCoverCopy(scope, url);
      return (await openPreviewCoverCopy(copy, scope)).url;
    })) : [];
    const manuscript = materials.filter(source => !readBookImage(source.text)).map(source => source.text).join('\n\n');
    const latestRequest = instructions.at(-1) ?? (/^(?:请|帮我)?(?:只改|只换|仅修改|严格保留|完全保留)/u.test(manuscript) ? manuscript : '');
    const strictEdit = references.length > 0 && isLocalImageEdit(latestRequest);
    const originals = retry?.textOnly ? [] : compositionReferences(sources);
    // For a paragraph illustration, the original supplies style. Only a completed revision base supplies composition.
    const styleSourceUrl = articleContext.length > 0 && !strictEdit && sources.length === 1 ? originals[0] : undefined;
    const styleRef = styleSourceUrl && mjReferences[references.indexOf(styleSourceUrl)];
    const contentRefs = styleSourceUrl ? mjReferences.filter((_,i) => references[i] === previousImage) : mjReferences;
    const verifiedReferenceUrls = mjReferences.filter((_url,i)=>needsProviderImageCopy(references[i]));
    const mjOptions = {aspectRatio:'3:2', inlinePoll:false, verifiedReferenceUrls,
      ...(styleRef && {styleRef}), ...(contentRefs.length > 0 && {referenceImageUrl:contentRefs[0], referenceContextImageUrls:contentRefs.slice(1)})};
    const sourcePrompt = originals.length === 1 && (!instructions.length || styleSourceUrl)
      ? assets.find(asset => asset.imageUrl === originals[0])?.prompt : undefined;
    // Inherit the recorded style line, never the reference's scene or its old user brief.
    const referenceArtLanguage = sourcePrompt?.match(/^【(?:艺术谱系|参考图美术语言)】[ \t]*(?:\r?\n)?(?!【)([^\r\n【]+)/mu)?.[1]?.trim();
    const result = await renderViaGate({ creationEmotion, artDirection, storyId: input.storyId, sourceOwnerId: input.userId,
      referenceArtLanguage, conciseBookIllustration: isMj && Boolean(manuscript) && !strictEdit,
      prompt: strictEdit ? prompt : manuscript, userInstructions: strictEdit ? [prompt] : instructions, referenceImages: references,
      strictReferenceFidelity: strictEdit, longPrompt: true, outputPurpose: strictEdit ? 'image-edit' : 'book-illustration',
      referencePolicy: (strictEdit || previousImage) ? 'preserve-composition' : 'none',
    }, async compiled => {
      if (!strictEdit && [manuscript, ...instructions].some(part => !compiled.includes(part))) {
        throw new Error('素材或修改要求超过本轮容量，请缩小选择范围后再生成。');
      }
      let renderPrompt = compiled;
      if (prepareScene && !strictEdit) {
        const scene = await invokeImagePromptCompiler([
          {role:'system',content:'Describe one hand-made illustration in a short English paragraph. Open with the actual art medium and how the marks look on the paper. Translate every explicitly requested medium accurately, e.g. gouache for 水粉 and colored pencil for 彩铅. Choose the single instant that makes this story distinctive. Show the person performing the action, their expression and the object they are responding to in one physically possible pose. Retain the stated setting, colors, viewpoint and light. Keep displays and paperwork turned away. Render dialogue only through posture or gaze. Use only visible details grounded in the manuscript. Leave out brand names, utterances, printed marks, labels and interface details. Under 100 words, entirely in English.'},
          {role:'user',content:compiled},
        ], {key:requestId + ':scene',maxCostMinor:fromYuan(BOOK_SCENE_MAX_CNY)}).catch((error:unknown) => {
          if (error instanceof InferenceError && error.attempts.length && error.attempts.every(attempt =>
            attempt.category === 'rate_limit' && attempt.status === 429 && !attempt.acceptanceUnknown && !attempt.aborted)) return null;
          throw error;
        });
        if (scene) {
          const description = scene.text.trim();
          if (!/[A-Za-z]{3,}/u.test(description) || /--[a-z]|https?:\/\//iu.test(description)) throw new Error('画面提炼未返回有效的场景描述，本轮未提交出图');
          const picture = description.replace(/[“"][^”"\n]{1,80}[”"]/gu, '').replace(/\s{2,}/g,' ').trim();
          renderPrompt = withMidjourneyNegativeTerms('Hand-rendered illustration. ' + picture, [...MIDJOURNEY_DEFAULT_NEGATIVE_TERMS, 'speech bubbles']);
          await mutateModuleImageTasks(input, tasks => {
            const composition = tasks.find(t => t.id === id)!.composition!;
            composition.scenePreparation = {model:scene.modelLabel,maxCny:BOOK_SCENE_MAX_CNY,...scene.billing};
            composition.compiledPrompt = renderPrompt;
          });
        } else {
          await mutateModuleImageTasks(input, tasks => {
            tasks.find(t => t.id === id)!.composition!.sceneFallback = 'rate_limit';
          });
        }
      }
      const recordAttempt = async (profileId: RenderProfileId) => {
        const renderProfile = buildRenderSnapshot(profileId, {
          params: isMj ? mjOptions : { ...options, ...(references.length ? { requireInputImage: true, preferStructuralEdit: true, referenceContextImageUrls: references.slice(1) } : {}) },
          quoteInput: { composition: { sources: materials, instructions, revision: Boolean(previousImage) } },
          promptChars: renderPrompt.length,
        });
        await mutateModuleImageTasks(input, tasks => {
          const composition = tasks.find(t => t.id === id)!.composition!;
          composition.compiledPrompt = renderPrompt;
          composition.renderProfile = renderProfile;
        });
        submitted = true;
      };
      if (isMj) return submitBookMj(renderPrompt, mjOptions, options.onProviderTaskAccepted, input.mjGateway ?? true,
        gateway => recordAttempt(gateway === 'legnext' ? 'image.legnext-v7-fast' : 'image.mj-302'));
      await recordAttempt(gptProfileId);
      return references.length
        ? editImage(references[0], compiled, { ...options, renderProfileId: gptProfileId, requireInputImage: true, preferStructuralEdit: true, referenceContextImageUrls: references.slice(1) })
        : generateImage(compiled, { ...options, renderProfileId: gptProfileId });
    });
    return await saveResult(input, id, result);
  } catch (error) {
    return saveResult(input, id, { status: 'error', message: error instanceof Error ? error.message : '生成暂未完成', submissionUncertain: submitted });
  }
}

const refreshing = new Map<string, Promise<BookModuleImageTask | null>>();
export async function refreshBookImageComposition(target: Target & { taskId?:string }) {
  const task = target.taskId ? moduleImageTasks((await owned(target)).story.body).find(t => t.id === target.taskId && matches(t,target))
    : await readBookImageComposition(target);
  if (!task) return null;
  if (!task.providerTaskId || task.status !== 'accepted') { await settle(task); return task; }
  const existing = refreshing.get(task.id);
  if (existing) return existing;
  const receipt = task.providerTaskId;
  const lookup = isLegnextReceipt(receipt) ? resumeLegnextImage(receipt) : task.provider === 'midjourney'
    ? resume302MidjourneyTask(task.providerTaskId, bookMjReceiptLookup)
    : resume302GptImageTask(task.providerTaskId, { gptTimeoutMs: 8000, gptPollIntervalMs: 1000 });
  const work = lookup
    .then(async result => {
      const saved = await saveResult(target, task.id, result);
      if (task.provider === 'midjourney') bookMjLatency.observed(receipt, result);
      return saved;
    }).finally(() => refreshing.delete(task.id));
  refreshing.set(task.id, work);
  return work;
}
