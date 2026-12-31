import { ImageGenerationComposer, type ImageGenerationComposerRequest } from "./ImageGenerationComposer";
import type { CostConfirmationAlternative } from "./startEndFrameRiskAlternatives";
import type { ImageGenerationDraft } from "./imageGenerationDraft";
import { useUiText as useDesktopUiText, useUiLanguage } from "@/features/uiLanguage/UiLanguage";
import { trpc } from "@/lib/trpc";
import { PendingShotImageError } from "@shared/shotImageRender";
import { needsProviderImageCopy } from "@shared/providerImageUrl";
import { canResumeStoryboardImage, pollStoryboardImage } from "./pollStoryboardImage";
import { askMediaChatConfirmation, cancelMediaChatSession, hasMediaChatSession } from "../mediaChatSession";
import { formatComputeQuote } from "@shared/computeMoney";
import { toast } from "sonner";
import type { CreationEditorShot } from "@/features/creationEditor/types";
import { buildPromptTable } from "@/features/creationEditor/promptTable/buildPromptTable";
import type { PromptRow } from "@/features/creationEditor/promptTable/types";
import type { StoryMaterialState } from "@shared/storyMaterial";
import { STORYBOARD_IMAGE_CANDIDATE_COUNT, estimateOriginalImageEditCost, mjEditSupplier, originalImageEditLabel } from "@shared/imageRenderCost";
import {
  shotRenderReferenceOptions,
  selectedReferenceKeys,
} from "./ShotImageRenderControl";
import { shotImageContinuityNotice } from "./shotImageContinuityNotice";
import { storyboardExplicitImageInstruction } from "./storyboardReviewModel";
import { useState, useRef, useEffect, useCallback } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  quoteShotImages,
  requestsStrictReferenceFidelity,
  STRICT_REFERENCE_MJ_NOTICE,
  renderShotImageBatch,
  type ShotImageRenderSettings,
} from "@shared/shotImageRender";
import { renderContextFromStory } from "@shared/renderContextPack";
import { resolveTimelineShotContext } from "@shared/storyArcTimeline";
import { confirmedShotScene, latestShotSceneIssues } from "@shared/shotSceneDirection";

type RecoveryOutcome = { status: "success" | "error" | "cancelled"; message: string; imageId?: number; imageUrl?: string };

/** Owns quote dialogs and cancellation for a story's image-render session. */
export function useShotImageRender(
  storyId: number | null | undefined,
  imageConfirmationScope: string
) {
  const _ui = useDesktopUiText();
  const { language } = useUiLanguage();
  const inspectVisual = trpc.storyAgent.visualUnderstanding.inspect.useMutation();
  const recovery = trpc.storyAgent.recoverStoryboardImage.useMutation();
  const importMaterial = trpc.creationAgent.importStoryMaterial.useMutation();
  const utils = trpc.useUtils();
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);
  const activeRecoveries = useRef(new Map<string, { controller: AbortController; promise: Promise<RecoveryOutcome> }>());
  const followTask = (requestId: string): Promise<RecoveryOutcome> => {
    const active = activeRecoveries.current.get(requestId);
    if (active) return active.promise;
    if (!storyId) return Promise.resolve({ status: "cancelled", message: "已离开当前故事" });
    const scope = imageBatchScope.current;
    const controller = new AbortController();
    setImageRenderError(null);
    const notice = toast.loading("图片仍在生成，正在自动取回原任务，无需重复提交", { duration: Infinity });
    const promise = pollStoryboardImage(
      () => recovery.mutateAsync({ storyId, requestId }), controller.signal,
    ).then(async (result): Promise<RecoveryOutcome> => {
      if (scope !== imageBatchScope.current || result.status === "cancelled")
        return { status: "cancelled", message: "已离开当前故事" };
      if (result.status !== "ok") {
        const message = result.status === "error" ? result.error : "等待时间较长，原任务已保留。稍后可恢复原任务，不会重新提交生成。";
        setPendingRequestId(canResumeStoryboardImage(result) ? requestId : null);
        setImageRenderError(message);
        return { status: "error", message };
      }
      const refreshed = await Promise.allSettled([
        utils.storyAgent.storyImages.invalidate({ storyId }),
        utils.storyAgent.storyMaterialState.invalidate({ storyId }),
        utils.storyAgent.storyGet.invalidate({ id: storyId }),
        utils.storyAgent.pendingStoryboardImages.invalidate({ storyId }),
      ]);
      if (scope !== imageBatchScope.current) return { status: "cancelled", message: "已离开当前故事" };
      setPendingRequestId(current => current === requestId ? null : current);
      const message = `已取回 ${result.candidates.length} 张图片，已放入画面行和仓库`;
      toast.success(message);
      if (refreshed.some(item => item.status === "rejected")) toast.warning("图片已保存，页面刷新暂未完成，请稍后重新打开查看");
      return { status: "success", message, imageId: result.imageId, imageUrl: result.imageUrl };
    }).finally(() => {
      toast.dismiss(notice);
      if (activeRecoveries.current.get(requestId)?.controller === controller) activeRecoveries.current.delete(requestId);
    });
    activeRecoveries.current.set(requestId, { controller, promise });
    return promise;
  };
  const recover = () => {
    if (pendingRequestId) void followTask(pendingRequestId);
  };
  const [imageCostConfirmation, setImageCostConfirmation] = useState<
    string | null
  >(null);
  const [imageCostAlternatives, setImageCostAlternatives] = useState<CostConfirmationAlternative[] | null>(null);
  const [composer, setComposer] = useState<(ImageGenerationComposerRequest & { id: number }) | null>(null);
  const composerId = useRef(0);
  const composerResolver = useRef<((draft: ImageGenerationDraft | null) => void) | null>(null);
  const settleComposer = useCallback((draft: ImageGenerationDraft | null) => {
    const resolve = composerResolver.current;
    composerResolver.current = null;
    setComposer(null);
    resolve?.(draft);
  }, []);
  const composeImage = (request: ImageGenerationComposerRequest) => new Promise<ImageGenerationDraft | null>(resolve => {
    imageCostResolver.current?.(false);
    imageCostResolver.current = null;
    setImageCostConfirmation(null);
    setImageCostAlternatives(null);
    composerResolver.current?.(null);
    composerResolver.current = resolve;
    setComposer({ ...request, id: ++composerId.current });
  });
  const [imageRenderError, setImageRenderError] = useState<string | null>(null);
  const imageCostResolver = useRef<((confirmed: boolean) => void) | null>(null);
  const settleImageCostConfirmation = useCallback((confirmed: boolean) => {
    const resolve = imageCostResolver.current;
    imageCostResolver.current = null;
    setImageCostConfirmation(null);
    setImageCostAlternatives(null);
    resolve?.(confirmed);
  }, []);
  // Cancel a pending quote when its story/shot set disappears, including unmount.
  const imageBatchScope = useRef(0);
  useEffect(() => {
    setImageCostConfirmation(null);
    setComposer(null);
    setImageRenderError(null);
    setPendingRequestId(null);
    return () => {
      if (storyId) cancelMediaChatSession(storyId);
      imageBatchScope.current += 1;
      activeRecoveries.current.forEach(task => task.controller.abort());
      activeRecoveries.current.clear();
      imageCostResolver.current?.(false);
      imageCostResolver.current = null;
      composerResolver.current?.(null);
      composerResolver.current = null;
    };
  }, [storyId, imageConfirmationScope]);
  const confirmImageCost = (message: string, chatMessage = message, alternatives?: CostConfirmationAlternative[]) => {
    settleComposer(null);
    const conversation = storyId && !alternatives?.length ? askMediaChatConfirmation({ storyId, text: chatMessage, kind: "cost" }) : null;
    if (conversation) return conversation;
    return new Promise<boolean>(resolve => {
      imageCostResolver.current?.(false);
      imageCostResolver.current = resolve;
      setImageCostConfirmation(message);
      setImageCostAlternatives(alternatives?.length ? alternatives : null);
    });
  };

  const render = async (input: {
    label: string;
    revisionInstruction?: string;
    revisionProvider?: "midjourney" | "gpt-image";
    generationProvider?: "midjourney" | "gpt-image";
    /** A parent batch already confirmed the same one-task quote. */
    skipCostConfirmation?: boolean;
    /** 对话里的合并报价卡已经确认了这次改图（含读图费用）；只在对话会话内有效。 */
    preconfirmedRevision?: boolean;
    continueAfterUnknownRequestId?: string;
    readingQuote?: { estimatedCny: number; fingerprint: string };
    settings: ShotImageRenderSettings;
    shot: CreationEditorShot;
    previousShots: CreationEditorShot[];
    material?: StoryMaterialState | null;
    canStart: () => boolean;
    start: () => void;
    finish: () => void;
    generate: (request: {
      shotNo: number;
      rows: PromptRow[];
      explicitInstruction: string;
      imageProvider: "midjourney" | "gpt-image";
      gptImageQuality?: "medium" | "high";
      remixEdit?: boolean;
      candidateCount?: 4;
      multiFrameSlot?: number;
      reference: {
        selection: ShotImageRenderSettings["references"];
        referenceRevision?: boolean;
        conversationRevision?: boolean;
        parentImageId?: number;
        imageUrl?: string;
        contextImageUrls?: string[];
      };
      costConfirmation: { accepted: true; estimatedCny: number; continueAfterUnknownRequestId?: string };
    }) => Promise<{
      generatedCount: number;
      imageId?: number;
      imageUrl?: string;
    }>;
  }) => {
    setPendingRequestId(null);
    const scope = imageBatchScope.current;
    const { label, settings, shot, material } = input;
    if (storyId && !input.revisionInstruction?.trim()) {
      try {
        const pending = await utils.storyAgent.pendingStoryboardImages.fetch({ storyId });
        if (scope !== imageBatchScope.current) return { status: "cancelled" as const, message: "已离开当前故事" };
        const task = pending.find(t => t.shotIdentity === shot.stableShotId);
        if (task) {
          if (task.recoverable) {
            if (!input.canStart()) return { status: "cancelled" as const, message: "镜头正在渲染" };
            input.start();
            try { return await followTask(task.requestId); }
            finally { if (scope === imageBatchScope.current) input.finish(); }
          }
          const message = "原任务受理状态尚未确认，请联系支持核对，不要重新购买。";
          setImageRenderError(message);
          return { status: "error" as const, message };
        }
      } catch {
        if (scope !== imageBatchScope.current) return { status: "cancelled" as const, message: "已离开当前故事" };
        const message = "暂时无法核对原任务，请稍后再试；尚未提交新的生成请求。";
        setImageRenderError(message);
        return { status: "error" as const, message };
      }
    }
    const isRevision = Boolean(input.revisionInstruction?.trim());
    const conversationRevision = Boolean(isRevision && storyId && hasMediaChatSession(storyId));
    const provider = isRevision ? input.revisionProvider ?? "midjourney" : input.generationProvider ?? "midjourney";
    const isGptRevision = provider === "gpt-image";
    const retexture = conversationRevision && provider === "midjourney";
    const filmStyle = !isRevision && provider === "midjourney" && !settings.references.assets.style ? material?.filmStyleReference : undefined;
    const { filmStyleCopyImageId: _oldConsent, allowPublicHosting: _oldHostingConsent, ...selection } = settings.references;
    let references: typeof settings.references = !isRevision && provider === "midjourney"
      ? { ...selection, filmStyleVersion: filmStyle?.version ?? 0 } : selection;
    const choices = material ? shotRenderReferenceOptions(material) : [];
    const chosen = selectedReferenceKeys(settings.references).map(key =>
      choices.find(choice => choice.key === key)
    );
    const issue =
      !input.revisionInstruction?.trim() && !shot.promptDraft?.trim()
        ? "请先填写图片要求"
        : isRevision && (settings.references.imageIds.length !== 1 || Object.keys(settings.references.assets).length !== 0)
          ? "请选中一张要修改的图片"
        : !material || chosen.some(choice => !choice)
          ? "参考素材尚未加载或已失效，请重新选择参考"
          : filmStyle && (!filmStyle.image?.imageUrl || filmStyle.image.availability === "missing")
            ? "全片画风参考已失效，请在对话中更换或停用后再生成"
          : null;
    if (issue) {
      if (!conversationRevision) setImageRenderError(issue);
      return { status: "error" as const, message: issue };
    }
    const names = chosen.map(choice => choice!.label);
    let instruction = input.revisionInstruction
      ? `以所选参考图片为基础生成新版，保留未要求修改的主体与画面内容。用户修改要求：\n${input.revisionInstruction}`
      : [storyboardExplicitImageInstruction(shot),
          settings.references.imagePurpose === "scene-style"
            ? "所选参考是本片已确定画面：沿用对应物体造型、线条、材质与色调，画面内容和构图按当前镜头要求。"
            : ""].filter(Boolean).join("\n");
    const rows = buildPromptTable(shot, { previousShots: input.previousShots });
    // Legacy saved settings may request eight; this entry always buys one task.
    const quote = isGptRevision || retexture ? estimateOriginalImageEditCost(input.revisionInstruction ?? "", provider) : quoteShotImages(STORYBOARD_IMAGE_CANDIDATE_COUNT);
    const estimatedCny = quote.estimatedCny;
    const fidelityNotice = !isGptRevision && !retexture && names.length > 0 && requestsStrictReferenceFidelity(instruction)
      ? `${STRICT_REFERENCE_MJ_NOTICE}\n\n` : "";
    // Quote the actual vision request before sending any image to a paid model.
    let llmLine = "";
    let readingQuote = input.readingQuote;
    if (conversationRevision && storyId && !input.preconfirmedRevision) {
      try {
        const llm = await utils.storyAgent.visualUnderstanding.quote.fetch({ storyId, stableShotId: shot.stableShotId, imageId: settings.references.imageIds[0], instruction: input.revisionInstruction!, language });
        readingQuote = llm;
        llmLine = `\n读图理解最多 ${formatComputeQuote(llm.estimatedCny)}，与图片合计最多 ${formatComputeQuote(estimatedCny + llm.estimatedCny)}。读图失败时不会提交图片生成。`;
      } catch { return { status: "error" as const, message: "暂时无法核对读图费用，尚未读图或生成。" }; }
    }
    const continuityNotice = !isRevision && material ? shotImageContinuityNotice(material, settings.references, language) : "";
    const needsStyleConsent = !!filmStyle?.image && needsProviderImageCopy(filmStyle.image.imageUrl);
    const storyBody = storyId ? utils.storyAgent.storyGet?.getData?.({ id: storyId })?.body : undefined;
    const timelineStoryContext = resolveTimelineShotContext({
      body: storyBody,
      timeline: material?.timeline,
      stableShotId: shot.stableShotId ?? shot.shotIdentity ?? "",
      shotNo: shot.shotNo,
    }).imageContext;
    const editable = !isRevision && provider === "midjourney" && (needsStyleConsent ||
      (!input.skipCostConfirmation && !(storyId && hasMediaChatSession(storyId))));
    const storyBodyRec =
      storyBody && typeof storyBody === "object" && !Array.isArray(storyBody)
        ? (storyBody as Record<string, unknown>)
        : {};
    const targetShotRec = { stableShotId: shot.stableShotId ?? shot.shotIdentity ?? "" };
    const edited = editable ? await composeImage({
      label,
      instruction,
      references,
      material: material!,
      allowProviderSwitch: true,
      defaultProvider: provider,
      storyContext: timelineStoryContext,
      spatialBlocking: {
        storyId: storyId ?? undefined,
        stableShotId: targetShotRec.stableShotId || undefined,
        confirmedScene: confirmedShotScene(storyBodyRec, targetShotRec),
        observedIssues: latestShotSceneIssues(storyBodyRec, targetShotRec),
      },
      estimatedCny,
      language,
      onImportImage: storyId ? async file => {
        const res = await importMaterial.mutateAsync({
          storyId,
          fileName: file.fileName,
          mimeType: file.mimeType,
          fileBase64: file.fileBase64,
          targetStableShotId: shot.stableShotId ?? shot.shotIdentity ?? null,
          note: `${label} 外部导入参考图：${file.fileName}`,
        });
        if (res.status !== "ok" || res.kind !== "image") {
          throw new Error(res.status === "error" ? res.error : "外部图片导入失败");
        }
        await Promise.allSettled([
          utils.storyAgent.storyMaterialState.invalidate({ storyId }),
          utils.storyAgent.storyImages.invalidate({ storyId }),
        ]);
        return {
          imageId: res.imageId,
          imageUrl: res.imageUrl,
          label: `本镜导入 · #${res.imageId}`,
          normalizedForModels: res.normalizedForModels,
        };
      } : undefined,
    }) : null;
    if (editable && !edited) return { status: "cancelled" as const, message: "已取消，未提交生成" };
    if (edited) { instruction = edited.instruction; references = edited.references; }
    // 报价里显示渲染依据：和视频/音乐/文字入口共用同一份信息包。
    const renderBasis = storyId
      ? renderContextFromStory({
          body: utils.storyAgent.storyGet?.getData?.({ id: storyId })?.body,
          stableShotId: shot.stableShotId ?? shot.shotIdentity ?? "",
          shotNo: shot.shotNo,
          medium: "image",
        })
      : null;
    const basisText = renderBasis && renderBasis.pack.lines.length
      ? `\n\n渲染依据：\n${renderBasis.pack.lines.join("\n")}`
      : "";
    const confirmed = Boolean(edited) || (!isRevision && input.skipCostConfirmation) || (isRevision && conversationRevision && input.preconfirmedRevision) || await confirmImageCost(
      retexture
        ? `${label} · 原图编辑（${mjEditSupplier(input.revisionInstruction) === "302" ? "302 MJ Edits" : "Legnext MJ Retexture"}）\n原图：${names.join("、")} · 预计 ${formatComputeQuote(estimatedCny)}\n\n保留未提出修改的明暗、灰度、对比度、构图和物体位置。先看新旧图对比，确认后再继续视频。\n\n${input.revisionInstruction}\n\nMJ 仍可能改变细节，需看图确认；结果全部保存在仓库。${llmLine}${basisText}`
        : `${label} · ${isGptRevision ? `重新生成图（${originalImageEditLabel(input.revisionInstruction ?? "", provider)}）` : retexture ? "原图精修（MJ Retexture）" : isRevision ? "重新生成图（MJ）" : "生成4张图（MJ）"}\n${isRevision ? "原图" : "参考素材"}：${names.join("、") || "无"}\n\n${isRevision ? input.revisionInstruction : instruction}\n\n${continuityNotice ? `${continuityNotice}\n\n` : ""}${fidelityNotice}${isGptRevision ? "按要求修改原图，返回1张新版；原图保留。\n" : retexture ? "只修改你点名的内容，默认保留明暗、灰度、对比度、构图和物体位置。返回结果将与原图并排展示，确认前不替换，也不自动生成视频。MJ仍可能改变细节，需要逐张确认。\n" : isRevision ? "参考原图重绘4张候选，细节可能变化；原图保留。\n" : ""}预计费用 ${formatComputeQuote(estimatedCny).replace(/算力$/, _ui("算力"))}，最终以服务商实际扣费为准。${llmLine}${basisText}`
    );
    if (!confirmed || scope !== imageBatchScope.current || !input.canStart())
      return { status: "cancelled" as const, message: "已取消，未提交生成" };
    if (conversationRevision && storyId) {
      try {
        if (!readingQuote) return { status: "error" as const, message: "缺少已确认的读图报价，尚未调用模型。" };
        const result = await inspectVisual.mutateAsync({ costConfirmation: { accepted: true, ...readingQuote }, storyId, stableShotId: shot.stableShotId, imageId: settings.references.imageIds[0], instruction: input.revisionInstruction!, language });
        if (scope !== imageBatchScope.current) return { status: "cancelled" as const, message: "已离开当前故事" };
        // An unread image cannot silently proceed to a paid fidelity edit.
        if (result.brief.status !== "seen") return { status: "error" as const, message: result.reply };
      } catch (error) { return { status: "error" as const, message: error instanceof Error ? error.message : "原图读取失败，尚未生成" }; }
    }
    input.start();
    try {
      const shotMat = material?.shots.find(s => s.stableShotId === shot.stableShotId);
      const shotOwnedImageIds = new Set<number>([
        ...(shotMat?.imageVersions ?? []).map(img => img.id),
        ...(shotMat?.currentImage ? [shotMat.currentImage.id] : []),
      ]);
      const multiFrames = edited?.frames && edited.frames.length >= 1 ? edited.frames : null;
      if (multiFrames) {
        const unitCost = +((edited?.estimatedCny ?? estimatedCny) / multiFrames.length).toFixed(2);
        const activeProvider = edited?.imageProvider ?? provider;
        const frame0BaseId = multiFrames[0]?.references.imageIds[0];
        const settled = await Promise.allSettled(
          multiFrames.map(async frame => {
            if (scope !== imageBatchScope.current) {
              throw new Error("已离开当前故事，未提交生成");
            }
            const isFrameGpt = activeProvider === "gpt-image";
            const frameRefUrls = (frame.referenceUrls ?? []).filter(Boolean);
            const frameBaseId = frame.references.imageIds[0];
            const frameParentImageId =
              typeof frame.parentImageId === "number" && shotOwnedImageIds.has(frame.parentImageId)
                ? frame.parentImageId
                : typeof frameBaseId === "number" &&
                    shotOwnedImageIds.has(frameBaseId) &&
                    (frame.index === 1 || frameBaseId !== frame0BaseId)
                  ? frameBaseId
                  : undefined;
            const result = await input.generate({
              shotNo: shot.shotNo,
              rows,
              explicitInstruction: frame.instruction,
              imageProvider: activeProvider,
              ...(isFrameGpt && edited?.gptImageQuality ? { gptImageQuality: edited.gptImageQuality } : {}),
              ...(isFrameGpt && frameRefUrls.length ? { remixEdit: true } : {}),
              candidateCount: isFrameGpt ? undefined : 4,
              multiFrameSlot: frame.index,
              reference: {
                selection: frame.references,
                ...(frameParentImageId ? { parentImageId: frameParentImageId } : {}),
                ...(isFrameGpt && frameRefUrls.length
                  ? {
                      imageUrl: frameRefUrls[0],
                      ...(frameRefUrls.length > 1 ? { contextImageUrls: frameRefUrls.slice(1) } : {}),
                    }
                  : {}),
              },
              costConfirmation: { accepted: true, estimatedCny: unitCost, continueAfterUnknownRequestId: input.continueAfterUnknownRequestId },
            });
            if (!result.imageId || !result.imageUrl) {
              throw new Error(`第 ${frame.index}/${multiFrames.length} 张未返回图片`);
            }
            return {
              frameIndex: frame.index,
              generatedCount: result.generatedCount || 1,
              imageId: result.imageId,
              imageUrl: result.imageUrl,
            };
          })
        );
        if (scope !== imageBatchScope.current) {
          return { status: "cancelled" as const, message: "已离开当前故事，停止后续展示" };
        }
        const succeeded = settled
          .flatMap(item => (item.status === "fulfilled" ? [item.value] : []))
          .sort((a, b) => a.frameIndex - b.frameIndex);
        const failedMessages = settled.flatMap((item, idx) =>
          item.status === "rejected"
            ? [`第 ${multiFrames[idx]!.index} 张：${item.reason instanceof Error ? item.reason.message : "生图失败"}`]
            : []
        );
        if (succeeded.length === 0) {
          throw new Error(`${label} 并行生成 ${multiFrames.length} 张均失败：${failedMessages.join("；")}`);
        }
        const generatedTotal = succeeded.reduce((sum, item) => sum + item.generatedCount, 0);
        const lastSucceeded = succeeded[succeeded.length - 1]!;
        if (failedMessages.length > 0) {
          const message = `${label} 已并行生成 ${succeeded.length}/${multiFrames.length} 组共 ${generatedTotal} 张图片（成功结果已保留），失败：${failedMessages.join("；")}`;
          toast.warning(message);
          return { status: "success" as const, message, imageId: lastSucceeded.imageId, imageUrl: lastSucceeded.imageUrl };
        }
        const message = `${label} 已并行生成 ${multiFrames.length} 组共 ${generatedTotal} 张图片，已归属本镜仓库`;
        toast.success(message);
        return { status: "success" as const, message, imageId: lastSucceeded.imageId, imageUrl: lastSucceeded.imageUrl };
      }
      const activeSingleProvider = edited?.imageProvider ?? provider;
      const isSingleGpt = activeSingleProvider === "gpt-image";
      const activeSingleCost = edited?.estimatedCny ?? estimatedCny;
      const singleRefUrls = (edited?.referenceUrls ?? []).filter(Boolean);
      const generate = async () => {
        if (scope !== imageBatchScope.current)
          throw new Error("已离开当前故事，未提交后续图片");
        const image = await input.generate({
          shotNo: shot.shotNo,
          rows,
          explicitInstruction: instruction,
          imageProvider: activeSingleProvider,
          ...(isSingleGpt && edited?.gptImageQuality ? { gptImageQuality: edited.gptImageQuality } : {}),
          ...(isSingleGpt && singleRefUrls.length ? { remixEdit: true } : {}),
          candidateCount: isRevision || isGptRevision || isSingleGpt ? undefined : 4,
          reference: {
            selection: references,
            ...(!isRevision
              ? typeof edited?.parentImageId === "number" && shotOwnedImageIds.has(edited.parentImageId)
                ? { parentImageId: edited.parentImageId }
                : typeof references.imageIds[0] === "number" &&
                    shotOwnedImageIds.has(references.imageIds[0])
                  ? { parentImageId: references.imageIds[0] }
                  : {}
              : {}),
            ...(isSingleGpt && singleRefUrls.length
              ? {
                  imageUrl: singleRefUrls[0],
                  ...(singleRefUrls.length > 1 ? { contextImageUrls: singleRefUrls.slice(1) } : {}),
                }
              : {}),
            ...(isRevision ? { referenceRevision: true, conversationRevision } : {}),
          },
          costConfirmation: { accepted: true, estimatedCny: activeSingleCost, continueAfterUnknownRequestId: input.continueAfterUnknownRequestId },
        });
        if (!image.imageId || !image.imageUrl)
          throw new Error("服务端未返回图片，停止后续生成");
        return image;
      };
      let batch;
      if (isGptRevision || retexture || isSingleGpt) {
        const result = await generate();
        batch = { results: [result], generatedCount: result.generatedCount, error: undefined };
      } else {
        batch = await renderShotImageBatch(quote.candidateCount, generate);
      }
      if (scope !== imageBatchScope.current)
        return {
          status: "cancelled" as const,
          message: "已离开当前故事，停止后续生成",
        };
      if (batch.error)
        throw new Error(
          `${label} 已生成 ${batch.generatedCount}/${quote.candidateCount} 张，剩余任务已停止。${batch.error}`
        );
      if (conversationRevision && storyId) await utils.storyAgent.chatImageRevisions.invalidate({ storyId });
      const message = isRevision
        ? conversationRevision ? `${label} 新图已在对话中展示。请回复“替换原图”或“保留原图”。` : `${label} 新图已放到上方图层，全部版本已保存在仓库`
        : `${label} 已生成 ${batch.generatedCount} 张图片，已保存到仓库并放入画面行`;
      toast.success(message);
      const last = batch.results.at(-1);
      return {
        status: "success" as const,
        message,
        imageId: conversationRevision ? undefined : last?.imageId,
        imageUrl: conversationRevision ? undefined : last?.imageUrl,
      };
    } catch (cause) {
      if (scope !== imageBatchScope.current) return { status: "cancelled" as const, message: "已离开当前故事" };
      const message = cause instanceof Error ? cause.message : "图片生成失败";
      if (scope === imageBatchScope.current) {
        if (cause instanceof PendingShotImageError) {
          if (conversationRevision) {
            await utils.storyAgent.chatImageRevisions.invalidate({ storyId: storyId! });
            return { status: "success" as const, requestId: cause.requestId, message: `${label} 图片任务已受理，完成后会显示在对话里。你可以继续发送其他内容；原图尚未替换。` };
          }
          return await followTask(cause.requestId);
        }
        if (!conversationRevision) setImageRenderError(message);
      }
      return { status: "error" as const, message };
    } finally {
      if (scope === imageBatchScope.current) input.finish();
    }
  };
  return {
    confirmImageCost,
    setImageRenderError,
    render,
    dialogs: (
      <>
        {composer && <ImageGenerationComposer key={composer.id} request={composer} onResolve={settleComposer} />}
        <Dialog
          open={imageCostConfirmation !== null}
          onOpenChange={open => {
            if (!open) settleImageCostConfirmation(false);
          }}
        >
          <DialogContent className="z-[160] max-w-lg">
            <DialogHeader>
              <DialogTitle>{_ui("确认生成所需算力")}</DialogTitle>
              <DialogDescription className="max-h-[55vh] overflow-y-auto whitespace-pre-wrap leading-6">
                {imageCostConfirmation}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              {imageCostAlternatives?.map(alternative => (
                <button key={alternative.label} type="button" className="rounded-md border px-3 py-2 text-xs"
                  onClick={() => { settleImageCostConfirmation(false); alternative.action(); }}>
                  {alternative.label}
                </button>
              ))}
              <button
                type="button"
                className="rounded-md border px-4 py-2 text-sm"
                onClick={() => settleImageCostConfirmation(false)}
              >
                {_ui("取消")}
              </button>
              <button
                type="button"
                className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
                onClick={() => settleImageCostConfirmation(true)}
              >
                {_ui("确认费用并渲染")}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog
          open={imageRenderError !== null}
          onOpenChange={open => {
            if (!open) setImageRenderError(null);
          }}
        >
          <DialogContent className="z-[160] max-w-lg">
            <DialogHeader>
              <DialogTitle>{pendingRequestId ? "图片任务已受理，等待取回" : "图片渲染未完成"}</DialogTitle>
              <DialogDescription className="whitespace-pre-wrap">
                {imageRenderError}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <button
                type="button"
                className="rounded-md border px-4 py-2 text-sm"
                onClick={() => setImageRenderError(null)}
              >
                {_ui("知道了")}
              </button>
              {pendingRequestId && <button type="button" disabled={recovery.isPending} className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground" onClick={recover}>
                {recovery.isPending ? "正在取回…" : "恢复原任务（不重复扣费）"}
              </button>}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    ),
  };
}
