import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Sparkles, Upload } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatComputeQuote } from '@shared/computeMoney';
import { trpc } from '@/lib/trpc';
import { recommendImageModel, type RecommendedImageOption } from '@shared/imageModelRecommendation';
import { estimateGptImageEditCost } from '@shared/imageRenderCost';
import { needsProviderImageCopy } from '@shared/providerImageUrl';
import { requestsStrictReferenceFidelity, type ShotRenderReferences } from '@shared/shotImageRender';
import {
  extractSpatialRelationsGuidance,
  formatSpatialRelationsBlock,
} from '@shared/shotSceneDirection';
import {
  defaultFrameRoleLabel,
  type TimelineImageStoryContext,
} from '@shared/storyArcTimeline';
import type { StoryMaterialState } from '@shared/storyMaterial';
import { InlineImagePrompt, type InlineImagePromptHandle } from './InlineImagePrompt';
import {
  appendSpatialRelationsToInstruction,
  appendStoryContextToInstruction,
  compileImageDraft,
  compileMultiFrameImageDraft,
  composeInstructionWithCarryover,
  composerDraftStorageKey,
  composerImages,
  extractImageRevisionHistory,
  initialImagePrompt,
  loadImageComposerDraft,
  promptParts,
  sanitizeEditablePromptSeed,
  saveImageComposerDraft,
  type ComposerImage,
  type ImageGenerationDraft,
  type ImageRevisionRound,
} from './imageGenerationDraft';
import { shotImageContinuityNotice } from './shotImageContinuityNotice';

export type ImportedExternalImageResult = {
  imageId: number;
  imageUrl: string;
  label?: string;
  normalizedForModels?: boolean;
};

export type ImageGenerationComposerRequest = {
  label: string; instruction: string; references: ShotRenderReferences;
  material: StoryMaterialState; estimatedCny: number; language: string;
  /** Pre-check thumbnail hosting consent when opened from an already-confirmed Todo flow. */
  defaultCopyConsent?: boolean;
  /** Optional model switch (MJ 4 candidates vs GPT Image 1 image). */
  allowProviderSwitch?: boolean;
  defaultProvider?: 'midjourney' | 'gpt-image';
  /** Optional extra prior revision rounds to display and carry over automatically. */
  previousFeedbackRounds?: ImageRevisionRound[];
  /** Optional timeline-aligned dialogue, emotional arc & intent context. */
  storyContext?: TimelineImageStoryContext;
  /** Allow specifying 1–4 frames belonging to this same shot (defaults to true). */
  allowMultiFrame?: boolean;
  /** Optional initial per-frame descriptions. */
  initialFrameDescriptions?: string[];
  /** Optional saved person-object spatial relations & observed orientation issues. */
  spatialBlocking?: {
    storyId?: number;
    stableShotId?: string;
    confirmedScene?: string;
    observedIssues?: string[];
    spatialAnchorSource?: 'user' | 'auto-widest' | 'none';
    spatialAnchorLabel?: string;
    worldStageMap?: string;
    cameraAngleSummary?: string;
    autoCharacterPortraits?: string[];
  };
  /** Optional external image import handler (auto-normalizes for models & binds to this shot's warehouse). */
  onImportImage?: (file: {
    fileName: string;
    mimeType: string;
    fileBase64: string;
  }) => Promise<ImportedExternalImageResult | null>;
  /** Optional explicit localStorage key for auto-saving/restoring composer drafts. */
  draftKey?: string;
};
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('read-failed'));
    reader.readAsDataURL(file);
  });
}
function isExternalImageFile(file: File): boolean {
  return file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(file.name);
}
export function ImageGenerationComposer({ request, onResolve }: {
  request: ImageGenerationComposerRequest;
  onResolve: (draft: ImageGenerationDraft | null) => void;
}) {
  const zh = request.language.startsWith('zh');
  const t = (cn: string, en: string) => zh ? cn : en;
  const allowMultiFrame = request.allowMultiFrame !== false;
  const draftStorageKey = useMemo(
    () =>
      request.draftKey ??
      composerDraftStorageKey(
        request.material.storyId,
        request.spatialBlocking?.stableShotId,
        request.label,
      ),
    [request.draftKey, request.material.storyId, request.spatialBlocking?.stableShotId, request.label],
  );
  const initialSavedDraftRef = useRef<ReturnType<typeof loadImageComposerDraft> | undefined>(undefined);
  if (initialSavedDraftRef.current === undefined) {
    initialSavedDraftRef.current = loadImageComposerDraft(draftStorageKey);
  }
  const initialSavedDraft = initialSavedDraftRef.current;
  const hasRestoredPollutedSeed = (text: string) =>
    /历史修改要求|Previous revision notes|【时间轴剧情与情绪】|【人-物空间关系与朝向】/.test(text);
  const [images, setImages] = useState(() => composerImages(request.material, request.language));
  const [frameCount, setFrameCount] = useState<1 | 2 | 3 | 4>(() => {
    if (!allowMultiFrame) return 1;
    if (initialSavedDraft) return initialSavedDraft.frameCount;
    const n = request.initialFrameDescriptions?.length ?? 1;
    return Math.max(1, Math.min(4, n)) as 1 | 2 | 3 | 4;
  });
  const [frameDocs, setFrameDocs] = useState<string[]>(() => {
    if (initialSavedDraft) {
      return [0, 1, 2, 3].map(idx => {
        const saved = initialSavedDraft.frameDocs[idx] ?? '';
        return hasRestoredPollutedSeed(saved) ? sanitizeEditablePromptSeed(saved) : saved;
      });
    }
    const seeded = [0, 1, 2, 3].map(idx => {
      const rawDesc =
        request.initialFrameDescriptions?.[idx] ?? (idx === 0 ? request.instruction : '');
      const cleanDesc = sanitizeEditablePromptSeed(rawDesc);
      return initialImagePrompt(cleanDesc, request.references);
    });
    return seeded;
  });
  const [draftStatus, setDraftStatus] = useState(() =>
    initialSavedDraft
      ? t(
          `已自动恢复上次填写的 ${initialSavedDraft.frameCount} 张草稿`,
          `Restored saved ${initialSavedDraft.frameCount}-frame draft`,
        )
      : '',
  );
  const skipFirstDraftSaveRef = useRef(true);
  const [activeFrameIndex, setActiveFrameIndex] = useState(0);
  const document = frameDocs[activeFrameIndex] ?? frameDocs[0] ?? '';
  const setFrameDoc = (idx: number, value: string) => {
    setFrameDocs(prev => prev.map((item, i) => (i === idx ? value : item)));
  };
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState('');
  const [importing, setImporting] = useState(false);
  const [draggingExternal, setDraggingExternal] = useState(false);
  const dragDepth = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [copyConsent, setCopyConsent] = useState(Boolean(request.defaultCopyConsent));
  const [provider, setProvider] = useState<'midjourney' | 'gpt-image'>(
    () => initialSavedDraft?.provider ?? request.defaultProvider ?? 'midjourney',
  );
  const [gptQuality, setGptQuality] = useState<'medium' | 'high'>(
    () => initialSavedDraft?.gptQuality ?? 'medium',
  );
  const [userPickedModel, setUserPickedModel] = useState(
    () => Boolean(initialSavedDraft?.userPickedModel),
  );
  const [carryPreviousFeedback, setCarryPreviousFeedback] = useState(
    () => initialSavedDraft?.carryPreviousFeedback ?? true,
  );
  const [includeStoryContext, setIncludeStoryContext] = useState(() =>
    initialSavedDraft?.includeStoryContext !== undefined
      ? initialSavedDraft.includeStoryContext
      : Boolean(request.storyContext?.promptContextBlock),
  );
  const [spatialOpen, setSpatialOpen] = useState(() => {
    if (request.spatialBlocking?.observedIssues?.length) return true;
    if (request.spatialBlocking?.confirmedScene?.trim()) return false;
    const initText = [
      request.storyContext?.dialogue,
      initialSavedDraft
        ? initialSavedDraft.frameDocs[0] ?? ''
        : request.initialFrameDescriptions?.[0] ?? request.instruction,
    ]
      .filter(Boolean)
      .join('\n');
    const detected = extractSpatialRelationsGuidance(initText);
    return (
      detected.hasDirectedAction ||
      detected.intent.recomposeRequired ||
      detected.intent.hasDistanceScaleRule
    );
  });
  const [spatialNote, setSpatialNote] = useState(
    () => initialSavedDraft?.spatialNote ?? request.spatialBlocking?.confirmedScene ?? ''
  );
  const [includeSpatialGuidance, setIncludeSpatialGuidance] = useState(
    () => initialSavedDraft?.includeSpatialGuidance ?? true,
  );
  const [sceneSaveHint, setSceneSaveHint] = useState('');
  const spatialStoryId = request.spatialBlocking?.storyId;
  const spatialShotId = request.spatialBlocking?.stableShotId;
  const sceneBasisQuery = trpc.artSystems.sceneBasis.useQuery(
    { storyId: spatialStoryId!, stableShotId: spatialShotId! },
    { enabled: spatialOpen && Boolean(spatialStoryId && spatialShotId), retry: false }
  );
  const sceneConfirmMut = trpc.artSystems.sceneConfirm.useMutation({ retry: false });
  const [importedImageIds, setImportedImageIds] = useState<number[]>([]);
  const [preview, setPreview] = useState<{ image: ComposerImage; anchor?: DOMRect } | null>(null);
  const [dimensions, setDimensions] = useState('');
  const editorRefs = useRef<Array<InlineImagePromptHandle | null>>([]);
  const activeEditor = () => editorRefs.current[activeFrameIndex] ?? editorRefs.current[0];
  const resolved = useRef(false);
  const errorTextFor = (code: string) =>
    code === 'empty-prompt' ? t('请填写生成描述。', 'Describe the image you want to generate.')
      : code === 'reference-limit' ? t('最多使用 4 张参考图片，请删除多余的图片标签。', 'Use up to 4 references. Remove extra image chips.')
      : code === 'duplicate-asset-kind' ? t('同一类素材只能使用一个版本，请删除多余的标签。', 'Use only one version of each asset type.')
      : code === 'prompt-limit' ? t('描述过长，请缩短至 2000 字以内。', 'Keep the description under 2,000 characters.')
      : t('部分参考已失效，请删除对应标签后重新选择。', 'A reference is unavailable. Remove its chip and choose again.');
  let draft: ImageGenerationDraft | undefined;
  let error = '';
  const activeDocs = frameDocs.slice(0, frameCount);
  const activeFrameDoc = activeDocs[activeFrameIndex] ?? activeDocs[0] ?? '';
  const spatialSourceText = [
    request.storyContext?.dialogue,
    activeFrameDoc,
    request.spatialBlocking?.confirmedScene,
    spatialNote,
  ]
    .filter(Boolean)
    .join('\n');
  const detectedSpatial = useMemo(
    () => extractSpatialRelationsGuidance(spatialSourceText),
    [spatialSourceText]
  );
  const observedOrientationIssues = useMemo(() => {
    const fromReq = request.spatialBlocking?.observedIssues ?? [];
    const fromBasis = sceneBasisQuery.data?.reading?.layout?.orientationIssues ?? [];
    return [...new Set([...fromReq, ...fromBasis].map(s => s.trim()).filter(Boolean))];
  }, [request.spatialBlocking?.observedIssues, sceneBasisQuery.data?.reading?.layout?.orientationIssues]);
  const handleSaveSpatialScene = async () => {
    if (!spatialStoryId || !spatialShotId || !spatialNote.trim()) return;
    const basisKey = sceneBasisQuery.data?.basisKey;
    if (!basisKey) {
      setSceneSaveHint(t('当前镜头暂无可保存的调度依据，生成时仍会直接生效。', 'Applied for this generation.'));
      return;
    }
    setSceneSaveHint(t('正在保存…', 'Saving…'));
    try {
      await sceneConfirmMut.mutateAsync({
        storyId: spatialStoryId,
        stableShotId: spatialShotId,
        basisKey,
        text: spatialNote.trim(),
      });
      setSceneSaveHint(t('已保存为本镜调度，后续生图与视频都会沿用。', 'Saved as shot blocking for future image & video steps.'));
    } catch (cause) {
      setSceneSaveHint(cause instanceof Error ? cause.message : t('保存失败，本次生成仍会生效。', 'Save failed; still applied to this run.'));
    }
  };
  try {
    draft = compileImageDraft(document, images, request.references);
  } catch (cause) {
    error = errorTextFor(cause instanceof Error ? cause.message : '');
  }
  const multiValidation = useMemo(() => {
    if (frameCount <= 1) return null;
    for (let i = 0; i < frameCount; i += 1) {
      try {
        compileImageDraft(activeDocs[i] ?? '', images, request.references);
      } catch (cause) {
        return { frameIndex: i, code: cause instanceof Error ? cause.message : 'invalid' };
      }
    }
    return null;
  }, [frameCount, activeDocs, images, request.references]);
  if (frameCount > 1) {
    error = multiValidation
      ? `${t(`第 ${multiValidation.frameIndex + 1} 张：`, `Img ${multiValidation.frameIndex + 1}: `)}${errorTextFor(multiValidation.code)}`
      : '';
  }
  const canSubmit = frameCount === 1 ? Boolean(draft) : !multiValidation;
  const countRefsInDoc = (doc: string) => {
    const keys = [...new Set(promptParts(doc).filter(part => part.key !== undefined).map(part => part.key!))];
    return keys.length;
  };
  const refs = draft?.references;
  const fallbackRefs = useMemo(() => {
    const keys = [
      ...new Set(promptParts(document).filter(part => part.key !== undefined).map(part => part.key!)),
    ];
    const imageIds: number[] = [];
    let assetCount = 0;
    for (const key of keys) {
      const option = images.find(item => item.key === key);
      if (option?.kind) assetCount += 1;
      else if (option?.imageId) imageIds.push(option.imageId);
    }
    return { imageIds, assetCount };
  }, [document, images]);
  const activeImageIds = refs?.imageIds ?? fallbackRefs.imageIds;
  const initialAnchorIds = request.references.imageIds;
  const userSwitchedAnchor =
    activeImageIds.length > 0 &&
    (activeImageIds.length !== initialAnchorIds.length ||
      activeImageIds.some((id, i) => id !== initialAnchorIds[i]));
  const spatialAnchorLine = userSwitchedAnchor
    ? t('空间定位：按你当前选用的参考素材推导', 'Spatial anchor: following your selected reference(s)')
    : request.spatialBlocking?.spatialAnchorSource === 'auto-widest' &&
        request.spatialBlocking.spatialAnchorLabel
      ? t(
          `自动空间定位：未手选素材，已自动沿用 ${request.spatialBlocking.spatialAnchorLabel} 推导场景与人物站位（若改选其他参考图将立即改按你的素材推）`,
          `Auto spatial anchor: using ${request.spatialBlocking.spatialAnchorLabel} (select your own reference to override)`
        )
      : '';
  const count = refs
    ? refs.imageIds.length + Object.keys(refs.assets).length
    : fallbackRefs.imageIds.length + fallbackRefs.assetCount;
  const primaryImageId = activeImageIds[0] ?? request.references.imageIds[0];
  const priorRounds = useMemo(() => {
    const derived = extractImageRevisionHistory(request.material, primaryImageId, request.language);
    const extra = request.previousFeedbackRounds ?? [];
    if (extra.length === 0) return derived;
    const seen = new Set(derived.map(round => `${round.imageId}:${round.feedback}`));
    return [
      ...derived,
      ...extra.filter(round => round.feedback.trim() && !seen.has(`${round.imageId}:${round.feedback}`)),
    ];
  }, [request.material, primaryImageId, request.language, request.previousFeedbackRounds]);
  const notice = refs ? shotImageContinuityNotice(request.material, refs, request.language) : '';
  const persistCurrentDraft = (overrideDocs?: string[]) => {
    const liveDocs =
      overrideDocs ??
      [0, 1, 2, 3].map(idx => editorRefs.current[idx]?.read() ?? frameDocs[idx] ?? '');
    return saveImageComposerDraft(draftStorageKey, {
      frameCount,
      frameDocs: liveDocs,
      spatialNote,
      provider,
      gptQuality,
      userPickedModel,
      carryPreviousFeedback,
      includeStoryContext,
      includeSpatialGuidance,
    });
  };
  const persistRef = useRef(persistCurrentDraft);
  persistRef.current = persistCurrentDraft;
  useEffect(() => {
    if (skipFirstDraftSaveRef.current) {
      skipFirstDraftSaveRef.current = false;
      return;
    }
    if (
      saveImageComposerDraft(draftStorageKey, {
        frameCount,
        frameDocs,
        spatialNote,
        provider,
        gptQuality,
        userPickedModel,
        carryPreviousFeedback,
        includeStoryContext,
        includeSpatialGuidance,
      })
    ) {
      setDraftStatus(t('草稿已自动保存', 'Draft auto-saved'));
    }
  }, [
    draftStorageKey,
    frameCount,
    frameDocs,
    spatialNote,
    provider,
    gptQuality,
    userPickedModel,
    carryPreviousFeedback,
    includeStoryContext,
    includeSpatialGuidance,
  ]);
  useEffect(() => {
    const handleBeforeUnload = () => {
      persistRef.current();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);
  const settle = (value: ImageGenerationDraft | null) => {
    if (resolved.current) return;
    persistCurrentDraft();
    resolved.current = true;
    onResolve(value);
  };
  const showPreview = (image: ComposerImage | null, anchor?: DOMRect) => { setDimensions(''); setPreview(image ? { image, anchor } : null); };
  const importExternalFiles = async (rawFiles: FileList | File[]) => {
    if (!request.onImportImage) return;
    const files = Array.from(rawFiles).filter(isExternalImageFile);
    if (!files.length) {
      setFeedback(t('请拖入图片文件（PNG / JPG / WebP 等）。', 'Please drop image files (PNG, JPG, WebP, etc.).'));
      return;
    }
    setImporting(true);
    setFeedback(t(`正在导入 ${files.length} 张外部图片并转为模型可识别格式…`, `Importing ${files.length} image(s) and normalizing for AI models…`));
    let currentCount = count;
    const importedIds: number[] = [];
    try {
      for (const file of files) {
        const fileBase64 = await fileToBase64(file);
        const mimeType = file.type || 'image/png';
        const res = await request.onImportImage({ fileName: file.name || 'external-image.png', mimeType, fileBase64 });
        if (!res) continue;
        const label = res.label || t(`本镜导入 · #${res.imageId}`, `Imported · #${res.imageId}`);
        const nextItem: ComposerImage = {
          key: `image:${res.imageId}`,
          imageId: res.imageId,
          label,
          imageUrl: res.imageUrl,
          image: {
            id: res.imageId,
            storyId: request.material.storyId,
            imageUrl: res.imageUrl,
            prompt: t(`外部导入：${file.name}`, `Imported: ${file.name}`),
            createdAt: new Date().toISOString(),
          } as ComposerImage['image'],
        };
        setImages(prev => prev.some(item => item.key === nextItem.key) ? prev : [nextItem, ...prev]);
        setImportedImageIds(prev => prev.includes(res.imageId) ? prev : [...prev, res.imageId]);
        importedIds.push(res.imageId);
        if (currentCount < 4) {
          activeEditor()?.insert(nextItem);
          currentCount += 1;
        }
      }
      if (importedIds.length > 0) {
        const idsText = importedIds.map(id => `#${id}`).join('、');
        setFeedback(t(
          `已导入 ${idsText}，已转为模型标准格式并归入本镜仓库（可直接作为 AI 参考图）。`,
          `Imported ${idsText}, normalized for AI models, and added to this shot's warehouse.`
        ));
      }
    } catch (cause) {
      setFeedback(cause instanceof Error ? cause.message : t('外部图片导入失败，请重试。', 'Failed to import external image.'));
    } finally {
      setImporting(false);
    }
  };
  const handleDragEnter = (event: DragEvent) => {
    if (!request.onImportImage) return;
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDraggingExternal(true);
  };
  const handleDragOver = (event: DragEvent) => {
    if (!request.onImportImage) return;
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const handleDragLeave = (event: DragEvent) => {
    if (!request.onImportImage) return;
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDraggingExternal(false);
  };
  const handleDrop = (event: DragEvent) => {
    if (!request.onImportImage) return;
    if (!event.dataTransfer.files?.length) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDraggingExternal(false);
    void importExternalFiles(event.dataTransfer.files);
  };
  const handlePaste = (event: ClipboardEvent) => {
    if (!request.onImportImage) return;
    const files = Array.from(event.clipboardData.files ?? []).filter(isExternalImageFile);
    if (!files.length) return;
    event.preventDefault();
    void importExternalFiles(files);
  };
  const visible = images.filter(image => `${image.label} ${image.image?.prompt ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  const style = request.material.filmStyleReference;
  const referencedImages = useMemo(
    () =>
      activeImageIds
        .map(id => images.find(img => img.key === `image:${id}`))
        .filter((img): img is ComposerImage => Boolean(img)),
    [activeImageIds, images]
  );
  const referencedOrderByKey = useMemo(() => {
    const map = new Map<string, number>();
    referencedImages.forEach((img, idx) => {
      map.set(img.key, idx + 1);
    });
    return map;
  }, [referencedImages]);
  const referencedAssetKeys = useMemo(() => {
    const set = new Set<string>();
    for (const part of promptParts(document)) {
      if (part.key === undefined) continue;
      const option = images.find(item => item.key === part.key);
      if (option?.kind) set.add(option.key);
    }
    return set;
  }, [document, images]);
  const hasUserImportedRef = useMemo(
    () =>
      referencedImages.some(
        img =>
          importedImageIds.includes(img.image?.id ?? -1) ||
          /导入|肖像|外部/i.test(`${img.label} ${img.image?.prompt ?? ''}`)
      ),
    [referencedImages, importedImageIds]
  );
  const recommendation = useMemo(
    () =>
      recommendImageModel({
        instruction: draft?.instruction ?? request.instruction,
        referenceCount: count,
        hasUserImportedRef,
        isEdit: request.defaultProvider === 'gpt-image',
      }),
    [draft?.instruction, request.instruction, count, hasUserImportedRef, request.defaultProvider]
  );
  useEffect(() => {
    if (!request.allowProviderSwitch || userPickedModel) return;
    setProvider(recommendation.provider);
    if (recommendation.provider === 'gpt-image') {
      setGptQuality(recommendation.gptQuality);
    }
  }, [request.allowProviderSwitch, userPickedModel, recommendation.provider, recommendation.gptQuality]);
  const selectModelOption = (opt: RecommendedImageOption) => {
    setUserPickedModel(true);
    if (opt === 'midjourney') {
      setProvider('midjourney');
    } else {
      setProvider('gpt-image');
      setGptQuality(opt === 'gpt-high' ? 'high' : 'medium');
    }
  };
  const activeOption: RecommendedImageOption =
    provider === 'midjourney' ? 'midjourney' : gptQuality === 'high' ? 'gpt-high' : 'gpt-medium';
  const isGpt = provider === 'gpt-image';
  const gptEstimate = estimateGptImageEditCost(gptQuality);
  const gptMediumEstimate = estimateGptImageEditCost('medium');
  const gptHighEstimate = estimateGptImageEditCost('high');
  const activeEstimatedCny = isGpt ? gptEstimate.estimatedCny : request.estimatedCny;
  const totalEstimatedCny = +(activeEstimatedCny * frameCount).toFixed(2);
  const needsCopy = !isGpt && !!style?.image && !refs?.assets.style && needsProviderImageCopy(style.image.imageUrl);
  const submit = () => {
    const liveDocs = Array.from({ length: frameCount }, (_, idx) =>
      editorRefs.current[idx]?.read() ?? frameDocs[idx] ?? ''
    );
    const contextBlock = includeStoryContext ? request.storyContext?.promptContextBlock : null;
    if (frameCount > 1) {
      const multi = compileMultiFrameImageDraft({
        documents: liveDocs,
        options: images,
        initial: request.references,
        priorRounds,
        carryPreviousFeedback,
        storyContextBlock: contextBlock,
        includeSpatialGuidance,
        confirmedScene: request.spatialBlocking?.confirmedScene,
        userSpatialNote: spatialNote,
        storyDialogue: request.storyContext?.dialogue,
        language: request.language,
      });
      if (!multi.ok) {
        setActiveFrameIndex(multi.frameIndex);
        setFeedback(`${t(`第 ${multi.frameIndex + 1} 张：`, `Img ${multi.frameIndex + 1}: `)}${errorTextFor(multi.code)}`);
        return;
      }
      const frames = multi.frames.map(frame => {
        const nextRefs = { ...frame.references };
        if (!isGpt && style?.image && !nextRefs.assets.style) {
          nextRefs.filmStyleVersion = style.version;
          if (needsProviderImageCopy(style.image.imageUrl)) {
            if (!copyConsent) return null;
            nextRefs.filmStyleCopyImageId = style.imageId;
            nextRefs.allowPublicHosting = true;
          }
        }
        return { ...frame, references: nextRefs };
      });
      if (frames.some(item => item === null)) return;
      const validFrames = frames as NonNullable<(typeof frames)[number]>[];
      settle({
        instruction: validFrames[0]!.instruction,
        references: validFrames[0]!.references,
        referenceUrls: validFrames[0]!.referenceUrls,
        imageProvider: provider,
        ...(isGpt ? { gptImageQuality: gptQuality } : {}),
        estimatedCny: totalEstimatedCny,
        frames: validFrames,
        rawFrameDocs: liveDocs,
        frameCount,
      });
      return;
    }
    if (!draft) return;
    const value = compileImageDraft(liveDocs[0] ?? '', images, request.references);
    const referenceUrls = value.references.imageIds
      .map(id => images.find(img => img.key === `image:${id}`)?.imageUrl)
      .filter((url): url is string => Boolean(url));
    if (!isGpt && style?.image && !value.references.assets.style) {
      value.references.filmStyleVersion = style.version;
      if (needsProviderImageCopy(style.image.imageUrl)) {
        if (!copyConsent) return;
        value.references.filmStyleCopyImageId = style.imageId;
        value.references.allowPublicHosting = true;
      }
    }
    const baseInstruction = composeInstructionWithCarryover(
      value.instruction,
      priorRounds,
      carryPreviousFeedback,
      request.language,
    );
    const withStoryCtx = includeStoryContext
      ? appendStoryContextToInstruction(baseInstruction, contextBlock)
      : baseInstruction;
    const spatialBlock = includeSpatialGuidance
      ? formatSpatialRelationsBlock({
          confirmedScene: request.spatialBlocking?.confirmedScene,
          userSpatialNote: spatialNote,
          sourceText: [request.storyContext?.dialogue, liveDocs[0] ?? ''].filter(Boolean).join('\n'),
        })
      : '';
    const finalInstruction = spatialBlock
      ? appendSpatialRelationsToInstruction(withStoryCtx, spatialBlock)
      : withStoryCtx;
    settle({
      ...value,
      instruction: finalInstruction,
      referenceUrls,
      imageProvider: provider,
      ...(isGpt ? { gptImageQuality: gptQuality } : {}),
      estimatedCny: activeEstimatedCny,
      rawFrameDocs: [0, 1, 2, 3].map(idx => editorRefs.current[idx]?.read() ?? frameDocs[idx] ?? ''),
      frameCount,
    });
  };
  return <Dialog open onOpenChange={open => { if (!open) settle(null); }}>
    <DialogContent
      onOpenAutoFocus={event => { event.preventDefault(); activeEditor()?.focus(); }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
      className="z-[160] flex max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-5xl sm:max-w-5xl flex-col gap-3.5 overflow-hidden bg-background p-4 sm:gap-4 sm:p-5"
    >
      {draggingExternal && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary bg-background/90 backdrop-blur-sm"
        >
          <Upload className="h-8 w-8 text-primary" />
          <p className="text-sm font-medium text-foreground">
            {t('松开即可导入外部图片到本镜素材仓库', 'Drop to import external image(s) into this shot')}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('自动转为模型可识别的标准格式，并可直接作为 AI 参考图', 'Auto-normalized for AI models and ready as reference')}
          </p>
        </div>
      )}
      <DialogHeader className="shrink-0">
        <DialogTitle>{t('编辑生成描述', 'Edit image description')} <span className="ml-2 text-sm font-normal text-muted-foreground">{request.label}</span></DialogTitle>
        <DialogDescription className="leading-5">
          {t('修改文字，或点击仓库图片插入引用。悬停图片标签可查看详情。', 'Edit the text or click a library image to insert it. Hover over an image chip for details.')}
          {draftStatus ? <span className="ml-1.5 inline-block text-muted-foreground/80">· {draftStatus}</span> : null}
        </DialogDescription>
      </DialogHeader>
      <div
        data-testid="image-composer-split"
        className="grid min-h-0 flex-1 gap-4 overflow-y-auto min-[520px]:grid-cols-[minmax(0,1fr)_210px] sm:grid-cols-[minmax(0,1fr)_250px] md:grid-cols-[minmax(0,1fr)_290px] lg:grid-cols-[minmax(0,1fr)_320px] min-[520px]:overflow-hidden"
      >
        <section
          data-testid="image-composer-description-pane"
          className="min-w-0 space-y-3 min-[520px]:min-h-0 min-[520px]:overflow-y-auto min-[520px]:pr-1"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2.5">
              <label className="font-medium">{t('生成描述', 'Image description')}</label>
              {allowMultiFrame && (
                <div
                  role="group"
                  data-testid="composer-frame-count"
                  aria-label={t('生成张数', 'Number of frames')}
                  className="inline-flex items-center rounded-md border border-border/80 bg-muted/40 p-0.5 text-[11px]"
                >
                  {([1, 2, 3, 4] as const).map(n => {
                    const selected = frameCount === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setFrameCount(n);
                          if (activeFrameIndex >= n) setActiveFrameIndex(n - 1);
                          setFeedback('');
                        }}
                        className={`rounded px-2 py-0.5 transition ${
                          selected
                            ? 'bg-background font-medium text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {t(`${n}张`, `${n}`)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <span className="text-xs text-muted-foreground">
              {frameCount > 1
                ? t(`当前编辑第 ${activeFrameIndex + 1} 张 · ${count}/4 张参考`, `Editing #${activeFrameIndex + 1} · ${count}/4 refs`)
                : `${count}/4 ${t('张参考', 'references')}`}
            </span>
          </div>
          {referencedImages.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-primary/25 bg-primary/5 px-2.5 py-1.5 text-[11px]">
              <span className="font-medium text-primary">{t('本次将发给模型：', 'Attached for model:')}</span>
              {referencedImages.map((img, idx) => (
                <span key={img.key} className="inline-flex items-center gap-1 rounded bg-background px-1.5 py-0.5 text-foreground shadow-xs">
                  <img src={img.imageUrl} alt="" className="h-4 w-4 rounded object-cover" />
                  <span>{t(`图${idx + 1}`, `Img ${idx + 1}`)} · {img.label}</span>
                </span>
              ))}
            </div>
          ) : isGpt ? (
            <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
              {t('当前未附参考图（0/4）：如需改人脸或基于原图修改，请先点击右侧仓库图片（如 0318、0327）插入后再生成。', 'No reference images attached (0/4). Click images on the right to attach them before editing a face or scene.')}
            </p>
          ) : null}
          {frameCount === 1 ? (
            <InlineImagePrompt
              ref={el => { editorRefs.current[0] = el; }}
              initialValue={frameDocs[0] ?? ''}
              images={images}
              label={t('生成描述', 'Image description')}
              onChange={value => { setFrameDoc(0, value); setFeedback(''); }}
              onPreview={showPreview}
            />
          ) : (
            <div className="space-y-2.5">
              <p className="text-[11px] leading-4 text-muted-foreground">
                {t(
                  `本镜将同时并行生成 ${frameCount} 张图并全部归属本镜；每张完成后即时展示，且画面描述会自动供后续视频分析参考。`,
                  `Will generate ${frameCount} frames for this shot in parallel; each appears as it finishes and informs video analysis.`
                )}
              </p>
              {Array.from({ length: frameCount }, (_, idx) => {
                const roleLabel = defaultFrameRoleLabel(idx, frameCount, zh);
                const isActive = activeFrameIndex === idx;
                const refCount = countRefsInDoc(frameDocs[idx] ?? '');
                return (
                  <div
                    key={idx}
                    data-testid={`composer-frame-card-${idx}`}
                    onPointerDown={() => setActiveFrameIndex(idx)}
                    className={`space-y-1.5 rounded-lg border p-2 transition ${
                      isActive ? 'border-primary/50 bg-primary/[0.03]' : 'border-border/70 bg-background/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => { setActiveFrameIndex(idx); editorRefs.current[idx]?.focus(); }}
                        className="flex items-center gap-1.5 font-medium text-foreground"
                      >
                        <span>{t(`第 ${idx + 1} 张`, `Frame ${idx + 1}`)}{roleLabel ? ` · ${roleLabel}` : ''}</span>
                        {isActive && (
                          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] text-primary">
                            {t('编辑中', 'Active')}
                          </span>
                        )}
                      </button>
                      <span className="text-muted-foreground">{refCount}/4 {t('张参考', 'refs')}</span>
                    </div>
                    <InlineImagePrompt
                      compact
                      ref={el => { editorRefs.current[idx] = el; }}
                      initialValue={frameDocs[idx] ?? ''}
                      images={images}
                      label={t(`第 ${idx + 1} 张画面描述`, `Frame ${idx + 1} description`)}
                      onFocus={() => setActiveFrameIndex(idx)}
                      onChange={value => { setFrameDoc(idx, value); setFeedback(''); }}
                      onPreview={showPreview}
                    />
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <p>{t('选中图片标签后可按删除键移除；本次修改只用于这次生成。', 'Select a chip and press Delete to remove it. These edits apply to this generation only.')}</p>
            {feedback && <p role="status" className="text-primary font-medium">{feedback}</p>}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {needsCopy && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={copyConsent}
            onChange={event => setCopyConsent(event.target.checked)} />{t('允许本轮将缩图上传至 OSS 或 302，供图片服务读取。持有链接的人也可查看缩图。', 'Upload the thumbnail to OSS or 302 for this request. Anyone with its link can view it.')}</label>}
          {notice && <p className="text-xs leading-5 whitespace-pre-line text-muted-foreground">{notice}</p>}
          {style?.image && <div className="flex items-center gap-3 rounded-md bg-muted/60 p-3">
            <button type="button" className="shrink-0 rounded focus-visible:ring-2 focus-visible:ring-primary" onMouseEnter={event => showPreview({ key: `image:${style.imageId}`, label: style.name, imageUrl: style.image!.imageUrl, image: style.image! }, event.currentTarget.getBoundingClientRect())} onMouseLeave={() => showPreview(null)} onFocus={event => showPreview({ key: `image:${style.imageId}`, label: style.name, imageUrl: style.image!.imageUrl, image: style.image! }, event.currentTarget.getBoundingClientRect())} onBlur={() => showPreview(null)} aria-label={t('查看全片画风参考', 'View film style reference')}><img src={style.image.imageUrl} alt="" className="h-12 w-16 rounded object-cover" /></button>
            <div className="text-xs leading-5"><p className="font-medium">{t('全片画风参考', 'Film style reference')} · V{style.version}</p><p className="text-muted-foreground">{t('独立保留笔触、色彩和材质；可在对话中更换或停用。', 'Keeps drawing style, colors and textures. Change or disable it in chat.')}</p></div>
          </div>}
          {draft && requestsStrictReferenceFidelity(draft.instruction) && count > 0 && <p className="text-xs text-amber-700">{t('MJ 会重绘参考图，细节不保证完全一致；请检查候选再采用。', 'MJ redraws references, so details may change. Review candidates before adopting.')}</p>}
          {request.allowProviderSwitch && (
            <div className="space-y-2 rounded-lg border border-border/80 bg-muted/35 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">{t('生图模型与档位', 'Model & quality')}</span>
                <span className="inline-flex items-center gap-1 text-[11px] text-primary">
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span>{userPickedModel ? t('已手动选择', 'Manual choice') : t('已按你的意图自动推荐', 'Auto-recommended for your edit')}</span>
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                {([
                  {
                    id: 'gpt-medium' as const,
                    title: t('GPT 快改', 'GPT Fast'),
                    meta: t(`1 张 · 25-40s · ${formatComputeQuote(gptMediumEstimate.estimatedCny)}`, `1 img · 25-40s · ${formatComputeQuote(gptMediumEstimate.estimatedCny)}`),
                    desc: t('改人脸 / 局部修改 / 多图融合', 'Face, local edit & multi-ref'),
                  },
                  {
                    id: 'gpt-high' as const,
                    title: t('GPT 精修', 'GPT High'),
                    meta: t(`1 张 · 90-150s · ${formatComputeQuote(gptHighEstimate.estimatedCny)}`, `1 img · 90-150s · ${formatComputeQuote(gptHighEstimate.estimatedCny)}`),
                    desc: t('高细节最终定稿', 'Max detail final polish'),
                  },
                  {
                    id: 'midjourney' as const,
                    title: t('MJ 探索', 'MJ Explore'),
                    meta: t(`4 张候选 · ${formatComputeQuote(request.estimatedCny)}`, `4 images · ${formatComputeQuote(request.estimatedCny)}`),
                    desc: t('纯文字探索大场景构图与氛围', 'Fresh scene & mood exploration'),
                  },
                ]).map(opt => {
                  const selected = activeOption === opt.id;
                  const isRec = recommendation.option === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => selectModelOption(opt.id)}
                      className={`flex flex-col items-start gap-0.5 rounded-md border px-2.5 py-2 text-left transition ${
                        selected
                          ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
                          : 'border-border bg-background hover:border-primary/40 hover:bg-muted/40'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="font-semibold text-foreground">{opt.title}</span>
                        {isRec && (
                          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                            {t('推荐', 'Best')}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-foreground/85">{opt.meta}</span>
                      <span className="text-[10.5px] text-muted-foreground">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {zh ? recommendation.reasonZh : recommendation.reasonEn}
              </p>
            </div>
          )}
          {priorRounds.length > 0 && (
            <div
              data-testid="previous-feedback-carryover"
              className="space-y-1.5 rounded-md border border-border/80 bg-muted/40 p-2.5 text-xs"
            >
              <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={carryPreviousFeedback}
                  onChange={event => setCarryPreviousFeedback(event.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border"
                />
                <span>
                  {t(
                    `自动沿用前 ${priorRounds.length} 轮修改意见（本轮只需写新调整，无需重复说明）`,
                    `Auto-carry ${priorRounds.length} prior revision note(s) (type only new changes below)`
                  )}
                </span>
              </label>
              <ul className="max-h-24 space-y-1 overflow-y-auto pl-5 text-[11px] leading-4 text-muted-foreground">
                {priorRounds.map((round, index) => (
                  <li key={`${round.imageId}-${index}`} className="list-disc break-words">
                    <span className="font-medium text-foreground/85">{round.versionLabel}</span>：{round.feedback}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {request.storyContext && (request.storyContext.dialogue || request.storyContext.emotion || request.storyContext.intentSummary) && (
            <div
              data-testid="composer-story-context"
              className="space-y-1 rounded-md border border-border/80 bg-muted/35 px-2.5 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={includeStoryContext}
                    onChange={event => setIncludeStoryContext(event.target.checked)}
                    className="h-3.5 w-3.5 rounded border-border"
                  />
                  <span>{t('带入时间轴台词与情绪上下文', 'Include timeline dialogue & emotion context')}</span>
                </label>
                <span className="flex flex-wrap items-center gap-1 text-[10.5px] text-muted-foreground">
                  <span className="rounded bg-background/80 px-1.5 py-0.5 font-mono">{request.storyContext.timeRangeLabel}</span>
                  <span className="rounded bg-background/80 px-1.5 py-0.5 font-medium text-foreground/85">{request.storyContext.beat}</span>
                  <span className="rounded bg-background/80 px-1.5 py-0.5">
                    {request.storyContext.emotion} · {request.storyContext.intensity}/100 · {request.storyContext.trend}
                  </span>
                </span>
              </div>
              {request.storyContext.dialogue && (
                <p className="line-clamp-2 pl-5 text-[11px] leading-4 text-foreground/85">
                  <span className="text-muted-foreground">{t('台词：', 'Dialogue: ')}</span>
                  {request.storyContext.dialogue}
                </p>
              )}
              {(request.storyContext.pacingHint || request.storyContext.intentSummary) && (
                <p className="line-clamp-2 pl-5 text-[10.5px] leading-4 text-muted-foreground">
                  <span>{t('节奏与意图：', 'Pacing & intent: ')}</span>
                  {request.storyContext.pacingHint}
                  {request.storyContext.intentSummary ? `（${request.storyContext.intentSummary}）` : ''}
                </p>
              )}
            </div>
          )}
          <details
            data-testid="composer-spatial-relations"
            open={spatialOpen}
            onToggle={event => setSpatialOpen(event.currentTarget.open)}
            className="rounded-md border border-border/80 bg-muted/25 px-2.5 py-1.5 text-xs"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-foreground">
              <span>{t('人-物空间调度（朝向 · 距离 · 动作）', 'Subject-object blocking (facing · distance · action)')}</span>
              <span className={`rounded px-1.5 py-0.5 text-[10.5px] font-normal ${
                observedOrientationIssues.length > 0
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : spatialNote.trim()
                    ? 'bg-primary/15 text-primary'
                    : detectedSpatial.hasDirectedAction || detectedSpatial.intent.recomposeRequired
                      ? 'bg-primary/10 text-primary'
                      : 'text-muted-foreground'
              }`}>
                {observedOrientationIssues.length > 0
                  ? t(`发现 ${observedOrientationIssues.length} 处朝向偏差`, `${observedOrientationIssues.length} facing issue(s)`)
                  : spatialNote.trim()
                    ? t('已填写调度', 'Custom blocking')
                    : detectedSpatial.intent.hasDistanceScaleRule && detectedSpatial.intent.recomposeRequired
                      ? t('已识别高差距离与机位重构', 'Distance & camera rebuild')
                      : detectedSpatial.intent.forbidSingleForegroundHero ||
                          detectedSpatial.intent.ensembleAction ||
                          detectedSpatial.intent.widerFraming
                        ? t('已识别群像动作与广角覆写', 'Ensemble wide rebuild')
                        : detectedSpatial.hasDirectedAction
                          ? t('已自动识别定向朝向约束', 'Auto orientation rule')
                          : t('可选：明确谁面向谁、距离与动作', 'Optional')}
              </span>
            </summary>
            <div className="mt-2 space-y-2 border-t border-border/60 pt-2">
              {(spatialAnchorLine ||
                request.spatialBlocking?.worldStageMap ||
                request.spatialBlocking?.cameraAngleSummary ||
                Boolean(request.spatialBlocking?.autoCharacterPortraits?.length)) && (
                <div className="space-y-0.5 rounded bg-background/70 px-2.5 py-1.5 text-[11px] leading-4 text-muted-foreground">
                  {spatialAnchorLine && <p>{spatialAnchorLine}</p>}
                  {request.spatialBlocking?.worldStageMap && (
                    <p>{t(`三维空间基准：${request.spatialBlocking.worldStageMap}`, `3D stage map: ${request.spatialBlocking.worldStageMap}`)}</p>
                  )}
                  {request.spatialBlocking?.cameraAngleSummary && (
                    <p>{t(`情绪与机位记忆：${request.spatialBlocking.cameraAngleSummary}`, `Emotion & camera memory: ${request.spatialBlocking.cameraAngleSummary}`)}</p>
                  )}
                  {Boolean(request.spatialBlocking?.autoCharacterPortraits?.length) && (
                    <p>
                      {t(
                        `自动继承人物定妆：${request.spatialBlocking!.autoCharacterPortraits!.join('、')}（生图时按角色区域自动套用）`,
                        `Auto-inherited portraits: ${request.spatialBlocking!.autoCharacterPortraits!.join(', ')}`
                      )}
                    </p>
                  )}
                </div>
              )}
              {observedOrientationIssues.length > 0 && (
                <div className="rounded bg-amber-500/10 px-2 py-1.5 text-[11px] leading-4 text-amber-900 dark:text-amber-200">
                  <p className="font-medium">{t('原图朝向待纠正：', 'Detected facing issues:')}</p>
                  <ul className="list-disc pl-4">
                    {observedOrientationIssues.map((issue, i) => (
                      <li key={i}>{issue}</li>
                    ))}
                  </ul>
                </div>
              )}
              {detectedSpatial.summaryLines.length > 0 && (
                <ul className="space-y-0.5 rounded bg-background/70 px-2.5 py-1.5 text-[11px] leading-4 text-muted-foreground">
                  {detectedSpatial.summaryLines.map((line, i) => (
                    <li key={i} className="list-disc ml-3.5">{line}</li>
                  ))}
                </ul>
              )}
              <textarea
                rows={2}
                maxLength={1200}
                value={spatialNote}
                onChange={event => { setSpatialNote(event.target.value); setSceneSaveHint(''); }}
                placeholder={t(
                  '例如：前景喊话战士位于城墙下，转身面向后方高处城头仰头喊话（侧背对镜头），绝不背对城墙；右下两人抬担架撤离。',
                  'e.g. Foreground soldier stands at the wall foot facing up toward the parapet (three-quarter rear view), never back-turned to the wall.'
                )}
                className="w-full rounded border bg-background px-2 py-1.5 text-xs leading-5 outline-none focus:ring-1 focus:ring-primary/40"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <label className="flex cursor-pointer items-center gap-1.5 text-foreground/85">
                  <input
                    type="checkbox"
                    checked={includeSpatialGuidance}
                    onChange={event => setIncludeSpatialGuidance(event.target.checked)}
                    className="h-3.5 w-3.5 rounded border-border"
                  />
                  <span>{t('生成时强制带入朝向与空间约束', 'Enforce facing & spatial constraints')}</span>
                </label>
                {spatialStoryId && spatialShotId && spatialNote.trim() && (
                  <button
                    type="button"
                    disabled={sceneConfirmMut.isPending}
                    onClick={() => void handleSaveSpatialScene()}
                    className="text-primary underline underline-offset-2 disabled:opacity-40"
                  >
                    {sceneConfirmMut.isPending ? t('保存中…', 'Saving…') : t('保存为本镜调度', 'Save as shot blocking')}
                  </button>
                )}
              </div>
              {sceneSaveHint && <p className="text-[10.5px] text-muted-foreground">{sceneSaveHint}</p>}
            </div>
          </details>
        </section>
        <aside
          data-testid="image-composer-warehouse-pane"
          className="min-w-0 flex flex-col border-t pt-4 min-[520px]:min-h-0 min-[520px]:overflow-hidden min-[520px]:border-t-0 min-[520px]:border-l min-[520px]:pl-4 min-[520px]:pt-0"
        >
          <div className="shrink-0 flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">{t('仓库 · 图片', 'Library · Images')} <span className="font-normal text-muted-foreground">{images.length}</span></h3>
            {request.onImportImage && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  aria-label={t('选择外部图片导入仓库', 'Choose external images to import')}
                  onChange={event => {
                    if (event.target.files?.length) {
                      void importExternalFiles(event.target.files);
                      event.target.value = '';
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md border border-dashed border-primary/50 bg-primary/5 px-2 py-1 text-[11px] font-medium text-primary transition hover:border-primary hover:bg-primary/10 disabled:opacity-50"
                >
                  {importing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                  <span>{importing ? t('导入中…', 'Importing…') : t('导入外部图', 'Import image')}</span>
                </button>
              </>
            )}
          </div>
          {request.onImportImage && (
            <p className="shrink-0 mt-1.5 text-[11px] leading-4 text-muted-foreground">
              {t('支持把外部图片直接拖进此窗口或粘贴，将自动转为模型标准格式并归入本镜仓库。', 'Drag & drop or paste external images here; auto-normalized for AI models and saved to this shot.')}
            </p>
          )}
          <input aria-label={t('搜索仓库图片', 'Search library images')} placeholder={t('搜索镜头、编号或描述', 'Search shot, ID or description')} value={search} onChange={event => setSearch(event.target.value)} className="shrink-0 my-2.5 w-full rounded-md border bg-background px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-primary/30" />
          <div className="grid min-h-0 flex-1 auto-rows-max content-start grid-cols-2 gap-2 overflow-y-auto pr-1">
            {visible.map(image => {
              const refOrder = referencedOrderByKey.get(image.key);
              const isReferenced = refOrder !== undefined || referencedAssetKeys.has(image.key);
              return (
                <button
                  key={image.key}
                  type="button"
                  aria-pressed={isReferenced}
                  aria-label={`${t('插入', 'Insert')} ${image.label}`}
                  className={`group overflow-hidden rounded-md border text-left transition-colors focus-visible:ring-2 focus-visible:ring-primary ${
                    isReferenced
                      ? 'border-primary bg-primary/5 ring-1 ring-primary/35'
                      : 'hover:border-primary'
                  }`}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => { activeEditor()?.insert(image); setFeedback(frameCount > 1 ? t(`已插入 ${image.label}（第 ${activeFrameIndex + 1} 张）`, `Inserted ${image.label} (Frame ${activeFrameIndex + 1})`) : t(`已插入 ${image.label}`, `Inserted ${image.label}`)); showPreview(null); }}
                  onMouseEnter={event => showPreview(image, event.currentTarget.getBoundingClientRect())}
                  onMouseLeave={() => showPreview(null)}
                  onFocus={event => showPreview(image, event.currentTarget.getBoundingClientRect())}
                  onBlur={() => showPreview(null)}
                >
                  <div className="relative">
                    <img src={image.imageUrl} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover bg-muted" />
                    {isReferenced && (
                      <span className="absolute top-1 left-1 rounded bg-primary px-1.5 py-0.5 text-[10px] font-medium leading-none text-primary-foreground shadow-xs">
                        {refOrder !== undefined ? t(`图${refOrder}`, `Img ${refOrder}`) : t('已引用', 'Used')}
                      </span>
                    )}
                  </div>
                  <span className="block truncate px-2 py-1.5 text-[11px]">{image.label}</span>
                </button>
              );
            })}
          </div>
          {!visible.length && <p className="py-8 text-center text-xs text-muted-foreground">{t(images.length ? '没有匹配的图片' : '仓库暂时没有图片，可直接用文字生成', images.length ? 'No matching images' : 'No images yet. You can generate from text.')}</p>}
          <p className="shrink-0 mt-2.5 text-xs leading-5 text-muted-foreground">{t('点击图片，插入到描述的光标位置。重复引用同一张图只占一个名额。', 'Click to insert at the cursor. Reusing an image counts as one reference.')}</p>
        </aside>
      </div>
      <DialogFooter className="items-center border-t pt-4 sm:justify-between shrink-0">
        <p className="text-sm mr-auto">
          {frameCount > 1
            ? isGpt
              ? t(`生成 ${frameCount} 张图（GPT Image · 每张 ${formatComputeQuote(activeEstimatedCny)}） · 合计预计 `, `${frameCount} images (GPT Image) · Total estimated `)
              : t(`生成 ${frameCount} 组候选（MJ · 每组 4 张） · 合计预计 `, `${frameCount} sets (MJ · 4 each) · Total estimated `)
            : isGpt
              ? t('生成 1 张图（GPT Image） · 预计 ', '1 image (GPT Image) · Estimated ')
              : t('生成 4 张候选（MJ） · 预计 ', '4 candidates (MJ) · Estimated ')}
          <strong>{zh ? formatComputeQuote(totalEstimatedCny) : formatComputeQuote(totalEstimatedCny).replace('算力', ' credits')}</strong>
          <span className="block text-xs text-muted-foreground mt-1">{t('最终以实际扣费为准；候选不会自动替换原图。', 'Final cost follows actual usage. Candidates do not replace the original.')}</span>
        </p>
        <div className="flex gap-2"><button type="button" className="rounded-md border px-4 py-2 text-sm" onClick={() => settle(null)}>{t('取消', 'Cancel')}</button>
          <button type="button" disabled={!canSubmit || (needsCopy && !copyConsent)} className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-40" onClick={submit}>{t('确认费用并生成', 'Confirm cost & generate')}</button></div>
      </DialogFooter>
    </DialogContent>
    {preview && typeof window !== 'undefined' && createPortal(<div role="tooltip" className="fixed z-[200] pointer-events-none w-64 rounded-lg border bg-popover p-3 text-popover-foreground shadow-xl" style={{ left: Math.min(Math.max(8, (preview.anchor?.left ?? 20) - 100), window.innerWidth - 272), top: Math.max(8, Math.min((preview.anchor?.bottom ?? 20) + 8, window.innerHeight - 340)) }}>
      <img key={preview.image.key} src={preview.image.imageUrl} alt={preview.image.label} className="h-40 w-full rounded object-contain bg-muted" onLoad={event => setDimensions(`${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight}`)} />
      <p className="mt-2 text-sm font-medium">{preview.image.label}</p><p className="text-xs text-muted-foreground">{dimensions}{preview.image.image?.createdAt ? ` · ${new Date(preview.image.image.createdAt).toLocaleDateString(zh ? 'zh-CN' : 'en-US')}` : ''}</p>
      {preview.image.image?.prompt && <p className="mt-2 line-clamp-4 text-xs leading-5">{preview.image.image.prompt}</p>}
    </div>, window.document.body)}
  </Dialog>;
}
