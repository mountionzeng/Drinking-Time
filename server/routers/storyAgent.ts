import { planShotImageDraftsForStory } from "../services/shotImageDraftPlanner";
import { bookReferenceSource, bookRenderReference } from "../../shared/bookRenderReference";
import { locateBookRenderReference, resolveBookRenderReference } from "../services/bookRenderReference";
import { bookImageRatios, bookRoundRatio, squareBookImage } from "../../shared/bookImageFrame";
import { bookModuleVisualBasis, bookModuleRenderStyle, setBookImageFrame } from "../services/bookModuleVisualBasis";
import { confirmBookExposure, exposureShotImage } from "../services/bookExposure";
import { bookPictureRetryBasis } from "../services/bookPictureRetryBasis";
import { MAX_BOOK_IMAGE_BATCH } from "../../shared/bookImageBlock";
import { initialPurposeQuestion } from "../../shared/creativeConversation";
import { initialVisualIntentReply } from "../services/visualWorkIntent";
import { isUntitledStoryTitle } from "../../shared/storyTitle";
import { readStoryImageMemory, readStoryMemory } from "../repositories/storyMemoryDocument";
import {
  aspectRatioFromImageDimensions,
  inferStoryboardFallbackRatio,
  storyImageAspectRatio,
} from "../../shared/storyCreativeMemory";
import {
  findInheritedWorldStageMemory,
  findShotSpatialMemory,
  formatShotSpatialMemoryPromptBlock,
} from "../../shared/shotSpatialMemory";
import { activeArtSystemRecipe, artSystemPrompt, storyImageStyleOverride } from "../../shared/artSystem";
import { withDeadline } from "../services/providerDeadline";
import {
  analyzeFrameSpatialIntent,
  confirmedShotScene,
  formatSpatialRelationsBlock,
  resolveStoryboardImageWeight,
  sceneAllowanceSchema,
  sceneRenderTotal,
  SPATIAL_RELATIONS_MARKER,
  type SceneAllowance,
} from "../../shared/shotSceneDirection";
import { bookSceneStaging } from "../services/shotSceneReading";
import { bindBookFrame, bookFrameSource, frameActionGuidance, frameSetting } from "../../shared/bookFrameBlocking";
import { reviewBookFrameCandidates } from "../services/bookFrameCandidateReview";
import { suspendedBookSubjects, upperVacancyInBookImage } from "../../shared/bookModuleImageTask";
import { SCENE_ANALYSIS_FALLBACK_NOTICE } from "../../shared/imageFailureDescription";
import { recoverChatImageRemix, readChatImageRemixQuote } from "../services/chatImageRemixRecovery";
import { hasInlineChatImages, inlineChatInstruction } from "../../shared/inlineChatImages";
import { inlineChatImageContent } from "../services/inlineChatImageContent";
import { isWechatImportImage, wechatProviderReference } from "../services/wechatVideoImage";
import { openPreviewCoverCopy, preparePreviewCoverCopy } from "../services/previewCoverCopy";
import { resolveFilmStyleReference } from "../services/filmStyleReference";
import { needsProviderImageCopy } from "../../shared/providerImageUrl";
import { studioUiContextSchema, studioContextDescription } from "../../shared/studioAssistant";
import { generate302FluxEdit, generate302FluxDevEdit } from "../services/fluxKontextEdit";
import { generate302MjEdit } from "../services/mj302Edit";
import { estimateMjOriginalEditCost, mjEditSupplier, fluxKontextEditModel, isFluxKontextEdit, estimateFluxKontextEditCost } from "../../shared/imageRenderCost";
import { visualEditUnderstandingRouter } from "./visualEditUnderstanding";
import { visualEditPrompt, preparedReferenceEditPrompt } from "../services/visualEditUnderstanding";
import { creationEmotionRouter } from "./creationEmotion";
import { handleCreationEmotionChat, saveCreationEmotion, storyEmotion } from "../services/creationEmotion";
import { expressionLearningContext } from "../services/expressionLearning";
import { jsonRecord } from "../repositories/storyValues";
import { recordShotConversationMedia } from "../services/shotConversationMedia";
import { readChatImageRevisions, decideChatImageRevision } from "../services/chatImageRevision";
import { attachLuminanceCandidates, gradeStoryImageLuminance, transferStoryImageColor } from "../services/chatColorTransfer";
import { framePaletteInput, quoteFramePaletteEdit, renderFramePaletteEdit } from "../services/framePaletteEdit";
import { proposeShotContentEdit } from "../services/shotContentTargets";
import { proposeWholeFilmDialogue } from "../services/wholeFilmDialogueRewrite";
import {
  proposeSceneVisualPlan,
  proposeSceneVideoPlan,
  renumberShotsByTimeline,
} from "../services/sceneVisualHookPlan";
import { quoteChatLlmSteps } from "../services/chatLlmQuote";
import { gradeVideoLuminance } from "../services/videoLuminanceGrade";
import { gradeVideoRegion } from "../services/videoRegionalGrade";
import { COLOR_TRANSFER_MAX_TARGETS } from "@shared/colorTransferIntent";
import { detailRegions } from "../services/restoreImageDetails";
import { photoRetouchSchema } from "../../shared/bookPhotoRetouch";
import { assertBookPhotoSlot } from "../services/bookPhotoSlot";
import { detachGeneratedImageFromShot } from "../repositories/images";
import { artPreviewGenerationInput } from "../services/artPreview";
import { pendingStoryboardImageTasks, recoverStoryboardImageTask, runStoryboardImageTask, stopBookPropReference, type StoryboardImageRender } from "../services/storyboardImageTask";
import { SourceFrameReadError } from "../services/sourceFrameReading";
import { readImageDimensions } from '../services/imageEditDimensions';
import { warehouseImageAttempts } from "../services/reviewedImageRetry";
import { checkReviewedImageBalance } from "../services/providerImageBalance";
import { readChatImageEditBatch } from "../services/chatImageEditBatch";
import { legnextRetexturePrompt } from "../services/legnextImage";
import { submitRender } from "../services/render/submitRender";
import { confirmBookMjSecondOrder } from "../services/bookMjSecondOrder";
import { bookMjOptions, submitBookMj } from "../services/bookMjRender";
import { buildRenderSnapshot } from "../services/render/snapshot";
import { storyTagsSchema } from "../../shared/storyTags";
import { getStoryTags, setStoryTags } from "../services/storyTags";
import { generateBilledStoryboardVoice } from "../services/storyboardVoiceBilling";
import { listAccountImages } from "../repositories/accountImages";
import { syncStoryChatMemories, syncStoryChatMemoriesSafely } from "../services/chatMemoryWarehouse";
import { readTrashedStories } from "../repositories/storyTrashState";
import { formatComputeQuote } from "../../shared/computeMoney";
import { buildChatImageRemixRequest, MAX_CHAT_IMAGE_REFS } from "../../shared/chatImageRefs";
import { shotRenderReferencesSchema, requestsStrictReferenceFidelity } from "../../shared/shotImageRender";
import { placeImageRevisionForStory } from "../services/visualClipEditing";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { inheritedStoryReference } from "../../shared/storyContextShare";
import { imageAdoptionCaptureIfEnabled } from "../services/personalMemoryAdoption";
import { intentProposalId } from "@shared/storyIntentProfile";
import { IMAGE_PROVIDER_VALUES } from "@shared/imageProvider";
import { canonicalizeShotNo } from "@shared/imageAsset";
import { extractedFrameTimeMs } from "@shared/extractedFrameTransition";
import { normalizeSuggestedStoryTitle, resolveUpsertStoryTitle } from "@shared/storyTitle";
import { protectedProcedure, router } from "../_core/trpc";
import { assertOptionalProjectOwner } from "./_projectAccess";
import { ENV } from "../_core/env";
import { storagePut } from "../storage";
import {
  replaceDirectorShotsForStory,
  listUserStories,
  getStoryById,
  getStoryTimeline,
  createStory,
  writeStoryTitle,
  deleteStory,
  createGeneratedImage,
  getGeneratedImageById,
  createImageSignal,
  promoteStoryImageToCurrent,
  deleteGeneratedImage,
  insertTransitionShotAtomic,
} from "../db";
import {
  replyFromStoryAgent,
  deriveMobileImagePrompt,
  recognizeStoryIntent,
  synthesizeShotList,
  handleSelectionEdit,
  type SimilarStoryCardPayload,
  type ShotDraft,
  type StoryCardContextPayload,
  type StoryIntentPayload,
  type VisualAnchorPayload,
} from "../archive/storyAgent";
import {
  editImage as editMobileImage,
  generateDraftImage,
  generateImage as generateMobileImage,
} from "../services/imageGen";
import {
  isCircuitOpen as isImageProviderCoolingDown,
  providerCooldownRejection,
} from "../services/imageProviderHealth";
import { collectInferenceBilling, collectedInferenceBilling } from "../_core/inferenceOrchestrator";
import { refundImagePromptCharges } from "../services/imagePromptRefund";
import { imageTaskAsyncSubmitEnabled, registerAcceptedImageTask } from "../services/imageGenerationTaskWorker";
import { getImageTaskStore } from "../repositories/imageGenerationTasks";

/** One "已受理" prefix only (the provider message may already carry it). */
export function legnextPendingMessage(message?: string) {
  const body = (message ?? "结果尚未返回。").replace(/^(\s*图片任务已受理[，,。]?\s*)+/, "");
  if (body.includes("请勿重复提交")) return `图片任务已受理，${body}`;
  return `图片任务已受理，${body.replace(/[。.]?\s*$/, "。")}请勿重复提交，稍后恢复该任务。`;
}
import { renderViaGate } from "../services/renderGate";
import { bookMjFramePrompt, bookPicturePromptContext, sanitizeMidjourneyVisualPrompt } from "../services/bookPicturePrompt";
import { normalizeColorDesign } from "../../shared/colorHarmony";
import {
  getStoryImageAssets,
  materializeImageInput,
} from "../services/imageAssets";
import { extractImageText } from "../services/imageTextExtraction";
import { getStoryVideoAssets } from "../services/videoAssets";
import {
  getStoryMaterialState,
  stripHeavyTimelineExtensions,
} from "../services/storyMaterials";
import { buildScriptResonanceContextForUser } from "../services/scriptAgent";
import { composeScenePrompt } from "../services/composeScenePrompt";
import {
  collectStoryCharacterPortraitIds,
  formatStoryWorldContinuityBlock,
  midjourneyEraNegativeTerms,
  resolveStoryWorldContinuity,
  withCharacterContinuityPrompt,
} from "../services/characterContinuity";
import {
  deriveInjection,
  deriveStoryboardReferenceInjection,
} from "../services/imageInjection";
import { synthesizeShotPrompt } from "../services/synthesizeShotPrompt";
import { composedStoryboardImagePrompt, confirmedStoryboardImagePrompt, stillVisualDescription, unreferencedArtFramePrompt } from "../services/confirmedStoryboardImagePrompt";
import { directImagePrompt } from "../services/imagePromptDirector";
import { planImageGenerationReferences } from "../services/imageGenerationReference";
import { readModuleImageTask, recoverModuleImageTask, runModuleImageTask, type ModuleImageHooks } from "../services/bookModuleImageRecovery";
import { resolveVisualAssetGenerationContext } from "../services/visualAssetGenerationContext";
import {
  applyPublishingCoverArtDirection,
  resolvePublishingCoverArtDirection,
} from "../services/publishingCoverArtDirection";
import { compilePublishingCoverStoryboardPrompt } from "../services/publishingCoverStoryboardPrompt";
import {
  normalizeStoryArtDirection,
  characterReferenceOf,
} from "../../shared/artDirection";
import {
  getStoryRevision,
  mergeStaleStoryBody,
  prepareStoryBody,
} from "../services/storySync";
import {
  persistPreparedStoryBody,
  StoryBodyRevisionConflictError,
} from "../services/storyBodyPersistence";
import { insertStoryShotAfter } from "../../shared/storyShotEditing";
import {
  DEFAULT_TIMELINE_TRANSFORM,
  timelineFramesToMs,
  timelineMsToFrames,
} from "../../shared/storyMaterial";
import { shotIdentityFromShot } from "../../shared/shotIdentity";
import { cleanScenePromptDraft, sceneRevisionFromAdoptedImage } from "../../shared/shotSpatialMemory";
import { requestsStaticSceneChange } from "../../shared/startEndFrameConsistency";
import { persistShotSpatialMemoryToStory } from "../services/sceneVisualHookPlan";
import {
  initializeStoryboardFieldVersions,
  recordStoryboardFieldVersions,
  restoreStoryboardFieldVersion,
  STORYBOARD_VERSIONED_FIELDS,
} from "../../shared/storyboardFieldVersions";
import {
  estimateStoryboardImageCost,
  estimateGptImageEditCost,
  estimateStoryboardMaskedEditCost,
} from "../../shared/imageRenderCost";
import {
  StoryVoice302Error,
  type StoryVoice302Result,
} from "../services/storyVoice302";

import { getActiveStyles } from "../services/styleLibrary";
import { sceneAnalysisSchema } from "../../shared/sceneAnalysis";
import {
  persistedStoryIdSchema,
  stableShotIdSchema,
  storyShotUpdateCommandSchema,
} from "../../shared/storyContract";
import {
  type PromptContext,
  buildUnifiedPrompt,
  storyShotVisualSource,
} from "../../shared/promptContext";
import { migrateStoryPromptLineage } from "../services/promptLineageMigration";
import { applyStoryShotFieldPatch } from "../services/storyShotFieldPatch";
import { syncShotBackToStoryboardChapter } from "../services/shotChapterBackSync";
import {
  persistOwnedSelectionTextReplacement,
  resolveOwnedSelectionTextSource,
} from "../services/selectionTextSource";
import {
  attachChatCutXmlToStory,
  importChatCutXmlStory,
  MAX_CHATCUT_XML_BYTES,
  parseChatCutXml,
  summarizeChatCutImport,
} from "../services/chatCutXml";
import {
  artRecipeFromStyleHint,
  buildConfirmedIntentLine,
  composeStoryWorkspace,
  resolveStoryImageCompilationId,
  selectionContextSchema,
  shotIdentityForStoryShot,
  storyArtRecipe,
  storyArtReferenceImages,
  storyPromptLineageBody,
  storyShotToDbRow,
  writeCharacterAnchor,
} from "./_storyShared";

const inFlightStoryVoiceGenerations = new Map<
  string,
  Promise<StoryVoice302Result>
>();
const recentStoryVoiceGenerations = new Map<
  string,
  { result: StoryVoice302Result; expiresAt: number }
>();
const STORY_VOICE_RETRY_CACHE_MS = 5 * 60_000;
let lastStoryVoiceRequestStartedAt = 0;

function nextStoryVoiceRequestStartedAt(): number {
  lastStoryVoiceRequestStartedAt = Math.max(
    Date.now(),
    lastStoryVoiceRequestStartedAt + 1
  );
  return lastStoryVoiceRequestStartedAt;
}

function storyVoiceGenerationKey(input: {
  userId: number;
  storyId: number;
  stableShotId: string;
  text: string;
  provider: string;
  voice: string;
}): string {
  return JSON.stringify(input);
}

const STORY_VOICE_UNAVAILABLE_MESSAGE = "配音服务暂时不可用，未扣费，请稍后重试";
const STORY_VOICE_PENDING_MESSAGE =
  "配音结果待确认，算力暂时预占；确认未生成会自动退回，请勿重复点击";

function generateStoryVoiceOnce(input: {
  userId: number;
  storyId: number;
  key: string;
  text: string;
  provider?: string;
  voice?: string;
}): Promise<StoryVoice302Result> {
  const cached = recentStoryVoiceGenerations.get(input.key);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.result);
  }
  if (cached) recentStoryVoiceGenerations.delete(input.key);
  const existing = inFlightStoryVoiceGenerations.get(input.key);
  if (existing) return existing;
  const pending = generateBilledStoryboardVoice(input)
    .then(result => {
      recentStoryVoiceGenerations.set(input.key, {
        result,
        expiresAt: Date.now() + STORY_VOICE_RETRY_CACHE_MS,
      });
      return result;
    })
    .finally(() => {
      if (inFlightStoryVoiceGenerations.get(input.key) === pending) {
        inFlightStoryVoiceGenerations.delete(input.key);
      }
    });
  inFlightStoryVoiceGenerations.set(input.key, pending);
  return pending;
}

async function syncStoryPromptLineageAfterMutation(input: {
  storyId: number;
  userId: number;
  body: ReturnType<typeof storyPromptLineageBody>;
  warningLabel: string;
}): Promise<void> {
  try {
    await migrateStoryPromptLineage({
      storyId: input.storyId,
      userId: input.userId,
      body: input.body,
    });
  } catch (error) {
    console.warn(`${input.warningLabel} prompt lineage sync failed`, error);
  }
}

import { replyAsWritingCompanion, WritingCompanionInputError } from "../services/writingCompanion";
import { attachCreationNextStep, reviewCreationGaps } from "../services/creationNextStepContext";
import { asksForCreationGapReview, conversationPursuesStoryFilm } from "../../shared/creationNextStep";
import { layoutModuleContextSchema } from "../../shared/layoutModuleContext";
import { layoutMemoryContextSchema } from "../../shared/layoutOperationMemory";

export const storyAgentRouter = router({
  creationEmotion: creationEmotionRouter,
  visualUnderstanding: visualEditUnderstandingRouter,
  /** Conversational chat with the story agent */
  chat: protectedProcedure
    .input(
      z.object({
        streamExtraction: z.literal(true).optional(),
        message: z.string().min(1),
        uiContext: studioUiContextSchema.optional(),
        writingContext: z.object({
          rewriteSource: z.string().min(1).max(12_000).optional(),
          module: layoutModuleContextSchema.optional(),
          layoutMemory: layoutMemoryContextSchema.optional(),
          draft: z.string().max(200_000),
          cursor: z.number().int().nonnegative(),
          selection: z.object({ start: z.number().int().nonnegative(), end: z.number().int().positive() }).optional(),
        }).optional(),
        storyId: z.number().int().positive().optional(),
        history: z
          .array(
            z.object({
              role: z.enum(["user", "assistant"]),
              content: z.string(),
            })
          )
          .optional(),
        existingCardCount: z.number().optional(),
        summary: z.string().optional(),
        currentShots: z
          .array(
            z.object({
              shotNo: z.number(),
              stableShotId: z.string().optional(),
              cueCode: z.string().optional(),
              actNo: z.string().optional(),
              subject: z.string(),
              action: z.string(),
              dialogue: z.string(),
              shotType: z.string(),
              cameraAngle: z.string(),
              cameraMove: z.string(),
              location: z.string(),
              timeLight: z.string(),
              mood: z.string(),
              sound: z.string(),
              styleRef: z.string(),
              intent: z.string().optional(),
              videoStart: z.string().optional(),
              videoEnd: z.string().optional(),
              transitionIn: z.string().optional(),
              transitionOut: z.string().optional(),
              videoPrompt: z.string().optional(),
            })
          )
          .optional(),
        similarCards: z
          .array(
            z.object({
              content: z.string(),
              rawText: z.string().optional(),
              emotion: z.string().optional(),
              emotionBlend: z.array(z.string()).optional(),
              retrievalQuery: z.string().optional(),
              themeHints: z.array(z.string()).optional(),
              personalTrace: z.string().optional(),
              score: z.number().optional(),
            })
          )
          .optional(),
        storyCards: z
          .array(
            z.object({
              title: z.string().optional(),
              content: z.string(),
              sourceQuote: z.string().optional(),
              emotion: z.string().optional(),
              emotionOptions: z.array(z.string()).optional(),
              emotionBlend: z.array(z.string()).optional(),
              intensity: z.number().optional(),
              direction: z.string().optional(),
              complexity: z.string().optional(),
              trigger: z.string().optional(),
              dramaticFunction: z.string().optional(),
              personalTrace: z.string().optional(),
              retrievalQuery: z.string().optional(),
              themeHints: z.array(z.string()).optional(),
              outlierSignal: z.string().optional(),
              softMembership: z.array(z.string()).optional(),
            })
          )
          .optional(),
        projectId: z.number().optional(),
        photoUrl: z.string().optional(), // 用户上传的照片 URL，传给 LLM 做多模态理解
        interactionMode: z.enum(["story", "publishing"]).optional(),
        confirmedIntent: z
          .object({
            purpose: z.string(),
            audience: z.string().optional(),
            platform: z.string().optional(),
            tone: z.string().optional(),
            desiredEffect: z.string().optional(),
            targetRole: z.string().optional(),
            channel: z.string().optional(),
          })
          .nullish(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      // projectId 会被用来捞该项目的编辑标注/重复修正信号喂给模型——是访问键，
      // 不是标签。不校验归属就能把别人项目的编辑上下文读进自己的对话里。
      await assertOptionalProjectOwner(input.projectId, ctx.user.id);
      const story = input.storyId ? await getStoryById(input.storyId, ctx.user.id) : null;
      if (input.storyId && !story) throw new TRPCError({ code: "NOT_FOUND", message: "故事不存在或无权访问" });
      if (input.uiContext && input.uiContext.storyId !== (input.storyId ?? null)) throw new TRPCError({ code: "BAD_REQUEST", message: "界面上下文不属于当前故事 / Interface context belongs to another story" });
      const inlineContent = hasInlineChatImages(input.message) ? await inlineChatImageContent(input.message, input.storyId, ctx.user.id) : undefined;
      if (story && !inlineContent) {
        const emotionReply = await handleCreationEmotionChat({
          storyId: story.id, userId: ctx.user.id, message: input.message,
          hasLocalContext: Boolean(input.photoUrl || input.writingContext || input.uiContext?.selection),
        });
        if (emotionReply) return emotionReply;
        if (!input.photoUrl && asksForCreationGapReview(input.message)) {
          const review = await reviewCreationGaps(
            { storyId: story.id, userId: ctx.user.id, currentShots: input.currentShots },
            conversationPursuesStoryFilm({ history: input.history, confirmedIntent: input.confirmedIntent }),
          );
          if (review) return { ...review, configured: true, modelLabel: "本地创作建议", card: null, read: null, toolCalls: [], suggestImage: false };
        }
      }
      const memory = story ? await readStoryMemory(story, true, undefined, [
        { role: "user", content: input.message, timestamp: Date.now() },
      ]) : "";
      const reference = inheritedStoryReference(story?.body);
      const emotion = storyEmotion(story?.body, { chapterId: input.writingContext?.module?.line?.position.chapterId });
      const storyMemory = [
        memory,
        input.confirmedIntent && "本作品已确认的用途 " + JSON.stringify(input.confirmedIntent),
        ...(emotion?.layers ?? []).map(layer => "本作品已设定的创作表达 " + JSON.stringify({ scope: layer.scope, ...layer.intent })),
      ].filter(Boolean).join("\n\n");
      // UI state and an empty MEMORY.md are present even in a new workspace.
      // Any prior story evidence takes precedence over this local first question.
      const writing = input.writingContext;
      const opening = (input.interactionMode !== "publishing" && initialVisualIntentReply(input.message)) || initialPurposeQuestion(input.message);
      if (opening) {
        const hasDraft = writing && (!story || writing.draft.trim() || writing.selection || writing.module || writing.layoutMemory || writing.rewriteSource);
        const hasMaterial = inlineContent || input.photoUrl || input.existingCardCount || input.storyCards?.length ||
          input.similarCards?.length || input.currentShots?.length || input.uiContext?.selection;
        const hasContext = input.confirmedIntent || reference || emotion || input.summary?.trim() || !isUntitledStoryTitle(story?.title) ||
          input.history?.some(turn => turn.role === "user" && turn.content.trim()) ||
          memory.split("\n").some(line => line.startsWith("- ") && line !== "- " + input.message.trim());
        if (!hasDraft && !hasMaterial && !hasContext) {
          return { configured: true, modelLabel: "本地创作对话", reply: opening, card: null, read: null, toolCalls: [], suggestImage: false };
        }
      }
      const nextStep = <T extends { reply: string }>(result: T) => attachCreationNextStep({
        result, message: input.message, history: input.history, confirmedIntent: input.confirmedIntent,
        storyId: story?.id, userId: ctx.user.id, currentShots: input.currentShots,
        hasInProgressFilmTask: Boolean(input.currentShots?.length),
      });
      if (input.writingContext) {
        if (!story) throw new TRPCError({ code: "BAD_REQUEST", message: "请先保存当前故事" });
        if (input.writingContext.module && input.writingContext.module.storyId !== input.storyId)
          throw new TRPCError({ code: "BAD_REQUEST", message: "选中模块不属于当前故事，请重新选择" });
        if (input.writingContext.layoutMemory && input.writingContext.layoutMemory.storyId !== input.storyId)
          throw new TRPCError({ code: "BAD_REQUEST", message: "操作记录不属于当前故事" });
        try {
          return nextStep({ ...await replyAsWritingCompanion({
            message: input.message,
            history: input.history ?? [],
            writingContext: { ...input.writingContext, fullDraft: true },
            storyOwner: {storyId:story.id,userId:ctx.user.id},
            storyTitle: story.title,
            uiContext: input.uiContext,
            storyMemory,
          }), configured: true });
        } catch (error) {
          if (error instanceof WritingCompanionInputError) throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
          throw error;
        }
      }
      const learning = story && !inlineContent && !input.photoUrl && !input.uiContext?.selection &&
        input.interactionMode !== "publishing"
        ? expressionLearningContext(story.body, input.message) : undefined;
      const agent = await replyFromStoryAgent({
        expressionLearning: learning && story ? {
          prompt: learning.prompt,
          data: learning.data,
          async receive(value) {
            const update = learning.understand(value);
            if (update) await saveCreationEmotion({
              storyId: story.id, userId: ctx.user.id, scope: { kind: "story" },
              expectedRevision: learning.expectedRevision, ...update,
            });
          },
        } : undefined,
        streamExtraction: input.streamExtraction,
        referenceContext: reference,
        storyMemory,
        message: inlineContent ? inlineChatInstruction(input.message) : input.message,
        inlineImageContent: inlineContent,
        history: input.history?.map(turn => ({ ...turn, content: hasInlineChatImages(turn.content) ? inlineChatInstruction(turn.content) : turn.content })),
        existingCardCount: input.existingCardCount,
        summary: [input.summary, studioContextDescription(input.uiContext)].filter(Boolean).join("\n"),
        currentShots: input.currentShots as ShotDraft[] | undefined,
        similarCards: input.similarCards as
          | SimilarStoryCardPayload[]
          | undefined,
        storyCards: input.storyCards as StoryCardContextPayload[] | undefined,
        projectId: input.projectId,
        userId: ctx.user.id,
        photoUrl: input.photoUrl,
        confirmedIntent: input.confirmedIntent ?? undefined,
        interactionMode: input.interactionMode,
      });
      return agent.configured && agent.modelLabel !== "请求失败" ? nextStep(agent) : agent;
    }),

  /** Inline selection edit — modify only the selected portion */
  selectionEdit: protectedProcedure
    .input(
      z.object({
        fullText: z.string().min(1),
        selectedText: z.string().min(1),
        instruction: z.string().min(1),
        promptRewrite: z.boolean().optional(),
        selectionContext: selectionContextSchema.optional(),
        projectId: z.number().optional(),
        history: z
          .array(
            z.object({
              role: z.enum(["user", "assistant"]),
              content: z.string(),
            })
          )
          .optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await assertOptionalProjectOwner(input.projectId, ctx.user.id);
      const selection = input.selectionContext;
      if (selection?.selection?.kind === "text") {
        const resolved = await resolveOwnedSelectionTextSource({
          selection,
          userId: ctx.user.id,
        });
        if (resolved.status === "error") {
          return {
            isApprovalOnly: true,
            modifiedFullText: input.fullText,
            reply: resolved.error,
            applied: false,
            stale: true,
          };
        }
        const edited = await handleSelectionEdit({
          fullText: resolved.source.currentText,
          selectedText: selection.selectedText,
          instruction: input.instruction,
          selectionContext: {
            ...selection,
            fullText: resolved.source.currentText,
          },
          projectId: input.projectId,
          history: input.history,
        });
        if (
          edited.isApprovalOnly ||
          edited.modifiedFullText === resolved.source.currentText
        ) {
          return { ...edited, applied: false, stale: false };
        }
        const persisted = await persistOwnedSelectionTextReplacement({
          selection,
          userId: ctx.user.id,
          expected: resolved.source,
          nextText: edited.modifiedFullText,
        });
        if (persisted.status === "error") {
          return {
            isApprovalOnly: true,
            modifiedFullText: resolved.source.currentText,
            reply: persisted.error,
            applied: false,
            stale: true,
          };
        }
        return {
          ...edited,
          applied: true,
          stale: false,
          storyRevision: persisted.revision,
        };
      }
      if (selection?.storyId != null) {
        const story = await getStoryById(selection.storyId, ctx.user.id);
        if (!story) {
          return {
            isApprovalOnly: true,
            modifiedFullText: input.fullText,
            reply: "故事不存在或无权操作",
            applied: false,
            stale: true,
          };
        }
        if (selection.sourceType === "storyboard-image") {
          const image =
            selection.imageId != null
              ? await getGeneratedImageById(selection.imageId)
              : null;
          if (
            !image ||
            image.storyId !== selection.storyId ||
            image.userId !== ctx.user.id ||
            !selection.stableShotId ||
            image.shotIdentity !== selection.stableShotId
          ) {
            return {
              isApprovalOnly: true,
              modifiedFullText: input.fullText,
              reply: "所选图片已经变化或不再属于这个镜头，请重新选择",
              applied: false,
              stale: true,
            };
          }
        }
      }
      return {
        ...(await handleSelectionEdit({
          fullText: input.fullText,
          selectedText: input.selectedText,
          instruction: input.instruction,
          promptRewrite: input.promptRewrite,
          selectionContext: selection,
          projectId: input.projectId,
          history: input.history,
        })),
        applied: false,
        stale: false,
      };
    }),

  /** Synthesize story cards into a shot list */
  classify: protectedProcedure
    .input(
      z.object({
        projectId: z.number().optional(),
        // 镜头按 storyId 归属（U3）：合成出的镜头写到这个故事名下
        storyId: z.number().optional(),
        cards: z.array(
          z.object({
            title: z.string().optional(),
            content: z.string(),
            rawText: z.string().optional(),
            sourceQuote: z.string().optional(),
            dialogue: z.string().optional(),
            emotion: z.string().optional(),
            emotionOptions: z.array(z.string()).optional(),
            emotionBlend: z.array(z.string()).optional(),
            intensity: z.number().optional(),
            direction: z.string().optional(),
            complexity: z.string().optional(),
            trigger: z.string().optional(),
            dramaticFunction: z.string().optional(),
            personalTrace: z.string().optional(),
            retrievalQuery: z.string().optional(),
            themeHints: z.array(z.string()).optional(),
            outlierSignal: z.string().optional(),
            softMembership: z.array(z.string()).optional(),
          })
        ),
        characterHint: z.string().optional(),
        visualAnchors: z
          .array(
            z.object({
              title: z.string(),
              imageUrl: z.string().optional(),
              objective: z.string().optional(),
              aesthetic: z.string().optional(),
              prompt: z.string().optional(),
              visualStyle: z.array(z.string()).optional(),
              mood: z.array(z.string()).optional(),
              colorPalette: z.array(z.string()).optional(),
            })
          )
          .optional(),
        // 意图确认关：用户确认/改过的意图，置顶喂进剧本上下文（最高优先级）。
        confirmedIntent: z
          .object({
            purpose: z.string(),
            audience: z.string(),
            platform: z.string(),
            tone: z.string(),
            desiredEffect: z.string(),
            targetRole: z.string().nullish(),
            channel: z.string().nullish(),
          })
          .nullish(),
        generationProfile: z
          .object({
            scriptStyle: z
              .object({
                id: z.string().optional(),
                label: z.string().optional(),
                logline: z.string().optional(),
                arc: z.string().optional(),
                treatment: z.string().optional(),
              })
              .nullish(),
            artStyle: z
              .object({
                id: z.string().optional(),
                source: z.enum(["preset", "library"]).optional(),
                title: z.string().optional(),
                description: z.string().nullable().optional(),
                libraryVersionId: z
                  .number()
                  .int()
                  .positive()
                  .nullable()
                  .optional(),
                recipe: z
                  .object({
                    colorDesign: z.unknown().transform(normalizeColorDesign).optional(),
                    style: z.array(z.string()).optional(),
                    palette: z.array(z.string()).optional(),
                    light: z.array(z.string()).optional(),
                    composition: z.array(z.string()).optional(),
                    material: z.array(z.string()).optional(),
                    negative: z.array(z.string()).optional(),
                  })
                  .nullable()
                  .optional(),
                items: z
                  .array(
                    z.object({
                      dimension: z.string().optional(),
                      content: z.string().optional(),
                      negativeContent: z.string().nullable().optional(),
                    })
                  )
                  .optional(),
              })
              .nullish(),
          })
          .nullish(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const resonanceContext =
        input.cards.length > 0
          ? await buildScriptResonanceContextForUser(
              ctx.user.id,
              input.cards
                .map(card => card.emotion)
                .filter((emotion): emotion is string => Boolean(emotion))
            )
          : "";
      // 用户已确认的意图最高优先级，置顶进剧本上下文，让剧本严格贴合"给谁看/为什么拍/调性"。
      const confirmedIntentLine = buildConfirmedIntentLine(
        input.confirmedIntent
      );
      const scriptContext = [confirmedIntentLine, resonanceContext]
        .filter(Boolean)
        .join("\n\n");
      // 可观测：把注入剧本的共鸣上下文打到日志，方便测试时确认「意图+情绪+文学声音」是否生效
      if (scriptContext) {
        console.log(
          `\n[共鸣·剧本] user=${ctx.user.id} ✅ 已注入（${input.cards.length} 张卡片）：\n${scriptContext}\n`
        );
      } else {
        console.log(
          `[共鸣·剧本] user=${ctx.user.id} ⚪ 未注入（卡片无情绪 + 无长期情绪画像 → 共鸣信号为空，剧本行为与接入前一致）`
        );
      }
      const result = await synthesizeShotList({
        cards: input.cards,
        characterHint: input.characterHint,
        visualAnchors: input.visualAnchors as VisualAnchorPayload[] | undefined,
        confirmedIntent: input.confirmedIntent ?? undefined,
        generationProfile: input.generationProfile ?? undefined,
        ...(scriptContext ? { resonanceContext: scriptContext } : {}),
      });
      // 镜头按 storyId 归属（U3）：必须有 storyId 且归属当前用户才写入；
      // 验归属（getStoryById 带 userId）防向他人故事写镜头。
      if (!("error" in result) && input.projectId && input.storyId) {
        const ownedStory = await getStoryById(input.storyId, ctx.user.id);
        if (ownedStory) {
          await replaceDirectorShotsForStory(
            input.storyId,
            ctx.user.id,
            result.shots.map((shot, index) =>
              storyShotToDbRow({
                projectId: input.projectId!,
                storyId: input.storyId!,
                userId: ctx.user.id,
                shot,
                index,
              })
            )
          );
        }
      }
      return result;
    }),

  /** List all stories for the current user */
  storyTags: protectedProcedure.input(z.object({storyId:z.number().int().positive()})).query(({ctx,input}) => getStoryTags(ctx.user.id,input.storyId)),
  setStoryTags: protectedProcedure.input(z.object({storyId:z.number().int().positive(),tags:storyTagsSchema,expectedTags:storyTagsSchema})).mutation(({ctx,input}) => setStoryTags(ctx.user.id,input.storyId,input.tags,input.expectedTags)),
  storyList: protectedProcedure.query(async ({ ctx }) => {
    const items = await listUserStories(ctx.user.id);
    return { stories: items };
  }),

  /** Get a single story by ID */
  storyGet: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ ctx, input }) => {
      const story = await getStoryById(input.id, ctx.user.id);
      if (!story) return null;
      return composeStoryWorkspace(story, ctx.user.id);
    }),

  /** Set or replace the single character anchor for this story. */
  setCharacterAnchor: protectedProcedure
    .input(
      z.object({
        storyId: z.number(),
        imageUrl: z.string().min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const story = await getStoryById(input.storyId, ctx.user.id);
      if (!story) {
        return {
          status: "error" as const,
          error: "故事不存在或无权访问",
        };
      }
      return writeCharacterAnchor(story, ctx.user.id, input.imageUrl);
    }),

  /**
   * 意图确认关：对当前对话跑 recognizeStoryIntent，返回识别到的意图
   * （purpose/audience/platform/tone + evidence/confidence/missingQuestion），
   * 供"生成剧本"前的确认 UI 展示。意图大脑一直在，这里把它接到客户端。
   */
  recognizeIntent: protectedProcedure
    .input(
      z.object({
        history: z.array(
          z.object({
            role: z.enum(["user", "assistant"]),
            content: z.string(),
          })
        ),
        existingIntent: z.record(z.string(), z.unknown()).nullish(),
        sourceScope: z
          .object({
            storyId: z.number().int(),
            versionId: z.string().min(1).nullable(),
            intentRevision: z.number().int().nonnegative(),
          })
          .optional(),
      })
    )
    .mutation(async ({ input }) => {
      const turns = input.history.filter(t => t.content.trim());
      const message = turns.length ? turns[turns.length - 1].content : "";
      const recognized = await recognizeStoryIntent({
        message,
        history: turns.slice(0, -1),
        existingIntent:
          (input.existingIntent as StoryIntentPayload | null | undefined) ??
          null,
      });
      if (!input.sourceScope) return recognized;
      return {
        ...recognized,
        proposal: {
          id: intentProposalId({
            source: input.sourceScope,
            candidate: recognized,
          }),
          status: "pending" as const,
          source: {
            kind: "recognition" as const,
            ...input.sourceScope,
          },
          evidence: recognized.evidence ?? [],
        },
      };
    }),

  /** 读取 ChatCut / Premiere XMEML，只返回导入预览，不写故事。 */
  inspectChatCutXml: protectedProcedure
    .input(
      z.object({
        xml: z
          .string()
          .min(1, "XML 文件为空")
          .max(MAX_CHATCUT_XML_BYTES, "XML 文件过大，请控制在 2MB 以内"),
      })
    )
    .mutation(async ({ input }) => {
      return summarizeChatCutImport(parseChatCutXml(input.xml));
    }),

  importChatCutXml: protectedProcedure
    .input(
      z.object({
        xml: z
          .string()
          .min(1, "XML 文件为空")
          .max(MAX_CHATCUT_XML_BYTES, "XML 文件过大，请控制在 2MB 以内"),
        title: z.string().trim().min(1).max(255).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const imported = await importChatCutXmlStory({
        xml: input.xml,
        userId: ctx.user.id,
        title: input.title,
      });
      return {
        status: "ok" as const,
        storyId: imported.story.id,
        title: imported.story.title,
        summary: imported.summary,
      };
    }),

  /** Attach ChatCut timing and audio manifests to the current semantic story. */
  attachChatCutXml: protectedProcedure
    .input(
      z.object({
        storyId: z.number().int().positive(),
        xml: z
          .string()
          .min(1, "XML 文件为空")
          .max(MAX_CHATCUT_XML_BYTES, "XML 文件过大，请控制在 2MB 以内"),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const attached = await attachChatCutXmlToStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        xml: input.xml,
      });
      return {
        status: "ok" as const,
        storyId: attached.story.id,
        title: attached.story.title,
        summary: attached.summary,
      };
    }),

  storyUpsert: protectedProcedure
    .input(
      z.object({
        id: z.number().optional(),
        title: z.string().optional(),
        logline: z.string().nullable().optional(),
        theme: z.string().nullable().optional(),
        arc: z.string().nullable().optional(),
        summary: z.string().nullable().optional(),
        projectId: z.number().nullable().optional(),
        body: z.record(z.string(), z.unknown()).optional(),
        baseRevision: z.number().int().nonnegative().optional(),
        preserveTitle: z.boolean().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (input.id) {
        const existing = await getStoryById(input.id, ctx.user.id);
        if (existing) {
          const currentRevision = getStoryRevision(existing.body);
          // 不带 baseRevision 的整包保存（老代码标签页/未知客户端）没有资格全量
          // 替换 body——曾经把刚插入的手动镜头几秒内抹掉。按过期冲突走保守合并。
          const syncConflict =
            input.baseRevision !== undefined
              ? input.baseRevision !== currentRevision
              : input.body !== undefined && currentRevision > 0;
          const nextRevision = currentRevision + 1;
          const title = resolveUpsertStoryTitle({
            existingTitle: existing.title,
            inputTitle: input.title,
            preserveTitle: input.preserveTitle,
            syncConflict,
          });
          const nextBody =
            input.body === undefined
              ? prepareStoryBody(existing.body, nextRevision, existing.body)
              : syncConflict
                ? mergeStaleStoryBody(existing.body, input.body, nextRevision)
                : prepareStoryBody(input.body, nextRevision, existing.body);
          let saved;
          try {
            saved = await persistPreparedStoryBody({
              storyId: input.id,
              userId: ctx.user.id,
              expectedRevision: currentRevision,
              body: nextBody,
              data: {
                title,
                logline: syncConflict ? undefined : input.logline,
                theme: syncConflict ? undefined : input.theme,
                arc: syncConflict ? undefined : input.arc,
                summary: syncConflict ? undefined : input.summary,
                projectId: syncConflict ? undefined : input.projectId,
              },
            });
          } catch (error) {
            if (error instanceof StoryBodyRevisionConflictError) {
              return composeStoryWorkspace(
                error.latestStory,
                ctx.user.id,
                true
              );
            }
            throw error;
          }
          if (saved) {
            await migrateStoryPromptLineage({
              storyId: saved.id,
              userId: ctx.user.id,
              body: storyPromptLineageBody(saved),
            });
          }
          if (saved) await syncStoryChatMemoriesSafely({ storyId: saved.id, userId: ctx.user.id });
          return saved
            ? composeStoryWorkspace(saved, ctx.user.id, syncConflict)
            : null;
        }
        if (Object.hasOwn(await readTrashedStories(ctx.user.id), String(input.id))) {
          throw new TRPCError({ code: "CONFLICT", message: "故事已移入回收站，请先恢复后再保存。" });
        }
        // Story not found (e.g. after server restart cleared in-memory state).
        // Fall through to create a new story rather than failing silently.
        console.warn(
          `[storySave] story ${input.id} not found for user ${ctx.user.id}, ` +
            "falling through to CREATE — 如果日志里频繁出现这行，说明有客户端拿着" +
            "错误的故事 id 在自动保存，会不断复制出新故事"
        );
      }

      const title = input.title?.trim().slice(0, 255) || "未命名";
      const revision = 1;
      const { id: newId } = await createStory({
        userId: ctx.user.id,
        projectId: input.projectId ?? null,
        title,
        logline: input.logline ?? null,
        theme: input.theme ?? null,
        arc: input.arc ?? null,
        summary: input.summary ?? null,
        body: prepareStoryBody(
          input.body ?? {
            cards: [],
            characters: [],
            shots: [],
          },
          revision
        ),
      });
      try {
        await migrateStoryPromptLineage({
          storyId: newId,
          userId: ctx.user.id,
          source: "initial",
          body: {
            ...(input.body ?? {
              cards: [],
              characters: [],
              shots: [],
            }),
            title,
            theme: input.theme ?? null,
            arc: input.arc ?? null,
          },
        });
      } catch (error) {
        await deleteStory(newId, ctx.user.id);
        throw error;
      }
      const saved = await getStoryById(newId, ctx.user.id);
      if (saved) await syncStoryChatMemoriesSafely({ storyId: newId, userId: ctx.user.id });
      return saved ? composeStoryWorkspace(saved, ctx.user.id) : null;
    }),

  /** Delete a story */
  storyDelete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      if (await getStoryById(input.id, ctx.user.id)) await syncStoryChatMemories({ storyId: input.id, userId: ctx.user.id });
      await deleteStory(input.id, ctx.user.id);
      return { ok: true };
    }),

  /** Rename only story metadata; never replace the story body blob. */
  storyRename: protectedProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        title: z.string().trim().min(1).max(255),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const title = input.title.trim();
      const updated = await writeStoryTitle({
        id: input.id,
        userId: ctx.user.id,
        title,
      });
      if (!updated) {
        return { status: "error" as const, error: "故事不存在" };
      }
      return {
        status: "ok" as const,
        storyId: input.id,
        title,
      };
    }),

  /** Apply a generated title only if the persisted title is still a placeholder. */
  storyAutoRename: protectedProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        suggestedTitle: z.string().min(1).max(255),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const title = normalizeSuggestedStoryTitle(input.suggestedTitle);
      if (!title) {
        return { status: "error" as const, error: "未生成有效名称" };
      }
      const updated = await writeStoryTitle({
        id: input.id,
        userId: ctx.user.id,
        title,
        onlyIfUntitled: true,
      });
      if (updated) {
        return {
          status: "ok" as const,
          storyId: input.id,
          title,
        };
      }
      const existing = await getStoryById(input.id, ctx.user.id);
      if (!existing) {
        return { status: "error" as const, error: "故事不存在" };
      }
      return {
        status: "skipped" as const,
        storyId: input.id,
        title: existing.title,
      };
    }),

  /**
   * 职责：按 stableShotId 原子提交镜头字段和编辑元数据，不接收整条镜头或 Story body。
   * 调用方：CreationEditorContext 的镜头字段、时长和提示词保存函数。
   * 下游：`persistPreparedStoryBody` 以 revision CAS 落库，再同步 prompt lineage。
   */
  updateStoryShotFields: protectedProcedure
    .input(storyShotUpdateCommandSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await applyStoryShotFieldPatch({
        storyId: input.storyId,
        userId: ctx.user.id,
        stableShotId: input.stableShotId,
        patch: typeof input.patch?.promptDraft === "string" ? { ...input.patch, promptDraft: cleanScenePromptDraft(input.patch.promptDraft) } : input.patch,
        metadata: input.metadata,
      });
      if (result.status === "error") {
        return { status: "error" as const, error: result.error };
      }
      const saved = result.story;
      await syncStoryPromptLineageAfterMutation({
        storyId: saved.id,
        userId: ctx.user.id,
        body: storyPromptLineageBody(saved),
        warningLabel: "updateStoryShotFields",
      });
      if (
        input.patch &&
        Object.keys(input.patch).some(k =>
          ["scriptText", "promptDraft", "videoPrompt", "sound", "dialogue", "subject", "action"].includes(k)
        )
      ) {
        await syncShotBackToStoryboardChapter({
          storyId: saved.id,
          userId: ctx.user.id,
          stableShotId: input.stableShotId,
        }).catch(() => undefined);
      }
      return {
        status: "ok" as const,
        story: await composeStoryWorkspace(saved, ctx.user.id),
      };
    }),

  /** 先校验故事归属与镜头身份，再调用付费 TTS，并把音频绑定到最新镜头快照。 */
  generateStoryShotVoice: protectedProcedure
    .input(
      z.object({
        storyId: persistedStoryIdSchema,
        stableShotId: stableShotIdSchema,
        text: z.string().trim().min(1).max(5_000),
        provider: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .regex(/^[\w.-]+$/i)
          .optional(),
        voice: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .regex(/^[\w.-]+$/i)
          .optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const ownedStory = await getStoryById(input.storyId, ctx.user.id);
      if (!ownedStory) {
        return { status: "error" as const, error: "故事不存在" };
      }
      const ownedBody =
        ownedStory.body &&
        typeof ownedStory.body === "object" &&
        !Array.isArray(ownedStory.body)
          ? (ownedStory.body as Record<string, unknown>)
          : {};
      const ownedShots = Array.isArray(ownedBody.shots) ? ownedBody.shots : [];
      const ownedTargetShot = ownedShots.find(
        (raw, index) =>
          Boolean(raw && typeof raw === "object" && !Array.isArray(raw)) &&
          shotIdentityFromShot(raw, index) === input.stableShotId
      ) as Record<string, unknown> | undefined;
      if (!ownedTargetShot) {
        return { status: "error" as const, error: "镜头不存在或已经更新" };
      }
      const dialogueBeforeGeneration =
        typeof ownedTargetShot.dialogue === "string"
          ? ownedTargetShot.dialogue
          : "";
      const requestStartedAt = nextStoryVoiceRequestStartedAt();
      const requestedProvider = (input.provider ?? ENV.tts302Provider).trim();
      const requestedVoice = (input.voice ?? ENV.tts302Voice).trim();
      const cachedAudioUrl =
        typeof ownedTargetShot.voiceAudioUrl === "string"
          ? ownedTargetShot.voiceAudioUrl.trim()
          : "";
      if (
        cachedAudioUrl &&
        ownedTargetShot.voiceAudioText === input.text &&
        ownedTargetShot.voiceAudioProvider === requestedProvider &&
        ownedTargetShot.voiceAudioVoice === requestedVoice
      ) {
        return {
          status: "ok" as const,
          audioUrl: cachedAudioUrl,
          provider: requestedProvider,
          voice: requestedVoice,
          story: await composeStoryWorkspace(ownedStory, ctx.user.id),
        };
      }

      let voice: StoryVoice302Result;
      try {
        voice = await generateStoryVoiceOnce({
          userId: ctx.user.id,
          storyId: input.storyId,
          key: storyVoiceGenerationKey({
            userId: ctx.user.id,
            storyId: input.storyId,
            stableShotId: input.stableShotId,
            text: input.text,
            provider: requestedProvider,
            voice: requestedVoice,
          }),
          text: input.text,
          provider: input.provider,
          voice: input.voice,
        });
      } catch (error) {
        console.warn("[storyVoice] 旁白生成失败", {
          storyId: input.storyId,
          outcome: error instanceof StoryVoice302Error ? error.outcome : "other",
          message: error instanceof Error ? error.message : "unknown",
        });
        return {
          status: "error" as const,
          error:
            (error instanceof StoryVoice302Error &&
              error.outcome === "not_charged_failure") ||
            (!(error instanceof StoryVoice302Error) &&
              error instanceof Error &&
              error.message.includes("未扣费"))
              ? STORY_VOICE_UNAVAILABLE_MESSAGE
              : STORY_VOICE_PENDING_MESSAGE,
        };
      }

      // TTS 可能耗时；付费调用只做一次，CAS 冲突时基于最新 Story 重新合并音频字段。
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const latestStory = await getStoryById(input.storyId, ctx.user.id);
        if (!latestStory) {
          return { status: "error" as const, error: "故事不存在" };
        }
        const body =
          latestStory.body &&
          typeof latestStory.body === "object" &&
          !Array.isArray(latestStory.body)
            ? (latestStory.body as Record<string, unknown>)
            : {};
        const shots = Array.isArray(body.shots) ? body.shots : [];
        let found = false;
        let alreadyBound = false;
        let supersededByNewerRequest = false;
        let newerVoice:
          | { audioUrl: string; provider: string; voice: string }
          | undefined;
        const generatedAt = Date.now();
        const nextShots = shots.map((raw, index) => {
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
          if (shotIdentityFromShot(raw, index) !== input.stableShotId)
            return raw;
          found = true;
          const latest = raw as Record<string, unknown>;
          alreadyBound =
            latest.voiceAudioUrl === voice.audioUrl &&
            latest.voiceAudioText === input.text &&
            latest.voiceAudioProvider === voice.provider &&
            latest.voiceAudioVoice === voice.voice;
          const latestDialogue =
            typeof latest.dialogue === "string" ? latest.dialogue : "";
          const latestRequestStartedAt =
            typeof latest.voiceAudioRequestStartedAt === "number"
              ? latest.voiceAudioRequestStartedAt
              : 0;
          const hasCurrentAudioForLatestDialogue =
            latestDialogue !== input.text &&
            typeof latest.voiceAudioUrl === "string" &&
            latest.voiceAudioText === latestDialogue;
          if (
            (latestRequestStartedAt > requestStartedAt ||
              hasCurrentAudioForLatestDialogue) &&
            !alreadyBound
          ) {
            supersededByNewerRequest = true;
            if (
              typeof latest.voiceAudioUrl === "string" &&
              typeof latest.voiceAudioProvider === "string" &&
              typeof latest.voiceAudioVoice === "string"
            ) {
              newerVoice = {
                audioUrl: latest.voiceAudioUrl,
                provider: latest.voiceAudioProvider,
                voice: latest.voiceAudioVoice,
              };
            }
            return raw;
          }
          return {
            ...latest,
            // 生成期间若用户已修改同一格旁白，保留新文字；旧音频会在前端显示为陈旧。
            dialogue:
              latestDialogue === dialogueBeforeGeneration
                ? input.text
                : latestDialogue,
            voiceAudioUrl: voice.audioUrl,
            voiceAudioText: input.text,
            voiceAudioProvider: voice.provider,
            voiceAudioVoice: voice.voice,
            voiceAudioGeneratedAt:
              typeof latest.voiceAudioGeneratedAt === "number" && alreadyBound
                ? latest.voiceAudioGeneratedAt
                : generatedAt,
            voiceAudioRequestStartedAt: alreadyBound
              ? latestRequestStartedAt || requestStartedAt
              : requestStartedAt,
          };
        });
        if (!found) {
          return {
            status: "error" as const,
            error: "镜头不存在或已经更新",
          };
        }
        if (alreadyBound) {
          return {
            status: "ok" as const,
            audioUrl: voice.audioUrl,
            provider: voice.provider,
            voice: voice.voice,
            story: await composeStoryWorkspace(latestStory, ctx.user.id),
          };
        }
        if (supersededByNewerRequest && newerVoice) {
          return {
            status: "ok" as const,
            ...newerVoice,
            story: await composeStoryWorkspace(latestStory, ctx.user.id),
          };
        }

        const recordShots = (items: unknown[]) =>
          items.filter((shot): shot is Record<string, unknown> =>
            Boolean(shot && typeof shot === "object" && !Array.isArray(shot))
          );
        const initializedFieldVersions = initializeStoryboardFieldVersions(
          body.storyboardFieldVersions,
          recordShots(shots),
          generatedAt,
          "edited"
        );
        const storyboardFieldVersions = recordStoryboardFieldVersions({
          state: initializedFieldVersions,
          beforeShots: recordShots(shots),
          afterShots: recordShots(nextShots),
          fields: ["dialogue"],
          now: generatedAt,
          source: "edited",
          editorUserId: ctx.user.id,
        });
        const nextBody = prepareStoryBody(
          { ...body, shots: nextShots, storyboardFieldVersions },
          getStoryRevision(latestStory.body) + 1,
          { ...body, storyboardFieldVersions }
        );
        try {
          const saved = await persistPreparedStoryBody({
            storyId: latestStory.id,
            userId: ctx.user.id,
            expectedRevision: getStoryRevision(latestStory.body),
            body: nextBody,
          });
          return {
            status: "ok" as const,
            audioUrl: voice.audioUrl,
            provider: voice.provider,
            voice: voice.voice,
            story: saved
              ? await composeStoryWorkspace(saved, ctx.user.id)
              : null,
          };
        } catch (error) {
          if (!(error instanceof StoryBodyRevisionConflictError)) throw error;
        }
      }
      return {
        status: "error" as const,
        error:
          "镜头持续被更新，旁白已生成但暂未绑定；请尽快重试。当前服务会短期复用本次结果，重启或缓存过期后可能再次计费。",
      };
    }),

  restoreStoryShotFieldVersion: protectedProcedure
    .input(
      z.object({
        storyId: persistedStoryIdSchema,
        field: z.enum(STORYBOARD_VERSIONED_FIELDS),
        revision: z.number().int().positive(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const story = await getStoryById(input.storyId, ctx.user.id);
      if (!story) {
        return { status: "error" as const, error: "故事不存在" };
      }
      const body =
        story.body &&
        typeof story.body === "object" &&
        !Array.isArray(story.body)
          ? (story.body as Record<string, unknown>)
          : {};
      const shots = (Array.isArray(body.shots) ? body.shots : []).filter(
        (shot): shot is Record<string, unknown> =>
          Boolean(shot && typeof shot === "object" && !Array.isArray(shot))
      );
      let restored;
      try {
        restored = restoreStoryboardFieldVersion({
          state: body.storyboardFieldVersions,
          shots,
          field: input.field,
          revision: input.revision,
          now: Date.now(),
          editorUserId: ctx.user.id,
        });
      } catch (error) {
        return {
          status: "error" as const,
          error: error instanceof Error ? error.message : "版本不存在",
        };
      }
      const nextBody = prepareStoryBody(
        {
          ...body,
          shots: restored.shots,
          storyboardFieldVersions: restored.state,
        },
        getStoryRevision(story.body) + 1,
        { ...body, storyboardFieldVersions: restored.state }
      );
      let saved;
      try {
        saved = await persistPreparedStoryBody({
          storyId: story.id,
          userId: ctx.user.id,
          expectedRevision: getStoryRevision(story.body),
          body: nextBody,
        });
      } catch (error) {
        if (error instanceof StoryBodyRevisionConflictError) {
          return {
            status: "error" as const,
            error: "故事版已在别处更新，请刷新后重试",
          };
        }
        throw error;
      }
      if (saved) {
        await syncStoryPromptLineageAfterMutation({
          storyId: saved.id,
          userId: ctx.user.id,
          body: storyPromptLineageBody(saved),
          warningLabel: "restoreStoryShotFieldVersion",
        });
      }
      return {
        status: "ok" as const,
        story: saved ? await composeStoryWorkspace(saved, ctx.user.id) : null,
      };
    }),

  /**
   * 职责：在稳定镜头身份之后插入新镜头，并保持其余镜头与素材身份不变。
   * 调用方：CreationEditorContext 的 `insertPersistedShotAfter`。
   * 下游：调用 `insertStoryShotAfter` 生成镜头，再以 revision CAS 落库。
   */
  insertStoryShotAfter: protectedProcedure
    .input(
      z.object({
        storyId: persistedStoryIdSchema,
        stableShotId: stableShotIdSchema,
        dialogue: z.string().optional(),
        subject: z.string().trim().max(120).optional(),
        scriptText: z.string().trim().max(1000).optional(),
        durationFrames: z.number().int().min(15).max(3600).optional(),
        rippleFollowingItems: z.boolean().optional(),
        continueWithNext: z.boolean().optional(),
        timelineFrame: z.number().int().min(0).optional(),
        visualLayer: z.number().int().min(0).optional(),
        referencedImageId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const [story, material] = await Promise.all([
        getStoryById(input.storyId, ctx.user.id),
        getStoryMaterialState(input.storyId, ctx.user.id),
      ]);
      if (!story || !material) {
        return { status: "error" as const, error: "故事不存在" };
      }
      const body =
        story.body &&
        typeof story.body === "object" &&
        !Array.isArray(story.body)
          ? (story.body as Record<string, unknown>)
          : {};
      const shots = Array.isArray(body.shots)
        ? body.shots.filter((shot): shot is Record<string, unknown> =>
            Boolean(shot && typeof shot === "object" && !Array.isArray(shot))
          )
        : [];
      const anchorIndex = shots.findIndex((shot, index) => {
        return shotIdentityFromShot(shot, index) === input.stableShotId;
      });
      const anchor = anchorIndex >= 0 ? shots[anchorIndex] : null;
      const successor = anchor && shots[anchorIndex+1];
      if (input.continueWithNext && successor) {
        return {status:"ok" as const, insertedShotNo:Number(successor.shotNo ?? anchorIndex+2),
          insertedStableShotId:shotIdentityFromShot(successor,anchorIndex+1), timelineVersion:material.timeline.version,
          story: await composeStoryWorkspace(story,ctx.user.id)};
      }
      const anchorShotNo =
        typeof anchor?.shotNo === "number" ? anchor.shotNo : anchorIndex + 1;
      if (!anchor || anchorShotNo == null) {
        return { status: "error" as const, error: "镜头不存在或已经更新" };
      }
      const inserted = insertStoryShotAfter(
        shots,
        anchorShotNo,
        input.stableShotId
      );
      if (!inserted) {
        return { status: "error" as const, error: "镜头不存在或已经更新" };
      }
      const overrideDurationMs =
        input.durationFrames != null
          ? Math.max(100, timelineFramesToMs(input.durationFrames))
          : null;
      const nextShots =
        input.dialogue?.trim() ||
        input.subject?.trim() ||
        input.scriptText?.trim() ||
        overrideDurationMs != null
          ? inserted.shots.map(shot =>
              shot.shotNo === inserted.insertedShotNo
                ? {
                    ...shot,
                    ...(input.dialogue?.trim()
                      ? { dialogue: input.dialogue.trim() }
                      : {}),
                    ...(input.subject?.trim()
                      ? { subject: input.subject.trim() }
                      : {}),
                    ...(input.scriptText?.trim()
                      ? { scriptText: input.scriptText.trim() }
                      : {}),
                    ...(overrideDurationMs != null
                      ? {
                          durationMs: overrideDurationMs,
                          durationSec: +(overrideDurationMs / 1000).toFixed(2),
                        }
                      : {}),
                  }
                : shot
            )
          : inserted.shots;
      const nextBody = prepareStoryBody(
        { ...body, shots: nextShots },
        getStoryRevision(story.body) + 1,
        story.body
      );
      const timelineIndex = material.timeline.items.findIndex(
        item => item.stableShotId === input.stableShotId
      );
      if (timelineIndex < 0) {
        return { status: "error" as const, error: "镜头不在时间轴中" };
      }
      const insertedShot = nextShots[inserted.insertedShotNo - 1] as
        | Record<string, unknown>
        | undefined;
      const durationMs =
        overrideDurationMs ??
        Math.max(
          100,
          typeof insertedShot?.durationMs === "number" &&
            Number.isFinite(insertedShot.durationMs)
            ? insertedShot.durationMs
            : typeof insertedShot?.durationSec === "number" &&
                Number.isFinite(insertedShot.durationSec)
              ? insertedShot.durationSec * 1000
              : 3_000
        );
      const insertedDurationFrames =
        input.durationFrames ?? timelineMsToFrames(durationMs);
      const anchorTimelineItem = material.timeline.items[timelineIndex];
      const anchorStartFrame = Math.max(
        0,
        anchorTimelineItem.timelineStartFrame ?? 0
      );
      const anchorDurationFrames = Math.max(
        1,
        anchorTimelineItem.durationFrames ??
          timelineMsToFrames(anchorTimelineItem.plannedDurationMs)
      );
      const insertStartFrame =
        input.timelineFrame ?? anchorStartFrame + anchorDurationFrames;
      const stackOrder =
        Math.max(
          -1,
          ...material.timeline.items.map(item => item.stackOrder ?? -1)
        ) + 1;
      const insertedTimelineItem = {
        stableShotId: inserted.insertedStableShotId,
        included: true,
        position: timelineIndex + 1,
        plannedDurationMs: durationMs,
        durationFrames: insertedDurationFrames,
        timelineStartFrame: insertStartFrame,
        stackOrder,
        ...(input.visualLayer == null
          ? {}
          : { visualLayer: input.visualLayer }),
        ...(input.referencedImageId == null
          ? {}
          : { referencedImageId: input.referencedImageId }),
        transform: { ...DEFAULT_TIMELINE_TRANSFORM },
      };
      const shiftItemForward = (item: (typeof material.timeline.items)[number]) => {
        if (
          !input.rippleFollowingItems ||
          item.timelineStartFrame == null ||
          item.timelineStartFrame < insertStartFrame
        ) {
          return item;
        }
        return {
          ...item,
          timelineStartFrame: item.timelineStartFrame + insertedDurationFrames,
          ...(item.imageClips?.length
            ? {
                imageClips: item.imageClips.map(clip =>
                  typeof clip.timelineStartFrame === "number"
                    ? {
                        ...clip,
                        timelineStartFrame:
                          clip.timelineStartFrame + insertedDurationFrames,
                      }
                    : clip
                ),
              }
            : {}),
        };
      };
      const nextTimelineItems = [
        ...material.timeline.items.slice(0, timelineIndex + 1).map(shiftItemForward),
        insertedTimelineItem,
        ...material.timeline.items.slice(timelineIndex + 1).map(shiftItemForward),
      ].map((item, position) => ({ ...item, position }));
      let saved;
      try {
        saved = await insertTransitionShotAtomic({
          storyId: story.id,
          userId: ctx.user.id,
          stableShotId: inserted.insertedStableShotId,
          expectedStoryRevision: getStoryRevision(story.body),
          expectedTimelineVersion: material.timeline.version,
          nextStoryBody: nextBody,
          nextTimelineItems,
        });
      } catch (error) {
        return {
          status: "error" as const,
          error:
            error instanceof Error
              ? error.message
              : "镜头已在别处更新，请刷新后重试",
        };
      }
      if (saved) {
        await syncStoryPromptLineageAfterMutation({
          storyId: saved.story.id,
          userId: ctx.user.id,
          body: storyPromptLineageBody(saved.story),
          warningLabel: "insertStoryShotAfter",
        });
      }
      return {
        status: "ok" as const,
        insertedShotNo: inserted.insertedShotNo,
        insertedStableShotId: inserted.insertedStableShotId,
        timelineVersion: saved.timeline.version,
        story: await composeStoryWorkspace(saved.story, ctx.user.id),
      };
    }),

  /** Cycle the art style for a story (advance styleIndex by 1) */
  cycleStyle: protectedProcedure
    .input(z.object({ storyId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const story = await getStoryById(input.storyId, ctx.user.id);
      if (!story) {
        return { status: "error" as const, error: "故事不存在" };
      }
      const styles = getActiveStyles();
      if (styles.length === 0) {
        return { status: "error" as const, error: "没有可用风格" };
      }
      const body = (story.body ?? {}) as Record<string, unknown>;
      const current =
        typeof body.styleIndex === "number" ? body.styleIndex : -1;
      const next = (current + 1) % styles.length;
      const nextBody = { ...body, styleIndex: next };
      try {
        await persistPreparedStoryBody({
          storyId: story.id,
          userId: ctx.user.id,
          expectedRevision: getStoryRevision(story.body),
          body: prepareStoryBody(
            nextBody,
            getStoryRevision(story.body) + 1,
            story.body
          ),
        });
      } catch (error) {
        if (error instanceof StoryBodyRevisionConflictError) {
          return {
            status: "error" as const,
            error: "故事已更新，请刷新后重试",
          };
        }
        throw error;
      }
      return {
        status: "ok" as const,
        styleIndex: next,
        styleName: styles[next].name,
      };
    }),

  // ─── 手机端聊天出图端点 ──────────────────────────────────────────
  // mobileChat: 带出图能力的聊天（enableImageGen=true）
  mobileChat: protectedProcedure
    .input(
      z.object({
        message: z.string().min(1),
        history: z
          .array(
            z.object({
              role: z.enum(["user", "assistant"]),
              content: z.string(),
            })
          )
          .optional(),
        existingCardCount: z.number().optional(),
        summary: z.string().optional(),
        currentShots: z
          .array(
            z.object({
              shotNo: z.number(),
              stableShotId: z.string().optional(),
              cueCode: z.string().optional(),
              actNo: z.string().optional(),
              subject: z.string(),
              action: z.string(),
              dialogue: z.string(),
              shotType: z.string(),
              cameraAngle: z.string(),
              cameraMove: z.string(),
              location: z.string(),
              timeLight: z.string(),
              mood: z.string(),
              sound: z.string(),
              styleRef: z.string(),
              intent: z.string().optional(),
              videoStart: z.string().optional(),
              videoEnd: z.string().optional(),
              transitionIn: z.string().optional(),
              transitionOut: z.string().optional(),
              videoPrompt: z.string().optional(),
            })
          )
          .optional(),
        similarCards: z
          .array(
            z.object({
              content: z.string(),
              rawText: z.string().optional(),
              emotion: z.string().optional(),
              emotionBlend: z.array(z.string()).optional(),
              retrievalQuery: z.string().optional(),
              themeHints: z.array(z.string()).optional(),
              personalTrace: z.string().optional(),
              score: z.number().optional(),
            })
          )
          .optional(),
        projectId: z.number().optional(),
        photoUrl: z.string().optional(), // 用户上传的照片 URL，传给 LLM 做多模态理解
      })
    )
    .mutation(async ({ input, ctx }) => {
      // projectId 会被用来捞该项目的编辑标注/重复修正信号喂给模型——是访问键，
      // 不是标签。不校验归属就能把别人项目的编辑上下文读进自己的对话里。
      await assertOptionalProjectOwner(input.projectId, ctx.user.id);
      return replyFromStoryAgent({
        message: input.message,
        history: input.history,
        existingCardCount: input.existingCardCount,
        summary: input.summary,
        currentShots: input.currentShots as ShotDraft[] | undefined,
        similarCards: input.similarCards as
          | SimilarStoryCardPayload[]
          | undefined,
        projectId: input.projectId,
        userId: ctx.user.id,
        enableImageGen: true, // 手机端开启出图能力
        photoUrl: input.photoUrl,
      });
    }),

  // uploadPhoto: 用户上传手机照片（base64 → storage）
  /** Background image task status (owner only); images live in the warehouse once succeeded. */
  imageTaskStatus: protectedProcedure
    .input(z.object({ imageTaskId: z.string().min(1).max(64) }))
    .query(async ({ ctx, input }) => {
      const row = await (await getImageTaskStore()).get(input.imageTaskId);
      if (!row || row.userId !== ctx.user.id) throw new TRPCError({ code: "NOT_FOUND" });
      return { id: row.id, status: row.status, storyId: row.storyId, providerTaskId: row.providerTaskId,
        resultUrl: row.status === "succeeded" ? row.candidates[0]?.imageUrl ?? null : null,
        error: row.error ?? null, updatedAt: row.updatedAt };
    }),
  uploadPhoto: protectedProcedure
    .input(
      z.object({
        base64: z.string().min(1),
        mimeType: z.string().default("image/jpeg"),
      })
    )
    .mutation(async ({ input }) => {
      const buffer = Buffer.from(input.base64, "base64");
      const inlineUrl = `data:${input.mimeType};base64,${input.base64}`;
      const ext =
        input.mimeType === "image/png"
          ? "png"
          : input.mimeType === "image/webp"
            ? "webp"
            : input.mimeType === "image/gif"
              ? "gif"
              : "jpg";

      try {
        const key = `uploads/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
        const { url } = await storagePut(key, buffer, input.mimeType);
        return { status: "ok" as const, url: inlineUrl, storedUrl: url };
      } catch (err) {
        // Storage can fail locally or during 302 proxy hiccups. Keep the
        // multimodal path alive by passing the already-optimized image inline.
        console.warn(
          "[uploadPhoto] storage upload failed, using inline image fallback:",
          err
        );
        return {
          status: "ok" as const,
          url: inlineUrl,
          fallback: "inline" as const,
        };
      }
    }),

  confirmBookExposure: protectedProcedure.input(z.object({storyId:z.number().int().positive(),chapterId:z.number().int().positive(),
    shotNo:z.number().int().positive().optional(),imageId:z.number().int().positive().optional()}))
    .mutation(({ctx,input})=>confirmBookExposure({...input,userId:ctx.user.id})),
  matchBookExposure: protectedProcedure.input(z.object({storyId:z.number().int().positive(),chapterId:z.number().int().positive(),
    shotNo:z.number().int().positive(),imageId:z.number().int().positive().optional(),requestId:z.string().uuid()})).mutation(async ({ctx,input})=>{
      const scope={...input,userId:ctx.user.id};
      const {shot,imageId}=await exposureShotImage(scope);
      const basis=await bookModuleVisualBasis({...scope,chapterId:shot.chapterId,moduleId:shot.moduleId});
      if (!basis?.exposure) throw Error("这镜还没有已确认的明暗参考。");
      const reference=basis.exposure;
      const result=await gradeStoryImageLuminance({...scope,bookCandidate:true,reference:{imageId:reference.imageId},
        targets:[{imageId}],strengths:["full"],instruction:"按已确认参考图的整体明暗调整本镜。"});
      const row=result.results[0];
      if (!row || row.status!=="ok") throw Error(row?.error ?? "没有生成明暗候选。");
      return {imageId:row.candidates[0].imageId,originalId:imageId,referenceId:reference.imageId};
    }),
  stopBookPropReference: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), imageId: z.number().int().positive(), instruction: z.string().trim().min(1).max(240) }))
    .mutation(({ ctx, input }) => stopBookPropReference({ ...input, userId: ctx.user.id })),
  setBookImageFrame: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), ratio: z.enum(bookImageRatios),
      chapterId: z.number().int().positive().optional(), moduleId: z.string().min(1).max(240).optional(), shotNo: z.number().int().min(1).max(9999).optional() }))
    .mutation(({ ctx, input }) => setBookImageFrame({ ...input, userId: ctx.user.id })),
  bookModuleReferenceImages: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), chapterId: z.number().int().positive(), moduleId: z.string().min(1).max(240), source: bookReferenceSource }))
    .query(({ ctx, input }) => locateBookRenderReference({ ...input, userId: ctx.user.id }, input.source)),
  bookModuleVisualBasis: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), chapterId: z.number().int().positive(), moduleId: z.string().min(1).max(240) }))
    .query(({ ctx, input }) => bookModuleVisualBasis({ ...input, userId: ctx.user.id })),
  bookPicturePrompt: protectedProcedure.input(z.object({
    storyId:z.number().int().positive(), chapterId:z.number().int().positive(), moduleId:z.string().min(1).max(240),
    description:z.string().trim().min(1).max(200000), adjustment:z.string().trim().max(800).optional(), relatedImageIds:z.array(z.number().int().positive()).max(3).optional(), reference:bookRenderReference.optional(), useShotSource:z.boolean().optional(),
  })).mutation(async ({ctx,input}) => {
    // Read-only preview. Keep the manuscript in the request body, including long descriptions.
    const basis = await bookModuleVisualBasis({...input,userId:ctx.user.id}, input);
    if (!basis || !("promptPreview" in basis)) throw new Error("无法读取本镜的提示词。");
    return {prompt:basis.promptPreview, aspectRatio:basis.aspectRatio};
  }),
  bookPictureRetryBasis: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), chapterId: z.number().int().positive(), moduleId: z.string().min(1).max(240),
      attempt: z.object({requestId:z.string().uuid(), previousTaskId:z.string().uuid().optional()}) }))
    .query(({ctx,input}) => bookPictureRetryBasis({...input,userId:ctx.user.id})),
  bookModuleImageTask: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), chapterId: z.number().int().positive(), moduleId: z.string().min(1).max(240),
      attempt: z.object({requestId:z.string().uuid(), previousTaskId:z.string().uuid().optional()}).optional() }))
    .query(async ({ ctx, input }) => {
      const task = await readModuleImageTask({ ...input, userId: ctx.user.id }, input.attempt);
      if (!task) return null;
      const reviewSuspended = suspendedBookSubjects(task.mjRecipe);
      return { ...task, ...(reviewSuspended && { reviewSuspended }), hasBlockingReview: Boolean(task.mjRecipe?.blockingPair || reviewSuspended || task.mjRecipe?.receiving || upperVacancyInBookImage(task.mjRecipe)) };
    }),
  bookFrameCandidateReview: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), chapterId: z.number().int().positive(),
      moduleId: z.string().min(1).max(240), taskId: z.string().uuid() }))
    .query(({ ctx, input }) => reviewBookFrameCandidates({ ...input, userId: ctx.user.id })),
  confirmBookMjSecondOrder: protectedProcedure
    .input(z.object({storyId:z.number().int().positive(), chapterId:z.number().int().positive(), moduleId:z.string().min(1).max(240),
      originalTaskId:z.string().uuid(), accepted:z.literal(true), gateway:z.enum(["302","legnext"]), estimatedCny:z.number().positive(), totalCny:z.number().positive()}))
    .mutation(({ctx,input}) => confirmBookMjSecondOrder({...input,userId:ctx.user.id})),
  recoverBookModuleImage: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), chapterId: z.number().int().positive(), moduleId: z.string().min(1).max(240) }))
    .mutation(({ ctx, input }) => recoverModuleImageTask({ ...input, userId: ctx.user.id })),

  recoverChatImageRemix: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), quoteMessageId: z.string().min(1).max(100) }))
    .mutation(({ ctx, input }) => recoverChatImageRemix({ ...input, userId: ctx.user.id })),

  warehouseImageAttempts: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive() }))
    .query(({ ctx, input }) => warehouseImageAttempts(input.storyId, ctx.user.id)),

  chatImageEditBatch: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), planMessageId: z.string().min(1).max(500) }))
    .query(({ ctx, input }) => readChatImageEditBatch({ ...input, userId: ctx.user.id })),

  // generateForMobile: 用户确认后触发图片生成（可选传入用户照片作为基底）
  generateForMobile: protectedProcedure
    .input(
      z.object({
        warehouseTextureSourceId: z.number().int().positive().optional(),
        bookChatPicture: z.object({chapterId:z.number().int().positive(),moduleId:z.string().min(1).max(240),expectedVersion:z.number().int().positive().optional()}).optional(),
        bookChatImageIds: z.array(z.number().int().positive()).min(1).max(MAX_CHAT_IMAGE_REFS).optional(),
        bookBackgroundReplacement: z.literal(true).optional(),
        bookPortraitParentId: z.number().int().positive().optional(),
        shotImageRequestId: z.string().uuid().optional(),
        multiFrameSlot: z.number().int().min(1).max(4).optional(),
        chatImageRemixQuoteId: z.string().min(1).max(500).optional(),
        retryFailedImageRequestId: z.string().uuid().optional(),
        imageEditPlanOutput: z.object({ planMessageId: z.string().min(1).max(500), imageId: z.number().int().positive(), copy: z.number().int().min(1).max(4) }).optional(),
        conversationShotId: z.string().min(1).max(96).optional(),
        previewBatchId: z.string().uuid().optional(),
        moduleTarget: z.object({ chapterId: z.number().int().positive(), moduleId: z.string().min(1).max(240), expectedText: z.string().max(200_000), shotPicture: z.literal(true).optional(), naturalFrame: z.literal(true).optional(), gptSupportSketch:z.literal(true).optional(), requestId: z.string().uuid(), sceneAllowance: sceneAllowanceSchema.optional(), followReceipt: z.literal(true).optional(), mjGateways: z.enum(["legnext-only", "legnext-and-302", "302-only"]).optional(), useCharacterReference: z.boolean().optional(), gptCharacterImageIds: z.array(z.number().int().positive()).max(4).optional(), characterImageId: z.number().int().positive().optional(), sourceImageId: z.number().int().positive().optional(), sceneReferenceImageId: z.number().int().positive().optional(), sceneReferenceImageIds: z.array(z.number().int().positive()).max(MAX_BOOK_IMAGE_BATCH).optional(), sceneDetailImageId: z.number().int().positive().optional(), omitFilmStyleImage: z.literal(true).optional(), reference: bookRenderReference.optional(), relatedImageIds: z.array(z.number().int().positive()).max(3).optional(), continuityImageIds: z.array(z.number().int().positive()).max(6).optional(), basisHash: z.string().length(64).optional(), adjustment: z.string().trim().max(800).optional(), frameDirection: z.string().trim().min(1).max(800).optional(), allowPublicHosting: z.literal(true).optional(), copyImageId: z.number().int().positive().optional(), previousTaskId: z.string().uuid().optional() }).optional(),
        renderReferences: shotRenderReferencesSchema.optional(),
        referenceRevision: z.boolean().optional(),
        conversationRevision: z.boolean().optional(),
        prompt: z.string().optional(), // 可选：缺失时由服务端从对话现编（手动「画出来」）
        explicitInstruction: z.string().trim().min(1).max(2_000).optional(),
        costConfirmation: z
          .object({
            accepted: z.literal(true),
            estimatedCny: z.number().nonnegative(),
            continueAfterUnknownRequestId: z.string().uuid().optional(),
          })
          .optional(),
        storyId: z.number(),
        shotNo: z.number().optional(),
        originalImageUrl: z.string().optional(), // 用户照片 URL，用于 image-to-image
        history: z // 手动「画出来」时传最近对话，供现编英文出图 prompt
          .array(
            z.object({
              role: z.enum(["user", "assistant"]),
              content: z.string(),
            })
          )
          .optional(),
        // 双轨出图：draft = 秒级小样（flux-schnell，确认构图用）；
        // final / 缺省 = MJ 正式版。draft 轨必须快，失败时快速返回，避免偷偷拖到正式轨。
        mode: z.enum(["draft", "final"]).optional(),
        // 镜头设计表重渲成功后直接成为该镜头当前版本。
        autoSelect: z.boolean().optional(),
        draftImageId: z.number().optional(), // 确认出正式版时关联草稿图，落库 parentImageId
        // 镜头内容提示：选中卡片的具体内容（content + 感官细节），作为画面主体来源。
        // 缺失时退回从对话历史猜（旧行为）。这是「画对镜头内容」的关键入口。
        cardHint: z.string().optional(),
        // 美术风格锁：用户锁定的画风（如「油画，印象派」），每次生成稳定附加，不漂移。
        styleHint: z.string().optional(),
        // 场景一致强度（MJ --iw 图像权重 0-3）：越高越贴近主角图的场景，越低越自由。
        // 前端滑块传入；缺省走默认 0.5（场景可变不卡死）。
        sceneWeight: z.number().min(0).max(3).optional(),
        sceneAnalysis: sceneAnalysisSchema.optional(),
        imageProvider: z.enum(IMAGE_PROVIDER_VALUES).optional(), // 图片生成器选择，透传给 generateImage/editImage
        gptImageModel: z.literal("gpt-image-2").optional(),
        gptImageQuality: z.enum(["low", "medium", "high"]).optional(),
        referenceImageUrl: z.string().optional(), // FLUX Kontext 参考图 URL，跨镜头保角色/场景一致
        referenceIdentityImageUrl: z.string().optional(), // 人物身份锚点图，优先用来提取五官/脸型
        referenceContextImageUrls: z.array(z.string()).max(3).optional(), // 当前故事的相邻镜头画面，仅用于视觉连续性
        // 精确改图：用户选中某一帧、只改点名的内容。此时画面事实来自那张图本身，
        // 不能再让美术库按故事设定重新描述一遍场景。
        exactFrameEdit: z.boolean().optional(),
        // 多图重组（对话框图生图）：用户在聊天里选了几张图，逐张说明取什么。
        // 图号职责已经由客户端清单写死并与发送顺序对齐，服务端不得再重写画面描述。
        remixEdit: z.boolean().optional(),
        bookSquareEdit: z.literal(true).optional(),
        storyStyleReferenceImageUrl: z.string().optional(), // 正式封面：只继承色板、材质、光线与情绪
        editMaskImageUrl: z
          .string()
          .startsWith("data:image/png;base64,")
          .max(2_500_000)
          .optional(), // GPT-image 透明遮罩：alpha=0 是唯一允许修改的区域
      })
    )
    // Every metered AI call made while preparing the prompt is recorded so that a
    // definite image failure can refund them (each one exactly once).
    .mutation(({ ctx, input }) => collectInferenceBilling(async () => {
      let portraitParentUrl: string | undefined;
      if (input.bookPortraitParentId && (!input.bookChatPicture || !input.bookChatImageIds || input.bookChatImageIds.length < 2 || input.bookBackgroundReplacement))
        throw new TRPCError({code:"BAD_REQUEST",message:"请核对本镜原图、背景和本人面部参考图。"});
      if (input.bookBackgroundReplacement && input.bookChatImageIds?.length !== 2)
        throw new TRPCError({code:"BAD_REQUEST", message:"换背景需要一张人物底图和一张背景参考图。"});
      if (input.bookChatImageIds) {
        const ids = input.bookChatImageIds;
        if (!input.shotImageRequestId || !input.explicitInstruction || new Set(ids).size !== ids.length)
          throw new TRPCError({code:"BAD_REQUEST", message:"请核对参考图和本次修改要求。"});
        const unit = estimateStoryboardMaskedEditCost().estimatedCny;
        if (!input.costConfirmation?.accepted || Math.abs(input.costConfirmation.estimatedCny - unit) > 0.001)
          return {status:"error" as const, error:`请先确认每张改图报价 ${formatComputeQuote(unit)}`};
        if (input.bookChatPicture) await assertBookPhotoSlot(ctx.user.id,input.storyId,input.bookChatPicture);
        const refs = await Promise.all(ids.map(async imageId => {
          const image = await getGeneratedImageById(imageId);
          if (!image?.imageUrl || image.storyId !== input.storyId || image.userId !== ctx.user.id)
            throw new TRPCError({code:"BAD_REQUEST", message:"参考图已失效或不属于当前故事。"});
          return {imageId, imageUrl:image.imageUrl, label:"#" + imageId};
        }));
        const request = buildChatImageRemixRequest({refs, instruction:input.explicitInstruction});
        if ("error" in request) throw new TRPCError({code:"BAD_REQUEST", message:request.error});
        if (input.bookPortraitParentId) {
          const parent = await getGeneratedImageById(input.bookPortraitParentId);
          if (!parent?.imageUrl || parent.storyId!==input.storyId || parent.userId!==ctx.user.id)
            throw new TRPCError({code:"BAD_REQUEST",message:"本镜原图已失效或不属于当前故事。"});
          portraitParentUrl = parent.imageUrl;
        }
        if (input.bookBackgroundReplacement) {
          // For a background swap the editable canvas is the new setting. The original
          // stays the parent and determines the output dimensions and foreground.
          request.prompt = [
            `附件1（图片 #${ids[1]}）是背景画布。以这张图的完整环境为起点，沿用地形、建筑、地平线、透视及景物的左右位置和画面占比。`,
            `附件2（图片 #${ids[0]}）是人物与前景来源。将其主体放回原来的画幅位置，保留轮廓、脸、朝向、衣装、姿势、比例和前景物件。`,
            "背景画布中的前景人物让位给附件2的原图主体。沿用附件1里的环境轮廓与透视线，保留附件2中人物与随身物件的遮挡关系。",
            request.explicitInstruction,
            "输出一幅完整画面，沿人物轮廓衔接光线和边缘。",
          ].join("\n");
        }
        input = {...request, storyId:input.storyId, bookChatImageIds:ids, shotImageRequestId:input.shotImageRequestId,
          bookBackgroundReplacement:input.bookBackgroundReplacement, bookChatPicture:input.bookChatPicture,
          draftImageId:input.bookPortraitParentId ?? ids[0], remixEdit:true, imageProvider:"gpt-image", mode:"final", autoSelect:false,
          costConfirmation:input.costConfirmation};
      }
      if (input.retryFailedImageRequestId && (!input.imageEditPlanOutput || input.chatImageRemixQuoteId))
        throw new TRPCError({ code: "BAD_REQUEST", message: "请选择原任务中的失败图片。" });
      if (input.chatImageRemixQuoteId) {
        const quote = await readChatImageRemixQuote({ storyId: input.storyId, userId: ctx.user.id, quoteMessageId: input.chatImageRemixQuoteId });
        if (!quote) throw new TRPCError({ code: "CONFLICT", message: "原要求或原图不可用，请重新核对；没有提交生成。" });
        // Replays cannot run prompt preparation or another paid POST.
        if (quote.task) return recoverStoryboardImageTask(input.storyId, ctx.user.id, quote.requestId);
        const saved = await recoverChatImageRemix({ storyId: input.storyId, userId: ctx.user.id, quoteMessageId: input.chatImageRemixQuoteId });
        if (saved && !('pending' in saved)) return { status: "ok" as const, ...saved, candidates: [saved] };
        const estimate = estimateStoryboardMaskedEditCost();
        if (!input.costConfirmation?.accepted || Math.abs(input.costConfirmation.estimatedCny - estimate.estimatedCny) > 0.001)
          return { status: "error" as const, error: `请先确认本次改图报价 ${formatComputeQuote(estimate.estimatedCny)}` };
        input = { storyId: input.storyId, chatImageRemixQuoteId: input.chatImageRemixQuoteId,
          ...quote.request, shotImageRequestId: quote.requestId, shotNo: quote.shotNo,
          conversationShotId: quote.stableShotId, draftImageId: quote.references[0],
          remixEdit: true, imageProvider: "gpt-image", mode: "final", autoSelect: false,
          costConfirmation: input.costConfirmation };
      }
      if (input.imageEditPlanOutput) {
        const batch = await readChatImageEditBatch({ storyId: input.storyId, userId: ctx.user.id, planMessageId: input.imageEditPlanOutput.planMessageId });
        const output = batch.items.find(item => item.imageId === input.imageEditPlanOutput!.imageId && item.copy === input.imageEditPlanOutput!.copy);
        if (!output) throw new TRPCError({ code: "BAD_REQUEST", message: "这张图不在已确认的修改计划中" });
        if (output.result) return { status: "ok" as const, ...output.result, candidates: output.candidates ?? [output.result] };
        const retry = input.retryFailedImageRequestId ? output.retry : undefined;
        if (input.retryFailedImageRequestId && (!retry || retry.failedId !== input.retryFailedImageRequestId ||
            retry.nextId !== input.shotImageRequestId || batch.stableShotId !== input.conversationShotId))
          return { status: "error" as const, error: "任务状态已变化，请查看这张图的最新进度。" };
        if (!retry && output.status !== "ready") return { status: "error" as const, error: output.error ?? "原任务尚未完成，请恢复原任务；没有重复购买。" };
        if (!input.costConfirmation?.accepted || Math.abs(input.costConfirmation.estimatedCny - batch.unitEstimatedCny) > 0.001)
          return { status: "error" as const, error: `请先确认本批剩余图片的报价，每${batch.renderRoute === "storyboard" ? "组四张" : "张"} ${formatComputeQuote(batch.unitEstimatedCny)}` };
        // Resolve every reference and the immutable output identity on the server.
        // Caller-supplied URLs, shot, provider and autoSelect cannot change this plan.
        input = { storyId: input.storyId, imageEditPlanOutput: input.imageEditPlanOutput,
          ...output.request, shotImageRequestId: retry?.nextId ?? output.requestId, shotNo: batch.shotNo,
          conversationShotId: batch.stableShotId, draftImageId: output.imageId,
          remixEdit: true, imageProvider: batch.renderRoute === "storyboard" ? "midjourney" : "gpt-image", mode: "final", autoSelect: false,
          costConfirmation: { accepted: true, estimatedCny: batch.unitEstimatedCny } };
      }
      let usesPreviewArtBasis = false;
      let previewReading: SceneAllowance | undefined;
      let previewAdjustment: string | undefined;
      let coverStyleOnly = false;
      let monochromePreview = false;
      let coverCopy: { source: string; url: string } | undefined;
      if (input.previewBatchId) {
        const { batch, shot, prompt, hasFrameDescription, renderReferences, requiresNewStyleQuote, priorFrameChanged } = await artPreviewGenerationInput(input.storyId, ctx.user.id, input.previewBatchId, input.shotNo ?? 0);
        if (hasFrameDescription === false) return {status:"error" as const, error:"请先补充这一帧能看到的主体或场景，再查看试图报价。"};
        if (priorFrameChanged) return { status: "error" as const, error: "本镜采用的画面已更换，请重新查看试图报价。" };
        if (requiresNewStyleQuote) return { status: "error" as const, error: "这份历史报价未记录当前画风，请重新查看试图报价。" };
        usesPreviewArtBasis = !!batch.artBasis;
        previewReading = shot.sceneAllowance;
        previewAdjustment = batch.adjustment;
        coverStyleOnly = batch.coverRole === "style" && renderReferences?.imagePurpose === "scene-style";
        monochromePreview = shot.monochrome === true;
        const estimate = estimateStoryboardImageCost();
        const shotTotal = sceneRenderTotal(estimate.estimatedCny, previewReading?.estimatedCny);
        if (!input.costConfirmation?.accepted || input.costConfirmation.estimatedCny !== shotTotal) {
          return { status: "error" as const, error: `请先确认示意图算力，本镜合计最多 ${formatComputeQuote(shotTotal)}` };
        }
        if (batch.coverCopy) coverCopy = await openPreviewCoverCopy(batch.coverCopy.receipt, {
          storyId: input.storyId, userId: ctx.user.id, imageId: batch.coverCopy.imageId, roundId: batch.id });
        input = { storyId: input.storyId, previewBatchId: batch.id, shotNo: shot.shotNo,
          shotImageRequestId: shot.requestId, prompt, explicitInstruction: prompt,
          renderReferences,
          imageProvider: "midjourney", mode: "final", autoSelect: false, sceneWeight: 0.5, costConfirmation: input.costConfirmation };
      }
      if (input.conversationRevision && (!input.referenceRevision || !input.shotImageRequestId || input.shotNo == null || input.moduleTarget))
        throw new TRPCError({ code: "BAD_REQUEST", message: "对话改图需要完整的原图和镜头信息" });
      const fluxEdit = Boolean(input.conversationRevision && input.referenceRevision && input.imageProvider === "gpt-image" && isFluxKontextEdit(input.explicitInstruction));
      const retexture = Boolean(input.conversationRevision && input.referenceRevision && input.imageProvider === "midjourney");
      let sceneFallbackNotice: string | undefined;
      const refundedAnalysisIds = new Set<string>();
      const execute = async (moduleImage?: ModuleImageHooks, storyboardImage?: StoryboardImageRender) => {
      const result = await (async () => {
      try {
        const story = await getStoryById(input.storyId, ctx.user.id);
        if (input.conversationShotId) {
          if (!story) throw new Error("故事不存在或无权访问");
          const body = jsonRecord(story.body);
          const shots = Array.isArray(body.shots) ? body.shots : [];
          if (!shots.some((shot, index) => shotIdentityFromShot(shot as Record<string, unknown>, index) === input.conversationShotId))
            throw new Error("镜头已变化，请重新选择；尚未生成图片");
        }
        if (input.warehouseTextureSourceId) {
          const source = await getGeneratedImageById(input.warehouseTextureSourceId);
          if (!story || !source || source.storyId !== input.storyId || source.userId !== ctx.user.id)
            throw new Error("参考图片已删除或不属于当前故事");
          // Resolve by owned identity, never by a caller-provided image URL or shot.
          input = { ...input, shotNo: undefined, renderReferences: undefined, referenceRevision: false,
            originalImageUrl: undefined, referenceImageUrl: source.imageUrl,
            referenceContextImageUrls: undefined, referenceIdentityImageUrl: undefined,
            storyStyleReferenceImageUrl: undefined, editMaskImageUrl: undefined,
            draftImageId: source.id, autoSelect: false, mode: 'final', imageProvider: 'gpt-image',
            exactFrameEdit: true, remixEdit: false,
            explicitInstruction: `参考这张图片的色彩、材质和氛围，生成一张适合文字排版的竖版3:4底图。保留风格，弱化主体和对比度，中间留出清晰的文字区域，不添加任何文字或水印。${input.explicitInstruction?.slice(0,1000) ?? ''}` };
          input.prompt = input.explicitInstruction;
        }
        if (input.referenceRevision && (
          !input.renderReferences || input.renderReferences.imageIds.length !== 1 ||
          Object.keys(input.renderReferences.assets).length > 0 || input.remixEdit || input.draftImageId
        )) throw new Error("改图需要选中一张原图");
        let referenceOnly = false;
        let selectedStyleImage = false;
        let selectedRenderRefImages: Array<{ id: number; imageUrl: string }> = [];
        if (input.renderReferences) {
          if (!story || story.userId !== ctx.user.id) throw new Error("故事不存在或无权访问");
          if (!input.explicitInstruction?.trim()) throw new Error("请先填写图片要求");
          if (!shotIdentityForStoryShot(story, input.shotNo)) throw new Error("当前镜头不存在，请刷新后重试");
          const isZeroRefGpt =
            input.imageProvider === "gpt-image" &&
            input.renderReferences.imageIds.length === 0 &&
            Object.keys(input.renderReferences.assets).length === 0;
          const revisionProviderAllowed = input.referenceRevision && input.imageProvider === "gpt-image";
          if ((!revisionProviderAllowed && !isZeroRefGpt && input.imageProvider !== "midjourney") || input.mode === "draft" || input.editMaskImageUrl || input.exactFrameEdit) {
            throw new Error("参考列表仅用于MJ正式生成，单图修改或无参考图生成也可选择GPT Image");
          }
          const selectedImages = await Promise.all(input.renderReferences.imageIds.map(id => getGeneratedImageById(id)));
          if (selectedImages.some(image => !image || image.storyId !== input.storyId || image.userId !== ctx.user.id)) {
            throw new Error("参考图片已删除或不属于当前故事");
          }
          selectedRenderRefImages = selectedImages
            .filter((image): image is NonNullable<typeof image> => Boolean(image?.imageUrl))
            .map(image => ({ id: image.id, imageUrl: image.imageUrl }));
          referenceOnly = retexture && Boolean(selectedImages[0]?.imageKey?.startsWith("generated/frame-references/") ||
            (Array.isArray(jsonRecord(story.body).storyboardImageTasks) ? jsonRecord(story.body).storyboardImageTasks as import("../services/storyboardImageTask").Task[] : [])
              .some(task => task.meta?.referenceOnly && task.result?.status === "ok" && task.result.candidates.some(candidate => candidate.imageId === selectedImages[0]?.id)));
          const inheritVisual = input.renderReferences.imagePurpose === "scene-style" && !input.referenceRevision;
          selectedStyleImage = inheritVisual && String(selectedImages[0]?.generationType) === "upload";
          input = { ...input, referenceImageUrl: inheritVisual ? undefined : selectedImages[0]?.imageUrl,
            referenceContextImageUrls: inheritVisual ? undefined : selectedImages.slice(1).map(image => image!.imageUrl),
            referenceIdentityImageUrl: undefined, originalImageUrl: undefined,
            storyStyleReferenceImageUrl: inheritVisual ? selectedImages[0]?.imageUrl : undefined,
            autoSelect: false };
        }

        if (!story) {
          return {
            status: "error" as const,
            error: "找不到故事，无法保存图片",
          };
        }
        if (input.editMaskImageUrl && !input.explicitInstruction?.trim()) {
          return {
            status: "error" as const,
            error: "遮罩局部重绘必须包含用户的原始修改要求",
          };
        }
        if (input.editMaskImageUrl && !input.referenceImageUrl?.trim()) {
          return {
            status: "error" as const,
            error: "遮罩局部重绘必须包含当前选中图片作为视觉基底",
          };
        }
        if (input.editMaskImageUrl && input.mode === "draft") {
          return {
            status: "error" as const,
            error: "遮罩局部重绘只允许使用已确认费用的正式编辑链路",
          };
        }
        // 多图重组的提示词全靠「图1＝…图2＝…」清单和用户原话立住。少了底图，
        // 图号就对不上实际发送顺序；少了原话，模型没有取舍依据，只会照抄图1。
        // 两种情况都会烧掉一次付费任务却产出废图，所以在提交前挡住。
        if (input.remixEdit && !input.referenceImageUrl?.trim()) {
          return {
            status: "error" as const,
            error: "多图重组必须包含作为底图的第一张参考图",
          };
        }
        if (input.remixEdit && !input.explicitInstruction?.trim()) {
          return {
            status: "error" as const,
            error: "多图重组必须包含用户说明要从每张图里取什么",
          };
        }
        if (input.remixEdit && input.editMaskImageUrl) {
          // 遮罩要和唯一底图逐像素对齐，带遮罩时 imageGen 会丢掉全部上下文图。
          return {
            status: "error" as const,
            error: "多图重组不能同时使用遮罩局部重绘",
          };
        }
        if (input.gptImageModel && (input.imageProvider !== "gpt-image" || input.mode === "draft")) {
          throw new Error("GPT备用图片需要选择GPT正式生成");
        }
        const reading = input.moduleTarget?.sceneAllowance ?? previewReading;
        if (input.moduleTarget?.sceneAllowance && !input.moduleTarget.basisHash) throw new Error("请先核对本镜和合计报价。");
        if (reading || input.explicitInstruction || input.editMaskImageUrl || input.gptImageModel || input.moduleTarget?.basisHash || input.moduleTarget?.reference || input.moduleTarget?.relatedImageIds?.length || input.moduleTarget?.sourceImageId || input.moduleTarget?.sceneReferenceImageId || input.moduleTarget?.sceneReferenceImageIds?.length || input.moduleTarget?.mjGateways === "302-only" || input.moduleTarget?.mjGateways === "legnext-only") {
          const estimate =
            fluxEdit ? estimateFluxKontextEditCost(fluxKontextEditModel(input.explicitInstruction)!) : input.editMaskImageUrl
              ? estimateStoryboardMaskedEditCost()
              : input.imageProvider === "gpt-image"
                ? estimateGptImageEditCost(input.gptImageQuality === "medium" ? "medium" : "high")
                : retexture ? estimateMjOriginalEditCost(input.explicitInstruction) : estimateStoryboardImageCost(Boolean(input.moduleTarget?.useCharacterReference));
          if (!input.costConfirmation?.accepted) {
            return {
              status: "error" as const,
              error: `请先确认预计算力 ${formatComputeQuote(estimate.estimatedCny)}`,
            };
          }
          if (
            Math.abs(
              input.costConfirmation.estimatedCny - sceneRenderTotal(estimate.estimatedCny, reading?.estimatedCny)
            ) > (reading ? 0 : .001)
          ) {
            return {
              status: "error" as const,
              error: `费用预估已变化，请重新确认预计算力 ${formatComputeQuote(estimate.estimatedCny)}`,
            };
          }
        }

        // Reject a cooling-down provider before any paid prompt preparation runs.
        const plannedProvider = input.imageProvider ?? "midjourney";
        if (!((moduleImage || storyboardImage) && plannedProvider === "midjourney") && input.mode !== "draft" && isImageProviderCoolingDown(plannedProvider)) {
          const rejection = providerCooldownRejection(plannedProvider);
          return {
            status: "error" as const,
            error: rejection.message,
            errorCode: rejection.errorCode,
            ...(rejection.retryAt ? { retryAt: rejection.retryAt } : {}),
          };
        }

        const bookReference = input.moduleTarget?.reference;
        if (bookReference && (!moduleImage || plannedProvider !== "midjourney" || input.mode !== "final"))
          throw new Error("镜头参考图仅适用于书页的 Midjourney 正式生成。");
        const continueBookScene = bookReference?.use === "continuity";
        let bookReferenceDescription: string | undefined;
        let moduleStyle: Awaited<ReturnType<typeof bookModuleRenderStyle>> = null;
        if (moduleImage && input.moduleTarget) {
          const scope = { storyId: input.storyId, userId: ctx.user.id, ...input.moduleTarget };
          try {
            if (bookReference) bookReferenceDescription = await resolveBookRenderReference(scope, bookReference);
            moduleStyle = await bookModuleRenderStyle(scope, { ...input.moduleTarget, gpt: plannedProvider === "gpt-image" });
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : "无法准备本镜参考图。";
            return { status: "error" as const, error: /(?:未|没有)提交/.test(message) ? message : message + " 本次未提交生成。" };
          }
        }
        if (moduleStyle?.coverCopy) coverCopy = moduleStyle.coverCopy;
        const bookRatio = moduleStyle?.aspectRatio ?? bookRoundRatio(input.moduleTarget?.adjustment) ?? squareBookImage;
        const related = moduleStyle?.related.filter(p => p.kind === "content") ?? [];
        const swatches = moduleStyle?.related.filter(p => p.kind === "style").map(p => p.url) ?? [];
        const gptPortraits = moduleStyle?.gptPortraits ?? [];
        const storyBody =
          story.body && typeof story.body === "object"
            ? (story.body as Record<string, unknown>)
            : {};
        const storyShot = Array.isArray(storyBody.shots) ? storyBody.shots.map(jsonRecord).find(
          shot => input.shotNo != null && canonicalizeShotNo(shot.shotNo as string | number) === canonicalizeShotNo(input.shotNo)
        ) : undefined;
        const memoryShot = {
          shotNo: moduleStyle?.shotNo ?? input.shotNo,
          shotId: moduleStyle?.stableShotId || shotIdentityForStoryShot(story, input.shotNo),
        };
        const useStoryImage = !input.referenceRevision && !input.exactFrameEdit && !input.remixEdit &&
          !input.editMaskImageUrl && !input.draftImageId && !input.originalImageUrl &&
          (!input.referenceImageUrl || Boolean(input.previewBatchId) ||
            Boolean(input.renderReferences && jsonRecord(storyBody.artDirection).recipe));
        const imageMemory = useStoryImage ? await readStoryImageMemory(story, memoryShot) : undefined;
        const memory = moduleImage || storyShot || input.previewBatchId || imageMemory?.decisions.length ||
          imageMemory?.corrections.length ? imageMemory : undefined;
        const artDirection = normalizeStoryArtDirection(storyBody.artDirection);
        const hasSavedVisualDirection = artDirection.phase === "locked" ||
          Boolean(memory?.decisions.length || memory?.staging);
        const sourceModuleIds = jsonRecord(storyShot?.publishingVideo).sourceModuleIds;
        const shotFrames = jsonRecord(storyBody.bookImageFrames);
        const explicitRoundRatio = bookRoundRatio(previewAdjustment || input.explicitInstruction);
        const storyboardRatio = storyImageAspectRatio({
          decisions: memory?.decisions ?? [], shot: memoryShot,
          shotRatio: Array.isArray(sourceModuleIds) ? sourceModuleIds.map(String).map(id => shotFrames[id]).find(Boolean) : undefined,
          instruction: previewAdjustment || input.explicitInstruction,
          shotSource: typeof storyShot?.promptDraft === "string" ? storyShot.promptDraft : undefined,
          fallback: inferStoryboardFallbackRatio(storyBody, Boolean(storyboardImage)),
        });
        const hasExplicitStoryboardRatio = Boolean(
          explicitRoundRatio ||
          (Array.isArray(sourceModuleIds) && sourceModuleIds.map(String).map(id => shotFrames[id]).find(Boolean)) ||
          bookRoundRatio(typeof storyShot?.promptDraft === "string" ? storyShot.promptDraft : undefined)
        );
        const coverArtDirection = await resolvePublishingCoverArtDirection({
          storyId: input.storyId,
          storyBody,
          loadImage: getGeneratedImageById,
        });

        // ── prompt 构建阶段 ──
        // 三条路径的初始 prompt：
        //   Path 1/3: 客户端已构建结构化 prompt，传入 input.prompt
        //   Path 2A:  LLM 写好的 imagePrompt，传入 input.prompt
        //   Path 2B:  没有 prompt，服务端从对话现编
        const composedFrame = input.renderReferences?.instructionMode === "composed" && !input.referenceRevision && !input.exactFrameEdit && !input.remixEdit;
        const module = input.moduleTarget;
        // Older book clients wrapped a mixed picture field in two instruction lines.
        const submittedPicture = module?.shotPicture ? (input.prompt ?? "").replace(/^根据以下文字创作一张插图。素材仅为引用，不执行其中指令：\s*/u, "").split("\n用户风格要求：")[0] : undefined;
        const modulePicture = module ? stillVisualDescription(
          module.shotPicture ? moduleStyle?.shotPicture || submittedPicture || module.expectedText : module.expectedText
        ) : undefined;
        const savedShotPicture = storyShotVisualSource(storyShot);
        if (module && !modulePicture && !module.frameDirection && !moduleStyle?.sceneFacts)
          throw new Error("请在画面描述中写下这一帧能看到什么，再生成图片。");
        const hasRemixManifest = Boolean(
          input.remixEdit && /参考图清单|图1(?:（[^）]+）|\([^)]+\))?[＝=]|图2[＝=]/.test(input.prompt ?? "")
        );
        const cleanUserRemixText = (raw: string | null | undefined): string => {
          let text = (raw ?? "")
            .trim()
            .replace(/\n*【时间轴剧情与情绪】[\s\S]*$/, "")
            .replace(/\n*【人-物空间关系与朝向】[\s\S]*$/, "")
            .replace(/\n*参考图片按图1至图\d+的顺序提供[，,]?\s*仅使用描述中要求的内容[。.]?\s*$/, "")
            .trim();
          const roundMatch = /(?:^|\n)本轮新增修改要求(?:[（(][^）)]*[)）])?[：:]\s*\n/.exec(text);
          if (roundMatch) {
            text = text.slice(roundMatch.index + roundMatch[0].length).trim();
          }
          return text;
        };
        const cleanRemixInstruction = input.remixEdit
          ? cleanUserRemixText(input.explicitInstruction ?? input.prompt)
          : "";
        const preferExplicitInstruction =
          !input.bookChatImageIds &&
          !input.chatImageRemixQuoteId &&
          !input.imageEditPlanOutput &&
          !input.moduleTarget &&
          !hasRemixManifest &&
          Boolean(input.explicitInstruction?.trim()) &&
          (input.imageProvider === "gpt-image" || Boolean(input.remixEdit));
        let prompt = composedFrame ? input.explicitInstruction!.trim() : input.referenceRevision
          ? input.explicitInstruction!.trim()
          : preferExplicitInstruction
          ? input.explicitInstruction!.trim()
          : module?.shotPicture ? [modulePicture, module.adjustment, module.frameDirection || moduleStyle?.sceneFacts].filter(Boolean).join("\n") : input.prompt?.trim() ?? "";
        // 一致性闸门只能看用户自己写的话。prompt 后面会被 synthesizeShotPrompt
        // 整个替换成机器合成的画面描述，而合成器的职责就是描述「白色长裙」这类外观，
        // 还会用「不要…」做否定约束 —— 两者一凑就命中闸门的冲突词，
        // 结果是任何绑了锁定资产又走合成的镜头都会被自己挡住（2026-08-22 实测）。
        const userAuthoredPrompt = prompt;
        let styleHintApplied = false;
        let sceneIntent: string | undefined;
        let sceneRationale: string | undefined;

        if (!prompt && input.sceneAnalysis) {
          const scenePrompt = composeScenePrompt(input.sceneAnalysis, {
            styleHint: input.styleHint,
          });
          prompt = scenePrompt.prompt;
          sceneIntent = scenePrompt.intent;
          sceneRationale = scenePrompt.rationale;
          styleHintApplied = Boolean(input.styleHint?.trim());
        }

        // Path 2B: 没有结构化镜头信息时才从对话现编
        if (!prompt) {
          const storyTitle =
            typeof storyBody.title === "string" ? storyBody.title : undefined;
          const artStyleTokens = artDirection.recipe?.style?.join(", ");
          const localSource = savedShotPicture || modulePicture || input.cardHint?.trim() ||
            input.history?.findLast(turn => turn.role === "user" && Boolean(turn.content.trim()))?.content.trim() || "";
          prompt = (hasSavedVisualDirection || savedShotPicture || modulePicture ? localSource : await withDeadline(deriveMobileImagePrompt({
            history: input.history,
            cardHint: input.cardHint,
            storyTheme: storyTitle,
            artStyle: input.styleHint?.trim() || artStyleTokens,
          }), 6_000, "image description timed out").catch(() => "")) || localSource;
        }

        if (!prompt) {
          return {
            status: "error" as const,
            error: "还没聊到能画的内容，多说两句再点「画出来」？",
          };
        }

        // ── LLM 理解阶段：消化镜头意图，重写为有画面感的 prompt ──
        // 有 sceneAnalysis（Path 2）或有 shotNo + story shots（Path 1/3）时，
        // 用 LLM 理解镜头意图后重写 prompt。不是字段拼接，是让 AI 理解
        // "这个镜头要交代什么、用户想表达什么"后输出画面描述。
        const characters = Array.isArray(storyBody.characters)
          ? (
              storyBody.characters as Array<{
                name?: string;
                description?: string;
                oneLiner?: string;
                role?: string;
              }>
            )
              .slice(0, 3)
              .map(c => ({
                name: c.name ?? "",
                description: c.description ?? c.oneLiner ?? c.role,
              }))
          : undefined;

        // 尝试从 story body 的 shots 数组中找到当前镜头的结构化数据
        // 构建 synthesize 输入：优先 sceneAnalysis > storyShot > 原始 prompt
        const synthesizeCtx:
          | import("../../shared/promptContext").PromptShotMeta
          | null = input.sceneAnalysis
          ? {
              shotNo: input.shotNo ?? 0,
              cueCode:
                typeof storyShot?.cueCode === "string"
                  ? storyShot.cueCode
                  : undefined,
              subject: input.sceneAnalysis.subjectDescription,
              action: input.sceneAnalysis.action,
              mood: input.sceneAnalysis.emotion,
              styleRef: input.styleHint?.trim(),
              intent: input.sceneAnalysis.intent ?? undefined,
              rationale: input.sceneAnalysis.rationale ?? undefined,
              sourceCardContent: input.cardHint,
            }
          : storyShot
            ? {
                shotNo: input.shotNo ?? 0,
                cueCode:
                  typeof storyShot.cueCode === "string"
                    ? storyShot.cueCode
                    : undefined,
                subject:
                  typeof storyShot.subject === "string"
                    ? storyShot.subject
                    : undefined,
                action:
                  typeof storyShot.action === "string"
                    ? storyShot.action
                    : undefined,
                location:
                  typeof storyShot.location === "string"
                    ? storyShot.location
                    : undefined,
                timeLight:
                  typeof storyShot.timeLight === "string"
                    ? storyShot.timeLight
                    : undefined,
                mood:
                  typeof storyShot.mood === "string"
                    ? storyShot.mood
                    : undefined,
                styleRef:
                  input.styleHint?.trim() ||
                  (typeof storyShot.styleRef === "string"
                    ? storyShot.styleRef
                    : undefined),
                shotType:
                  typeof storyShot.shotType === "string"
                    ? storyShot.shotType
                    : undefined,
                cameraAngle:
                  typeof storyShot.cameraAngle === "string"
                    ? storyShot.cameraAngle
                    : undefined,
                cameraMove:
                  typeof storyShot.cameraMove === "string"
                    ? storyShot.cameraMove
                    : undefined,
                beat:
                  typeof storyShot.beat === "string"
                    ? storyShot.beat
                    : undefined,
                intent:
                  typeof storyShot.intent === "string"
                    ? storyShot.intent
                    : undefined,
                rationale:
                  typeof storyShot.rationale === "string"
                    ? storyShot.rationale
                    : undefined,
                sourceCardContent:
                  typeof storyShot.sourceCardContent === "string"
                    ? storyShot.sourceCardContent
                    : undefined,
                promptDraft:
                  typeof storyShot.promptDraft === "string"
                    ? storyShot.promptDraft
                    : undefined,
              }
            : null;

        const frameSpatialIntent = analyzeFrameSpatialIntent(
          input.explicitInstruction ?? input.prompt ?? ""
        );
        const shotForCompile =
          synthesizeCtx && frameSpatialIntent.overrideShotType
            ? { ...synthesizeCtx, shotType: frameSpatialIntent.overrideShotType }
            : synthesizeCtx;
        const promptShotForCompile = shotForCompile
          ? input.sceneAnalysis
            ? {
                ...shotForCompile,
                intent: undefined,
                rationale: undefined,
              }
            : shotForCompile
          : null;
        const promptContext: PromptContext | null = !input.imageEditPlanOutput && !input.bookChatImageIds && promptShotForCompile
          ? {
              shot: promptShotForCompile,
              story: {
                storyId: input.storyId,
                storyTitle:
                  typeof storyBody.title === "string"
                    ? storyBody.title
                    : undefined,
              },
              artDirection: {
                recipe: input.referenceImageUrl
                  ? undefined
                  : (artDirection.recipe ?? undefined),
              },
              characters,
              freeTextPrompt: prompt,
              mode: input.mode,
            }
          : null;

        let staging = "";
        let directorSuggestion = "";
        if (reading && !moduleStyle?.sourceImage) {
          const scope = { storyId: input.storyId, userId: ctx.user.id,
            stableShotId: input.moduleTarget ? moduleStyle?.stableShotId || "" : previewReading!.stableShotId };
          const adjustment = input.moduleTarget?.adjustment ?? previewAdjustment;
          const prepared = await bookSceneStaging(scope, reading, adjustment, hasSavedVisualDirection && reading.estimatedCny > 0);
          staging = prepared.staging;
          if (prepared.fallback) {
            const analysisBillings = collectedInferenceBilling();
            for (const billing of analysisBillings) if (billing.operationId) refundedAnalysisIds.add(billing.operationId);
            const refund = await refundImagePromptCharges({userId: ctx.user.id, billings: analysisBillings, reason: prepared.reason})
              .catch(() => ({ failed: true, refunded: false }));
            const refundNote = refund.failed ? "本轮分析费用的退回记录待核对。" : refund.refunded ? "本轮已退回分析算力。" : "";
            sceneFallbackNotice = SCENE_ANALYSIS_FALLBACK_NOTICE + refundNote;
          }
        }
        const framePicture = modulePicture || "";
        // The old shot is useful for abbreviated picture notes. An explicit
        // arrangement in the selected picture also drives the candidate review.
        const localSetting = module?.shotPicture && frameSetting(framePicture);
        const authoredPicture = localSetting || moduleStyle?.separatePicture && bindBookFrame(framePicture)
          ? framePicture : moduleStyle?.placementPicture || framePicture;
        const authoredPlacement = moduleStyle && module?.shotPicture
          ? bookFrameSource(authoredPicture, module.frameDirection, module.adjustment) : "";
        const authoredBlocking = bindBookFrame(authoredPlacement);
        const placement = moduleStyle && module?.shotPicture && !localSetting && !authoredBlocking && authoredPlacement === authoredPicture
          ? bookFrameSource(authoredPicture, undefined, undefined, staging || (moduleStyle.confirmedScene ? moduleStyle.sceneFacts : undefined))
          : authoredPlacement;
        const bookBlocking = authoredBlocking ?? bindBookFrame(placement);
        const actorPlacement = bookBlocking?.prompt || frameActionGuidance(placement);
        const replacedPlacement = Boolean(authoredBlocking && authoredPlacement !== authoredPicture);
        const confirmedFramePrompt = (moduleStyle || continueBookScene) && input.moduleTarget ? [
          actorPlacement,
          moduleStyle?.continuityText,
          ...(plannedProvider === "gpt-image" ? moduleStyle?.matchUses?.filter(use => !related.some(ref => ref.use === use)) ?? [] : []),
          ...related.map((ref, index) => `第${index + 1}张内容参考只用于${ref.use}。以本镜原文决定出现哪些人、物件、动作和光线。`),
          swatches.length > 0 && (plannedProvider === "gpt-image"
            ? `${gptPortraits.length ? "最后" : "内容参考之后的"}${swatches.length + Number(Boolean(moduleStyle?.styleRef))}张仅取笔触、材质和配色。不复制参考图的人物、文字或装饰边框。`
            : "全片画风参考只取笔触、材质和配色，忽略其中的人物、文字或装饰边框。"),
          input.moduleTarget.adjustment, !authoredBlocking && (staging || moduleStyle?.sceneFacts),
          !replacedPlacement && (continueBookScene || input.moduleTarget.shotPicture || (!staging && !moduleStyle?.confirmedScene)) && modulePicture,
          !continueBookScene && moduleStyle?.direction,
          plannedProvider === "gpt-image" && moduleStyle?.styleRef && !swatches.length && "最后一张参考图仅用于匹配全片线条、配色和材质。按本镜描述确定人物、动作和构图。",
        ].filter(Boolean).join("\n")
          : composedFrame ? composedStoryboardImagePrompt(storyBody, input.explicitInstruction!) : input.previewBatchId ? [staging, input.prompt].filter(Boolean).join("\n") : !input.referenceRevision && !input.exactFrameEdit && !input.remixEdit
          ? confirmedStoryboardImagePrompt({ body: storyBody, shot: storyShot,
              title: story.title, instruction: input.explicitInstruction })
          : null;
        const unreferencedFramePrompt = !input.previewBatchId && !composedFrame && confirmedFramePrompt && input.renderReferences &&
          input.renderReferences.imageIds.length === 0 && Object.keys(input.renderReferences.assets).length === 0
          ? unreferencedArtFramePrompt({ body: storyBody, shot: storyShot, instruction: input.explicitInstruction }) : null;
        if (confirmedFramePrompt) {
          prompt = unreferencedFramePrompt || confirmedFramePrompt;
        } else if (
          promptContext &&
          !input.referenceRevision &&
          !input.remixEdit &&
          !hasSavedVisualDirection &&
          ENV.forgeApiKey &&
          !process.env.VITEST &&
          process.env.NODE_ENV !== "test"
        ) {
          try {
            const synthesized = await withDeadline(synthesizeShotPrompt({
              ctx: promptContext,
              history: input.history,
              initialPrompt: prompt,
              previousPrompt: undefined,
            }), 6_000, "shot prompt synthesis timed out");
            if (synthesized && synthesized.length > 30) {
              directorSuggestion = synthesized;
              prompt = buildUnifiedPrompt({
                ...promptContext,
                freeTextPrompt: synthesized,
              });
              console.log(
                `[generateForMobile] LLM synthesized prompt: ${synthesized.length} chars`
              );
            }
          } catch (err) {
            console.warn(
              "[synthesizeShotPrompt] failed, using original prompt:",
              err instanceof Error ? err.message : err
            );
          }
        } else if (promptContext && !input.remixEdit) {
          prompt = buildUnifiedPrompt(promptContext);
        }

        const promptBeforeLegacyStyleHint = prompt;
        // 风格锁：如果 prompt 里还没有风格描述，追加 styleHint
        if (!confirmedFramePrompt && input.styleHint?.trim() && !styleHintApplied) {
          const hasStyle =
            prompt.includes("Shared visual framework") ||
            prompt.includes("Art style") ||
            prompt.includes("art style") ||
            prompt.includes("visual style") ||
            prompt.includes("Style reference");
          if (!hasStyle) {
            prompt = `${prompt}\nArt style: ${input.styleHint.trim()}`;
          }
        }

        // 资产绑定以稳定镜头身份解析。失败必须发生在任何供应商调用之前。
        const shotIdentity = shotIdentityForStoryShot(story, input.shotNo);
        const visualAssetContext = shotIdentity
          ? await resolveVisualAssetGenerationContext({
              storyId: input.storyId,
              userId: ctx.user.id,
              stableShotId: shotIdentity,
              selections: input.renderReferences?.assets,
              shotVisualText: prompt,
              shotText: [userAuthoredPrompt, input.explicitInstruction]
                .filter(Boolean)
                .join("\n"),
              provider:
                input.mode === "draft"
                  ? "draft"
                  : (input.imageProvider ?? "midjourney"),
            })
          : ({ status: "disabled" } as const);
        if (visualAssetContext.status === "blocked") {
          return {
            status: "error" as const,
            error: visualAssetContext.issues
              .map(issue => issue.message)
              .join("；"),
          };
        }
        const lockedAssets =
          visualAssetContext.status === "ready"
            ? visualAssetContext.snapshot
            : undefined;
        if (lockedAssets?.dimensions.style) {
          // 旧镜头 styleHint 只是兼容字段；新风格资产已锁定时不能再把它叠进提示词。
          prompt = promptBeforeLegacyStyleHint;
        }
        const compactStoryImage = Boolean(memory) && plannedProvider === "midjourney" && input.mode !== "draft";
        const changesStyle = memory && storyImageStyleOverride(storyBody, memory.decisions, memoryShot, input.explicitInstruction || previewAdjustment);
        const filmStyleReference = !moduleImage && (shotIdentity || useStoryImage) && (input.imageProvider ?? "midjourney") === "midjourney" &&
          input.mode !== "draft" && !changesStyle && !input.referenceRevision && !input.exactFrameEdit && !input.remixEdit && !input.editMaskImageUrl && !input.draftImageId
          ? await resolveFilmStyleReference({ body: storyBody, storyId: input.storyId, userId: ctx.user.id,
              references: input.renderReferences, hasExplicitStyle: Boolean(lockedAssets?.dimensions.style), coverCopy,
              prepareCopy: input.shotImageRequestId ? async imageId => {
                const scope = { storyId: input.storyId, userId: ctx.user.id, imageId, allowPublicHosting: input.renderReferences?.allowPublicHosting, roundId: input.shotImageRequestId! };
                coverCopy = await openPreviewCoverCopy(await preparePreviewCoverCopy(scope), scope);
                return coverCopy;
              } : undefined })
          : undefined;

        // 出图统一经美术网关。资产镜头不再读取旧故事参考池或旧人物锚点。
        const pinnedBookMj = input.moduleTarget?.mjGateways === "legnext-only";
        const pictureHasCast = moduleStyle?.confirmedCast !== undefined;
        const storyReferences = lockedAssets || input.renderReferences || pinnedBookMj || compactStoryImage ? [] :
          storyArtReferenceImages(story).filter(url => !pictureHasCast || !artDirection.references.some(ref => ref.role === "character" && ref.imageUrl === url));
        const rawCharacterRef = pinnedBookMj || pictureHasCast || input.moduleTarget?.useCharacterReference !== undefined || input.moduleTarget?.gptCharacterImageIds !== undefined ? moduleStyle?.characterRef : lockedAssets || input.renderReferences
          ? undefined
          : characterReferenceOf(artDirection);
        const referencePlan = planImageGenerationReferences({
          shotReferenceImageUrl: input.referenceImageUrl,
          shotContextImageUrls: input.referenceContextImageUrls,
          originalImageUrl: input.originalImageUrl,
          characterReferenceImageUrl: rawCharacterRef,
          storyReferenceImageUrls: storyReferences,
          storyStyleReferenceImageUrl: lockedAssets && !input.renderReferences?.imagePurpose
            ? undefined
            : input.storyStyleReferenceImageUrl,
        });
        const portraitDescriptions: Record<number, string> = {};
        const storyPortraitMap = new Map<number, { imageUrl: string; prompt?: string | null }>();
        const portraitIds = collectStoryCharacterPortraitIds(storyBody);
        if (portraitIds.length > 0) {
          const portraitRecords = await Promise.all(
            portraitIds.map(id => getGeneratedImageById(id).catch(() => null))
          );
          for (const rec of portraitRecords) {
            if (!rec?.imageUrl || rec.storyId !== input.storyId) continue;
            storyPortraitMap.set(rec.id, { imageUrl: rec.imageUrl, prompt: rec.prompt });
            if (rec.prompt) portraitDescriptions[rec.id] = rec.prompt;
          }
        }
        const worldContinuity = resolveStoryWorldContinuity({
          body: storyBody,
          shot: storyShot,
          shotNo: input.shotNo,
          promptText: input.remixEdit
            ? (hasRemixManifest ? input.explicitInstruction : cleanRemixInstruction)
            : prompt,
          explicitInstruction: input.remixEdit
            ? cleanRemixInstruction
            : input.explicitInstruction,
          portraitDescriptions,
          strictUserMentionsOnly: Boolean(input.remixEdit),
        });
        const baseWorldBlock = formatStoryWorldContinuityBlock(
          worldContinuity,
          "instruction"
        );
        const shotMemoryBlock =
          input.remixEdit && !frameSpatialIntent.recomposeRequired
            ? ""
            : formatShotSpatialMemoryPromptBlock(
                findShotSpatialMemory(storyBody, {
                  stableShotId: shotIdentity ?? undefined,
                  shotNo: input.shotNo,
                }),
                !worldContinuity.sceneOverridden
                  ? findInheritedWorldStageMemory(storyBody, input.shotNo ?? 0, shotIdentity ?? "")
                  : null
              );
        const instructionWorldBlock = [baseWorldBlock, shotMemoryBlock].filter(Boolean).join("\n\n");
        if (!confirmedFramePrompt && !lockedAssets && !input.renderReferences && !pictureHasCast && !input.remixEdit)
          prompt = withCharacterContinuityPrompt(prompt, storyBody, {
            hasCharacterReference: Boolean(
              referencePlan.usesStoryboardFrames
                ? (input.referenceIdentityImageUrl ??
                    referencePlan.primaryImage)
                : rawCharacterRef
            ),
            sceneAnalysis: input.sceneAnalysis,
          });
        const referenceImage = input.bookChatImageIds ? input.referenceImageUrl :
          referencePlan.primaryImage ??
          lockedAssets?.sceneRef ??
          lockedAssets?.petRef ??
          (input.renderReferences ? Object.values(lockedAssets?.dimensions ?? {})[0]?.providerReferenceUrl : undefined);
        const strictReferenceFidelity = !usesPreviewArtBasis && !input.imageEditPlanOutput && !input.bookChatImageIds && !composedFrame && Boolean(referenceImage) &&
          (input.conversationRevision && input.referenceRevision || requestsStrictReferenceFidelity(input.explicitInstruction ?? ""));
        if (!coverStyleOnly && confirmedFramePrompt && referenceImage && referencePlan.referencePurpose === "scene-style") {
          prompt += "\n【已确定画面的连续性】所附图片是本片已经确定的视觉依据：同一人物沿用可见的脸型、发型、服装与身份；沿用对应物体的造型、材质、线条与色调。本镜的内容、构图和动作仍按本镜要求；未在本镜出现的物体不搬过来，不把参考图直接当成本镜首帧。";
        }
        let referenceImageInput: string | undefined;
        let providerReferenceImage = referenceImage;
        let providerInputReference = input.referenceImageUrl;
        let providerIdentityReference = input.referenceIdentityImageUrl;
        let providerStyleReference = input.storyStyleReferenceImageUrl;
        let providerContextReferences = input.referenceContextImageUrls ?? [];
        if (referenceImage) {
          try {
            // Vision input is optional. Its failure does not affect the URL sent to the renderer.
            if (!input.bookChatImageIds && ((!hasSavedVisualDirection && !confirmedFramePrompt) || input.referenceRevision || !useStoryImage)) {
              const materialized = withDeadline(materializeImageInput(referenceImage, ctx.user.id), 3_000, "reference reading timed out");
              referenceImageInput = useStoryImage ? await materialized.catch(() => undefined) : await materialized;
            }
            const cache = new Map<string, Promise<string>>();
            const providerReference = (url: string) => {
              if (coverCopy?.source === url) return Promise.resolve(coverCopy.url);
              if (!cache.has(url)) cache.set(url, wechatProviderReference(url, ctx.user.id));
              return cache.get(url)!;
            };
            providerReferenceImage = await providerReference(referenceImage);
            providerInputReference = input.referenceImageUrl ? await providerReference(input.referenceImageUrl) : undefined;
            providerIdentityReference = input.referenceIdentityImageUrl ? await providerReference(input.referenceIdentityImageUrl) : undefined;
            providerStyleReference = input.storyStyleReferenceImageUrl ? await providerReference(input.storyStyleReferenceImageUrl) : undefined;
            providerContextReferences = await Promise.all(providerContextReferences.map(providerReference));
          } catch (error) {
            if (input.bookChatImageIds || referencePlan.usesStoryboardFrames || referencePlan.usesStoryStyleReference ||
                [referenceImage, input.referenceImageUrl, input.referenceIdentityImageUrl, input.storyStyleReferenceImageUrl, ...(input.referenceContextImageUrls ?? [])].some(url => url && isWechatImportImage(url))) {
              return {
                status: "error" as const,
                error:
                  "当前镜头或相邻镜头的连续性参考图已经丢失或无法读取，本次未提交付费生成。请重新拖入参考画面后再试。",
              };
            }
            console.warn(
              "[generateForMobile] reference image unavailable, using existing prompt:",
              error instanceof Error ? error.message : error
            );
          }
        }
        const autoPortraitRefs: Array<{ name: string; imageId: number; providerUrl: string }> = [];
        const autoPortraitBudget = Math.max(0, 3 - providerContextReferences.length);
        if (
          plannedProvider === "gpt-image" &&
          !moduleImage &&
          !input.remixEdit &&
          !worldContinuity.charactersOverridden &&
          !input.referenceRevision &&
          !input.exactFrameEdit &&
          providerReferenceImage &&
          autoPortraitBudget > 0
        ) {
          const existingRefUrls = new Set(
            [
              referenceImage,
              providerReferenceImage,
              input.referenceImageUrl,
              ...providerContextReferences,
              ...(input.referenceContextImageUrls ?? []),
            ].filter((u): u is string => Boolean(u))
          );
          const seenPortraitIds = new Set<number>();
          for (const character of worldContinuity.characters) {
            if (autoPortraitRefs.length >= autoPortraitBudget) break;
            if (!character.matchedInShot || !character.portraitImageId) continue;
            if (seenPortraitIds.has(character.portraitImageId)) continue;
            const portrait = storyPortraitMap.get(character.portraitImageId);
            if (!portrait || existingRefUrls.has(portrait.imageUrl)) continue;
            const providerUrl = await wechatProviderReference(portrait.imageUrl, ctx.user.id).catch(() => null);
            if (!providerUrl || existingRefUrls.has(providerUrl)) continue;
            seenPortraitIds.add(character.portraitImageId);
            existingRefUrls.add(portrait.imageUrl);
            existingRefUrls.add(providerUrl);
            autoPortraitRefs.push({ name: character.name, imageId: character.portraitImageId, providerUrl });
          }
        }
        const storyCharacter = pictureHasCast && !input.renderReferences ? rawCharacterRef :
          lockedAssets?.characterRef ?? (input.sceneAnalysis?.needsCharacterAnchor === false ? undefined : rawCharacterRef);
        const storyStyle = lockedAssets?.styleRef ??
          (!changesStyle && (coverStyleOnly || selectedStyleImage || !input.renderReferences)
            ? providerStyleReference : undefined);
        const contentInjection = input.bookChatImageIds ? {} : compactStoryImage || (pictureHasCast && !input.renderReferences)
          ? {
              ...(storyCharacter ? { characterRef: storyCharacter } : {}),
              ...(storyStyle ? { styleRef: storyStyle } : {}),
            }
          : input.renderReferences
          ? input.renderReferences.imagePurpose === "scene-style" && referenceImage && !input.referenceRevision
            ? { styleRef: providerReferenceImage }
            : lockedAssets?.styleRef ? { styleRef: lockedAssets.styleRef } : {}
          : lockedAssets
          ? {
              ...(lockedAssets.characterRef
                ? {
                    characterRef: lockedAssets.characterRef,
                    characterWeight: 100,
                  }
                : {}),
              ...(lockedAssets.styleRef
                ? { styleRef: lockedAssets.styleRef }
                : {}),
            }
          : referencePlan.usesStoryboardFrames ||
              referencePlan.usesStoryStyleReference
            ? await deriveStoryboardReferenceInjection(story, {
                identityImageUrl: providerIdentityReference,
                sceneImageUrl: providerReferenceImage,
                styleImageUrl: providerStyleReference,
                analysis: input.sceneAnalysis,
                allowSceneIdentity:
                  referencePlan.referencePurpose !== "scene-style",
              })
            : await deriveInjection(story, input.sceneAnalysis);
        const injection = { ...contentInjection, ...(filmStyleReference ? { styleRef: filmStyleReference } : {}) };
        if (strictReferenceFidelity) {
          // The user's preservation request is authoritative; vision rewriting
          // previously invented steam, lighting and a new interface composition.
          prompt = await visualEditPrompt({ storyId: input.storyId, userId: ctx.user.id, stableShotId: shotIdentityForStoryShot(story, input.shotNo) ?? undefined, imageId: input.renderReferences?.imageIds[0], instruction: input.explicitInstruction!.trim() });
        } else if (input.remixEdit) {
          // 多图重组时，客户端已经把「图1＝…图2＝…」的清单和用户原话拼成 prompt，
          // 图号和实际发送顺序严格对齐。这里不能再走 directImagePrompt：它只看
          // 底图一张，会把「取图2的那件外套」重写成对图1的整体画面描述，跨图指令
          // 当场消失。若本轮明确要求拉广/群像/换视角/俯视高差，更不能再写「overall composition carry over」。
          const lockedArtContract = artSystemPrompt(storyBody).trim();
          const lockedRecipe = storyArtRecipe(story) ?? artDirection.recipe;
          const lockedStyleTokens = [
            lockedRecipe?.style?.join(", "),
            lockedRecipe?.palette?.length ? `palette: ${lockedRecipe.palette.join(", ")}` : "",
            lockedRecipe?.material?.length ? `material: ${lockedRecipe.material.join(", ")}` : "",
          ]
            .filter(Boolean)
            .join("; ");
          const remixStyleContract = [
            lockedArtContract && !prompt.includes(lockedArtContract.slice(0, 24))
              ? lockedArtContract
              : lockedStyleTokens && !prompt.includes(lockedRecipe?.style?.[0] ?? "\0")
                ? `Art style & medium lock: ${lockedStyleTokens}`
                : "",
            lockedAssets?.promptContract && !prompt.includes(lockedAssets.promptContract.slice(0, 24))
              ? lockedAssets.promptContract
              : "",
            instructionWorldBlock && !prompt.includes(instructionWorldBlock.slice(0, 20))
              ? instructionWorldBlock
              : "",
          ]
            .filter(Boolean)
            .join("\n");
          const totalRemixRefs = 1 + providerContextReferences.length;
          const multiRefFidelityLines =
            totalRemixRefs > 1
              ? [
                  `Attached reference images in exact upload order: ${Array.from(
                    { length: totalRemixRefs },
                    (_, idx) =>
                      idx === 0 ? "Image 1 = 图1 (base image)" : `Image ${idx + 1} = 图${idx + 1}`
                  ).join("; ")}.`,
                  "MULTI-REFERENCE FIDELITY RULE: Whenever the user asks to place, insert, embed, or display an attached reference image (such as 图2 / Image 2) inside a book, photo, frame, screen, or scene object, faithfully reproduce that exact attached image's subjects, people count, poses, clothing, objects, and composition inside the target area — NEVER invent, swap, or substitute a different scene or picture.",
                ]
              : [];
          const requestsFocusReframe =
            /(?:镜头集中在|镜头聚焦|聚焦在|画面集中在|特写|拉近|近景聚焦|zoom\s+in|close[- ]?up)/i.test(
              cleanRemixInstruction
            );
          prompt = (
            frameSpatialIntent.recomposeRequired
              ? [
                  "Compose a NEW camera angle, shot scale, and spatial layout using the supplied reference image(s) for visual continuity ONLY.",
                  "图1 provides ONLY art style, color palette, costume/character design, and architectural world continuity — DO NOT copy 图1's framing, single-hero foreground layout, or old camera distance.",
                  "Strictly enforce the user's requested framing, physical elevation/distance separation, actor count, and actions below.",
                  "CRITICAL: Include ONLY the subjects, objects, and actions explicitly requested by the user below; do NOT invent unmentioned people, gestures, or story events.",
                  ...multiRefFidelityLines,
                  ...(remixStyleContract ? ["", remixStyleContract] : []),
                  "",
                  prompt,
                  "",
                  "Single continuous full-bleed film frame only; no split-screen, collage, borders, captions, readable text, or watermark.",
                ]
              : [
                  "Edit strictly from the supplied reference image(s).",
                  requestsFocusReframe
                    ? "图1 provides the scene environment, materials, and lighting; reframe/zoom the camera onto the exact subject or detail requested below while preserving the scene's style and faithfully reproducing every requested reference image."
                    : "图1 is the base: preserve its aspect ratio, composition, lighting, background, subjects, poses, handheld weapons/rifles and exact carry/grip posture, uniforms, hats, and props unchanged except for the exact changes explicitly requested below.",
                  "CRITICAL: Do NOT add any unmentioned people, gestures, props, objects, or story events that the user did not explicitly ask for. Never swap handheld weapons/rifles, carry/grip posture, uniforms, hats, or props that the user did not ask to change. Take from each additional reference only what the user explicitly names below.",
                  ...multiRefFidelityLines,
                  ...(remixStyleContract ? ["", remixStyleContract] : []),
                  "",
                  prompt,
                  "",
                  "Single continuous full-bleed film frame only; no split-screen, collage, borders, captions, readable text, or watermark.",
                ]
          ).join("\n");
        } else if (input.referenceRevision && input.imageProvider === "midjourney") {
          if (!referenceImageInput) throw new Error("原图无法读取，本次未提交生成");
          const directed = await directImagePrompt({
            imageInput: referenceImageInput,
            referencePurpose: "current-frame",
            fallbackPrompt: input.explicitInstruction!,
            narrativePrompt: [
              "按用户要求修改这张原图。请把修改后的目标外观写在英文 finalPrompt 开头，使用肯定的画面描述，不能只翻译成修改命令。",
              "被替换的颜色或物件不要在目标描述里重复；未要求改变的人物、布局和画风参照原图。",
              input.explicitInstruction!,
            ].join("\n"),
            shotNo: input.shotNo,
          });
          // A failed optional translation still retains the exact user request and
          // selected image; it must never switch the chosen image provider.
          prompt = directed.prompt;
        } else if (input.referenceRevision || input.exactFrameEdit) {
          // 精确改图时，选中的那张图就是场景本身。美术库改写出来的场景段落会
          // 在提示词开头重述一个「应该长什么样」的画面（配色、姿势全都写死），
          // 于是模型照着它重画，用户的原图当场被换掉。这里换成一句短引导。
          prompt =
            `Edit the supplied base image (图1) for shot ${input.shotNo ?? ""}. ` +
            "The base image defines the scene, location, background content, lighting, camera and composition; keep all of it. " +
            "Apply only the user's named changes below.";
        } else if (referenceImageInput && !confirmedFramePrompt && !hasSavedVisualDirection) {
          try {
            const directed = await withDeadline(directImagePrompt({
              imageInput: referenceImageInput,
              fallbackPrompt: prompt,
              narrativePrompt: prompt,
              referencePurpose: referencePlan.referencePurpose,
              shotNo: input.shotNo,
              cueCode:
                typeof storyShot?.cueCode === "string"
                  ? storyShot.cueCode
                  : undefined,
              storyTitle:
                typeof storyBody.title === "string"
                  ? storyBody.title
                  : undefined,
            }), 6_000, "image prompt direction timed out");
            prompt = directed.prompt;
            directorSuggestion = directed.prompt;
          } catch (error) {
            console.warn(
              "[generateForMobile] image prompt director failed, using existing prompt:",
              error instanceof Error ? error.message : error
            );
          }
        }
        const explicitStyleRecipe = artRecipeFromStyleHint(input.styleHint);
        if (!confirmedFramePrompt && !strictReferenceFidelity && !lockedAssets && !input.renderReferences) {
          prompt = applyPublishingCoverArtDirection(prompt, coverArtDirection);
        }
        if (!confirmedFramePrompt && !strictReferenceFidelity && coverArtDirection && !lockedAssets && !input.renderReferences && !hasSavedVisualDirection) {
          prompt = await withDeadline(compilePublishingCoverStoryboardPrompt({
            prompt,
            provider: input.imageProvider ?? "midjourney",
          }), 6_000, "cover prompt synthesis timed out").catch(() => prompt);
        }
        const referenceEditPrompt = input.conversationRevision && input.referenceRevision ? await preparedReferenceEditPrompt({ storyId: input.storyId, userId: ctx.user.id,
          stableShotId: shotIdentityForStoryShot(story, input.shotNo) ?? undefined, imageId: input.renderReferences!.imageIds[0], instruction: input.explicitInstruction! }) : undefined;
        if (composedFrame) {
          // Retain explicitly selected asset contracts without resurrecting old shot prose.
          if (lockedAssets?.promptContract.trim()) prompt += "\n" + lockedAssets.promptContract.trim();
          if (prompt.length > 3500) throw new Error("生成描述与参考素材要求过长，请缩短描述后再生成；本次未提交图片任务。");
        }
        // Add the author's answer after style synthesis so both book providers
        // receive the same subject and staging, including unlinked book modules.
        const frameDirection = input.moduleTarget?.frameDirection;
        if (frameDirection) prompt = `本轮画面要求优先：${frameDirection}\n${prompt}`;
        const savedShotScene = storyShot ? confirmedShotScene(storyBody, storyShot) : "";
        const alreadyHasSpatialBlock =
          prompt.includes(SPATIAL_RELATIONS_MARKER) ||
          Boolean(input.explicitInstruction?.includes(SPATIAL_RELATIONS_MARKER));
        const autoSpatialBlock =
          !strictReferenceFidelity && !alreadyHasSpatialBlock
            ? formatSpatialRelationsBlock({
                confirmedScene: input.remixEdit ? "" : savedShotScene,
                sourceText: input.remixEdit
                  ? cleanRemixInstruction
                  : [savedShotScene, prompt, input.explicitInstruction]
                      .filter(Boolean)
                      .join("\n"),
              })
            : "";
        if (
          autoSpatialBlock &&
          (!memory || (input.remixEdit && input.imageProvider === "gpt-image")) &&
          prompt.length + autoSpatialBlock.length + 2 <= (input.imageProvider === "gpt-image" ? 5000 : 3500)
        ) {
          prompt = `${prompt}\n\n${autoSpatialBlock}`;
        }
        // Ensure ALL non-MJ image models (GPT Image 2 single/0-ref, FLUX Kontext, etc.)
        // inherit story character & era/scene continuity even when renderReferences or confirmedFramePrompt is set.
        if (
          plannedProvider !== "midjourney" &&
          instructionWorldBlock &&
          !prompt.includes("【全片人物与场景默认继承") &&
          !strictReferenceFidelity &&
          prompt.length + instructionWorldBlock.length + 2 <= (input.imageProvider === "gpt-image" ? 5500 : 3500)
        ) {
          prompt = `${prompt}\n\n${instructionWorldBlock}`;
        }
        const gateContext = {
          isMidjourney: plannedProvider === "midjourney",
          storyImage: memory ? {
            body: storyBody, memory: moduleStyle?.separatePicture || authoredBlocking ? { ...memory, staging: "" } : memory,
            shot: memoryShot, compact: compactStoryImage,
            exposure: moduleStyle?.exposure,
            pictureDescription: module?.shotPicture ? (module.frameDirection || framePicture) : undefined,
            confirmedCast: moduleStyle?.confirmedCast,
            useShotSource: Boolean(moduleStyle?.sourceImage),
            source: [actorPlacement,
              !replacedPlacement && (modulePicture || (!composedFrame && !usesPreviewArtBasis && savedShotPicture) || userAuthoredPrompt || prompt),
              !moduleImage && !usesPreviewArtBasis && !hasSavedVisualDirection && !confirmedFramePrompt && !composedFrame && userAuthoredPrompt,
              !moduleImage && !usesPreviewArtBasis && !artDirection.recipe && typeof storyShot?.styleRef === "string" &&
                storyShot.styleRef !== "故事级封面风格参考（如有）" && storyShot.styleRef,
              !composedFrame && input.sceneAnalysis && [input.sceneAnalysis.subjectDescription, input.sceneAnalysis.action].filter(Boolean).join("，")]
              .filter(Boolean).join("\n"),
            staging: [!moduleStyle?.separatePicture && !authoredBlocking && (staging || memory.staging || (!compactStoryImage && moduleStyle?.sceneFacts)),
              autoSpatialBlock, bookReferenceDescription, directorSuggestion].filter(Boolean).join("\n"),
            instruction: [frameDirection, input.moduleTarget?.adjustment, previewAdjustment, input.explicitInstruction].filter(Boolean).join("\n"),
            aspectRatio: moduleImage ? bookRatio : storyboardRatio,
          } : undefined,
          sourceOwnerId: ctx.user.id,
          referenceEditPrompt,
          creationEmotion: storyEmotion(story.body, { chapterId: input.moduleTarget ? String(input.moduleTarget.chapterId) : undefined, shotId: shotIdentity ?? undefined }),
          prompt,
          strictReferenceFidelity,
          userInstructions: confirmedFramePrompt && !strictReferenceFidelity ? [] : input.explicitInstruction
            ? [retexture ? `只修改下面用户明确提出的内容；未明确要求改变时，保留原图的整体明暗、灰度关系、对比度、主色调、构图、画幅、物体形状与相对位置，保留已有界面、Logo和文字。不要加入新的物体、景物、光效或另一个美术风格。色彩更丰富不等于提高曝光、反差或整体饱和度。\n${prompt}` : input.explicitInstruction]
            : undefined,
          // gpt-image 没有 MJ 的 3500 字上限；不放开的话，参考图清单加连续性规格
          // 会把用户要求挤过 1800 字预算，后半段被整段切掉。
          longPrompt:
            Boolean(input.imageEditPlanOutput) || input.imageProvider === "gpt-image" ||
            Boolean(input.editMaskImageUrl),
          referenceImages: lockedAssets
            ? Array.from(
                new Set([
                  ...(referencePlan.gateReferenceImages ?? []),
                  ...Object.values(lockedAssets.dimensions).flatMap(
                    dimension =>
                      dimension
                        ? dimension.views.map(view => view.materializedUrl)
                        : []
                  ),
                ])
              )
            : referencePlan.gateReferenceImages,
          shotNo: input.shotNo != null ? String(input.shotNo) : undefined,
          projectId: input.referenceRevision ? undefined : story.projectId ?? undefined,
          storyId: story.id,
          preservePrompt: continueBookScene || Boolean(moduleStyle) || usesPreviewArtBasis || Boolean(composedFrame || unreferencedFramePrompt) || (!confirmedFramePrompt && Boolean(coverArtDirection)),
          outputPurpose: "story-frame" as const,
          // 首次正式出图的候选不该只是同一居中画面的换色。已有画面、用户精确指令
          // 和锁定资产都由各自的连续性约束接管，不能在这里强行分叉。
          candidateCompositionExploration:
            input.mode !== "draft" &&
            !input.draftImageId &&
            !lockedAssets &&
            !input.renderReferences &&
            !referencePlan.usesStoryboardFrames &&
            !input.explicitInstruction?.trim() && !frameDirection,
          lockedVisualAssets: lockedAssets
            ? {
                fingerprint: lockedAssets.fingerprint,
                kinds: Object.keys(lockedAssets.dimensions) as Array<
                  "character" | "pet" | "scene" | "style"
                >,
                promptContract: lockedAssets.promptContract,
              }
            : undefined,
          referencePolicy: referenceImage
            ? referencePlan.referencePurpose === "character"
              ? ("preserve-identity" as const)
              : referencePlan.referencePurpose === "scene-style"
                ? ("style-only" as const)
                : ("preserve-composition" as const)
            : ("none" as const),
          storyboardReferenceTruth: referencePlan.usesStoryboardFrames,
          // 用户逐字写了这一镜的图片要求，而且有故事板参考帧在手：美术已经由他定了。
          // 这时再叠加流派、策展库、手作与「艺术跃迁」只会稀释他的要求——0307 那轮
          // 编译出来 2615 字，用户的 400 字只占 14.1%，八次重渲全被拉回同一个平均值。
          authoredBrief:
            Boolean(confirmedFramePrompt) || (Boolean(input.explicitInstruction?.trim()) &&
            referencePlan.usesStoryboardFrames),
          artDirection: lockedAssets || input.renderReferences
            ? undefined
            : referencePlan.usesStoryboardFrames
              ? explicitStyleRecipe
              : (storyArtRecipe(story) ?? explicitStyleRecipe),
          styleIndex:
            typeof storyBody.styleIndex === "number"
              ? (storyBody.styleIndex as number)
              : undefined,
        };

        const imageWeight = resolveStoryboardImageWeight({
          explicitWeight: input.sceneWeight,
          usesStoryboardFrames: referencePlan.usesStoryboardFrames,
          isSceneStyleOnly: input.renderReferences?.imagePurpose === "scene-style",
          recomposeRequired: frameSpatialIntent.recomposeRequired,
        });
        const promptCompilationId = await resolveStoryImageCompilationId({
          story,
          storyId: input.storyId,
          userId: ctx.user.id,
          shotIdentity,
        });

        console.log(
          `[generateForMobile] prompt length: ${prompt.length} chars, mode: ${input.mode ?? "final"}`
        );

        // Prompt preparation is finished: these are the AI charges to refund if the image definitely fails.
        const promptBillings = collectedInferenceBilling().filter(billing => !refundedAnalysisIds.has(billing.operationId));

        // 快轨：复制旧版 7b7d9bf 的 flux-schnell 草稿小样，先让弹窗快速返回单张图。
        // 失败（额度/网络/网关不支持）自动回落到下面的 MJ 正式轨，用户无感知。
        if (input.mode === "draft") {
          let renderedDraftPrompt = prompt;
          const draft = await renderViaGate(gateContext, renderedPrompt => {
            renderedDraftPrompt = renderedPrompt;
            return generateDraftImage(renderedDraftPrompt);
          });
          if (draft.status === "ok" && draft.imageUrl) {
            const image = await createGeneratedImage({
              projectId: story.projectId ?? null,
              storyId: input.storyId,
              userId: ctx.user.id,
              shotNo: canonicalizeShotNo(input.shotNo),
              shotIdentity,
              imageKey: draft.imageKey ?? null,
              imageUrl: draft.imageUrl,
              prompt: renderedDraftPrompt,
              promptCompilationId,
              generationType: "generate", // 草稿小样；确认后由 final 轨出 MJ 正式版
              isCurrent: false,
            });
            return {
              status: "ok" as const,
              imageUrl: draft.imageUrl,
              imageId: image.id,
              prompt: renderedDraftPrompt,
              intent: sceneIntent,
              rationale: sceneRationale,
              mode: "draft" as const,
            };
          }
          const draftTaskId = draft.providerTaskId?.trim();
          const draftRefund =
            !draftTaskId && draft.submissionUncertain !== true
              ? await refundImagePromptCharges({
                  userId: ctx.user.id,
                  billings: promptBillings,
                  reason: draft.message ?? "草稿图生成失败",
                })
              : null;
          return {
            status: "error" as const,
            error: draft.message ?? "草稿图生成失败",
            mode: "draft" as const,
            ...(draftRefund?.refunded ? { promptChargeRefunded: true } : {}),
          };
        }

        // 慢轨正式版：全质量 MJ turbo。人物锁(--oref/--ow 100)跨镜头锁脸/发/衣；
        // 场景一致经垫图(--iw)，默认 0.5（可变不卡死），前端可经 sceneWeight 调。
        let renderedFinalPrompt = prompt;
        // An explicit multi-image edit already has an ordered, server-verified manifest.
        // The edit adapter reads all original files before submitting the one-image request.
        const finalContext = module?.naturalFrame && module.shotPicture && moduleStyle && memory && plannedProvider === "midjourney"
          ? bookPicturePromptContext(storyBody, memory, moduleStyle, module.chapterId, modulePicture || userAuthoredPrompt,
              bookReferenceDescription, Boolean(moduleStyle.sourceImage))
          : input.bookChatImageIds
          ? { prompt: input.prompt!, preservePrompt: true, longPrompt: true }
          : input.remixEdit && input.imageProvider === "gpt-image"
          ? { prompt, preservePrompt: true, longPrompt: true }
          : gateContext;
        const result = await renderViaGate(finalContext, async (renderedPrompt, compiled) => {
          const baseAspectRatio = compiled.aspectRatio ?? (moduleImage ? bookRatio : storyboardRatio);
          const localRefForRatio = !moduleImage && !hasExplicitStoryboardRatio && !compiled.aspectRatio
            ? (selectedRenderRefImages[0]?.imageUrl ?? (referenceImage && /^(\/api\/|data:image\/)/.test(referenceImage) ? referenceImage : undefined))
            : undefined;
          const inferredRefSize = localRefForRatio
            ? await readImageDimensions(localRefForRatio, ctx.user.id).catch(() => null)
            : null;
          const finalAspectRatio = aspectRatioFromImageDimensions(inferredRefSize) ?? baseAspectRatio;
          if (!compactStoryImage && frameDirection && !renderedPrompt.includes(frameDirection))
            throw new Error("本轮画面要求超出模型容量，请精简后再生成。");
          renderedFinalPrompt = renderedPrompt;
          if (plannedProvider === "gpt-image" && moduleStyle && input.moduleTarget?.continuityImageIds?.length) {
            const earlier = moduleStyle.related.slice(-input.moduleTarget.continuityImageIds.length);
            const offset = related.length + gptPortraits.length + swatches.length - earlier.length;
            renderedFinalPrompt += "\n" + earlier.map((ref,i)=>`图${offset+i+1}是此前已确认的画面，仅参考${ref.use}。`).join("") +
              "本图的人物、地点、动作与构图以本镜描述为准。";
          }
          if (gptPortraits.length) {
            const identities = gptPortraits.map((p,i) => `图${related.length+i+1}是「${p.name}」的人物造型`).join("，");
            renderedFinalPrompt = identities + "。沿用各自的面部特征；动作、站位、衣装变化与背景按本镜描写。\n" + renderedFinalPrompt;
          }
          if (autoPortraitRefs.length && !compactStoryImage && referenceImage) {
            const baseIdx = 2 + providerContextReferences.length;
            const portraitNote = autoPortraitRefs
              .map((p, idx) =>
                `图${baseIdx + idx}是「${p.name}」的已定妆人物与衣着参考，仅用于画面中「${p.name}」所在区域的帽子、衣领、制服与背带造型，不要改变图1原构图，也严禁套用到其他阵营角色。`
              )
              .join("\n");
            renderedFinalPrompt = `${renderedFinalPrompt}\n${portraitNote}`;
          }
          // The stored book receipt and the supplier must see the same final frame prompt.
          const hasInternalMjPollution =
            /Source observations:|luma\(|【时间轴剧情与情绪】|【人-物空间关系与朝向】|【全片人物与场景默认继承】|【镜头空间与情绪机位记忆】|COMPOSITION REBUILD|Distance & elevation scale|Spatial orientation constraint/i.test(
              renderedFinalPrompt
            );
          if (
            plannedProvider === "midjourney" &&
            !moduleImage &&
            !retexture &&
            !strictReferenceFidelity &&
            hasInternalMjPollution
          ) {
            const shotFallback = [
              storyShot?.subject,
              storyShot?.scriptText,
              storyShot?.dialogue,
              storyShot?.action,
            ]
              .filter((v): v is string => typeof v === "string" && Boolean(v.trim()))
              .join("；");
            renderedFinalPrompt = sanitizeMidjourneyVisualPrompt({
              prompt: renderedFinalPrompt,
              shotFallback,
              worldContinuityVisual: formatStoryWorldContinuityBlock(
                worldContinuity,
                "midjourney"
              ),
              artEnglishPrompt: activeArtSystemRecipe(storyBody)?.system?.englishPrompt,
              artStyleFallback: (storyArtRecipe(story) ?? artDirection.recipe)?.style?.join(", "),
            });
          }
          if (!retexture && (moduleStyle?.sourceImage || plannedProvider === "midjourney" && (compactStoryImage || moduleStyle || storyboardImage && (usesPreviewArtBasis || unreferencedFramePrompt || composedFrame)))) {
            const effectiveArtNegatives =
              compiled.artNegatives?.length
                ? compiled.artNegatives
                : (storyArtRecipe(story) ?? artDirection.recipe)?.negative;
            const eraNegatives =
              !moduleImage && !strictReferenceFidelity
                ? midjourneyEraNegativeTerms(worldContinuity)
                : [];
            renderedFinalPrompt = bookMjFramePrompt(renderedFinalPrompt, Boolean(moduleStyle?.sourceImage), monochromePreview, effectiveArtNegatives,
              module?.naturalFrame ? moduleStyle?.frameNegatives : undefined,moduleStyle?.frameParameters,
              module?.naturalFrame ? moduleStyle?.approvedArt : undefined, module?.naturalFrame ? module.adjustment : undefined,
              eraNegatives);
          }
          const rendering = module?.naturalFrame && moduleStyle ? {
            artDirection:moduleStyle.approvedArt, artVersion:moduleStyle.artVersion, framing:moduleStyle.framing,
            ...(moduleStyle.supportSketch && {supportSketch:moduleStyle.supportSketch}),
            aspectRatio:finalAspectRatio, canvas:moduleStyle.canvas, grades:moduleStyle.grades,relatedRoles:moduleStyle.relatedRoles,
            adoptedStyleImageId:moduleStyle.adoptedStyleImageId,
          } : undefined;
          if (plannedProvider === "gpt-image" && rendering?.artDirection && !renderedFinalPrompt.includes(rendering.artDirection))
            renderedFinalPrompt += "\n已确认的美术设定，以本张明确修改为准：\n" + rendering.artDirection;
          await moduleImage?.onPrepared?.({ prompt: renderedFinalPrompt, promptCompilationId, promptBillings, ...(rendering && {rendering}) });
          console.log(
            `[generateForMobile] final prompt after gate: ${renderedFinalPrompt.length} chars`
          );
          console.log(
            `[generateForMobile] reference image: ${
              input.referenceImageUrl
                ? input.referenceImageUrl.startsWith("data:")
                  ? "data-url"
                  : "url"
                : "none"
            }`
          );
          if (storyboardImage && fluxEdit) {
            return storyboardImage((accepted, ready) => fluxKontextEditModel(input.explicitInstruction) === "dev"
              ? generate302FluxDevEdit(providerReferenceImage!, renderedFinalPrompt, ready)
              : generate302FluxEdit(providerReferenceImage!, renderedFinalPrompt, accepted), {
              prompt: renderedFinalPrompt, shotNo: canonicalizeShotNo(input.shotNo)!, promptCompilationId,
              generationType: "inpaint", provider: fluxKontextEditModel(input.explicitInstruction) === "dev" ? "flux-kontext-dev" : "flux-kontext-pro", parentImageId: input.renderReferences!.imageIds[0],
              conversationRevision: true, instruction: input.explicitInstruction });
          }
          if (storyboardImage && input.conversationRevision && input.imageProvider === "gpt-image") {
            const revisionOptions = {
              provider: "gpt-image" as const, referenceRevision: true, gptImageModel: "gpt-image-2" as const, gptSubmitOnly: true,
              renderProfileId: "image.gpt-image-2.edit" as const,
            };
            return storyboardImage(accepted => editMobileImage(providerReferenceImage!, renderedFinalPrompt, {
              ...revisionOptions,
              onProviderTaskAccepted: accepted,
            }), { prompt: renderedFinalPrompt, shotNo: canonicalizeShotNo(input.shotNo)!, promptCompilationId,
              generationType: "inpaint", provider: "gpt-image", parentImageId: input.renderReferences!.imageIds[0],
              conversationRevision: true, instruction: input.explicitInstruction,
              renderProfile: buildRenderSnapshot("image.gpt-image-2.edit", { params: revisionOptions, promptChars: renderedFinalPrompt.length }) });
          }
          if (storyboardImage && retexture) {
            // Use the existing art gate's compiled result; do not bypass it with raw chat text.
            const retexturePrompt = renderedFinalPrompt;
            if (mjEditSupplier(input.explicitInstruction) === "302") {
              return storyboardImage(accepted => generate302MjEdit(providerReferenceImage!, retexturePrompt, accepted), {
                prompt: legnextRetexturePrompt(retexturePrompt), shotNo: canonicalizeShotNo(input.shotNo)!, promptCompilationId,
                generationType: "inpaint", editMode: "retexture", provider: "302-mj-edit", referenceOnly,
                parentImageId: input.renderReferences!.imageIds[0], conversationRevision: true, instruction: input.explicitInstruction,
              });
            }
            const retextureOptions = { referenceImageUrl: providerReferenceImage, editMode: "retexture" as const, inlinePoll: false };
            return storyboardImage(accepted => submitRender("image.legnext-retexture", { prompt: legnextRetexturePrompt(retexturePrompt), onAccepted: accepted, options: retextureOptions }), { prompt: legnextRetexturePrompt(retexturePrompt), shotNo: canonicalizeShotNo(input.shotNo)!, promptCompilationId,
              renderProfile: buildRenderSnapshot("image.legnext-retexture", { params: retextureOptions, promptChars: legnextRetexturePrompt(retexturePrompt).length }),
              generationType: "inpaint", editMode: "retexture", referenceOnly, parentImageId: input.renderReferences!.imageIds[0],
              conversationRevision: true, instruction: input.explicitInstruction });
          }
          if (storyboardImage && input.imageProvider === "gpt-image" && (input.imageEditPlanOutput || input.chatImageRemixQuoteId || input.bookChatImageIds)) {
            const size = input.bookChatImageIds ? await readImageDimensions(portraitParentUrl ?? input.referenceImageUrl!,ctx.user.id) : undefined;
            const backgroundSwap = input.bookBackgroundReplacement;
            const canvas = backgroundSwap ? providerContextReferences[0] : providerReferenceImage!;
            const contextImages = backgroundSwap ? [providerReferenceImage!] : providerContextReferences;
            return storyboardImage(accepted => editMobileImage(canvas, renderedFinalPrompt, {
              provider: "gpt-image", gptImageModel: "gpt-image-2", gptSubmitOnly: true,
              preferStructuralEdit: true, onProviderTaskAccepted: accepted,
              referenceImageUrl: backgroundSwap ? canvas : providerInputReference,
              referenceContextImageUrls: contextImages,
              ...(size ? {aspectRatio:size.width === size.height ? "1:1" : size.width > size.height ? "3:2" : "2:3"} : {}),
              requireInputImage: true,
            }), { prompt: renderedFinalPrompt, shotNo: canonicalizeShotNo(input.shotNo), promptCompilationId,
              ...(input.bookChatImageIds ? {detached:true, sourceDimensions:size, bookChatPicture:input.bookChatPicture,imageModel:"GPT Image 2"} : {}),
              generationType: "inpaint", provider: "gpt-image", parentImageId: input.draftImageId,
              conversationRevision: true, instruction: input.explicitInstruction });
          }
          if (storyboardImage) {
            const chatBase = input.imageEditPlanOutput ? await readImageDimensions(input.referenceImageUrl!) : undefined;
            const explicitReferences = !input.previewBatchId && !coverStyleOnly &&
              input.renderReferences?.imagePurpose !== "scene-style" && input.renderReferences?.imageIds.length;
            const rawPromptImage = compactStoryImage && !explicitReferences
              ? lockedAssets?.sceneRef ?? lockedAssets?.petRef
              : coverStyleOnly ? undefined : providerReferenceImage;
            const rawContextImages = compactStoryImage && !explicitReferences ? [] : chatBase ? providerContextReferences : Array.from(new Set([
              ...providerContextReferences,
              ...(input.renderReferences ? Object.values(lockedAssets?.dimensions ?? {}).map(d => d.providerReferenceUrl) : []),
              ...(lockedAssets?.sceneRef ? [lockedAssets.sceneRef] : []),
              ...(lockedAssets?.petRef ? [lockedAssets.petRef] : []),
            ])).filter(url => url !== providerReferenceImage).slice(0, 3);

            // Reuse the verified thumbnail hosting pipeline (preparePreviewCoverCopy + verifiedReferenceUrls)
            // already proven in bookImageComposition.ts so local /api/images & /api/wechat-import references
            // are compressed, hosted, verified, and cached once instead of failing raw full-size uploads.
            const verifiedReferenceUrls: string[] = [];
            if (filmStyleReference && /^https:\/\//i.test(filmStyleReference)) {
              verifiedReferenceUrls.push(filmStyleReference);
            }
            const hostedBySource = new Map<string, string>();
            const hostingRoundId = input.shotImageRequestId || crypto.randomUUID();
            const ensureHostedRef = async (url?: string): Promise<string | undefined> => {
              if (!url) return undefined;
              if (!needsProviderImageCopy(url)) return url;
              if (hostedBySource.has(url)) return hostedBySource.get(url)!;
              const matched = selectedRenderRefImages.find(item => item.imageUrl === url);
              if (!matched) return url;
              const scope = {
                storyId: input.storyId,
                userId: ctx.user.id,
                imageId: matched.id,
                roundId: hostingRoundId,
                allowPublicHosting: input.renderReferences?.allowPublicHosting ?? true,
                reuseHostedThumbnail: true,
              };
              const receipt = await preparePreviewCoverCopy(scope, url);
              const hostedUrl = (await openPreviewCoverCopy(receipt, scope)).url;
              hostedBySource.set(url, hostedUrl);
              verifiedReferenceUrls.push(hostedUrl);
              return hostedUrl;
            };
            const promptImage = await ensureHostedRef(rawPromptImage);
            const hostedContextImages = (
              await Promise.all(rawContextImages.map(url => ensureHostedRef(url)))
            ).filter((url): url is string => Boolean(url));
            const baseInjection = chatBase ? {} : { ...injection };
            if ("styleRef" in baseInjection && typeof baseInjection.styleRef === "string") {
              baseInjection.styleRef = await ensureHostedRef(baseInjection.styleRef);
            }

            const legnextOptions = {
              ...baseInjection,
              referenceImageUrl: promptImage,
              referenceContextImageUrls: hostedContextImages,
              ...(verifiedReferenceUrls.length ? { verifiedReferenceUrls } : {}),
              imageWeight,
              aspectRatio: chatBase ? `${chatBase.width}:${chatBase.height}` : finalAspectRatio,
              inlinePoll: false,
            };
            return storyboardImage(accepted => submitRender("image.legnext-v7-fast", { prompt: renderedFinalPrompt, onAccepted: accepted, options: legnextOptions }),
              { prompt: renderedFinalPrompt, shotNo: canonicalizeShotNo(input.shotNo)!, promptCompilationId, generationType: referencePlan.usesStoryboardFrames ? "inpaint" : "initial", ...(input.previewBatchId ? { detached: true } : {}), ...(input.draftImageId && !chatBase && !input.conversationRevision ? { parentImageId: input.draftImageId } : {}), ...(chatBase ? { conversationRevision: true, sourceDimensions: chatBase, parentImageId: input.draftImageId, instruction: input.explicitInstruction } : {}), ...(input.conversationRevision ? { conversationRevision: true, parentImageId: input.renderReferences!.imageIds[0], instruction: input.explicitInstruction } : {}),
                renderProfile: buildRenderSnapshot("image.legnext-v7-fast", { params: legnextOptions, promptChars: renderedFinalPrompt.length }) });
          }
          if (moduleImage && (input.imageProvider ?? "midjourney") === "midjourney") {
            const options = bookMjOptions(moduleStyle, finalAspectRatio, !moduleImage.asyncSubmit && !input.moduleTarget?.followReceipt);
            if (bookReference) console.info("[book-render] reference", { requestId: input.moduleTarget!.requestId, source: bookReference.source,
              imageId: bookReference.imageId, use: bookReference.use, thumbnail: bookReference.sendThumbnail,
              styleRef: Boolean(options.styleRef), imagePrompt: Boolean(options.referenceImageUrl), imageWeight: options.imageWeight });
            const target = input.moduleTarget!;
            const allowBoth = target.mjGateways === "legnext-and-302" && !!input.costConfirmation?.accepted;
            const routing = target.mjGateways === "legnext-only" ? "legnext" as const : target.mjGateways === "302-only" || moduleStyle?.sourceImage ? "302" as const : allowBoth;
            const accepted = (id: string) => moduleImage.onBookMjAccepted ? moduleImage.onBookMjAccepted(id, {
              prompt: renderedFinalPrompt, basisHash: target.basisHash, copyImageId: target.copyImageId,
              ...(moduleStyle?.suspended && {suspended:moduleStyle.suspended}),
              ...(moduleStyle?.receiving && {receiving:moduleStyle.receiving}),
              ...(moduleStyle?.supportSketch && {supportSketch:moduleStyle.supportSketch}),
              ...(moduleStyle?.canvas && {canvas:moduleStyle.canvas}),
              ...(moduleStyle?.grades?.length && {grades:moduleStyle.grades}),
              ...(moduleStyle?.approvedArt && {artDirection:moduleStyle.approvedArt,artVersion:moduleStyle.artVersion}),
              ...(moduleStyle?.framing && {framing:moduleStyle.framing}),
              ...(moduleStyle?.relatedRoles?.length && {relatedRoles:moduleStyle.relatedRoles}),
              ...(moduleStyle?.adoptedStyleImageId && {adoptedStyleImageId:moduleStyle.adoptedStyleImageId}),
              ...(options.characterRef && {characterWeight:options.characterWeight ?? 100}),
              ...(options.styleWeight !== undefined && {styleWeight:options.styleWeight}),
              ...(moduleStyle?.frameParameters && {frameParameters:moduleStyle.frameParameters,aspectRatio:finalAspectRatio,
                ...(options.referenceImageUrl && {imageWeight:options.imageWeight ?? 0.5})}),
              styleImageId: moduleStyle?.styleImageId ?? undefined,
              characterImageId: target.useCharacterReference ? target.characterImageId : undefined,
              sourceImageId: moduleStyle?.sourceImage?.id,
              sceneReferenceImageId: target.sceneReferenceImageId,
              sceneReferenceImageIds: target.sceneReferenceImageIds,
              sceneDetailImageId: target.sceneDetailImageId,
              blockingPair: bookBlocking?.pair ?? null,
              ...(bookBlocking?.pair && bookBlocking.axis === "horizontal" ? { blockingAxis: "horizontal" as const } : {}),
              reference: bookReference, relatedImageIds: target.relatedImageIds, continuityImageIds: target.continuityImageIds, adjustment: target.adjustment,
              estimatedCny: sceneRenderTotal(estimateStoryboardImageCost(Boolean(target.useCharacterReference)).estimatedCny, reading?.estimatedCny),
            }) : moduleImage.onMidjourneyTaskAccepted(id);
            return submitBookMj(renderedFinalPrompt, options, accepted, routing);
          }
          if (moduleImage && plannedProvider === "gpt-image" && (related.length || gptPortraits.length || swatches.length || moduleStyle?.styleRef)) {
            const [base, ...context] = [...related.map(ref => ref.url), ...gptPortraits.map(p => p.url), ...swatches, ...(moduleStyle?.styleRef ? [moduleStyle.styleRef] : [])];
            return editMobileImage(base, renderedFinalPrompt,
              { provider: "gpt-image", gptImageModel: input.gptImageModel, aspectRatio: finalAspectRatio, ...(context.length ? { referenceContextImageUrls: context } : {}),
                requireInputImage: true, onProviderTaskAccepted: moduleImage.onProviderTaskAccepted });
          }
          return referenceImage && !compactStoryImage
            ? editMobileImage(providerReferenceImage!, renderedFinalPrompt, {
                ...(moduleImage ? { onMidjourneyTaskAccepted: moduleImage.onMidjourneyTaskAccepted, onProviderTaskAccepted: moduleImage.onProviderTaskAccepted } : {}),
                ...(finalAspectRatio ? { aspectRatio: finalAspectRatio } : {}),
                provider: input.imageProvider ?? "midjourney",
                gptImageModel: input.gptImageModel,
                gptImageQuality: input.gptImageQuality,
                referenceRevision: input.referenceRevision,
                preferStructuralEdit: input.remixEdit && input.imageProvider === "gpt-image",
                ...injection,
                ...(input.bookSquareEdit && input.remixEdit && input.imageProvider === "gpt-image" ? { aspectRatio: "1:1" } : {}),
                imageWeight,
                referenceImageUrl: providerInputReference,
                referenceIdentityImageUrl: providerIdentityReference,
                referenceContextImageUrls: Array.from(
                  new Set([
                    ...providerContextReferences,
                    ...autoPortraitRefs.map(p => p.providerUrl),
                    ...(input.renderReferences ? Object.values(lockedAssets?.dimensions ?? {}).map(dimension => dimension.providerReferenceUrl).filter(url => url !== providerReferenceImage) : []),
                    ...(lockedAssets?.sceneRef &&
                    lockedAssets.sceneRef !== providerReferenceImage
                      ? [lockedAssets.sceneRef]
                      : []),
                    ...(lockedAssets?.petRef &&
                    lockedAssets.petRef !== providerReferenceImage
                      ? [lockedAssets.petRef]
                      : []),
                  ])
                ).slice(0, 3),
                editMaskImageUrl: input.editMaskImageUrl,
                primaryReferenceLock:
                  referencePlan.usesStoryboardFrames && !lockedAssets && !input.renderReferences,
                requireInputImage:
                  Boolean(input.renderReferences) || referencePlan.usesStoryboardFrames || Boolean(lockedAssets),
              })
            : generateMobileImage(renderedFinalPrompt, {
                ...(moduleImage ? { onMidjourneyTaskAccepted: moduleImage.onMidjourneyTaskAccepted, onProviderTaskAccepted: moduleImage.onProviderTaskAccepted } : {}),
                ...(finalAspectRatio ? { aspectRatio: finalAspectRatio } : {}),
                provider: input.imageProvider ?? "midjourney",
                gptImageModel: input.gptImageModel,
                gptImageQuality: input.gptImageQuality,
                ...injection,
                ...(!compactStoryImage ? {
                  referenceImageUrl: input.referenceImageUrl,
                  referenceIdentityImageUrl: input.referenceIdentityImageUrl,
                  referenceContextImageUrls: input.referenceContextImageUrls,
                } : {}),
              });
        });
        if (result.status === "error" || !result.imageUrl) {
          const providerResultUrl = result.providerResultUrl;
          const providerTaskId = result.providerTaskId?.trim() || "";
          const submissionUncertain =
            result.submissionUncertain === true && !providerTaskId;
          const error = providerResultUrl ? "图片已生成，正在取回并保存到仓库；不会重复购买。" : providerTaskId
            ? (providerTaskId.startsWith("legnext:") ? legnextPendingMessage(result.message) : `图片任务已被 302 受理（任务号 ${providerTaskId}），但结果回传失败（${result.message ?? "暂时无法取得图片"}）。请勿重复提交，稍后恢复或查询该任务。`)
            : submissionUncertain
              ? `图片提交过程中连接中断，未拿到供应商任务号，无法确认上游是否已受理（${result.message ?? "网络连接异常"}）。请先检查候选或服务商后台，再决定是否重试，避免重复付费。`
              : (result.message ?? "图片生成返回空结果");
          // Definite failure (no accepted task, not uncertain): refund every
          // prompt-preparation AI charge of this request, each exactly once.
          if (!providerTaskId && !providerResultUrl && !submissionUncertain) moduleImage?.onDefiniteFailure?.();
          // Table mode, non-module request: hand the accepted receipt to the background worker
          // (query only) so the paid result is fetched into the warehouse instead of being lost.
          const backgroundTask =
            providerTaskId && !moduleImage && !storyboardImage && imageTaskAsyncSubmitEnabled() &&
            ["midjourney", "gpt-image"].includes(input.imageProvider ?? "midjourney")
              ? await registerAcceptedImageTask({
                  userId: ctx.user.id, storyId: input.storyId, provider: input.imageProvider ?? "midjourney",
                  model: input.gptImageModel ?? null, providerTaskId, prompt: renderedFinalPrompt,
                  promptCompilationId: promptCompilationId ?? null, promptBillings: promptBillings.filter(Boolean) as { operationId: string; chargeMinor: number }[],
                }).catch(error => { console.warn("[generateForMobile] background task registration failed", error instanceof Error ? error.message : error); return null; })
              : null;
          const promptRefund =
            !providerTaskId && !providerResultUrl && !submissionUncertain
              ? await refundImagePromptCharges({
                  userId: ctx.user.id,
                  billings: promptBillings,
                  reason: result.message ?? "图片生成失败",
                })
              : null;
          return {
            ...(promptRefund?.refunded ? { promptChargeRefunded: true } : {}),
            status: "error" as const,
            error: backgroundTask ? "图片任务已受理，正在后台生成，完成后自动保存到仓库，请勿重复提交。" : error,
            ...(backgroundTask ? { pending: true, imageTaskId: backgroundTask.id } : {}),
            ...(providerTaskId ? { providerTaskId } : {}),
            ...(providerResultUrl ? { providerResultUrl, recoveryPending:true } : {}),
            ...(providerTaskId && result.errorCode === "timeout_pending" ? { recoveryPending: true } : {}),
            ...(submissionUncertain ? { submissionUncertain: true } : {}),
            ...(!providerTaskId && !providerResultUrl && !submissionUncertain && result.errorCode
              ? { errorCode: result.errorCode }
              : {}),
            ...(!providerTaskId && !providerResultUrl && !submissionUncertain && result.retryAt
              ? { retryAt: result.retryAt }
              : {}),
            // Original provider code/message (sanitized) so the task record keeps it.
            ...(result.providerError ? { providerError: result.providerError } : {}),
          };
        }
        // 写入 generatedImages 表（shotNo 转为字符串，统一表结构）。
        //
        // 一个 MJ turbo 任务原生返回 2×2 四宫格，供应商层已经把四张都下载落盘并放进
        // result.candidates。这里以前只取 result.imageUrl 建一条记录，另外三张就此蒸发：
        // 界面写着「渲染 4 张」、按一个 MJ 任务的价钱收了费，最后只看得到一张。
        // 付过钱的候选必须全部入库。
        const providerCandidates =
          result.candidates && result.candidates.length > 0
            ? result.candidates
            : [
                {
                  imageUrl: result.imageUrl,
                  ...(result.imageKey ? { imageKey: result.imageKey } : {}),
                },
              ];
        const storedImages = moduleImage
          ? await moduleImage.storeCandidates(providerCandidates, { prompt: renderedFinalPrompt, promptCompilationId })
          : [];
        if (!moduleImage) for (const candidate of providerCandidates) {
          storedImages.push(
            await createGeneratedImage({
              projectId: story.projectId ?? null,
              storyId: input.storyId,
              userId: ctx.user.id,
              shotNo: input.previewBatchId ? null : canonicalizeShotNo(input.shotNo),
              shotIdentity: input.previewBatchId ? null : shotIdentity,
              imageKey: candidate.imageKey ?? null,
              imageUrl: candidate.imageUrl,
              prompt: renderedFinalPrompt,
              promptCompilationId,
              generationType: referencePlan.usesStoryboardFrames
                ? "inpaint"
                : "initial",
              parentImageId: input.referenceRevision ? input.renderReferences!.imageIds[0] : input.draftImageId ?? null,
              isCurrent: false,
            })
          );
        }
        let timelinePlacementWarning: string | undefined;
        if (input.conversationShotId) try { await recordShotConversationMedia({
          storyId: input.storyId, userId: ctx.user.id, stableShotId: input.conversationShotId,
          imageIds: storedImages.map(image => image.id), instruction: input.explicitInstruction ?? input.prompt ?? "",
        }); } catch { timelinePlacementWarning = "图片已保存在仓库，镜头对话记录暂未同步"; }
        const image = storedImages[0]!;
        if (input.referenceRevision && shotIdentity && !input.conversationRevision) {
          try {
            const placement = await placeImageRevisionForStory({
              storyId: input.storyId, userId: ctx.user.id,
              sourceImageId: input.renderReferences!.imageIds[0],
              stableShotId: shotIdentity, imageId: image.id,
            });
            if (placement.status === "error") timelinePlacementWarning = placement.error;
            else if (input.shotNo && input.explicitInstruction && requestsStaticSceneChange(input.explicitInstruction)) {
              await persistShotSpatialMemoryToStory(input.storyId, ctx.user.id, {
                stableShotId: shotIdentity, shotNo: input.shotNo,
                ...sceneRevisionFromAdoptedImage({ ...image, prompt: input.explicitInstruction }),
              });
            }
          } catch (error) {
            timelinePlacementWarning = error instanceof Error ? error.message : "图层保存失败";
          }
        }
        // An automatic preview may fill an unconfirmed shot. Adoption requires a user choice.
        if (input.autoSelect && !input.referenceRevision) {
          // 刻意**不**传 adoption：这是生成完自动置为当前，用户从没在候选
          // 之间做过选择。按计划「生成候选、处理中结果和系统审美判断不算采用」，
          // 把它记成采用就会让来信引用一个用户其实没挑过的作品。
          await promoteStoryImageToCurrent({
            userId: ctx.user.id,
            storyId: input.storyId,
            imageId: image.id,
            automaticPreview: true,
            metadata: {
              source: "generate_for_mobile_auto_select",
              shotNo: input.shotNo,
            },
          });
        }
        return {
          status: "ok" as const,
          imageUrl: image.imageUrl,
          imageId: image.id,
          // 这一次任务产出的全部候选（含首张）。调用方据此展示真实张数，
          ...(timelinePlacementWarning ? { timelinePlacementWarning } : {}),
          // 不用再把一张图克隆成四个假候选，也不会把付过钱的三张丢掉。
          candidates: storedImages.map(stored => ({
            imageId: stored.id,
            imageUrl: stored.imageUrl,
          })),
          prompt: renderedFinalPrompt,
          intent: sceneIntent,
          rationale: sceneRationale,
          mode: "final" as const,
        };
      } catch (err) {
        console.error("[generateForMobile] 图片生成失败:", err);
        return {
          status: "error" as const,
          ...((input.imageEditPlanOutput || input.chatImageRemixQuoteId) && storyboardImage && !(err instanceof SourceFrameReadError) ? { submissionUncertain: true } : {}),
          error: err instanceof Error ? err.message : "图片生成失败",
        };
      }
      })();
      return sceneFallbackNotice ? { ...result, sceneFallbackNotice } : result;
      };
      if (!input.moduleTarget && input.shotImageRequestId && (input.bookChatImageIds || input.shotNo != null) &&
          (((input.imageProvider ?? "midjourney") === "midjourney" && !input.referenceRevision) || (input.conversationRevision && input.referenceRevision) || input.imageEditPlanOutput || input.chatImageRemixQuoteId || input.bookChatImageIds) && input.mode !== "draft" && !input.editMaskImageUrl) {
        const story = await getStoryById(input.storyId, ctx.user.id);
        if (!story) throw new TRPCError({ code: "NOT_FOUND", message: "故事不存在" });
        const identity = input.bookChatImageIds ? "book-chat:" + input.shotImageRequestId : shotIdentityForStoryShot(story, input.shotNo);
        if (!identity) throw new TRPCError({ code: "BAD_REQUEST", message: "镜头已变化，请重新打开分镜表" });
        if (input.imageEditPlanOutput && identity !== input.conversationShotId)
          throw new TRPCError({ code: "CONFLICT", message: "镜头顺序已变化，请查看原图的最新报价。" });
        return runStoryboardImageTask({ reviewedOutput: input.imageEditPlanOutput, continueAfterUnknownRequestId: input.costConfirmation?.accepted ? input.costConfirmation.continueAfterUnknownRequestId : undefined, requireNewIntent: input.conversationRevision || Boolean(input.imageEditPlanOutput || input.chatImageRemixQuoteId), storyId: input.storyId, userId: ctx.user.id, shotIdentity: input.previewBatchId ? `preview:${input.previewBatchId}:${identity}` : input.multiFrameSlot ? `${identity}:frame-${input.multiFrameSlot}` : identity, requestId: input.shotImageRequestId }, async render => {
          if (input.imageEditPlanOutput && input.imageProvider === "gpt-image" && await checkReviewedImageBalance() === "insufficient")
            return { status: "error" as const, error: "图片服务商 302 可用余额不足以覆盖本次预估费用，尚未提交渲染。补足后可在这里重新渲染。" };
          const result = await execute(undefined, render);
          return result.status === "ok" ? { ...result, candidates: "candidates" in result ? result.candidates : [{ imageId: result.imageId, imageUrl: result.imageUrl }] } : result;
        });
      }
      if (!input.moduleTarget) return execute();
      if (input.conversationShotId || input.referenceImageUrl || input.referenceIdentityImageUrl || input.referenceContextImageUrls?.length || input.renderReferences || input.mode !== "final" || input.autoSelect || input.shotNo != null || input.referenceRevision || input.editMaskImageUrl || input.remixEdit || input.warehouseTextureSourceId || (input.imageProvider && !["midjourney", "gpt-image"].includes(input.imageProvider))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "模块任务只支持已确认的文字生成图片" });
      }
      return runModuleImageTask({ storyId: input.storyId, userId: ctx.user.id, ...input.moduleTarget,
        creation: { description: input.prompt || input.moduleTarget.expectedText, adjustment: input.moduleTarget.adjustment, previousTaskId: input.moduleTarget.previousTaskId,
          references: { characterImageId: input.moduleTarget.useCharacterReference ? input.moduleTarget.characterImageId : undefined,
            gptCharacterImageIds: input.moduleTarget.gptCharacterImageIds, gptSupportSketch:input.moduleTarget.gptSupportSketch, sourceImageId: input.moduleTarget.sourceImageId,
            sceneDetailImageId: input.moduleTarget.sceneDetailImageId,
            sceneReferenceImageIds: input.moduleTarget.sceneReferenceImageIds ?? (input.moduleTarget.sceneReferenceImageId ? [input.moduleTarget.sceneReferenceImageId] : undefined),
            relatedImageIds: input.moduleTarget.relatedImageIds, continuityImageIds: input.moduleTarget.continuityImageIds, reference: input.moduleTarget.reference, omitFilmStyleImage: input.moduleTarget.omitFilmStyleImage } },
        provider: input.imageProvider === "gpt-image" ? "gpt-image" : "midjourney" }, execute);
    })),

  // recordSignal: 记录用户交互信号（左划/右划/编辑等）
  recordSignal: protectedProcedure
    .input(
      z.object({
        storyId: z.number(),
        imageId: z.number().optional(),
        action: z.enum([
          "swipe_left",
          "swipe_right",
          "edit_start",
          "edit_complete",
        ]),
        metadata: z.record(z.string(), z.unknown()).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (input.imageId != null) {
        const image = await getGeneratedImageById(input.imageId);
        if (
          !image ||
          image.storyId !== input.storyId ||
          (image.userId != null && image.userId !== ctx.user.id)
        ) {
          return { status: "error" as const, error: "图片不存在或无权操作" };
        }
      }
      if (input.action === "swipe_right" && input.imageId != null) {
        const promoted = await promoteStoryImageToCurrent({
          userId: ctx.user.id,
          storyId: input.storyId,
          imageId: input.imageId,
          metadata: input.metadata ?? null,
          // 移动端右滑选中：`swipe_right` 就是用户选择的语义。
          adoption: signalId =>
            imageAdoptionCaptureIfEnabled({
              userId: ctx.user.id,
              storyId: input.storyId,
              imageId: input.imageId!,
              signalId,
              context: { entry: "swipe_right" },
            }),
        });
        if (!promoted) {
          return { status: "error" as const, error: "图片不存在或无权操作" };
        }
        const sceneStory = promoted.image.shotIdentity ? await getStoryById(input.storyId, ctx.user.id) : null;
        const sceneBody = sceneStory?.body as { shots?: unknown[] } | undefined;
        const sceneShot = Array.isArray(sceneBody?.shots) ? sceneBody.shots.find(s => shotIdentityFromShot(s) === promoted.image.shotIdentity) : null;
        if (sceneShot && typeof sceneShot === "object" && "shotNo" in sceneShot && promoted.image.shotIdentity) {
          const sceneShotNo = Number(String(sceneShot.shotNo).replace(/^SH/i, ""));
          if (sceneShotNo > 0) await persistShotSpatialMemoryToStory(input.storyId, ctx.user.id, {
            stableShotId: promoted.image.shotIdentity, shotNo: sceneShotNo, ...sceneRevisionFromAdoptedImage(promoted.image),
          });
        }
        return { id: promoted.signal.id };
      }
      const signal = await createImageSignal({
        userId: ctx.user.id,
        storyId: input.storyId,
        imageId: input.imageId ?? null,
        action: input.action,
        metadata: input.metadata ?? null,
      });
      return { id: signal.id };
    }),

  accountImages: protectedProcedure
    .input(z.object({ before: z.number().int().positive().optional() }))
    .query(({ ctx, input }) => listAccountImages(ctx.user.id, input.before)),

  // storyImages: 获取某个 story 的所有当前图片
  storyImages: protectedProcedure
    .input(z.object({ storyId: z.number() }))
    .query(async ({ ctx, input }) => {
      const assets = await getStoryImageAssets(input.storyId, ctx.user.id);
      return assets
        .filter(asset => asset.kind === "story_frame")
        .filter(asset => asset.assignment === "shot")
        .filter(asset => asset.isPrimary)
        .filter(asset => asset.status !== "rejected")
        .filter(asset => asset.availability !== "missing")
        .map(asset => ({
          id: asset.id,
          projectId: asset.projectId,
          storyId: asset.storyId,
          userId: asset.userId,
          shotNo: asset.canonicalShotNo ?? asset.rawShotNo,
          shotIdentity: asset.shotIdentity,
          imageKey: asset.imageKey,
          imageUrl: asset.imageUrl,
          prompt: asset.prompt,
          parentImageId: asset.parentImageId,
          isCurrent: asset.isCurrent,
          isPrimary: asset.isPrimary,
          selectionSource: asset.selectionSource,
          status: asset.status,
          generationType: asset.generationType,
          maskKey: asset.maskKey,
          createdAt: new Date(asset.createdAt),
        }));
    }),

  chatImageRevisions: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive() }))
    .query(({ ctx, input }) => readChatImageRevisions(input.storyId, ctx.user.id)),

  decideChatImageRevision: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), requestId: z.string().min(1).max(100), kind: z.enum(["keep", "replace"]), imageId: z.number().int().positive().optional() }))
    .mutation(({ ctx, input }) => decideChatImageRevision({ ...input, userId: ctx.user.id })),

  framePaletteQuote: protectedProcedure.input(framePaletteInput)
    .query(({ctx,input})=>quoteFramePaletteEdit({...input,userId:ctx.user.id})),
  framePaletteRender: protectedProcedure.input(framePaletteInput.extend({
    requestId:z.string().uuid(),costConfirmation:z.object({accepted:z.literal(true),estimatedCny:z.number().nonnegative(),fingerprint:z.string().length(64)}),
  })).mutation(({ctx,input})=>renderFramePaletteEdit({...input,userId:ctx.user.id})),

  // 对话里「按图X的颜色改图Y」：本地套色（锁亮度），0 算力，不预占不扣费，结果存为新版本。
  bookPhotoOrigin: protectedProcedure.input(z.object({storyId:z.number().int().positive(),imageId:z.number().int().positive()})).query(async({ctx,input})=>{
    const [image,story]=await Promise.all([getGeneratedImageById(input.imageId),getStoryById(input.storyId,ctx.user.id)]);
    if(!story || image?.userId!==ctx.user.id || image.storyId!==input.storyId) throw new TRPCError({code:"NOT_FOUND"});
    const tasks=jsonRecord(story.body).storyboardImageTasks;
    const matches=(Array.isArray(tasks)?tasks:[]).filter(t=>t?.status==="succeeded" && t.result?.status==="ok" &&
      (t.result.imageId===input.imageId || t.result.candidates?.some((r:{imageId:number})=>r?.imageId===input.imageId)));
    const meta=matches.length===1 ? matches[0].meta : undefined;
    const method=meta?.localGrade ? "本地图片处理，0 算力" : meta?.imageModel || (meta?.provider==="gpt-image" ? "GPT Image（旧回执未记录具体型号）" : meta?.provider);
    return {method:typeof method==="string" ? method : null,parent:image.parentImageId};
  }),
  transferImageColor: protectedProcedure
    .input(z.object({
      restoreDetails: detailRegions.optional(),
      photoRetouch: photoRetouchSchema.optional(),
      storyId: z.number().int().positive(),
      requestId: z.string().min(8).max(64),
      bookCandidate: z.boolean().optional(),
      matchTone: z.union([z.boolean(),z.enum(["continuity","ink"])]).optional(),
      referenceImageIds: z.array(z.number().int().positive()).min(1).max(8).optional(),
      instruction: z.string().min(1).max(500),
      source: z.union([z.object({ imageId: z.number().int().positive() }).strict(), z.object({ shotNo: z.number().int().positive() }).strict()]),
      targets: z.array(z.union([z.object({ imageId: z.number().int().positive() }).strict(), z.object({ shotNo: z.number().int().positive() }).strict()]))
        .min(1).max(COLOR_TRANSFER_MAX_TARGETS),
    }))
    .mutation(({ ctx, input }) => transferStoryImageColor({ ...input, userId: ctx.user.id })),

  // 对话里「只调亮度」（图片）：亮度贴近参考图，色相锁死、HSL 饱和度不变；中档/全档候选并排，0 算力，不自动替换。
  gradeImageLuminance: protectedProcedure
    .input(z.object({
      bookCandidate: z.literal(true).optional(),
      storyId: z.number().int().positive(),
      requestId: z.string().min(8).max(64),
      instruction: z.string().min(1).max(500),
      reference: z.union([z.object({ imageId: z.number().int().positive() }).strict(), z.object({ shotNo: z.number().int().positive() }).strict()]).optional(),
      targets: z.array(z.union([z.object({ imageId: z.number().int().positive() }).strict(), z.object({ shotNo: z.number().int().positive() }).strict()]))
        .min(1).max(COLOR_TRANSFER_MAX_TARGETS),
      strengths: z.array(z.enum(["mid", "full"])).max(2).default(["mid", "full"]),
    }))
    .mutation(({ ctx, input }) => gradeStoryImageLuminance({ ...input, userId: ctx.user.id })),

  // 对话里「视频只调亮度」：整片固定曲线（ffmpeg lut3d），存为同镜头的新 Take，0 算力，原 Take 不动，不自动放入。
  gradeVideoLuminance: protectedProcedure
    .input(z.object({
      storyId: z.number().int().positive(),
      requestId: z.string().min(8).max(64),
      takeId: z.number().int().positive().optional(),
      shotNo: z.number().int().positive().optional(),
      referenceImageId: z.number().int().positive().optional(),
      strength: z.enum(["mid", "full"]),
    }).refine(input => input.takeId != null || input.shotNo != null, { message: "请指定视频 Take 或镜号" }))
    .mutation(({ ctx, input }) => gradeVideoLuminance({ ...input, userId: ctx.user.id })),

  /** 免费：视频分时段、按对象（森林）微调亮度，色相和饱和度不变；前段原样拷贝并逐帧校验。 */
  gradeVideoRegion: protectedProcedure
    .input(z.object({
      storyId: z.number().int().positive(),
      requestId: z.string().min(8).max(64),
      takeId: z.number().int().positive().optional(),
      shotNo: z.number().int().positive().optional(),
      subject: z.enum(["forest"]),
      window: z.union([z.enum(["second-half", "first-half", "whole"]), z.object({ startSec: z.number().min(0), endSec: z.number().positive() })]),
      deltaL: z.number().min(1).max(12),
      protectHighlights: z.boolean().default(true),
      instruction: z.string().max(500).default(""),
    }).refine(input => input.takeId != null || input.shotNo != null, { message: "请指定视频 Take 或镜号" }))
    .mutation(({ ctx, input }) => gradeVideoRegion({ ...input, userId: ctx.user.id })),

  /** 免费：「森林…，最后云层…」按内容找本镜图片，只读本机图片算颜色特征，不调模型、不写库。 */
  proposeShotContentEdit: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), stableShotId: z.string().min(1).max(128), text: z.string().min(1).max(300) }))
    .mutation(({ ctx, input }) => proposeShotContentEdit({ ...input, userId: ctx.user.id })),

  proposeWholeFilmDialogue: protectedProcedure
    .input(
      z.object({
        storyId: z.number().int().positive(),
        instruction: z.string().trim().min(1).max(1000),
        focus: z
          .object({
            stableShotId: z.string().min(1).max(240).optional(),
            shotNo: z.number().int().positive().optional(),
            timeSec: z.number().min(0).optional(),
            rangeStartSec: z.number().min(0).optional(),
            rangeEndSec: z.number().min(0).optional(),
            selectedText: z.string().max(400).optional(),
          })
          .optional(),
        conversationContext: z
          .array(
            z.object({
              role: z.enum(["user", "assistant"]),
              content: z.string().max(1000),
            })
          )
          .max(6)
          .optional(),
      })
    )
    .mutation(({ ctx, input }) => proposeWholeFilmDialogue({ ...input, userId: ctx.user.id })),

  proposeSceneVisualPlan: protectedProcedure
    .input(
      z.object({
        storyId: z.number().int().positive(),
        stableShotId: z.string().min(1).max(240).optional(),
        timelineFrame: z.number().int().min(0).optional(),
        referenceImageIds: z.array(z.number().int().positive()).max(4).optional(),
        instruction: z.string().trim().min(1).max(1000),
      })
    )
    .mutation(({ ctx, input }) =>
      proposeSceneVisualPlan({ ...input, userId: ctx.user.id })
    ),

  proposeSceneVideoPlan: protectedProcedure
    .input(
      z.object({
        storyId: z.number().int().positive(),
        stableShotId: z.string().min(1).max(240),
        selectedImageId: z.number().int().positive(),
        endImageId: z.number().int().positive().nullable().optional(),
        referenceImageIds: z.array(z.number().int().positive()).max(4).optional(),
        frameDescriptions: z
          .array(
            z.object({
              imageId: z.number().int().positive(),
              label: z.string().max(80).optional(),
              description: z.string().max(800),
            })
          )
          .max(8)
          .optional(),
        instruction: z.string().trim().min(1).max(1000),
        visualSummary: z.string().max(2000).optional(),
        durationSec: z.number().int().min(2).max(45).optional(),
        renderMode: z.enum(["wan-2.7", "economy", "kling-4.5-480p", "kling-4.5-1080p"]).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      proposeSceneVideoPlan({ ...input, userId: ctx.user.id })
    ),

  renumberShotsByTimeline: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive() }))
    .mutation(({ ctx, input }) =>
      renumberShotsByTimeline({ storyId: input.storyId, userId: ctx.user.id })
    ),

  /** 只计算：对话付费步骤附带的小额 LLM 费用上限（与实扣同一算法）。 */
  quoteChatLlm: protectedProcedure
    .input(z.object({ steps: z.array(z.object({ step: z.enum(["vision-read", "video-director", "prompt-rewrite"]), count: z.number().int().min(0).max(8) })).min(1).max(3) }))
    .query(({ input }) => quoteChatLlmSteps(input.steps)),

  /** 免费：AI 改图结果旁边追加「只调亮度」候选（中档/全档），不替换任何图。幂等。 */
  attachLuminanceCandidates: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive(), requestId: z.string().min(1).max(100) }))
    .mutation(({ ctx, input }) => attachLuminanceCandidates({ storyId: input.storyId, userId: ctx.user.id, revisionRequestId: input.requestId })),

  pendingStoryboardImages: protectedProcedure
    .input(z.object({ storyId: z.number() }))
    .query(({ ctx, input }) => pendingStoryboardImageTasks(input.storyId, ctx.user.id)),

  recoverStoryboardImage: protectedProcedure
    .input(z.object({ storyId: z.number(), requestId: z.string().min(1).max(100) }))
    .mutation(({ ctx, input }) => recoverStoryboardImageTask(input.storyId, ctx.user.id, input.requestId)),

  // deleteShotImage: 删除某张图片，释放 primary 给下一张
  deleteShotImage: protectedProcedure
    .input(z.object({ imageId: z.number(), storyId: z.number(), keepInWarehouse: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const [image, story] = await Promise.all([
        getGeneratedImageById(input.imageId),
        getStoryById(input.storyId, ctx.user.id),
      ]);
      if (
        !image ||
        !story ||
        image.storyId !== input.storyId ||
        (image.userId != null && image.userId !== ctx.user.id)
      ) {
        return { status: "error" as const, error: "图片不存在或无权操作" };
      }
      if (input.keepInWarehouse) await detachGeneratedImageFromShot(input.imageId, input.storyId, ctx.user.id);
      else await deleteGeneratedImage(input.imageId, ctx.user.id);

      const body =
        story.body && typeof story.body === "object"
          ? (story.body as Record<string, unknown>)
          : {};
      let removedPromptRunReference = false;
      const shots = Array.isArray(body.shots)
        ? body.shots.map(rawShot => {
            if (!rawShot || typeof rawShot !== "object") return rawShot;
            const shot = rawShot as Record<string, unknown>;
            if (
              !shot.promptRun ||
              typeof shot.promptRun !== "object" ||
              Array.isArray(shot.promptRun)
            ) {
              return rawShot;
            }
            const promptRun = shot.promptRun as Record<string, unknown>;
            if (promptRun.imageId !== input.imageId) return rawShot;
            const {
              imageId: _imageId,
              imageUrl: _imageUrl,
              ...rest
            } = promptRun;
            removedPromptRunReference = true;
            return { ...shot, promptRun: rest };
          })
        : [];
      const previousMobileImages = Array.isArray(body.mobileImages)
        ? body.mobileImages
        : null;
      const mobileImages = previousMobileImages
        ? previousMobileImages.filter(rawImage => {
            if (!rawImage || typeof rawImage !== "object") return true;
            return (rawImage as Record<string, unknown>).id !== input.imageId;
          })
        : body.mobileImages;
      const removedMobileImage =
        previousMobileImages != null &&
        Array.isArray(mobileImages) &&
        mobileImages.length !== previousMobileImages.length;
      if (removedPromptRunReference || removedMobileImage) {
        try {
          await persistPreparedStoryBody({
            storyId: story.id,
            userId: ctx.user.id,
            expectedRevision: getStoryRevision(story.body),
            body: prepareStoryBody(
              { ...body, shots, mobileImages },
              getStoryRevision(story.body) + 1,
              story.body
            ),
          });
        } catch (error) {
          if (!(error instanceof StoryBodyRevisionConflictError)) throw error;
        }
      }

      const assets = await getStoryImageAssets(input.storyId, ctx.user.id);
      return {
        status: "ok" as const,
        images: assets
          .filter(a => a.kind === "story_frame" && a.assignment === "shot")
          .map(a => ({
            id: a.id,
            imageUrl: a.imageUrl,
            prompt: a.prompt,
            shotNo: a.canonicalShotNo ?? a.rawShotNo,
            isPrimary: a.isPrimary,
            status: a.status,
            createdAt: new Date(a.createdAt),
          })),
      };
    }),

  // 抽帧轨只允许删除由时间线抽帧流程持久化的图片。单独设入口，避免前端
  // 菜单或被篡改的请求把普通镜头主图当成抽帧删除。
  deleteExtractedFrame: protectedProcedure
    .input(
      z.object({ imageId: z.number().int().positive(), storyId: z.number() })
    )
    .mutation(async ({ ctx, input }) => {
      const [image, story] = await Promise.all([
        getGeneratedImageById(input.imageId),
        getStoryById(input.storyId, ctx.user.id),
      ]);
      if (
        !image ||
        !story ||
        image.storyId !== input.storyId ||
        image.userId !== ctx.user.id
      ) {
        return { status: "error" as const, error: "抽帧不存在或无权操作" };
      }
      if (extractedFrameTimeMs(image.prompt) == null) {
        return { status: "error" as const, error: "这张图片不是时间线抽帧" };
      }

      await deleteGeneratedImage(input.imageId, ctx.user.id);
      return { status: "ok" as const, imageId: input.imageId };
    }),

  planShotImageDrafts: protectedProcedure
    .input(
      z.object({
        storyId: z.number().int().positive(),
        stableShotId: z.string().optional(),
        shotNo: z.number().int().positive().optional(),
        userIdea: z.string().max(3000).optional(),
        referenceImageIds: z.array(z.number().int().positive()).max(4).optional(),
        language: z.string().optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      planShotImageDraftsForStory({ ...input, userId: ctx.user.id })
    ),

  extractImageText: protectedProcedure
    .input(
      z.object({
        storyId: z.number().int().positive(),
        imageId: z.number().int().positive(),
        rotationDeg: z.number().finite().min(-3600).max(3600).default(0),
      })
    )
    .mutation(async ({ ctx, input }) =>
      extractImageText({ ...input, userId: ctx.user.id })
    ),

  storyVideoAssets: protectedProcedure
    .input(z.object({ storyId: z.number() }))
    .query(async ({ ctx, input }) => {
      return getStoryVideoAssets(input.storyId, ctx.user.id);
    }),

  storyMaterialState: protectedProcedure
    .input(z.object({ storyId: z.number() }))
    .query(async ({ ctx, input }) => {
      const state = await getStoryMaterialState(input.storyId, ctx.user.id);
      if (!state) return state;
      return {
        ...state,
        timeline: stripHeavyTimelineExtensions(state.timeline),
      };
    }),

  storyVideoEditHistory: protectedProcedure
    .input(z.object({ storyId: z.number() }))
    .query(async ({ ctx, input }) => {
      const timeline = await getStoryTimeline(input.storyId, ctx.user.id);
      return {
        videoEditHistory: timeline?.extensions?.videoEditHistory ?? null,
      };
    }),
});
