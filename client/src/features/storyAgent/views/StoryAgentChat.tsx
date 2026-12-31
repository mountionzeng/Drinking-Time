import { ShotTextTrials } from "./ShotTextTrials";
import { chatPrintCleanupRequest } from "@shared/printCleanup";
import {
  parseGapFillIntent,
  parseShotPaceEdit,
  parseTimestampBridgeEdit,
} from "@shared/timelineChatIntents";
import { detectTimelineVisualGaps } from "@shared/timelineVisualGaps";
import { resolveVideoImageShotPlacement } from "@shared/timelineImagePlacement";
import { getPendingSfxGenQuote, isSfxGenCancel, isSfxGenConfirm } from "@/features/creationEditor/timelineMedia/sfxRegenChatStore";
import {
  getPendingMusicRegenQuote,
  getPendingNarrationRegenQuote,
  isMusicRegenCancel,
  isMusicRegenConfirm,
  isNarrationRegenConfirm,
} from "@/features/creationEditor/timelineMedia/musicRegenChatStore";
import { storyboardSequenceRequest, storyboardSequenceShotNumber } from "@shared/bookStoryboardSequence";
import { bookPropStop } from "@shared/bookPropStop";
import { readVisibleStoryboardSequence } from "../../publishingAlbum/BookStoryboardSequence";
import { shotTextTrialIntent } from "@shared/shotTextTrial";
import { useTimelineFeedbackLocation } from "../useTimelineFeedbackLocation";
import { focusFeedbackQuote, isFeedbackQuote, locateTimelineFeedback } from "../timelineFeedbackLocation";
import { keyframeGroupEdit } from "../keyframeGroupEdit";
import { KeyframePlanDisclosure } from "./KeyframePlanDisclosure";
import { shotKeyframeBeats, keyframeChatTurns, orderedKeyframeRefs, reviewedKeyframeTarget, openKeyframeReview, keyframeApproval, matchingKeyframeReview } from "../shotKeyframeBrief";
import { ChatComposerDock } from "./ChatComposerDock";
import { prepareKeyframeScan, scannedEditPlan } from "../keyframeRegionScan";
import { ChatImageRegionHover } from "./ChatImageRegionHover";
import { chatPictureParts, pictureRegionLabel, pictureRegionNote, withoutPictureRegionNotes, type PictureRegion } from "@shared/chatPictureRegion";
import { InlineChatComposer, type InlineChatComposerHandle } from "./InlineChatComposer";
import { useBookImageDrag } from "./bookImageDrag";
import { ShotImageNames, resolveShotImageMentions } from "./shotImageNames";
import { composerImages, type ComposerImage } from "./imageGenerationDraft";
import { getRememberedFrameSeekDetail, seekChatReference } from "@/features/creationEditor/frameNavigation";
import { TIMELINE_FPS } from "@shared/timelineViewport";
import { ChatImageReferenceChip } from "./ChatImageReferenceChip";
import { ChatPhotoPreview } from "./ChatPhotoPreview";
import { StoryPictureReply } from "./StoryPictureReply";
import { asksForStoryPictures, recalledShotNumber } from "@shared/pictureRecall";
import { ChatVideoCuePlan } from "./ChatVideoCuePlan";
import { cueReplyId, cueReferences, cueTarget, currentCueTurn, requestsVideoCues, reviewTakeId, priorObjectOrigin, originLine } from "../videoCueDraft";
import { NextShotDraftButton } from "./NextShotDraftButton";
import { useLocalVideoFeedback } from "../useLocalVideoFeedback";
import { isWarehouseVideoReference, WarehouseVideoReference } from "./WarehouseVideoReference";
import { ReviewFrameVideo } from "./ReviewFrameVideo";
import { localNotePrefix, localReplyPrefix, looksLikeVideoFeedback, sameVideoDirection, startingLocalFeedback } from "@shared/localVideoFeedback";
import { VideoTakeChatReview } from "./VideoTakeChatReview";
import { VideoFeedbackActivity } from "./VideoFeedbackActivity";
import { feedbackActivityId, isFeedbackActivityId } from "@shared/videoFeedbackActivity";
import { ChatImageEditBatch } from './ChatImageEditBatch';
import { SourceReviewedPlanCard as ChatImageEditPlanCard } from './SourceReviewedPlanCard';
import { imageEditPlanQuote, createChatImageEditPlan, localEraseReceiptId, imageEditPlanReply, imageEditPlanOutput, confirmedImageEditPlanId, adjustedImageEditPlanId } from '@shared/chatImageEditPlan';
import { imageEditGenerationError, type ImageEditPurchase } from '../imageEditPurchase';
import { isImageObjectRemoval } from '@shared/imageObjectRemoval';
import { hasInlineChatImages, inlineChatImageIds, inlineImageToken } from "@shared/inlineChatImages";
import { bookInlinePicturePlan, bookInlineWords, bookMentionText } from "../bookInlinePictures";
import { bookPhotoIntent, crossShotPhotoQuote, destinationPicture, keepQuotedPhotoStyle, localPhotoRequest, paletteFrame, photoReferences } from "../bookPhotoConversation";
import { bookRelightReference, compileInlineChatDraft, continueInlineImageEdit, referenceWarehouseSelection, selectedRegionReply } from "../inlineChatDraft";
import { readWarehouseChatSelection } from "@/features/creationEditor/warehouseChatSelection";
import { estimateStoryboardMaskedEditCost } from "@shared/imageRenderCost";
import { useStudioDraftState } from "../studioDraftState";
import { trpc } from "@/lib/trpc";
import { isStudioAssistantRequest, studioConfirmation } from "@shared/studioAssistant";
import { FrameReviewRecovery } from "./FrameReviewRecovery";
import { cloudShapeDecision, isCloudAppearanceEdit, isFrameRegionChat, isFrameRegionReviewImage, latestFrameRegionReview, regionReviewDecision, regionInheritanceDecision } from "@shared/frameRegionReview";
import { useFrameRegionReviewChat } from "../useFrameRegionReviewChat";
import { ChatFrameRegionReview } from "./ChatFrameRegionReview";
import { usePausedFrameChat } from "../usePausedFrameChat";
import { useShotSplitChat } from "../useShotSplitChat";
import { useShotContentChat } from "../useShotContentChat";
import { warehouseFileChatIds, warehouseFileChatRequest, WAREHOUSE_FILE_CHAT_EVENT } from "@shared/warehouseFiles";
import { parseVisualUnderstandingChat } from "@shared/visualEditUnderstanding";
import { explicitReferenceShotNumber, isFrameReferenceChat, usesPausedFrame } from "@shared/chatFrameReference";
import { ChatFrameReferences } from "./ChatFrameReferences";
import { parseCreationEmotionChat } from "@shared/creationEmotionChat";
import { WarehouseCompletionNotice } from "@/features/creationEditor/views/WarehouseShotGroups";
import { openShotWarehouse, shotExplicitImageIds, syncWarehouseShot } from "@/features/creationEditor/warehouseShotMedia";
import { conversationWarehouseShot, isShotConversationNavigation, shotConversationMessages, shotConversationSelection, resolveConversationShot, hasConversationShotReference, isShotConversationQuestion } from "../shotConversation";
import { inferImageEditTargetShot } from "../inferImageEditTargetShot";
import { buildShotProgressSummary } from "../shotProgressSummary";
import { focusShotChat, SHOT_CHAT_FOCUS_EVENT } from "../shotChatFocus";
import { recoverConversationTarget } from "../conversationTargetRecovery";
import { parseImageRevisionDecision } from "@shared/chatImageRevision";
import { bookPairPaletteIntent, parseColorTransferIntent, resolveColorTransferRefs } from "@shared/colorTransferIntent";
import { bookPictureLabel, locateBookImage, nextBookPicture, nextBookPictureRequest, useBookPictureFocus } from "@/features/publishingAlbum/bookPictureNavigation";
import { parseLuminanceGradeIntent } from "@shared/luminanceGradeIntent";
import { parseRegionalGradeIntent } from "@shared/regionalGradeIntent";
import { ChatImageRevisionGallery, ChatImageRevisionCards } from "./ChatImageRevisionGallery";
import { chatRevisionSlots } from "../chatRevisionOrder";
import { parseArtSystemChat } from "@shared/artSystemChat";
import { parseArtPreviewChat } from "@shared/artPreview";
import { useDialogueHookPipeline } from "../useDialogueHookPipeline";
import { computeNextPlaybackRate } from "../shotSpeedChat";
import {
  extractExplicitTargetShotNo,
  extractInlineImageRefIds,
  stripInlineImageRefTokens,
} from "../sceneVisualHook";
import {
  classifyStoryChatIntent,
  type StoryChatIntentDecision,
} from "../storyChatIntentRouter";
import { useSceneVisualHook } from "../useSceneVisualHook";
import {
  buildShortFilmProgressionPlan,
  type CompletedShotReceipt,
  type ShortFilmNextAction,
} from "../shortFilmProgression";
import { ShortFilmProgressionCard } from "./ShortFilmProgressionCard";
import { readFeedbackClock } from "../timelineFeedbackLocation";
import { useVideoStartMessage } from "@/features/bookVideo/useVideoStartMessage";
import { bookPicturePlacementRequest, receiptPictureShot, useBookPictureChat } from "../useBookPictureChat";
import { parseBookCharacterMerge } from "@shared/bookCharacters";
import { ShotPictureVersions } from "../../publishingAlbum/ShotPictureVersions";
import { storySpineStore } from "../spine/storySpine";
import { useBookVideoWorkspace } from "@/features/bookVideo/BookVideoWorkspace";
import { parseSoundChat } from "@shared/soundChat";
import { parseVisualProductionChat, usesSelectedImageRevision } from "@shared/visualProductionChat";
import { BookImportMaterials } from "@/features/bookVideo/BookImportMaterials";
import { mediaChatQuestionStore, answerMediaChatQuestion, cancelMediaChatSession } from "../mediaChatSession";
import { selectionBelongsToStory } from "../selectionStoryScope";
import { useUiText as useDesktopUiText, useUiLanguage } from "@/features/uiLanguage/UiLanguage";
import { findReviewImageFrame, frameLocationLabel } from "../frameRegionPresentation";
import { focusWarehouseConversation, useWarehouseConversationFocus } from "@/features/creationEditor/warehouseConversationFocus";
import { BookVideoChat, type BookVideoChatHandle } from "@/features/bookVideo/BookVideoChat";
import { useBookVideoSession } from "@/features/bookVideo/bookVideoSession";
import { bookImageRatioRequest } from "@shared/bookImageFrame";
import { bookExposureGradeIntent, bookExposureIntent } from "@shared/bookExposure";
import { answerProductionQuestion, bookTailPlanRequest, bookVideoFrameChoices, listenForProductionTurns, recordBookProductionTurn, sendBookTailPlan, visibleBookProductionMessage } from "../../publishingAlbum/bookProductionChat";
import { bookPictureLightingRequest, resolveBookPictureLighting, nextBookShotAfterTake } from "../../publishingAlbum/bookPictureRevisionRequest";
import { BookCutNextShot } from "../../publishingAlbum/BookCutNextShot";
import { requestedShotFilms } from "@shared/bookShotFilm";
import { InterruptedTurnReply } from "../InterruptedTurnReply";
import { BookShotFilmReply } from "../../publishingAlbum/BookShotFilmReply";
import { sendShotSoundChat } from "../../bookVideo/shotSoundChat";
import { BookSelectedVideoPlan, CompletedBookVideo, isBookSelectedVideoRequest, selectedBookVideoResults } from "../../publishingAlbum/BookSelectedVideoPlan";
import { BookRenderAdoption } from "../../publishingAlbum/BookRenderAdoption";
import { bookVideoCards, bookVideoChange, bookChangeReplyId, bookToneThenMotion } from "../../publishingAlbum/bookVideoChanges";
import { prepareBookToneMotion } from "../../publishingAlbum/bookToneMotionPlan";
import { previousPaletteRequest, matchPreviousBookColors } from "../../publishingAlbum/bookPreviousPalette";
import { BookCutReceipt, bookCutReceipt, bookCutRevisionReply } from "../../publishingAlbum/BookCutReceipt";
import { BookMediaChat, type BookMediaChatHandle } from "@/features/publishingAlbum/BookMediaChat";
import { useBookMediaSession } from "@/features/publishingAlbum/bookMediaSession";
import { BookImageNextStep, bookImageNextReply, bookImageQuestion, currentBookImageOffer } from "@/features/publishingAlbum/BookImageNextStep";
import { videoFramesFromBookPicture } from "@/features/publishingAlbum/bookVideoFrames";
import { bookVideoShotId } from "@shared/warehouseVideoSequence";
import { shotOutputSource } from "@shared/bookShotActions";
import { useBookModuleActions } from '@/features/publishingAlbum/bookModuleActions';
import { bookPictureAddRequest, bookPictureSplitRequest } from "@shared/bookShotActions";
import { mentionedShotNo } from "@shared/storyCreativeMemory";
import { useBookImageCompositionSession } from '@/features/publishingAlbum/bookImageCompositionSession';
import { type BookImageCompositionHandle } from '@/features/publishingAlbum/BookImageCompositionChat';
import { BookImageCompositionHistory } from '@/features/publishingAlbum/BookImageCompositionHistory';
import { isBookImageCreationIntent } from '@shared/bookImageComposition';
import { BookRewriteButton } from '@/features/publishingAlbum/BookRewriteButton';
import { isInlineBookRewrite } from '@shared/bookRewrite';
import { bookRewriteChatSnapshot } from '@/features/publishingAlbum/bookRewriteChat';
import { useContext } from "react";
import { useIsMutating, useMutationState } from "@tanstack/react-query";
import { DesktopStoryMenuContext } from "@/app/shell/DesktopStoryMenuContext";
import StoryLogoMenu from "@/app/shell/StoryLogoMenu";
import { creativeVersionIntent } from "@shared/creativeVersionIntent";
/**
 * StoryAgentChat — Conversational guide that surfaces specific, sensory
 * memories and condenses them into story cards.
 *
 * Sits in the DROP ZONE slot of the analysis page.
 */
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  useMemo,
  useCallback,
  type KeyboardEvent,
  type DragEvent,
} from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTwoImageChat } from "../useTwoImageChat";
import { asksForPortraitCorrection, asksForTwoImageOutputs, bookBackgroundEdit, bookFrameEdit, bookPortraitEdit, bookPortraitSources, bookStyleEdit, isBookImageToneEdit, pictureSlot, rejectsBothImageCandidates, requestsBookStyleMatch, selectedImageFrameRole, twoImageInstruction, twoImageReply } from "../twoImageChat";
import { bookCastPortraits, pictureCastKey } from "@shared/bookCharacters";
import { formatComputeQuote } from "@shared/computeMoney";
import { isPhotoSaveOnlyReply, PHOTO_EXTRACTION_QUESTION } from "@shared/photoExtraction";
import { chatPhotoSubmissionAction, isVideoImageEditRequest } from "../chatMediaAttachments";
import {
  Send,
  Sparkles,
  RefreshCcw,
  Loader2,
  ChevronLeft,
  X,
  Image as ImageIcon,
  UploadCloud,
  Video,
  Cloud,
  Check,
  Copy,
  Link2,
  Pencil,
  RotateCw,
  ScanText,
} from "lucide-react";
import { toast } from "sonner";
import { useOptionalCreationEditor } from "@/features/creationEditor/CreationEditorContext";
import type { StoryImageMaterialAdvice } from "@/features/creationEditor/types";
import {
  useStoryAgentActions,
  type StoryboardImageRerenderResult,
} from "@/features/storyAgent/StoryAgentContext";
import { useStoryAgentChatSlice } from "@/features/storyAgent/spine/selectors";
import StoryCoverThumbnail from "./StoryCoverThumbnail";
import ChatAssistantAvatar from "./ChatAssistantAvatar";
import { ChatCompanionStatus } from "./ChatCompanionStatus";
import { scrollToLatestChatTurn } from "../chatMessageScroll";
import StoryChatContents, { type ChatDirectoryTarget } from "./StoryChatContents";
import { useDesktopChatQueue } from "../useDesktopChatQueue";
import { useDesktopWritingSession } from "@/features/writingCompanion/desktopWritingSession";
import { layoutModuleLabel } from "@shared/layoutModuleContext";
import { LayoutMemoryDetails } from "@/features/publishingAlbum/LayoutMemoryDetails";
import { useStorySpine } from "../spine/storySpine";
import { TextDraftVersions } from "@/features/publishingDraft/TextDraftVersions";
import { OPEN_BOOK_SHARE_SETTINGS, StudioCreateMenu, STUDIO_CREATE_EVENT } from "@/features/publishingDraft/StudioCreateMenu";
import { stripAssistantReasoning } from "@shared/assistantReplyText";
import { requestMemoryCard } from "@/features/memoryWarehouse/memoryWarehouseEvents";
import {
  displayAssistantName,
  type ChatMessage,
  type StoryboardImageRerenderActionReference,
} from "@/features/storyAgent/types";
import { useNayin } from "@/features/nayin/NayinContext";
import EmotiveWuxingIcon from "@/features/nayin/views/EmotiveWuxingIcon";
import { useVoiceInput } from "@/features/storyAgent/hooks/useVoiceInput";
import { ChatVoiceOptions } from "./ChatVoiceOptions";
import { ChatComposerTools } from "./ChatComposerTools";
import { formatBytes, optimizeImageForUpload } from "@/lib/imageUpload";
import PublishingPlatformPicker from "@/features/publishingDraft/PublishingPlatformPicker";
import StoryJobIntakePrompt, { getJobIntakeStep } from "./StoryJobIntakePrompt";
import SelectionContextCard from "./SelectionContextCard";
import { ShotChatInspector } from "./ShotChatInspector";
import ChatImageRemixTray from "./ChatImageRemixTray";
import { ChatImageEditRecovery } from './ChatImageEditRecovery';
import { failedImageEditRecovery, quotedImageEditRecovery, recoveredImageEditQuoteMessages } from '../failedImageEditRecovery';
import type { PhotoAssetRequest } from "./ChatPhotoAssets";
import AssetSwapProposalCard from "./AssetSwapProposalCard";
import { useAssetSwapProposal } from "../useAssetSwapProposal";
import { prepareMountedBook } from "@/features/bookVideo/bookPreparation";
import { bookManuscriptModules } from "@shared/bookShotDocument";
import { rememberStoryboardScenes } from "../useStoryboardScenes";
import { isBlankShotTemplate, listsWholeStoryboard, sceneOutlineViewRequest } from "@shared/bookShotFormat";
import { initialPurposeQuestion, isPurposeReply, requestsStoryFilm, startsCreativeConversation } from "@shared/creativeConversation";
import { VisualIntentChoices } from "./VisualIntentChoices";
import { workFormatIntent, type WorkFormat } from "@shared/workFormatIntent";
import { confirmedStoryboardPlan, trialChatAction, trialChoice, readingComparison, comparisonIntent, comparisonPair, pictureOnlyQuestion, pictureFollowup, requestsWrittenStoryboard, requestsWholeStoryboardRewrite } from "@shared/storyboardTrial";
import { openReading, selectedReading, selectedBookVersion } from "../../publishingDraft/readingTrialSelection";
import { FilmVersionDraft } from "@/features/publishingDraft/FilmVersionDraft";
import { useCreationFlowChat } from "../useCreationFlowChat";
import {
  bookDraftImageEvent,
  chatImageRefsStore,
  notifyBookDraftImage,
  useChatImageRefs,
} from "../chatImageRefsStore";
import { storyboardFrameRoleGenerationParams, storyboardShotFrameImages } from "./storyboardReviewModel";
import { explicitImageFrameRole, resolveExplicitFrameRole } from "../chatFrameRole";
import { useChatImageRemix } from "../useChatImageRemix";
import { routeSelectionSubmission } from "../selectionSubmissionRouter";
import { selectionReadiness } from "@shared/selectionContext";
import EditingTransitionCandidateCard from "../components/EditingTransitionCandidateCard";
import {
  loadStoryConversationDraft,
  saveStoryConversationDraft,
} from "../storyConversationStore";
import { tokenizeChatMessageText } from "../chatMessageFormat";
import { BookFormattedText } from "@/features/publishingAlbum/BookMathText";
import type { StoryIntent } from "../intentTypes";
import {
  defaultPublishingNarrativeIntent,
  hasPersistedPublishingVersion,
} from "@shared/publishingDraft";
import {
  PublishingIntentProposalDialog,
  publishingNarrativeIntentFromStoryIntent,
} from "@/features/publishingDraft/PublishingIntentProposalDialog";
import { displayShotCode } from "@shared/shotIdentity";
import {
  buildImportedImageRefs,
  buildImportedMediaPrompt,
  chatMediaFileKey,
  chatMediaKind,
  inferChatMediaMime,
  isImportedImageGenerationRequest,
  isPhotoAssetRequest,
  extractImportedPhotoFeatures,
  MAX_CHAT_MEDIA_ATTACHMENTS,
  readChatMediaBase64,
  selectChatMediaFiles,
  type ImportedChatMedia,
  type PendingChatMedia,
} from "../chatMediaAttachments";
import {
  parseChatImageLocalEditInstruction,
  rotateTimelineImage180,
} from "../chatImageLocalEdit";
import { DEFAULT_TIMELINE_TRANSFORM } from "@shared/storyMaterial";
import { SoundDirectorQuestionCard } from "@/features/creationEditor/soundDirector/SoundDirectorQuestionCard";
import { SoundPlanTable } from "@/features/creationEditor/soundDirector/SoundPlanTable";
import {
  shouldRouteChatToSoundDirector,
  useStorySoundDirector,
} from "@/features/creationEditor/soundDirector/useStorySoundDirector";

type OpenCreationChatDetail = {
  imageId?: number;
  stableShotId?: string | null;
  storyId?: number;
  draftMessage?: string;
  preserveSelection?: boolean;
  autoSubmit?: boolean;
  focusComposer?: boolean;
  followLatest?: boolean;
};

type MaterialAdvice = StoryImageMaterialAdvice;

type ChatVisionPreview = {
  base64: string;
  mimeType: string;
};

function waitForMediaEvent(
  target: HTMLMediaElement,
  eventName: "loadeddata" | "seeked",
  timeoutMs = 6_000
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("视频首帧读取超时"));
    }, timeoutMs);
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(eventName, onReady);
      target.removeEventListener("error", onError);
    };
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("视频首帧读取失败"));
    };
    target.addEventListener(eventName, onReady, { once: true });
    target.addEventListener("error", onError, { once: true });
  });
}

async function prepareChatVisionPreview(
  attachment: PendingChatMedia
): Promise<ChatVisionPreview | null> {
  if (attachment.kind === "image") {
    const upload = await optimizeImageForUpload(attachment.file, {
      profile: "chat",
    });
    return { base64: upload.base64, mimeType: upload.mimeType };
  }

  if (attachment.kind === "file") return null;
  const sourceUrl = URL.createObjectURL(attachment.file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = sourceUrl;
  try {
    await waitForMediaEvent(video, "loadeddata");
    const seekTo = Number.isFinite(video.duration)
      ? Math.min(Math.max(video.duration * 0.12, 0.05), 0.8)
      : 0.05;
    if (Math.abs(video.currentTime - seekTo) > 0.01) {
      video.currentTime = seekTo;
      await waitForMediaEvent(video, "seeked");
    }
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) return null;
    const scale = Math.min(1, 1024 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    return {
      base64: dataUrl.split(",").pop() ?? "",
      mimeType: "image/jpeg",
    };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(sourceUrl);
  }
}

function materialAdviceLabel(verdict: MaterialAdvice["verdict"]): string {
  if (verdict === "use") return "建议采用";
  if (verdict === "skip") return "不建议";
  return "可以考虑";
}

function intentLabel(intent: StoryIntent | null): string {
  if (!intent) return "未定意图";
  if (intent.purpose === "fiction") return "虚构故事";
  if (intent.purpose === "linkedin_job_search") return "求职短片";
  if (intent.purpose === "personal_memory") return "个人记忆";
  if (intent.purpose === "self_reflection") return "给自己讲";
  if (intent.purpose === "raw_record") return "记录再说";
  if (intent.purpose === "social_post") return "社交发布";
  if (intent.purpose === "gift") return "亲友礼物";
  if (intent.purpose === "portfolio") return "介绍自己";
  return "创作故事";
}

export default function StoryAgentChat({
  workspaceContext,
  showHeader = true,
  interactionMode = "story",
  onOpenPublishingWorkspace,
  onSelectWorkFormat,
  onPlaceTimelineTake,
  videoStartHost,
  showCreationActions = false,
}: {
  workspaceContext?: "book" | "video";
  showHeader?: boolean;
  interactionMode?: "story" | "publishing";
  onOpenPublishingWorkspace?: () => void;
  onSelectWorkFormat?: (format: WorkFormat, storyId: number) => Promise<boolean>;
  onPlaceTimelineTake?: (storyId: number, takeId: number) => void;
  videoStartHost?: (node: HTMLDivElement | null) => void;
  showCreationActions?: boolean;
}) {
  const _ui = useDesktopUiText();
  const { language } = useUiLanguage();
  const hasStudioShots = useStorySpine(state => state.storyShots.length > 0);
  const storyShots = useStorySpine(state => state.storyShots);
  const { element, visualTheme } = useNayin();
  const desktopStoryMenu = useContext(DesktopStoryMenuContext);

  const {
    messages,
    cardRefs,
    isReplying,
    activeStoryId,
    remoteStoryId,
    storyTitle,
    activeStoryCoverImageUrl,
    saveStatus,
    lastSavedAt,
    returningGreeting,
    confirmedIntent,
    pendingIntentDraft,
    pendingIntentCommitProposalId,
    publishing,
    activeSelection,
  } = useStoryAgentChatSlice();
  const cuttingWord = useIsMutating({ predicate: mutation =>
    (mutation.state.variables as { storyId?: number } | undefined)?.storyId === activeStoryId &&
    JSON.stringify(mutation.options.mutationKey ?? []).includes('"cutWordTiming"')
  }) > 0;
  const cutProgress = cuttingWord ? _ui("正在剪画面，正在对齐屏幕文字和原旁白…") : undefined;
  const generatingCount = useIsMutating({ predicate: mutation => {
    const route = JSON.stringify(mutation.options.mutationKey ?? []);
    const input = mutation.state.variables as { storyId?: number } | undefined;
    return input?.storyId === activeStoryId && /writingCompanionCompose|generate|render|Generate|Render/.test(route);
  } });
  const frameImageRevisions = trpc.storyAgent.chatImageRevisions.useQuery(
    { storyId: activeStoryId ?? 0 },
    { enabled: workspaceContext === "video" && Boolean(activeStoryId && activeStoryId > 0), refetchInterval: workspaceContext === "video" ? 5000 : false }
  );
  const pendingCloudRequests = useMutationState({
    filters: { status: "pending", predicate: mutation =>
      (mutation.state.variables as { storyId?: number } | undefined)?.storyId === activeStoryId &&
      JSON.stringify(mutation.options.mutationKey ?? []).includes('"generateCloud"') },
    select: mutation => (mutation.state.variables as { requestId: string }).requestId,
  });
  const {
    sendMessage,
    loadStory,
    resetConversation,
    backToList,
    confirmPendingIntent,
    dismissPendingIntent,
    ensureActiveStoryPersisted,
    clearSelection,
    setActiveSelection,
    sendSelectionEdit,
    confirmSelectionCandidate,
    rejectSelectionCandidate,
    rerenderSelectionImage,
    proposeExtractedFrameTransitionCard,
    confirmEditingTransitionCandidate,
    rejectEditingTransitionCandidate,
    renameStory,
  } = useStoryAgentActions();
  const [rerenderingMessageId, setRerenderingMessageId] = useState<
    string | null
  >(null);
  const [rerenderResultByMessageId, setRerenderResultByMessageId] = useState<
    Record<string, StoryboardImageRerenderResult>
  >({});
  // The conversation follows its explicit quote. Commands can still read
  // the live playhead selection when the user sends a message.
  const creationEditor = useOptionalCreationEditor({ observeShotSelection: false });
  useStudioDraftState(activeStoryId, Boolean(creationEditor?.isSaving || creationEditor?.timelineWritePending));
  const creationFlow = useCreationFlowChat(creationEditor?.refetch, Boolean(creationEditor?.isSaving || creationEditor?.timelineWritePending));
  const soundDirector = useStorySoundDirector(
    creationEditor?.activeStoryId ?? remoteStoryId ?? activeStoryId ?? null
  );
  const writingSource = useDesktopWritingSession(state => state.session);
  const accountId = useStorySpine(state => state.accountId);
  const storyList = useStorySpine(state => state.storyList);
  const feedbackLoadEpoch = useStorySpine(state => state.storyLoadEpoch);
  const scopeEpoch = useStorySpine(state => state.storyScopeEpoch);
  const writingSession = workspaceContext !== "video" && writingSource?.storyId === activeStoryId && writingSource.accountId === accountId && writingSource.epoch === scopeEpoch
    ? writingSource : null;
  const bookMediaSource = useBookMediaSession(state => state.session);
  const compositionSource = useBookImageCompositionSession(state => state.session);
  const composition = compositionSource?.storyId === activeStoryId && compositionSource.accountId === accountId && compositionSource.epoch === scopeEpoch && writingSession?.snapshot.scope === compositionSource.scope ? compositionSource : null;
  const compositionHandle = useRef<BookImageCompositionHandle | null>(null);
  const bookMedia = workspaceContext !== "video" && !composition && bookMediaSource?.storyId === activeStoryId && bookMediaSource.accountId === accountId && bookMediaSource.epoch === scopeEpoch ? bookMediaSource : null;
  const bookMediaHandle = useRef<BookMediaChatHandle | null>(null);
  const addingBookPicture = useRef(false);
  const videoSource=useBookVideoSession(state=>state.session);
  const bookVideo=videoSource?.storyId===activeStoryId&&videoSource.accountId===accountId&&videoSource.epoch===scopeEpoch?videoSource:null;
  const videoWorkspace = useBookVideoWorkspace();
  const discussingBookVideo = Boolean(bookVideo && (workspaceContext !== "video" || videoWorkspace?.reviewRequested));
  const bookVideoHandle=useRef<BookVideoChatHandle|null>(null);
  const [videoDirectory, setVideoDirectory] = useState<ChatDirectoryTarget | null>(null);
  const videoProgressScope = `${accountId}:${activeStoryId}:${scopeEpoch}`;
  const [videoProgressState, setVideoProgressState] = useState({ scope: "", message: "" });
  const onVideoProgressChange = useCallback((message: string) => {
    setVideoProgressState({ scope: videoProgressScope, message });
  }, [videoProgressScope]);
  const videoProgress = videoProgressState.scope === videoProgressScope ? videoProgressState.message : "";
  useEffect(() => { if (composition) requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })); }, [composition]);
  useEffect(() => { if (bookVideo) useBookImageCompositionSession.getState().setSession(null); }, [bookVideo]);
  useEffect(()=>{if(bookMedia && bookVideo) useBookVideoSession.getState().setSession(null)},[bookMedia,bookVideo]);
  useEffect(()=>{if(bookVideo) requestAnimationFrame(()=>scrollRef.current?.scrollTo({top:scrollRef.current.scrollHeight,behavior:"smooth"}))},[bookVideo]);
  const layoutContext = Boolean(writingSession?.snapshot.module || writingSession?.snapshot.layoutMemory);
  const chatQueue = useDesktopChatQueue({
    blocked: isReplying || creationFlow.busy || (soundDirector.active && !layoutContext),
    run: async item => {
      if (item.workspaceContext === "book" && activeStoryId && !item.selection) {
        const revised = bookCutRevisionReply(item.text,storySpineStore.getState().messages);
        if (revised) {
          recordBookProductionTurn(activeStoryId,item.text,revised);
          return true;
        }
      }
      if (item.selection) {
        await sendSelectionEdit(item.text, { selection: item.selection, clientMessageId: item.id, imageProvider: item.imageProvider });
        return true;
      }
      return sendMessage(item.text, undefined, undefined, { clientMessageId: item.id, writingContext: item.writingContext, workspaceContext: item.workspaceContext, selection: item.productionSelection ?? null });
    },
  });
  const activeSelectionReadiness = activeSelection
    ? selectionReadiness(
        activeSelection,
        creationEditor?.activeStoryId ?? remoteStoryId ?? null
      )
    : undefined;
  const imageStoryId = workspaceContext === "book" ? activeStoryId : creationEditor?.activeStoryId ?? remoteStoryId ?? null;
  const remix = useChatImageRemix(imageStoryId);
  const twoImages = useTwoImageChat({
    storyId: imageStoryId, accountId, book: workspaceContext === "book",
    recordTurn: recordBookProductionTurn,
    adopt: async (imageId, targetStableShotId) => {
      if (!creationEditor) throw new Error("镜头尚未加载");
      await creationEditor.assignStoryImageToShot({ imageId, targetStableShotId });
    },
  });
  const [closedShotHistory, setClosedShotHistory] = useState<string | null>(null);
  const [shotFocusRevision, setShotFocusRevision] = useState(0);
  const recoveredConversationScope = useRef("");
  useEffect(() => {
    if (workspaceContext !== "video" || !accountId || !activeStoryId ||
      creationEditor?.activeStoryId !== activeStoryId || creationEditor.isLoading ||
      creationEditor.materialState?.storyId !== activeStoryId || !messages.length) return;
    const scope = `${accountId}:${activeStoryId}:${scopeEpoch}`;
    if (recoveredConversationScope.current === scope) return;
    recoveredConversationScope.current = scope;
    if (activeSelection) return; // A fresh click or explicit clear always wins.
    const target = recoverConversationTarget({ storyId: activeStoryId, messages,
      shots: creationEditor.shots, materialState: creationEditor.materialState });
    if (target) {
      setActiveSelection(target);
      setClosedShotHistory(`${activeStoryId}:${target.stableShotId}`);
    }
  }, [accountId, activeStoryId, scopeEpoch, workspaceContext, creationEditor?.activeStoryId,
    creationEditor?.isLoading, creationEditor?.materialState, creationEditor?.shots, messages, activeSelection, setActiveSelection]);
  const openConversationShot = (stableShotId: string) => {
    const shot = creationEditor?.shots.find(s => (s.stableShotId ?? s.shotIdentity) === stableShotId);
    if (!shot || !activeStoryId) return;
    setClosedShotHistory(null);
    setActiveSelection(shotConversationSelection(activeStoryId, shot));
    focusShotChat(activeStoryId, stableShotId);
  };
  const selectConversationImage = (image: { imageId: number; imageUrl: string; shotNo: number; stableShotId: string }, forFeedback = false) => {
    if (!activeStoryId) return;
    setClosedShotHistory(forFeedback ? `${activeStoryId}:${image.stableShotId}` : null);
    setActiveSelection({ sourceType: "storyboard-image", sourceId: String(image.imageId),
      storyId: activeStoryId, imageId: image.imageId, shotNo: image.shotNo,
      stableShotId: image.stableShotId, cueCode: creationEditor?.shots.find(shot => (shot.stableShotId ?? shot.shotIdentity) === image.stableShotId)?.cueCode, selectedText: `图片 #${image.imageId}`,
      fullText: `图片 #${image.imageId}`, objectVersion: `image:${image.imageId}`,
      materialStatus: "candidate-image" });
    if (forFeedback) focusInput();
  };
  const libraryQuery = trpc.useUtils().storyAgent.storyMaterialState;
  const pendingImageClick = useRef(0);
  async function referenceChatImage(imageId: number, stableShotId?: string | null, note?: string) {
    // The read-only 分镜版 board reports workspaceContext "book" while the video editor is open.
    const inVideoEditor = workspaceContext === "video" || videoWorkspace?.view === "editing";
    if (!activeStoryId || !inVideoEditor || creationEditor?.materialState?.storyId !== activeStoryId ||
        storySpineStore.getState().activeStoryId !== activeStoryId) return;
    const click = ++pendingImageClick.current;
    let image = inlineImagesRef.current.find(item => item.imageId === imageId);
    if (!image) {
      const selected = storySpineStore.getState().activeSelection;
      try {
        const state = await libraryQuery.fetch({ storyId: activeStoryId }, { staleTime: 0 });
        if (click !== pendingImageClick.current || storySpineStore.getState().accountId !== accountId ||
            storySpineStore.getState().activeStoryId !== activeStoryId ||
            storySpineStore.getState().activeSelection !== selected) return;
        if (state?.storyId === activeStoryId) image = composerImages(state, language).find(item => item.imageId === imageId);
      } catch { toast.error("仓库读取失败，请重试"); return; }
      if (!image) { toast.info("这张图片在当前故事中不可用"); return; }
    }
    if (!inlineInputRef.current?.insert(image, note)) return;
    const origins = image.image?.libraryShotIds ?? [];
    const source = stableShotId ?? image.image?.shotIdentity ?? (origins.length === 1 ? origins[0] : null);
    const shot = source && creationEditor.shots.find(row => (row.stableShotId ?? row.shotIdentity) === source);
    const selected = storySpineStore.getState().activeSelection;
    if (selected?.storyId === activeStoryId && selected.imageId === imageId &&
        (selected.stableShotId ?? null) === (shot ? source : null)) return;
    if (shot && source) {
      selectConversationImage({ imageId, imageUrl: image.imageUrl, shotNo: shot.shotNo, stableShotId: source });
    } else {
      setActiveSelection({ sourceType: "storyboard-image", sourceId: String(imageId), storyId: activeStoryId,
        imageId, selectedText: `图片 #${imageId}`, fullText: `图片 #${imageId}`, objectVersion: `image:${imageId}`, materialStatus: "candidate-image" });
    }
  }
  const referenceImageHandler = useRef(referenceChatImage);
  referenceImageHandler.current = referenceChatImage;
  // A timeline image selection should insert its chip into this composer, the
  // same way clicking a candidate image in the conversation does.
  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{ storyId?: number; imageId?: number; label?: string }>).detail;
      if (!detail?.imageId || detail.storyId !== activeStoryId) return;
      void referenceImageHandler.current(detail.imageId, undefined, detail.label);
    };
    window.addEventListener("dt:chat-insert-image", listener);
    return () => window.removeEventListener("dt:chat-insert-image", listener);
  }, [activeStoryId]);
  const referenceCandidate = (image: { imageId: number; stableShotId: string; storyId?: number }) => {
    if (image.storyId == null || image.storyId === activeStoryId) referenceChatImage(image.imageId, image.stableShotId);
  };
  const labelForShot = (
    shotNo: number | null | undefined,
    stableShotId?: string | null
  ) => {
    const stableShot = stableShotId
      ? creationEditor?.shots.find(
          shot =>
            shot.stableShotId === stableShotId ||
            shot.shotIdentity === stableShotId
        )
      : undefined;
    return displayShotCode(
      stableShot ??
        creationEditor?.shots.find(shot => shot.shotNo === shotNo) ?? {
          shotNo,
        }
    );
  };
  function currentShotQuote(quote: NonNullable<ChatMessage["selectionQuote"]>) {
    const shot = quote.storyId === activeStoryId && quote.stableShotId
      ? creationEditor?.shots.find(row => (row.stableShotId ?? row.shotIdentity) === quote.stableShotId) : undefined;
    return shot ? { ...quote, shotNo: shot.shotNo, cueCode: shot.cueCode } : quote;
  }
  const assetSwap = useAssetSwapProposal({
    storyId: creationEditor?.activeStoryId ?? remoteStoryId ?? null,
    selection: activeSelection,
    onAdoptImage: creationEditor?.promoteStoryImage,
    onFallthrough: instruction => void sendSelectionEdit(instruction),
    shotLabelOf: (shotNo, stableShotId) => labelForShot(shotNo, stableShotId),
  });
  const handleImageRerender = useCallback(
    async (
      messageId: string,
      request: StoryboardImageRerenderActionReference
    ) => {
      if (rerenderingMessageId) return;
      setRerenderingMessageId(messageId);
      setRerenderResultByMessageId(current => {
        const next = { ...current };
        delete next[messageId];
        return next;
      });
      try {
        const result = await rerenderSelectionImage(request);
        setRerenderResultByMessageId(current => ({
          ...current,
          [messageId]: result,
        }));
      } catch (error) {
        setRerenderResultByMessageId(current => ({
          ...current,
          [messageId]: {
            status: "error",
            message: error instanceof Error ? error.message : "图片生成失败",
          },
        }));
      } finally {
        setRerenderingMessageId(null);
      }
    },
    [rerenderSelectionImage, rerenderingMessageId]
  );
  const [input, setInput] = useState("");
  const currentDraft = useRef(input);
  currentDraft.current = input;
  const bookInlineDraft = workspaceContext === "book" && hasInlineChatImages(input);
  const [busyImageBatch, setBusyImageBatch] = useState<string | null>(null);
  const [imageEditPurchase, setImageEditPurchase] = useState<ImageEditPurchase | null>(null);
  useEffect(() => { setImageEditPurchase(null); }, [activeStoryId]);
  const latestInlineTurn = [...messages].reverse().find(message => message.role === "assistant" && (message.imageEditPlan || message.imageRevision || /^已收到 \d 张引用/.test(message.content)));
  const inlineQuoteMessage = latestInlineTurn?.imageRevision || latestInlineTurn?.imageEditPlan ? undefined : latestInlineTurn;
  const inlineQuoteRequest = inlineQuoteMessage ? [...messages.slice(0, messages.findIndex(message => message.id === inlineQuoteMessage.id))].reverse().find(message => message.role === "user" && hasInlineChatImages(message.content))?.content : undefined;
  const remixMessage = useRef<{ storyId: number; quoteId: string; selection: typeof activeSelection } | null>(null);
  const recoveryAttempt = useRef("");
  useEffect(() => {
    if (workspaceContext !== "video" || !activeStoryId || !inlineQuoteMessage || creationEditor?.isLoading || !messages.length || remix.status !== "idle") return;
    const key = `${accountId}:${activeStoryId}:${inlineQuoteMessage.id}`;
    if (recoveryAttempt.current === key) return;
    recoveryAttempt.current = key;
    remixMessage.current = { storyId: activeStoryId, quoteId: inlineQuoteMessage.id, selection: storySpineStore.getState().activeSelection };
    void remix.restore(inlineQuoteMessage.id);
  }, [accountId, activeStoryId, workspaceContext, inlineQuoteMessage?.id, creationEditor?.isLoading, messages.length, remix.status, remix.restore]);
  useEffect(() => {
    const result = remix.result;
    const pending = remixMessage.current;
    if (!result?.target || !activeStoryId || pending?.storyId !== activeStoryId) return;
    remixMessage.current = null;
    const imageRevision = { storyId: activeStoryId, stableShotId: result.target.stableShotId, shotNo: result.target.shotNo, imageId: result.imageId, imageUrl: result.imageUrl };
    storySpineStore.getState().setMessages(current => [...current.map(message => message.id === pending.quoteId ? {
      ...message, content: "图片修改已完成，结果见下方。",
    } : message), { id: `remix-result:${pending.quoteId}`, role: "assistant", timestamp: Date.now(), imageRevision,
      content: `新图 #${result.imageId} 已保存到仓库，可继续输入修改要求。尚未替换剪辑。实际扣费：尚无结算回执。` }]);
    // Only advance the chat subject if the user has not clicked another subject while waiting.
    if (storySpineStore.getState().activeSelection === pending.selection) {
      selectConversationImage(imageRevision);
      setClosedShotHistory(`${activeStoryId}:${imageRevision.stableShotId}`);
    }
  }, [remix.result, activeStoryId]);
  const [voicePreview, setVoicePreview] = useState("");
  const feedbackClock = useTimelineFeedbackLocation(workspaceContext === "video" ? activeStoryId : null,
    [workspaceContext, accountId, activeStoryId, scopeEpoch, feedbackLoadEpoch].join("/"), input);
  const [voiceNotice, setVoiceNotice] = useState<{ message: string; recovery?: "keyboard" } | null>(null);
  useEffect(() => {
    setVoicePreview("");
    setVoiceNotice(null);
  }, [accountId, activeStoryId]);
  const [revisionProvider, setRevisionProvider] = useState<"midjourney" | "gpt-image">("gpt-image");
  const splitChat = useShotSplitChat({ storyId: activeStoryId, stableShotId: activeSelection?.stableShotId, editor: creationEditor });
  const contentEdits = useShotContentChat({ storyId: activeStoryId, selection: activeSelection, render: rerenderSelectionImage });
  const dialogueHook = useDialogueHookPipeline({
    storyId: activeStoryId,
    onSynced: async () => {
      if (activeStoryId) {
        await loadStory(activeStoryId, { silent: true, expectedActiveStoryId: activeStoryId }).catch(() => undefined);
      }
    },
  });
  const [lastCompletedShot, setLastCompletedShot] =
    useState<CompletedShotReceipt | null>(null);
  useEffect(() => {
    if (!activeStoryId) {
      setLastCompletedShot(null);
      return;
    }
    try {
      const raw = window.sessionStorage.getItem(
        `dt:last-completed-shot:${activeStoryId}`
      );
      setLastCompletedShot(raw ? (JSON.parse(raw) as CompletedShotReceipt) : null);
    } catch {
      setLastCompletedShot(null);
    }
  }, [activeStoryId]);
  const activeSelectedChatShot =
    workspaceContext === "video" &&
    activeSelection &&
    !activeSelection.selection &&
    activeSelection.storyId === activeStoryId &&
    creationEditor?.activeStoryId === activeStoryId &&
    ["shot", "storyboard-image", "animatic-video"].includes(
      activeSelection.sourceType
    ) &&
    activeSelection.stableShotId
      ? creationEditor.shots.find(
          shot =>
            (shot.stableShotId ?? shot.shotIdentity) ===
            activeSelection.stableShotId
        )
      : undefined;
  const activeShotHistoryKey = activeSelectedChatShot
    ? `${activeStoryId}:${activeSelectedChatShot.stableShotId ?? activeSelectedChatShot.shotIdentity}`
    : null;
  const activeShowingShotHistory = Boolean(
    activeShotHistoryKey && closedShotHistory !== activeShotHistoryKey
  );
  const sceneVisualHook = useSceneVisualHook({
    storyId: activeStoryId,
    timelineItems: creationEditor?.materialState?.timeline?.items ?? null,
    warehouseImages: creationEditor?.materialState?.warehouseImages ?? null,
    selectedTimelineClipId:
      activeSelection?.sourceType === "storyboard-image" &&
      activeSelection.sourceId
        ? activeSelection.sourceId
        : null,
    focusedStableShotId: activeShowingShotHistory
      ? (activeSelectedChatShot?.stableShotId ??
          activeSelectedChatShot?.shotIdentity ??
          null)
      : null,
    focusedShotNo: activeShowingShotHistory
      ? (activeSelectedChatShot?.shotNo ?? null)
      : null,
    onProposeGapTransition: proposeExtractedFrameTransitionCard,
    onGapTransitionCreated: replyMessageId => {
      readingHistory.current = true;
      setTimeout(() => {
        const node = replyMessageId
          ? messageNodes.current.get(replyMessageId)
          : null;
        if (node) {
          node.scrollIntoView({ behavior: "smooth", block: "center" });
        } else {
          scrollRef.current?.scrollTo({
            top: scrollRef.current.scrollHeight,
            behavior: "smooth",
          });
        }
      }, 80);
    },
    onSynced: async () => {
      if (activeStoryId) {
        await loadStory(activeStoryId, { silent: true, expectedActiveStoryId: activeStoryId }).catch(() => undefined);
      }
    },
    onFocusComposer: () => resizeAndFocusInput(),
    onShotCompleted: info => {
      const receipt: CompletedShotReceipt = { ...info, completedAt: Date.now() };
      setLastCompletedShot(receipt);
      if (activeStoryId) {
        try {
          window.sessionStorage.setItem(
            `dt:last-completed-shot:${activeStoryId}`,
            JSON.stringify(receipt)
          );
        } catch {}
      }
    },
  });
  const shortFilmProgressionPlan = useMemo(
    () =>
      workspaceContext === "video" && creationEditor?.shots?.length
        ? buildShortFilmProgressionPlan({
            shots: creationEditor.shots,
            materialState: creationEditor.materialState,
            lastCompleted: lastCompletedShot,
            parkedCount: sceneVisualHook.savedCount,
          })
        : null,
    [
      workspaceContext,
      creationEditor?.shots,
      creationEditor?.materialState,
      lastCompletedShot,
      sceneVisualHook.savedCount,
    ]
  );
  const pinnedChatImageRefs = useChatImageRefs();
  const [chatSessionCutoff, setChatSessionCutoff] = useState<number>(0);
  const [showingOlderChat, setShowingOlderChat] = useState(false);
  useEffect(() => {
    setShowingOlderChat(false);
    if (!activeStoryId) {
      setChatSessionCutoff(0);
      return;
    }
    try {
      const saved = Number(window.localStorage.getItem(`dt:chat-session-cutoff:${activeStoryId}`) || 0);
      setChatSessionCutoff(Number.isFinite(saved) && saved > 0 ? saved : 0);
    } catch {
      setChatSessionCutoff(0);
    }
  }, [activeStoryId]);
  const startFreshChatSession = useCallback(() => {
    const now = Date.now();
    setChatSessionCutoff(now);
    setShowingOlderChat(false);
    if (activeStoryId) {
      try {
        window.localStorage.setItem(`dt:chat-session-cutoff:${activeStoryId}`, String(now));
      } catch {}
    }
  }, [activeStoryId]);
  const mediaQuestion = mediaChatQuestionStore(state => state.question?.storyId === activeStoryId ? state.question : null);
  useEffect(() => () => { if (activeStoryId) cancelMediaChatSession(activeStoryId); }, [activeStoryId]);
  const [photoAssetRequest, setPhotoAssetRequest] =
    useState<PhotoAssetRequest | null>(null);
  const [pendingMedia, setPendingMedia] = useState<PendingChatMedia[]>([]);
  useEffect(() => {
    const selectFile = (event:Event) => {
      const detail=(event as CustomEvent<{storyId:number;fileId:number;name:string}>).detail;
      if(detail?.storyId!==activeStoryId)return;
      setInput(current=>warehouseFileChatRequest([{id:detail.fileId,name:detail.name}],current||"看看这个文件能读取哪些内容。"));
      clearSelection();
    };
    window.addEventListener(WAREHOUSE_FILE_CHAT_EVENT,selectFile);
    return ()=>window.removeEventListener(WAREHOUSE_FILE_CHAT_EVENT,selectFile);
  },[activeStoryId,clearSelection]);
  const [isMediaDragActive, setIsMediaDragActive] = useState(false);
  const [isImportingMedia, setIsImportingMedia] = useState(false);
  const [mediaProgress, setMediaProgress] = useState<string | null>(null);
  const [isRenamingTitle, setIsRenamingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [isSavingTitle, setIsSavingTitle] = useState(false);
  const [closedIntentProposalId, setClosedIntentProposalId] = useState<
    string | null
  >(null);
  const [materialAdvices, setMaterialAdvices] = useState<MaterialAdvice[]>([]);
  const [applyingAdviceImageId, setApplyingAdviceImageId] = useState<
    number | null
  >(null);
  const [imageTextResult, setImageTextResult] = useState<{
    imageId: number;
    text: string;
    rotated: boolean;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messageNodes = useRef(new Map<string, HTMLDivElement>());
  const readingHistory = useRef(false);
  useEffect(() => { readingHistory.current = false; }, [accountId, activeStoryId]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chatRootRef = useRef<HTMLDivElement>(null);
  const draftEpoch = useRef(0);
  const scanReader = trpc.useUtils().storyAgent.visualUnderstanding.scanKeyframes;
  const scanInFlight = useRef<string | null>(null);
  const [scanStatus, setScanStatus] = useState("");
  useEffect(() => { scanInFlight.current = null; setScanStatus(""); }, [accountId, activeStoryId, scopeEpoch]);
  const pictureReader = trpc.useUtils().storyAgent.visualUnderstanding.pictureRegion;
  const inlineInputRef = useRef<InlineChatComposerHandle>(null);
  const [extractedComposerImages, setExtractedComposerImages] = useState<ComposerImage[]>([]);
  useEffect(() => { setExtractedComposerImages([]); }, [accountId, activeStoryId, scopeEpoch]);
  const bookLibrary = trpc.storyAgent.storyMaterialState.useQuery({storyId:activeStoryId ?? 0},{
    enabled:workspaceContext==="book" && !!activeStoryId && creationEditor?.materialState?.storyId!==activeStoryId,
  });
  const inlineMaterial = creationEditor?.materialState?.storyId===activeStoryId ? creationEditor?.materialState : workspaceContext==="book" ? bookLibrary.data : undefined;
  const inlineImages = useMemo(() => {
    const images = inlineMaterial && inlineMaterial.storyId===activeStoryId ? composerImages(inlineMaterial,language).filter(i=>i.imageId) : [];
    const byId = new Map(extractedComposerImages.filter(i => i.imageId).map(i => [i.imageId!, i]));
    const merged = images.map(i => (i.imageId && byId.has(i.imageId) ? { ...i, label: byId.get(i.imageId)!.label } : i));
    for (const extracted of extractedComposerImages) {
      if (extracted.imageId && !merged.some(i => i.imageId === extracted.imageId)) merged.unshift(extracted);
    }
    if (workspaceContext==="book" && chatImageRefsStore.getState().storyId===activeStoryId) {
      for (const ref of remix.refs) if (!merged.some(i=>i.imageId===ref.imageId)) merged.push({...ref,key:"image:"+ref.imageId});
    }
    return merged;
  },[inlineMaterial,extractedComposerImages,activeStoryId,workspaceContext,remix.refs,language]);
  useEffect(()=>{
    if (workspaceContext!=="book" || !activeStoryId) return;
    const pick=(event:Event)=>{
      const {storyId,image,selected}=(event as CustomEvent<{storyId:number;image:{imageId:number;imageUrl:string;label:string};selected:boolean}>).detail;
      if (storyId!==activeStoryId) return;
      const token=inlineImageToken(image.imageId);
      if (!selected) {setInput(value=>value.replaceAll(token,""));return;}
      if (!currentDraft.current.includes(token)) inlineInputRef.current?.insert({...image,key:"image:"+image.imageId});
    };
    window.addEventListener(bookDraftImageEvent,pick);
    return ()=>window.removeEventListener(bookDraftImageEvent,pick);
  },[workspaceContext,activeStoryId]);
  const imageNames = useMemo(() => new Map(inlineImages.map(image => [image.imageId!, image.label])), [inlineImages]);
  const localFeedback = useLocalVideoFeedback(activeStoryId, accountId, messages);
  const [openedCue,setOpenedCue]=useState<{id:string;latest:string;openedAt:number}|null>(null);
  const latestCue = useMemo(() => workspaceContext === "video" && activeStoryId ? currentCueTurn(messages, activeStoryId) : undefined, [workspaceContext, activeStoryId, messages]);
  const cueTurn = useMemo(()=>{
    if(!activeStoryId || !latestCue || openedCue?.latest!==latestCue.reply.id)return latestCue;
    const index=messages.findIndex(row=>row.id===openedCue.id);
    return index>=0 ? currentCueTurn(messages.slice(0,index+1),activeStoryId)??latestCue : latestCue;
  },[activeStoryId,latestCue,openedCue,messages]);
  const cueShot = cueTurn && creationEditor?.activeStoryId === activeStoryId ? cueTarget(cueTurn.request.content, creationEditor?.shots ?? [], cueTurn.request.selectionQuote?.stableShotId) : undefined;
  const failedImageEdit = useMemo(() => failedImageEditRecovery(messages, activeStoryId, inlineImages) ?? quotedImageEditRecovery(messages, activeStoryId, inlineImages), [messages, activeStoryId, inlineImages]);
  const inlineImagesRef = useRef(inlineImages); inlineImagesRef.current = inlineImages;
  const [repositionedMessage,setRepositionedMessage]=useState<string | null>(null);
  useEffect(()=>{if (!input) setRepositionedMessage(null);},[input]);
  useEffect(()=>setRepositionedMessage(null),[activeStoryId,workspaceContext]);
  const dropCaret=useBookImageDrag(chatRootRef,workspaceContext==="book" && activeStoryId ? `${accountId}:${activeStoryId}:${scopeEpoch}` : undefined,
    (text,messageId,offset,imageId,previous)=>{
      if (!activeStoryId) return;
      if (messageId && input.trim() && input!==previous) {
        toast.info("输入框里还有草稿，可以把图片直接拖到草稿中的文字位置。");return;
      }
      try {
        const refs=inlineChatImageIds(text).map(id=>{
          const image=inlineImages.find(i=>i.imageId===id);
          if (!image) throw new Error("请等待图片载入后再拖动。");
          return {imageId:id,imageUrl:image.imageUrl,label:image.label};
        });
        if (!inlineInputRef.current?.movePicture(text,offset,imageId)) return;
        chatImageRefsStore.setState({storyId:activeStoryId,refs});
        if (messageId) setRepositionedMessage(messageId);
      } catch (error) {toast.info(error instanceof Error ? error.message : "请重新拖动图片。");}
    });
  const focusInput = () => { if (inlineInputRef.current) inlineInputRef.current.focus(); else inputRef.current?.focus({ preventScroll: true }); };
  const selectedImage =
    activeSelection?.sourceType === "storyboard-image"
      ? creationEditor?.materialState?.warehouseImages?.find(image => image.id === activeSelection.imageId) ?? creationEditor?.materialState?.shots
          .flatMap(shot => [
            ...shot.imageVersions,
            ...(shot.relatedImages ?? []),
          ])
          .find(image => image.id === activeSelection.imageId)
      : undefined;
  const reviewPausedFrame = useFrameRegionReviewChat();
  // 视频页的「剪辑与预览」在投影（分镜版/历史版本）下 workspaceContext 会是 book，
  // 但那一刻用户在剪视频：暂停帧引用与多图内联意图整理同样要可用。
  const inVideoEditor = workspaceContext === "video" || videoWorkspace?.view === "editing";
  const pausedFrameEnabled = inVideoEditor;
  const pausedFrameChat = usePausedFrameChat({ storyId: activeStoryId, enabled: pausedFrameEnabled, allowWarehouseFrame: workspaceContext === "book", text: input, selectedImageId: activeSelection?.imageId, selectedImageUrl: selectedImage?.imageUrl, proposeFrame: contentEdits.proposeFrame,
    reviewFrame: (frame, text, options) => reviewPausedFrame(frame.storyId, text, { stableShotId: frame.stableShotId, imageId: frame.imageId }, frame, options),
    onFrameReady: frame => { setClosedShotHistory(`${frame.storyId}:${frame.stableShotId}`); readingHistory.current = false; },
    onInsertFrameChip: inVideoEditor ? (frame, snapshot) => {
      const sec = (snapshot?.displaySeconds ?? (frame.timelineFrame ?? 0) / TIMELINE_FPS).toFixed(2);
      const label = frame.caption?.trim() || `${labelForShot(frame.shotNo, frame.stableShotId)} · ${sec}s`;
      const composerImage: ComposerImage = {
        key: `image:${frame.imageId}`,
        imageId: frame.imageId,
        imageUrl: frame.imageUrl,
        label,
      };
      setExtractedComposerImages(prev => [composerImage, ...prev.filter(item => item.imageId !== frame.imageId)]);
      inlineImagesRef.current = [
        composerImage,
        ...inlineImagesRef.current.filter(item => item.imageId !== frame.imageId),
      ];
      const inserted = Boolean(inlineInputRef.current?.insert(composerImage));
      if (inserted) {
        setClosedShotHistory(`${frame.storyId}:${frame.stableShotId}`);
        readingHistory.current = false;
      }
      return inserted;
    } : undefined,
    focusComposer: focusInput });
  useEffect(() => {
    if (
      interactionMode === "story" &&
      activeSelection?.sourceType === "storyboard-image"
    ) {
      // Selecting a row by focusing its text field must not steal that editor's caret.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused !== inputRef.current &&
        focused.matches('input, textarea, [contenteditable="true"], [role="textbox"]')) return;
      focusInput();
      inputRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [activeSelection, interactionMode]);
  const draftStoryIdRef = useRef<number | null>(null);
  const pendingMediaRef = useRef<PendingChatMedia[]>([]);
  const mediaSubmissionRef = useRef(false);
  const mediaScopeEpochRef = useRef(0);
  const mediaStoryIdRef = useRef(
    creationEditor?.activeStoryId ?? remoteStoryId ?? null
  );
  mediaStoryIdRef.current =
    creationEditor?.activeStoryId ?? remoteStoryId ?? null;
  const dragDepthRef = useRef(0);
  const currentIntent = confirmedIntent ?? pendingIntentDraft;
  const currentNarrativeIntent = confirmedIntent
    ? publishingNarrativeIntentFromStoryIntent(
        confirmedIntent,
        defaultPublishingNarrativeIntent(),
        0
      )
    : defaultPublishingNarrativeIntent(0);
  const proposedNarrativeIntent = pendingIntentDraft
    ? publishingNarrativeIntentFromStoryIntent(
        pendingIntentDraft,
        currentNarrativeIntent,
        0
      )
    : null;
  const hasPublishingVersion = Boolean(
    publishing && hasPersistedPublishingVersion(publishing)
  );
  const displayStoryId = remoteStoryId ?? activeStoryId;
  const storyDisplayTitle =
    storyTitle?.trim() ||
    (displayStoryId && displayStoryId > 0
      ? storyList.find(item => item.id === displayStoryId)?.title?.trim()
      : undefined) ||
    (remoteStoryId || (activeStoryId && activeStoryId > 0)
      ? _ui("故事 #{0}", [remoteStoryId ?? activeStoryId])
      : _ui("新故事草稿"));
  const selectedChatShot = workspaceContext === "video" && activeSelection && !activeSelection.selection &&
    activeSelection.storyId === activeStoryId && creationEditor?.activeStoryId === activeStoryId &&
    ["shot", "storyboard-image", "animatic-video"].includes(activeSelection.sourceType) && activeSelection.stableShotId
      ? creationEditor.shots.find(shot => (shot.stableShotId ?? shot.shotIdentity) === activeSelection.stableShotId)
      : undefined;
  const shotHistoryKey = selectedChatShot ? `${activeStoryId}:${selectedChatShot.stableShotId ?? selectedChatShot.shotIdentity}` : null;
  const showingShotHistory = Boolean(shotHistoryKey && closedShotHistory !== shotHistoryKey);
  const lazyVideoHistoryQuery = trpc.storyAgent.storyVideoEditHistory.useQuery(
    { storyId: activeStoryId ?? 0 },
    { enabled: Boolean(showingShotHistory && activeStoryId && activeStoryId > 0) }
  );
  const bookFeedback=trpc.bookMedia.feedbackHistory.useQuery({storyId:activeStoryId ?? 0,manuscriptKind:writingSession?.snapshot.manuscriptKind},{
    enabled:workspaceContext!=="video" && Boolean(accountId && activeStoryId && activeStoryId>0),
    refetchOnWindowFocus:"always", refetchOnMount:"always",
    // A render submitted in another browser has no local job to invalidate this conversation.
    refetchInterval: workspaceContext === "book" ? 30_000 : false,
    refetchIntervalInBackground: false,
  });
  const resultHistory = useMemo(() => {
    const history = bookFeedback.data;
    const rounds = workspaceContext === "book" && history?.accountId === accountId && history?.storyId === activeStoryId ? history.results : [];
    return new Map((rounds ?? []).map(round => [round.id, round]));
  }, [workspaceContext, bookFeedback.data, accountId, activeStoryId]);
  const imageHistory = useMemo<ChatMessage[]>(() => {
    const history=bookFeedback.data;
    const failures = workspaceContext === "book" && history?.storyId === activeStoryId && history?.accountId === accountId
      ? history.messages.filter(row=>row.role === "assistant") : [];
    const failedById = new Map(failures.map(row=>[row.liveId,row]));
    const shown=messages.filter(visibleBookProductionMessage).map(row => {
      const failed = failedById.get(row.id);
      if (failed) return {...row,content:row.content.split("\n",1)[0]+"\n"+new Date(failed.timestamp).toLocaleString()+" · "+failed.content};
      return (
      workspaceContext === "book" && row.id.startsWith("book-image-progress:") && row.photoUrl
        ? {...row, content:row.content + "\n" + bookImageQuestion(1)} : row);
    });
    if (!history || workspaceContext==="video" || history.accountId!==accountId || history.storyId!==activeStoryId) return shown;
    const available=shown.filter((row,i)=>row.role==="user" && (row.id.startsWith("book-image-request:") ||
      row.id.startsWith("book-production:") && shown[i+1]?.content.startsWith("修改图片 #")));
    const recovered=history.messages.filter(old=>{
      if (old.role !== "user") return workspaceContext === "book" && !shown.some(row=>row.id===old.liveId);
      const found=available.findLastIndex(row=>row.content.trim()===old.content && row.timestamp<=old.timestamp && old.timestamp-row.timestamp<3600000);
      if(found<0)return true;
      available.splice(found,1);return false;
    }).map(row=>row.role === "assistant" ? {...row, content:new Date(row.timestamp).toLocaleString()+" · "+row.content} : row);
    const visibleImages = new Set(shown.flatMap(row => row.id.startsWith("book-image-progress:") && row.photoUrl ? [row.photoUrl] : []));
    if (!bookMedia?.candidateImageId && twoImages.state?.status === "done" && !twoImages.state.error)
      for (const image of twoImages.state.candidates) visibleImages.add(image.imageUrl);
    if (remix.status === "done" && remix.result) visibleImages.add(remix.result.imageUrl);
    const rounds: ChatMessage[] = [];
    for (const round of resultHistory.values()) {
      if (shown.some(row => row.id === round.id) || round.images.every(image => visibleImages.has(image.imageUrl))) continue;
      rounds.push({id:round.id, role:"assistant", timestamp:round.timestamp, content:bookImageQuestion(round.images.length)});
    }
    return recovered.length || rounds.length ? [...shown,...recovered,...rounds].sort((a,b)=>a.timestamp-b.timestamp) : shown;
  }, [messages,workspaceContext,bookFeedback.data,accountId,activeStoryId,resultHistory,twoImages.state,bookMedia?.candidateImageId,remix.status,remix.result]);
  const startMessage = useVideoStartMessage(videoStartHost && accountId && activeStoryId &&
    creationEditor?.materialState?.storyId === activeStoryId ? `dt:video-start:${accountId}:${activeStoryId}` : null, imageHistory);
  const warehouseQuote = isWarehouseVideoReference(activeSelection, activeStoryId) ? activeSelection : null;
  const hasCompletedTake = messages.some(row=>row.role === "assistant" && /^(?:warehouse-video-\d+-ready$|book-selected-video:)/u.test(row.id));
  const completedTakeAssets = trpc.storyAgent.storyVideoAssets.useQuery({storyId:activeStoryId ?? 0},{
    enabled:Boolean(activeStoryId && (hasCompletedTake || warehouseQuote || messages.some(m => m.id.startsWith(localReplyPrefix) || isWarehouseVideoReference(m.selectionQuote, activeStoryId)))),refetchOnMount:"always",
  });
  const bookVideoResults = useMemo(() => selectedBookVideoResults(messages,completedTakeAssets.data ?? []),[messages,completedTakeAssets.data]);
  const videoCards = useMemo(()=>bookVideoCards(messages),[messages]);
  const pictures = useBookPictureChat(accountId, activeStoryId, workspaceContext === "book" || hasCompletedTake,
    workspaceContext === "book" && !bookMedia && !composition, imageHistory,
    workspaceContext === "book" && writingSession?.snapshot.manuscriptKind === "storyboard" ? Number(writingSession.snapshot.chapterId) || undefined : undefined);
  const editingId = workspaceContext === "book" && !bookMedia && !composition ? remix.refs?.[0]?.imageId : undefined;
  const editLocation = useMemo(() => locateBookImage(pictures.shots, editingId), [pictures.shots, editingId]);
  const emptyPicture = useRef<ReturnType<typeof useBookPictureFocus.getState>["at"]>(null);
  useEffect(() => {
    if (workspaceContext !== "book" || !activeStoryId) return;
    if (editingId || emptyPicture.current?.epoch !== scopeEpoch || emptyPicture.current?.storyId !== activeStoryId) emptyPicture.current = null;
    if (editLocation) useBookPictureFocus.setState({at:{...editLocation,storyId:activeStoryId,epoch:scopeEpoch}});
    else useBookPictureFocus.setState({at:emptyPicture.current});
  }, [editLocation?.chapterId, editLocation?.moduleId, editingId, activeStoryId, scopeEpoch, workspaceContext]);
  const modelReceiptByShot = useMemo(() => {
    const receipts = new Map<number, string>();
    for (const row of messages) {
      const receipt = bookCutReceipt(row);
      if (receipt && "takeId" in receipt) receipts.set(receipt.shotNo, row.id);
    }
    return receipts;
  }, [messages]);
  const adoptedProgress = useMemo(() => {
    const placements = new Map<string, string>();
    pictures.shots.forEach((shot, index) => shot.plan?.forEach(slot => {
      if (slot.url) placements.set(slot.url, `已放进文章 · 第 ${String(index + 1).padStart(2,"0")} 镜第 ${slot.number} 张`);
    }));
    return pictures.history.map(row => {
      const placement = row.photoUrl && row.id.startsWith("book-image-progress:") && placements.get(row.photoUrl);
      if (!placement || !row.content.includes("候选图已生成，等待采用")) return row;
      return {...row, content:row.content.replace("候选图已生成，等待采用",placement).replace("\n" + bookImageQuestion(1),"")};
    });
  },[pictures.history,pictures.shots]);
  const conversationMessages = showingShotHistory && selectedChatShot && activeStoryId
    ? shotConversationMessages(imageHistory, activeStoryId, selectedChatShot.stableShotId ?? selectedChatShot.shotIdentity ?? "")
    : workspaceContext === "book" ? adoptedProgress : startMessage.history;
  const revisionSlots = chatRevisionSlots(conversationMessages, workspaceContext === "video" ?
    (frameImageRevisions.data ?? []).filter(revision => !showingShotHistory ||
      (revision.stableShotId === activeSelection?.stableShotId && !revision.decision && !revision.requestId.startsWith("image:"))) : []);
  const shotMaterial = selectedChatShot && creationEditor?.materialState?.shots.find(s => s.stableShotId === (selectedChatShot.stableShotId ?? selectedChatShot.shotIdentity));
  const selectedShotStableId = selectedChatShot
    ? (selectedChatShot.stableShotId ?? selectedChatShot.shotIdentity ?? "")
    : "";
  const selectedShotProgress = useMemo(
    () =>
      selectedChatShot
        ? buildShotProgressSummary({
            shot: selectedChatShot,
            materialState: creationEditor?.materialState,
            activeHook:
              sceneVisualHook.state?.stableShotId === selectedShotStableId
                ? sceneVisualHook.state
                : null,
            archiveImages: creationEditor?.materialState?.warehouseImages,
          })
        : null,
    [
      selectedChatShot,
      creationEditor?.materialState,
      sceneVisualHook.state,
      selectedShotStableId,
    ]
  );
  useEffect(() => {
    if (workspaceContext !== "video" || !activeStoryId || !selectedChatShot) return;
    const identity = selectedChatShot.stableShotId ?? selectedChatShot.shotIdentity ?? null;
    if (identity) {
      syncWarehouseShot(activeStoryId, identity, selectedChatShot.shotNo);
    }
  }, [
    workspaceContext,
    activeStoryId,
    selectedChatShot?.stableShotId,
    selectedChatShot?.shotIdentity,
    selectedChatShot?.shotNo,
  ]);
  useWarehouseConversationFocus({ storyId: activeStoryId, enabled: workspaceContext === "video", messages: conversationMessages, container: scrollRef, nodes: messageNodes });
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ storyId: number }>).detail;
      if (workspaceContext !== "video" || detail?.storyId !== activeStoryId) return;
      setClosedShotHistory(null);
      setShotFocusRevision(revision => revision + 1);
    };
    window.addEventListener(SHOT_CHAT_FOCUS_EVENT, open);
    return () => window.removeEventListener(SHOT_CHAT_FOCUS_EVENT, open);
  }, [activeStoryId, workspaceContext]);
  const freeConversation = !currentIntent && !hasStudioShots && !writingSession?.snapshot.draft?.length &&
    !activeSelection && !pendingMedia.length && !soundDirector.active && !bookMedia;
  const inputPlaceholder =
    workspaceContext === "book" && bookMedia?.candidateImageId ? _ui("说说镜头或人物怎么动…") :
    workspaceContext === "book" && remix.refs?.length === 1 ? _ui("说说想怎么改，或回复“做视频”…") :
    workspaceContext === "book" && remix.refs?.length === 2 ? _ui("说说想怎么改，或回复“统一色调”…") :
    workspaceContext === "book" && remix.refs?.length ? _ui("说说从每张图取什么，以及想生成几张…") :
    freeConversation ? _ui("想聊什么？") :
    composition ? '说说这张图还想怎么改…' :
    workspaceContext === "video" && pendingMedia.some(item => item.kind === "image") ? _ui("说说图片想怎么改…") :
    bookVideo && workspaceContext !== "video" ? "说说视频给谁看、想表达什么，或继续调整方案…" :
    pausedFrameChat.placeholder && (!selectedChatShot || pausedFrameChat.hasManualFrame) && !soundDirector.active && !pendingMedia.length && !activeSelection?.selection ? pausedFrameChat.placeholder :
    selectedChatShot && activeSelection?.imageId ? (language === "en" ? `Describe changes to image #${activeSelection.imageId}…` : `说说图片 #${activeSelection.imageId} 想怎么改…`) :
    selectedChatShot ? _ui("说说第 {0} 镜想怎么改…", [displayShotCode(selectedChatShot)]) :
    workspaceContext === "video" && !activeSelection?.selection && !pendingMedia.length && !soundDirector.active ? _ui("直接说想改哪个镜头的画面、音乐或视频…") :
    activeSelection?.sourceType === "storyboard-image"
      ? "描述这张图怎么改，例如：让小猫看向镜头…"
    : interactionMode === "publishing"
      ? "先把真实想法说出来，聊聊会一次只追问一个关键点…"
      : soundDirector.active && soundDirector.session?.question
        ? "回答当前声音问题，或点击上面的选项…"
        : soundDirector.active && soundDirector.session?.complete
          ? "请在上方声音方案中修改；结束声音导演后可继续普通聊天"
          : activeSelection
            ? "告诉聊聊这处想怎么改…"
            : pendingMedia.length > 0
              ? pendingMedia.some(item => item.kind === "image")
                ? "想提取哪部分？例如小猫、背景，或只保存图片…"
                : "补一句你希望怎么用这些素材…"
              : "说说这一版哪里需要推进…";

  const startRenamingTitle = () => {
    setTitleDraft(storyDisplayTitle);
    setIsRenamingTitle(true);
  };

  const cancelRenamingTitle = () => {
    setTitleDraft("");
    setIsRenamingTitle(false);
  };

  const saveStoryTitle = async () => {
    const nextTitle = titleDraft.trim();
    if (!nextTitle || isSavingTitle) {
      if (!nextTitle) toast.error("故事名称不能为空");
      return;
    }
    setIsSavingTitle(true);
    try {
      await renameStory(
        remoteStoryId ??
          (activeStoryId && activeStoryId > 0 ? activeStoryId : null),
        nextTitle
      );
      setIsRenamingTitle(false);
      toast.success("故事名称已修改");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "故事改名失败");
    } finally {
      setIsSavingTitle(false);
    }
  };

  useEffect(() => {
    const previousStoryId = draftStoryIdRef.current;
    if (previousStoryId != null && previousStoryId > 0) {
      saveStoryConversationDraft(previousStoryId, input);
    }
    const nextStoryId =
      activeStoryId && activeStoryId > 0 ? activeStoryId : null;
    setInput(nextStoryId ? loadStoryConversationDraft(nextStoryId) : "");
    draftStoryIdRef.current = nextStoryId;
  }, [activeStoryId]);

  useEffect(() => {
    if (!activeStoryId || activeStoryId <= 0) return;
    const save = () => {
      window.removeEventListener("pagehide", save);
      saveStoryConversationDraft(activeStoryId, input);
    };
    const timer = window.setTimeout(save, 200);
    window.addEventListener("pagehide", save);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [activeStoryId, input]);

  const saveLabel =
    saveStatus === "saving"
      ? "云端保存中"
      : saveStatus === "error"
        ? "云端保存失败，本地备份还在"
        : remoteStoryId || (activeStoryId && activeStoryId > 0)
          ? _ui("已云端保存 #{0}", [remoteStoryId ?? activeStoryId])
          : "待云端保存";
  const saveTitle =
    saveStatus === "saved" && lastSavedAt
      ? _ui("保存到当前账号的云端故事库：{0}", [new Date(lastSavedAt).toLocaleString()])
      : "保存到当前账号的云端故事库";

  const resizeAndFocusInput = useCallback(() => {
    requestAnimationFrame(() => {
      if (inlineInputRef.current) { inlineInputRef.current.focus(); return; }
      const ta = inputRef.current;
      if (!ta) return;
      ta.focus();
      ta.style.height = "auto";
      ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
    });
  }, []);

  const handleVoiceTranscribed = useCallback(
    (text: string) => {
      setInput(prev => (prev ? `${prev} ${text}` : text));
      resizeAndFocusInput();
    },
    [resizeAndFocusInput]
  );

  useEffect(() => {
    const applyCreationDraft = (event: Event) => {
      const detail = (event as CustomEvent<OpenCreationChatDetail>).detail;
      if (detail?.followLatest) {
        readingHistory.current = false;
        requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }));
      }
      if (detail?.imageId && detail.storyId === storySpineStore.getState().activeStoryId) {
        const { imageId, stableShotId, storyId } = detail;
        requestAnimationFrame(() => {
          if (storySpineStore.getState().activeStoryId === storyId)
            void referenceImageHandler.current(imageId, stableShotId);
        });
        return;
      }
      if (!detail?.draftMessage) { if (detail?.focusComposer) resizeAndFocusInput(); return; }
      if (!detail.preserveSelection) clearSelection();
      if (detail.autoSubmit) {
        setInput("");
        void sendMessage(detail.draftMessage);
        resizeAndFocusInput();
        return;
      }
      setInput(prev =>
        prev.trim()
          ? `${prev.trim()}\n\n${detail.draftMessage}`
          : (detail.draftMessage ?? "")
      );
      resizeAndFocusInput();
    };
    window.addEventListener("dt:open-creation-chat", applyCreationDraft);
    return () =>
      window.removeEventListener("dt:open-creation-chat", applyCreationDraft);
  }, [clearSelection, resizeAndFocusInput, sendMessage]);

  const handleVoiceError = useCallback((message: string, recovery?: "keyboard") => {
    if (!input.trim()) feedbackClock.reset();
    setVoiceNotice({ message, recovery });
  }, [input, feedbackClock.reset]);

  const allowLocalTranscription = import.meta.env.DEV && typeof location !== "undefined" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const voice = useVoiceInput({
    language: "zh",
    preferLive: true,
    allowLocalTranscription,
    scopeKey: `${accountId}:${activeStoryId}`,
    onPreview: setVoicePreview,
    onRecordingStarted: () => feedbackClock.begin(!input.trim()),
    onTranscribed: handleVoiceTranscribed,
    onError: handleVoiceError,
  });
  const jobIntakeStep = getJobIntakeStep(confirmedIntent);
  const showJobIntake =
    interactionMode === "story" &&
    jobIntakeStep !== "none" &&
    jobIntakeStep !== "done" &&
    !isReplying;

  useEffect(() => {
    pendingMediaRef.current = pendingMedia;
  }, [pendingMedia]);

  useEffect(() => {
    mediaScopeEpochRef.current += 1;
    setPendingMedia(current => {
      current.forEach(item => URL.revokeObjectURL(item.previewUrl));
      return [];
    });
    setPhotoAssetRequest(null);
  }, [creationEditor?.activeStoryId, remoteStoryId]);

  // 引用的是这个故事的图片行；换故事必须清空，否则会把上一个故事的图当参考发出去。
  useEffect(() => {
    chatImageRefsStore.getState().scopeToStory(imageStoryId);
  }, [imageStoryId]);

  useEffect(() => {
    if (pendingIntentDraft?.proposal?.id !== closedIntentProposalId) {
      setClosedIntentProposalId(null);
    }
  }, [closedIntentProposalId, pendingIntentDraft?.proposal?.id]);

  useEffect(
    () => () => {
      for (const attachment of pendingMediaRef.current) {
        URL.revokeObjectURL(attachment.previewUrl);
      }
    },
    []
  );

  const stageMediaFiles = useCallback(
    (files: FileList | File[]) => {
      const selection = selectChatMediaFiles({
        files,
        existingKeys: new Set(pendingMedia.map(item => item.fileKey)),
        availableSlots: MAX_CHAT_MEDIA_ATTACHMENTS - pendingMedia.length,
      });
      if (selection.rejected.length > 0) {
        const detail = selection.rejected
          .slice(0, 2)
          .map(item => `${item.fileName}：${item.reason}`)
          .join("；");
        toast.error(detail);
      }
      if (selection.accepted.length === 0) return;
      setPendingMedia(current => [
        ...current,
        ...selection.accepted.map(file => ({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          fileKey: chatMediaFileKey(file),
          kind: chatMediaKind(file)!,
          mimeType: inferChatMediaMime(file),
          previewUrl: URL.createObjectURL(file),
        })),
      ]);
      resizeAndFocusInput();
    },
    [pendingMedia, resizeAndFocusInput]
  );

  const removePendingMedia = useCallback((attachmentId: string) => {
    setPendingMedia(current => {
      const attachment = current.find(item => item.id === attachmentId);
      if (attachment) URL.revokeObjectURL(attachment.previewUrl);
      return current.filter(item => item.id !== attachmentId);
    });
  }, []);

  const handlesMediaDrag = (event: DragEvent<HTMLElement>) =>
    Array.from(event.dataTransfer.types).includes("Files");

  const handleMediaDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!handlesMediaDrag(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsMediaDragActive(true);
  };

  const handleMediaDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!handlesMediaDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleMediaDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!handlesMediaDrag(event)) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsMediaDragActive(false);
  };

  const handleMediaDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!handlesMediaDrag(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsMediaDragActive(false);
    if (event.dataTransfer.files.length) {
      stageMediaFiles(event.dataTransfer.files);
    }
  };

  const applyMaterialAdvice = useCallback(
    async (advice: MaterialAdvice) => {
      const storyId = creationEditor?.activeStoryId;
      if (
        !creationEditor ||
        storyId == null ||
        advice.targetShotNo == null ||
        !advice.targetStableShotId
      ) {
        toast.error("这条建议还没有明确归属镜头");
        return;
      }
      setApplyingAdviceImageId(advice.imageId);
      try {
        await creationEditor.applyStoryImageAdvice({
          imageId: advice.imageId,
          targetShotNo: advice.targetShotNo,
          targetStableShotId: advice.targetStableShotId,
          reason: advice.reason.slice(0, 500),
          videoDirection: advice.videoDirection,
        });
        setMaterialAdvices(current =>
          current.filter(item => item.imageId !== advice.imageId)
        );
        creationEditor.refetch();
        toast.success(
          `已放入 ${labelForShot(
            advice.targetShotNo,
            advice.targetStableShotId
          )}，运镜建议也写进镜头了`
        );
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "素材归类失败");
      } finally {
        setApplyingAdviceImageId(null);
      }
    },
    [creationEditor]
  );

  const scrollToLatestMessage = useCallback(() => {
    if (scrollRef.current) scrollToLatestChatTurn(scrollRef.current, messageNodes.current, conversationMessages, chatQueue.items);
  }, [conversationMessages, chatQueue.items]);
  // Only entering/closing history changes reading mode; incoming messages do not.
  const historyMode = useRef("");
  useEffect(() => {
    const key = `${accountId}:${activeStoryId}:${shotHistoryKey}:${showingShotHistory}:${shotFocusRevision}`;
    if (historyMode.current === key) return;
    historyMode.current = key;
    if (showingShotHistory) {
      readingHistory.current = true;
      requestAnimationFrame(() =>
        scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })
      );
      return;
    }
    readingHistory.current = false;
    scrollToLatestMessage();
  }, [accountId, activeStoryId, shotHistoryKey, showingShotHistory, shotFocusRevision, scrollToLatestMessage]);
  const followCurrentConversation = (target: { stableShotId?: string | null } | null = activeSelection) => {
    readingHistory.current = false;
    setClosedShotHistory(target?.stableShotId && activeStoryId ? `${activeStoryId}:${target.stableShotId}` : null);
  };
  const handleRevisionContentChange = useCallback(() => {
    if (!readingHistory.current) requestAnimationFrame(() => {
      if (!readingHistory.current) scrollToLatestMessage();
    });
  }, [scrollToLatestMessage]);

  // Auto-scroll on new messages
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || readingHistory.current) return;
    scrollToLatestMessage();
  }, [
    scrollToLatestMessage,
    messages,
    chatQueue.items,
    isReplying,
    returningGreeting,
    showJobIntake,
    pendingIntentDraft,
    materialAdvices,
    mediaProgress,
    photoAssetRequest,
    soundDirector.active,
    soundDirector.session?.workspace.revision,
  ]);

  const handleRegenerateImage = async () => {
    const text = input.trim();
    if (!text) {
      inputRef.current?.focus();
      return;
    }
    if (activeSelection?.sourceType !== "storyboard-image" || isReplying || voice.isBusy ||
      isImportingMedia || pendingMedia.length > 0 || soundDirector.active || mediaSubmissionRef.current) return;
    mediaSubmissionRef.current = true;
    setInput("");
    try {
      await sendSelectionEdit(text, { regenerateImage: true, imageProvider: revisionProvider });
    } finally {
      mediaSubmissionRef.current = false;
      resizeAndFocusInput();
    }
  };

  const canLocateFeedback = workspaceContext === "video" && activeStoryId && !pendingMedia.length &&
    !composition && !soundDirector.active && !mediaQuestion && !pausedFrameChat.hasManualFrame &&
    !activeSelection?.imageId && (!activeSelection?.selection || activeSelection.selection.kind === "time");
  const previousTurn = messages.at(-1);
  const latestSoundOffer = messages.findLast(row => row.id.startsWith("shot-sound-"))?.id;
  // Changing the outline never accepts or dismisses the preceding draft.
  let lastContentIndex = messages.length - 1;
  while (lastContentIndex > 0 && messages[lastContentIndex].id === "outline:" + messages[lastContentIndex - 1].id)
    lastContentIndex -= 2;
  const lastFilmReply = messages[lastContentIndex];
  const [newFilmTurn, setNewFilmTurn] = useState<string | null>(null);
  const approveFilm = useRef<(() => void) | null>(null);
  const filmStarting = useRef(false);

  const previousFeedback = previousTurn?.role === "assistant" && previousTurn.id === "reply:" + messages.at(-2)?.id
    ? messages.at(-2)?.selectionQuote : undefined;
  const feedbackDraft = [input, voicePreview].filter(Boolean).join(" ").trim();
  const feedbackPreview = canLocateFeedback && feedbackDraft && feedbackClock.snapshot && !hasInlineChatImages(feedbackDraft)
    ? locateTimelineFeedback(feedbackDraft, feedbackClock.snapshot, previousFeedback) : null;
  const trialUtils = trpc.useUtils();
  useEffect(()=>listenForProductionTurns(activeStoryId,({storyId,user,reply})=>{
    if (reply.id.startsWith("shot-sound-")) {
      readingHistory.current = false;
      setClosedShotHistory(shotHistoryKey);
    }
    void trialUtils.client.storyConversation.appendTurn.mutate({storyId,
      userMessage:{clientMessageId:user.id,content:user.content},
      assistantMessage:{clientMessageId:reply.id,content:reply.content}
    }).catch(()=>toast.error(_ui("这条制作问答保存在当前浏览器，暂未同步。")));
  }),[activeStoryId,trialUtils.client,_ui,shotHistoryKey]);

  useEffect(() => {
    if (workspaceContext !== "book" || !activeStoryId || !chatQueue.items.length) return;
    const completed = messages.flatMap((reply,index) => {
      const receipt = bookCutReceipt(reply);
      const user = messages[index - 1];
      if (!receipt || !("takeId" in receipt) || !receipt.previousTail || user?.role !== "user" ||
          !user.id.startsWith("book-production:")) return [];
      return user.content.split("\n补充要求：").slice(1).map(text => ({text,timestamp:user.timestamp}));
    });
    chatQueue.clearCompletedVideoSupplements(completed,writingSession?.snapshot.scope);
  }, [workspaceContext,activeStoryId,messages,chatQueue.items,writingSession?.snapshot.scope]);

  useEffect(() => {
    if (!chatQueue.paused || workspaceContext !== "book" || !activeStoryId) return;
    const messages = storySpineStore.getState().messages;
    const item = chatQueue.items.findLast(row => row.workspaceContext === "book" && row.status === "queued" &&
      !row.selection && bookCutRevisionReply(row.text,messages));
    if (!item) return;
    const revised = bookCutRevisionReply(item.text,messages);
    if (!revised || !chatQueue.takeBack(item.id)) return;
    followCurrentConversation(null);
    recordBookProductionTurn(activeStoryId,item.text,revised);
  }, [chatQueue.items,chatQueue.paused,workspaceContext,activeStoryId,messages]);

  useEffect(() => {
    if (workspaceContext !== "book" || !activeStoryId || !chatQueue.items.length) return;
    const completed = messages.flatMap((reply,index) => {
      const receipt = bookCutReceipt(reply);
      const user = messages[index - 1];
      if (!receipt || !("takeId" in receipt) || !receipt.previousTail || user?.role !== "user" ||
          !user.id.startsWith("book-production:")) return [];
      return user.content.split("\n补充要求：").slice(1).map(text => ({text,timestamp:user.timestamp}));
    });
    chatQueue.clearCompletedVideoSupplements(completed,writingSession?.snapshot.scope);
  }, [workspaceContext,activeStoryId,messages,chatQueue.items,writingSession?.snapshot.scope]);

  useEffect(() => {
    if (!chatQueue.paused || workspaceContext !== "book" || !activeStoryId) return;
    const messages = storySpineStore.getState().messages;
    const item = chatQueue.items.findLast(row => row.workspaceContext === "book" && row.status === "queued" &&
      !row.selection && bookCutRevisionReply(row.text,messages));
    if (!item) return;
    const revised = bookCutRevisionReply(item.text,messages);
    if (!revised || !chatQueue.takeBack(item.id)) return;
    followCurrentConversation(null);
    recordBookProductionTurn(activeStoryId,item.text,revised);
  }, [chatQueue.items,chatQueue.paused,workspaceContext,activeStoryId,messages]);

  function chatWritingSnapshot() {
    const storyId = remoteStoryId ?? activeStoryId;
    const reading = workspaceContext === "book" && storyId ? selectedReading(accountId, storyId) : undefined;
    if (reading && storyId) {
      const trial = trialUtils.bookWorkflow.get.getData({storyId})?.state.conversions.find(d=>d.id===reading && d.status==="review");
      if (!trial?.chapters) return;
      let shot=0;
      const text=trial.chapters.flatMap(ch=>bookManuscriptModules(ch.blocks).flatMap(m=>m.image || m.audio ? [] :
        [m.row?.format==="shot" ? "第 "+(++shot)+" 镜 · "+m.text : m.text]));
      return {scope:"reading:"+storyId+":"+trial.id+":"+trial.revision,cursor:0,manuscriptKind:"storyboard" as const,
        draft:[trial.trial?.label ?? trial.request,...text,trial.trial?.notes].filter(Boolean).join("\n").slice(0,200000)};
    }
    return bookRewriteChatSnapshot(writingSession?.getSnapshot(),useBookModuleActions.getState().session);
  }
  const trialOpen = trpc.shotTextTrials.open.useMutation({retry:false});
  const trialStorageKey = `shot-text-trial:${accountId}:${activeStoryId}`;
  type TrialView = {key:string;shotId:string;shotNo?:number;requested?:string};
  const [trialView,setTrialView] = useState<TrialView | null>(null);
  useEffect(()=>{
    try {
      const params=new URLSearchParams(location.search);
      const target=params.get("textTrialShot");
      const saved=JSON.parse(sessionStorage.getItem(trialStorageKey) ?? "null") as TrialView|null;
      setTrialView(target && params.get("storyId")===String(activeStoryId) && target!==saved?.shotId
        ? {key:trialStorageKey,shotId:target} : saved);
    }
    catch {setTrialView(null)}
  },[trialStorageKey]);
  const showTrial = (view:TrialView | null) => {
    setTrialView(view);
    if(view)sessionStorage.setItem(trialStorageKey,JSON.stringify(view));
    else sessionStorage.removeItem(trialStorageKey);
  };
  const selectedBookVideoRefs = workspaceContext === "book" ? remix.refs : [];
  const hasVideoSequenceSelection = selectedBookVideoRefs.length >= 2 && selectedBookVideoRefs.length <= 5;
  function beginSelectedBookVideo(text: string) {
    if (!activeStoryId || !hasVideoSequenceSelection || !isBookSelectedVideoRequest(text)) return false;
    const refs = chatImageRefsStore.getState();
    if (refs.storyId !== activeStoryId || refs.refs.length !== selectedBookVideoRefs.length) return false;
    const ids = refs.refs.map(ref=>ref.imageId);
    followCurrentConversation(null);
    recordBookProductionTurn(activeStoryId,text,`已用选中的 ${ids.length} 张图准备书稿视频。请核对开场、动作和结束画面。`,
      id=>`book-selected-video:${ids.join(":")}:${id}`);
    return true;
  }
  useEffect(()=>{
    if (!chatQueue.paused || !hasVideoSequenceSelection || !activeStoryId || workspaceContext !== "book") return;
    const item = chatQueue.items.find(row=>row.status === "queued" && row.workspaceContext === "book" &&
      !row.selection && isBookSelectedVideoRequest(row.text));
    if (item && chatQueue.takeBack(item.id)) beginSelectedBookVideo(item.text);
  },[activeStoryId,workspaceContext,chatQueue.items,chatQueue.paused,selectedBookVideoRefs]);

  const bookPair = workspaceContext === "book" ? twoImages.state : null;
  const singleBookEdit = bookPair?.draft.singleOutput;
  const frameEditSource = singleBookEdit && (singleBookEdit.refs.length === 1 || singleBookEdit.editSelectedFrame) ? singleBookEdit.refs[0] : undefined;
  const receiptImages = (bookPair?.candidates ?? []).map(c => ({
    imageId:c.imageId, imageUrl:c.imageUrl, caption:_ui("第 {0} 张",[c.index+1]), source:false,
  }));
  if (frameEditSource && receiptImages.length) receiptImages.unshift({
    imageId:frameEditSource.imageId, imageUrl:frameEditSource.imageUrl, caption:_ui("修改前"), source:true,
  });

  const selectedResult = useRef<{imageId:number; epoch:number; currentOffer: ReturnType<typeof currentBookImageOffer>} | null>(null);
  const recalledPhoto=useRef<{epoch:number;imageId:number;shot?:string;version:string;reading:string} | null>(null);
  const awaitingImageEdit = useRef<{imageId:number; epoch:number} | null>(null);
  function selectBookCandidate(candidate:{imageId:number;imageUrl:string}, keepReference = false) {
    if (!activeStoryId || bookPair?.status === "generating" || bookPair?.status === "uncertain" ||
        remix.status === "generating" || remix.status === "pending") return;
    remix.cancel();
    if (bookPair?.status === "confirming" && frameEditSource && frameEditSource.imageId !== candidate.imageId) twoImages.dismiss();
    const tray = chatImageRefsStore.getState();
    const at = locateBookImage(pictures.shots,candidate.imageId);
    if (!keepReference && input.includes(inlineImageToken(candidate.imageId))) {
      tray.remove(candidate.imageId);
      notifyBookDraftImage(activeStoryId,{...candidate,label:"#"+candidate.imageId},false);
      if (selectedResult.current?.imageId===candidate.imageId) selectedResult.current=null;
      return;
    }
    if (!tray.refs.some(ref => ref.imageId === candidate.imageId) || tray.storyId !== activeStoryId) {
      if (!keepReference && !hasInlineChatImages(input) && !(at && editLocation && at.moduleId !== editLocation.moduleId && tray.refs.length === 1)) tray.clear();
      const rejected=tray.toggle(activeStoryId, {imageId:candidate.imageId, imageUrl:candidate.imageUrl, label:_ui("候选图 #{0}",[candidate.imageId])});
      if (rejected) {toast.info(rejected); return;}
    }
    tray.promote(candidate.imageId);
    if (!keepReference) notifyBookDraftImage(activeStoryId,{...candidate,label:"#"+candidate.imageId},true);
    if (at) useBookPictureFocus.setState({at:{...at,storyId:activeStoryId,epoch:scopeEpoch}});
    selectedResult.current = {imageId:candidate.imageId, epoch:scopeEpoch, currentOffer:currentBookImageOffer(activeStoryId)};
    if (bookMedia?.candidateImageId) useBookMediaSession.getState().setSession(null);
    resizeAndFocusInput();
  }
  function sameBookRefs() {
    if(bookPair?.draft.shotLabel==="book-photo" && !pictures.working) return false;
    const independent = bookPair?.draft.bookEdits;
    if (independent) {
      const shot = pictures.shots[independent.shotNo-1];
      const slots = resolveBookPictureLighting({
        shotNo:independent.shotNo,edits:independent.instructions.map((text,index)=>({number:index+1,text})),
      },pictures.shots);
      return shot?.chapterId === independent.chapterId && slots.length === 2 &&
        slots.every((slot,index)=>slot.moduleId === independent.moduleIds[index] &&
          slot.frame?.imageId === bookPair?.draft.refs[index]?.imageId);
    }
    const basket = chatImageRefsStore.getState();
    return bookPair && basket.storyId === activeStoryId && bookPair.draft.refs.length === basket.refs.length &&
      bookPair.draft.refs.every((ref,i)=>ref.imageId === basket.refs[i].imageId);
  }
  function quoteIndependentBookImages(request: NonNullable<ReturnType<typeof bookPictureLightingRequest>>, original: string) {
    if (remix.status === "generating" || remix.status === "pending") return false;
    const shot = pictures.shots[request.shotNo-1];
    const [first,second] = resolveBookPictureLighting(request,pictures.shots);
    if (request.edits.length !== 2 || !shot || !first?.frame?.imageId || !second?.frame?.imageId ||
        !first.moduleId || !second.moduleId) return false;
    const firstRef = {imageId:first.frame.imageId,imageUrl:first.frame.url,label:"第 1 张"};
    const secondRef = {imageId:second.frame.imageId,imageUrl:second.frame.url,label:"第 2 张"};
    if (!twoImages.arm([firstRef,secondRef],original,undefined,"",{bookEdits:{
      shotNo:request.shotNo,chapterId:shot.chapterId,moduleIds:[first.moduleId,second.moduleId],
      instructions:[first.text,second.text],
    }})) return false;
    remix.cancel();
    return true;
  }

  function quoteBookPair() {
    const basket = chatImageRefsStore.getState();
    const words = input.trim() || (bookPair?.status === "confirming" ? bookPair.draft.instruction : "");
    if (!words || !activeStoryId || basket.storyId !== activeStoryId || !basket.refs.length || remix.status === "pending" || remix.status === "generating") return;
    if (twoImageInstruction(words,1).length > 2000) { toast.info(_ui("请缩短本次改图要求。")); return; }
    if (twoImages.arm(basket.refs, words)) {
      remix.cancel();
      setInput("");
      resizeAndFocusInput();
    }
  }
  async function continueBookImage(reply: "video" | "single-video" | "edit", text: string, inline?: typeof remix.refs): Promise<boolean> {
    if (!activeStoryId || !accountId || workspaceContext !== "book" || pendingMedia.length ||
        isImportingMedia || voice.isBusy || isReplying || ["generating", "pending", "confirming"].includes(remix.status) ||
        (bookPair && bookPair.status !== "done")) return false;

    const refs = chatImageRefsStore.getState();
    const attached = inline ?? (refs.storyId === activeStoryId ? refs.refs : []);
    if (!attached.length && emptyPicture.current?.storyId === activeStoryId && emptyPicture.current.epoch === scopeEpoch) {
      recordBookProductionTurn(activeStoryId,text,bookPictureLabel(emptyPicture.current)+" 还没有图，点高亮的画面描述即可准备出图。");
      setInput("");
      return true;
    }
    const offer = currentBookImageOffer(activeStoryId);
    // References from the finished order can still be in the tray. A new pair belongs to the two-image video flow.
    if (attached.length > 1 && !(offer && bookPair && sameBookRefs())) return false;
    const recentShot = imageHistory.findLast(row => pictures.atMessage(row));
    const focusedShot = recentShot && pictures.atMessage(recentShot);
    const latestRound = [...resultHistory.values()].findLast(round =>
      !focusedShot || !recentShot || round.timestamp >= recentShot.timestamp ||
      round.images.some(image => focusedShot.choices.some(choice => choice.id === image.imageId)));
    const picked = selectedResult.current;
    const explicit = attached.length === 1 && (inline?.length || !offer || (picked?.currentOffer === offer &&
      picked.epoch === scopeEpoch && picked.imageId === attached[0].imageId)) ? attached[0] : undefined;
    const source = bookMedia && {imageId: bookMedia.candidateImageId, imageUrl: bookMedia.imageUrl};
    const progress = imageHistory.findLast(row => row.id.startsWith("book-image-progress:") && row.photoUrl &&
      (!recentShot || row.timestamp >= recentShot.timestamp || focusedShot?.choices.some(choice => choice.url === row.photoUrl)));
    const newestImages = progress?.photoUrl && progress.timestamp > (latestRound?.timestamp ?? 0)
      ? [{imageUrl:progress.photoUrl, imageId:undefined}] : latestRound?.images;
    if (reply !== "edit" && workFormatIntent(text) && !explicit && !source && !offer) {
      const latestTurn = imageHistory.at(-1);
      const lastImageAt = Math.max(latestRound?.timestamp ?? 0, progress?.timestamp ?? 0);
      if (!lastImageAt || (latestTurn && latestTurn.timestamp > lastImageAt)) return false;
    }
    const candidates = offer?.images ?? (source ? [source] : newestImages);
    const selected = explicit ?? (candidates?.length === 1 ? candidates[0] : undefined);
    if (!selected) {
      if (!candidates?.length) return false;
      toast.info("先点一下要继续制作的那张候选图。");
      return true;
    }

    const {imageUrl} = selected;
    const epoch = scopeEpoch;
    const submission = draftEpoch.current;
    const version = selectedBookVersion(accountId, activeStoryId);
    const reading = selectedReading(accountId, activeStoryId);
    const current = () => storySpineStore.getState().storyScopeEpoch === epoch &&
      storySpineStore.getState().activeStoryId === activeStoryId && storySpineStore.getState().accountId === accountId &&
      draftEpoch.current === submission && currentDraft.current === input && chatImageRefsStore.getState().refs === refs.refs &&
      currentBookImageOffer(activeStoryId) === offer &&
      selectedBookVersion(accountId,activeStoryId) === version && selectedReading(accountId,activeStoryId) === reading;
    let id = selected.imageId ?? inlineImages.find(image => image.imageUrl === imageUrl)?.imageId;
    if (!id) {
      try {
        const material = await trialUtils.client.storyAgent.storyMaterialState.query({storyId: activeStoryId});
        id = material?.warehouseImages?.find(image => image.imageUrl === imageUrl)?.id;
      } catch {
        toast.info("暂时读不到这张图，请稍后再试。");
        return true;
      }
    }
    if (!current()) return true;
    if (!id) { toast.info("这张图尚未在当前故事的仓库中找到。"); return true; }

    if (reply === "edit") {
      useBookImageCompositionSession.getState().setSession(null);
      useBookMediaSession.getState().setSession(null);
      refs.clear();
      refs.toggle(activeStoryId, {imageId:id, imageUrl, label:"图片 #" + id});
      awaitingImageEdit.current = {imageId:id, epoch};
      recordBookProductionTurn(activeStoryId, text, `已选图片 #${id}。你想改哪里？`);
    } else {
      let catalog = pictures.shots;
      if (reply === "video") {
        if (!pictures.working) {toast.info("请回到当前采用的分镜，核对本镜的图位后制作视频。");return true;}
        try { catalog = await trialUtils.chapters.shotPictures.fetch(pictures.scope,{staleTime:0}); }
        catch { if (current()) toast.error("暂时读不到分镜图位，请重新发送。");return true; }
        if (!current()) return true;
      }
      const slot = pictureSlot(id,catalog);
      const shot = slot && catalog.find(s => s.chapterId === slot.chapterId && s.plan?.some(p => p.moduleId === slot.moduleId));
      if (reply === "video" && !slot && catalog.some(s=>s.plan?.length && s.choices.some(c=>c.id===id))) {
        toast.info("这张图还不能唯一定位到一个图位，请从对应镜头制作视频。");return true;
      }
      if (reply === "video" && shot && slot) {
        try {
          const ids = videoFramesFromBookPicture(shot,slot.moduleId,id);
          if (ids) {
            const target = await bookVideoShotId(shot.chapterId,shot.moduleId);
            if (!current()) return true;
            useBookImageCompositionSession.getState().setSession(null);
            useBookMediaSession.getState().setSession(null);
            refs.clear();
            const number = shot.sourceShotNo ?? catalog.indexOf(shot)+1;
            recordBookProductionTurn(activeStoryId,text,`第 ${String(number).padStart(2,"0")} 镜按分镜顺序使用 ${ids.map(i=>"#"+i).join(" → ")}。请核对运镜和分段报价。`,
              "book-selected-video:"+ids.join(":")+":"+target+":"+crypto.randomUUID());
            setInput(value=>value===input ? "" : value);
            resizeAndFocusInput();
            return true;
          }
        } catch (error) { if (current()) toast.info(error instanceof Error ? error.message : "暂时无法核对本镜图片。");return true; }
      }
      if (bookMedia?.candidateImageId === id) {
        setInput(value=>value===input ? "" : value);
        resizeAndFocusInput();
        return true;
      }
      const editor = useBookModuleActions.getState().session;
      const chapterId = slot?.chapterId ?? (editor?.storyId === activeStoryId ? editor.chapterId : undefined);
      if (!chapterId) { toast.info("请先打开当前故事的书稿，再制作这张图的视频。"); return true; }
      const doc = editor?.chapterDocument;
      const rows = Number(doc?.chapterId) === chapterId ? doc?.blocks ?? [] : [];
      const direction = shot && shotOutputSource(rows, rows.findIndex(row => row.id === shot.moduleId), "video")?.prompt;
      const number = shot?.plan?.find(p => p.moduleId === slot?.moduleId)?.number ?? 1;
      const parts = direction?.split(/(?:硬切|切换|切)(?:到|向|至|入)/u);
      const motion = parts?.[number-1]?.trim().replace(/时$/u, "") || shot?.picture?.split("\n")[number-1];
      const durationSec = Math.min(10, Math.max(1, Math.round(shot?.durationFrames ? shot.durationFrames / 30 / (shot.plan?.length || 1) : 5)));
      const motionPrompt = [motion, "以这张图为首帧，保持画面中的人物身份、服装、随身物件和环境。延续原图动作，一个连续镜头。"].filter(Boolean).join("。").replace(/。{2,}/gu, "。");
      useBookImageCompositionSession.getState().setSession(null);
      refs.clear();
      useBookMediaSession.getState().setSession({
        key: "candidate-video:" + id, accountId, epoch, storyId:activeStoryId, chapterId,
        moduleId:slot?.moduleId ?? "image-" + id, shotNo:shot ? catalog.indexOf(shot) + 1 : undefined,
        candidateImageId:id, imageUrl, motionPrompt, durationSec,
      });
      recordBookProductionTurn(activeStoryId, text, `已用图片 #${id} 准备 ${durationSec} 秒的单镜头视频。可继续说明怎么动，或核对报价后确认。`);
    }
    setInput(value => value === input ? "" : value);
    resizeAndFocusInput();
    return true;
  }

  const mergingBookPerson = useRef(false);
  const stoppingBookProp = useRef<number | null>(null);
  const paletteJob = useRef<number | null>(null);
  const [matchingPalette, setMatchingPalette] = useState(false);
  const cleaningPrint = useRef<number | null>(null);
  const [photoSelectionEpoch,setPhotoSelectionEpoch]=useState<number|null>(null);
  const fromVideoPhoto=useRef<{storyId:number;epoch:number;input:string}|null>(null);
  const selectingPhotoRegion=workspaceContext==="book" && (photoSelectionEpoch===scopeEpoch || bookPhotoIntent(input)?.kind==="local");
  const [cleaningPrintScope,setCleaningPrintScope] = useState<number | null>(null);
  const fieldLabelZh = (field: string) => ({
    emotion: "情绪", emotionCharge: "强度", beat: "节拍", shotType: "景别", cameraMove: "运镜",
    cameraAngle: "机位", durationMs: "时长", dialogue: "台词", subject: "主体", action: "动作",
    location: "场景", timeLight: "光线", sound: "声音", mood: "氛围", transitionIn: "入转场",
    transitionOut: "出转场", videoPrompt: "视频提示词",
  }[field] ?? field);
  const updateShotFieldsMut = trpc.storyAgent.updateStoryShotFields.useMutation();
  const updateVideoEditMut = trpc.creationAgent.updateVideoEdit.useMutation();
  const handleSubmit = async () => {
    draftEpoch.current++;
    const submittedInput = input;
    let chatIntent: StoryChatIntentDecision | null = null;
    if (activeStoryId && !isReplying && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      const pinnedRefs =
        chatImageRefsStore.getState().storyId === activeStoryId
          ? chatImageRefsStore.getState().refs
          : [];
      const inlineRefIds = extractInlineImageRefIds(submittedInput);
      const warehouseSelIds =
        readWarehouseChatSelection(activeStoryId)?.imageIds ?? [];
      const selectionRefIds =
        activeSelection?.sourceType === "storyboard-image" &&
        typeof activeSelection.imageId === "number" &&
        activeSelection.imageId > 0
          ? [activeSelection.imageId]
          : [];
      const effectiveRefIds = Array.from(
        new Set([
          ...pinnedRefs.map(r => r.imageId),
          ...inlineRefIds,
          ...(pinnedRefs.length === 0 && inlineRefIds.length === 0
            ? warehouseSelIds.length > 0
              ? warehouseSelIds
              : selectionRefIds
            : []),
        ])
      );
      const cleanInstruction =
        stripInlineImageRefTokens(submittedInput) || submittedInput.trim();
      const clock = readFeedbackClock(activeStoryId);
      const selectedCue = clock?.selectedCueId
        ? clock.cues.find(c => c.id === clock.selectedCueId)
        : undefined;
      const hasInlineImageChips = hasInlineChatImages(submittedInput);
      const hasTextSelection = Boolean(
        activeSelection?.selection?.kind === "text" ||
          (activeSelection?.selectedText && !activeSelection?.imageId)
      );
      chatIntent = classifyStoryChatIntent({
        rawInput: submittedInput,
        workspaceContext,
        inVideoEditor,
        effectiveRefImageIds: effectiveRefIds,
        pinnedRefCount: pinnedRefs.length,
        hasInlineImageChips,
        hasPausedFrame: Boolean(
          pausedFrameChat.hasManualFrame || pausedFrameChat.contextLabel
        ),
        hasSelectedSubtitleCue: Boolean(selectedCue),
        hasTextSelection,
        dialogueHookCanRefine: dialogueHook.canRefine,
        sceneVisualHookState: sceneVisualHook.active
          ? sceneVisualHook.state
          : null,
      });

      const appendMessagesDeduped = (user: ChatMessage, reply: ChatMessage) => {
        if (!activeStoryId) return;
        const latest = storySpineStore.getState();
        if (latest.activeStoryId !== activeStoryId) return;
        latest.setMessages(rows => {
          const next = [...rows];
          if (!next.some(m => m.id === user.id)) next.push(user);
          if (!next.some(m => m.id === reply.id)) next.push(reply);
          return next;
        });
      };
      const appendHookReply = (user: ChatMessage, replyText: string) => {
        if (!activeStoryId || !replyText.trim()) return;
        const reply: ChatMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: replyText,
          timestamp: Date.now() + 1,
        };
        appendMessagesDeduped(user, reply);
        void trialUtils.client.storyConversation.appendTurn
          .mutate({
            storyId: activeStoryId,
            userMessage: { clientMessageId: user.id, content: user.content },
            assistantMessage: { clientMessageId: reply.id, content: replyText },
          })
          .catch(() => undefined);
      };
      const focusTimelineShot = (info: {
        stableShotId: string;
        shotNo: number;
        timelineFrame: number;
      }) => {
        if (creationEditor?.setSelectedShotNo) {
          creationEditor.setSelectedShotNo(info.shotNo);
        }
        openConversationShot(info.stableShotId);
        syncWarehouseShot(activeStoryId, info.stableShotId, info.shotNo);
        seekChatReference({
          timelineFrame: info.timelineFrame,
          stableShotId: info.stableShotId,
          autoPlay: false,
        });
      };

      // 对话改镜头字段（免费）：把「第 N 镜的 情绪/景别/时长/运镜/转场/台词 改成 X」识别出来直接落库。
      if (chatIntent.action === "shot_field_edit") {
        const fieldEdits = chatIntent.edits;
        const shotNo = fieldEdits[0].shotNo;
        const shot = storyShots.find((row: { shotNo?: string | number; stableShotId?: string; shotIdentity?: string }) => Number(row.shotNo) === shotNo);
        const stableShotId = shot?.stableShotId ?? shot?.shotIdentity;
        const state = storySpineStore.getState();
        const user: ChatMessage = { id: crypto.randomUUID(), role: "user", content: submittedInput, timestamp: Date.now() };
        state.setMessages(rows => [...rows, user]);
        let content: string;
        if (!stableShotId) {
          content = `没有找到第 ${shotNo} 镜，未做任何修改。`;
        } else {
          const applied: string[] = [];
          let failed: string | null = null;
          for (const edit of fieldEdits) {
            const patch = edit.field === "durationMs" ? {} : { [edit.field]: String(edit.value) };
            const metadata = edit.field === "durationMs" ? { durationMs: Number(edit.value) } : undefined;
            const result = await updateShotFieldsMut.mutateAsync({
              storyId: activeStoryId, stableShotId,
              ...(Object.keys(patch).length ? { patch } : {}), ...(metadata ? { metadata } : {}),
            });
            if (result.status === "ok") applied.push(`${fieldLabelZh(edit.field)}→「${edit.value}」`);
            else { failed = result.error; break; }
          }
          content = failed
            ? `修改中断：${failed}（已改：${applied.join("、") || "无"}）`
            : `已改第 ${shotNo} 镜：${applied.join("、")}（免费，未改原视频）。`;
          if (applied.length) {
            await loadStory(activeStoryId, { silent: true, expectedActiveStoryId: activeStoryId }).catch(() => undefined);
            void trialUtils.storyAgent.storyMaterialState.invalidate({ storyId: activeStoryId }).catch(() => undefined);
          }
        }
        const reply: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content, timestamp: Date.now() + 1 };
        appendMessagesDeduped(user, reply);
        void trialUtils.client.storyConversation.appendTurn.mutate({ storyId: activeStoryId,
          userMessage: { clientMessageId: user.id, content: user.content },
          assistantMessage: { clientMessageId: reply.id, content },
        }).catch(() => toast.info("字段已修改，聊天记录暂未同步。"));
        setInput(""); resizeAndFocusInput(); return true;
      }

      if (chatIntent.action === "dialogue_rewrite") {
        const state = storySpineStore.getState();
        const user: ChatMessage = { id: crypto.randomUUID(), role: "user", content: submittedInput, timestamp: Date.now() };
        const recentMessages = state.messages
          .slice(-4)
          .filter(m => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
          .map(m => ({ role: m.role as "user" | "assistant", content: m.content.slice(0, 600) }));
        const focus = selectedCue
          ? {
              selectedText: selectedCue.text.slice(0, 200),
              timeSec: +(selectedCue.startFrame / 30).toFixed(2),
              ...(selectedCue.provenance?.kind === "shot-dialogue" &&
              selectedCue.provenance.stableShotId
                ? { stableShotId: selectedCue.provenance.stableShotId }
                : {}),
            }
          : clock?.range
            ? {
                rangeStartSec: +(clock.range.startMs / 1000).toFixed(2),
                rangeEndSec: +(clock.range.endMs / 1000).toFixed(2),
              }
            : activeSelection?.selection?.kind === "time"
              ? {
                  rangeStartSec: activeSelection.selection.startSec,
                  rangeEndSec: activeSelection.selection.endSec,
                }
              : activeSelection?.stableShotId || activeSelection?.shotNo != null
                ? {
                    ...(activeSelection.stableShotId
                      ? { stableShotId: activeSelection.stableShotId }
                      : {}),
                    ...(activeSelection.shotNo != null
                      ? { shotNo: activeSelection.shotNo }
                      : {}),
                    ...(activeSelection.selectedText
                      ? { selectedText: activeSelection.selectedText.slice(0, 200) }
                      : {}),
                  }
                : clock?.positionMs != null &&
                    Number.isFinite(clock.positionMs) &&
                    clock.positionMs > 0
                  ? { timeSec: +(clock.positionMs / 1000).toFixed(2) }
                  : undefined;
        state.setMessages(rows => [...rows, user]);
        feedbackClock.change("");
        pausedFrameChat.change("");
        setInput("");
        resizeAndFocusInput();
        if (chatIntent.mode === "refine") {
          void dialogueHook.refine(submittedInput, focus, recentMessages);
        } else {
          void dialogueHook.start(submittedInput, focus, recentMessages);
        }
        return true;
      }

      if (chatIntent.action === "shot_speed_edit") {
        const speedIntent = chatIntent.intent;
        const state = storySpineStore.getState();
        const user: ChatMessage = { id: crypto.randomUUID(), role: "user", content: submittedInput, timestamp: Date.now() };
        state.setMessages(rows => [...rows, user]);
        feedbackClock.change("");
        pausedFrameChat.change("");
        setInput("");
        resizeAndFocusInput();
        let replyText = "";
        try {
          const mat = await trialUtils.storyAgent.storyMaterialState.fetch({ storyId: activeStoryId });
          const orderedItems = [...(mat?.timeline?.items ?? [])].sort(
            (a, b) => (a.timelineStartFrame ?? 0) - (b.timelineStartFrame ?? 0)
          );
          const item = orderedItems[speedIntent.shotNo - 1];
          if (!item) {
            replyText = `没有找到第 ${String(speedIntent.shotNo).padStart(2, "0")} 镜，未做任何修改。`;
          } else {
            const defaultTransform = item.transform ?? {
              cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1,
              zoom: 1, panX: 0, panY: 0, rotationDeg: 0, flipX: false, flipY: false,
            };
            const clips = item.visualClips?.length ? item.visualClips : [];
            const changes: string[] = [];
            if (clips.length) {
              for (let ci = 0; ci < clips.length; ci++) {
                const clip = clips[ci];
                const curRate = clip.effects?.playbackRate ?? 1;
                const nextRate = computeNextPlaybackRate(curRate, speedIntent);
                await updateVideoEditMut.mutateAsync({
                  storyId: activeStoryId,
                  stableShotId: item.stableShotId,
                  takeId: clip.takeId,
                  clipId: clip.id,
                  sourceStartSec: clip.sourceStartSec,
                  sourceEndSec: clip.sourceEndSec,
                  effects: {
                    playbackRate: nextRate,
                    reverse: clip.effects?.reverse ?? false,
                    volume: clip.effects?.volume ?? 1,
                    muted: clip.effects?.muted ?? false,
                    motionPreset: clip.effects?.motionPreset ?? null,
                  },
                  transform: clip.transform ?? defaultTransform,
                });
                changes.push(
                  clips.length > 1
                    ? `第${ci + 1}段 ${curRate.toFixed(2)}x → ${nextRate.toFixed(2)}x`
                    : `${curRate.toFixed(2)}x → ${nextRate.toFixed(2)}x`
                );
              }
            } else if (item.primaryVideoEdit) {
              const p = item.primaryVideoEdit;
              const curRate = p.effects?.playbackRate ?? 1;
              const nextRate = computeNextPlaybackRate(curRate, speedIntent);
              await updateVideoEditMut.mutateAsync({
                storyId: activeStoryId,
                stableShotId: item.stableShotId,
                takeId: p.takeId,
                clipId: null,
                sourceStartSec: p.sourceStartSec,
                sourceEndSec: p.sourceEndSec,
                effects: {
                  playbackRate: nextRate,
                  reverse: p.effects?.reverse ?? false,
                  volume: p.effects?.volume ?? 1,
                  muted: p.effects?.muted ?? false,
                  motionPreset: p.effects?.motionPreset ?? null,
                },
                transform: defaultTransform,
              });
              changes.push(`${curRate.toFixed(2)}x → ${nextRate.toFixed(2)}x`);
            } else {
              replyText = `第 ${String(speedIntent.shotNo).padStart(2, "0")} 镜当前没有可调速的视频片段（若为静态图需先生成视频）。`;
            }
            if (changes.length) {
              await loadStory(activeStoryId, { silent: true, expectedActiveStoryId: activeStoryId }).catch(() => undefined);
              await trialUtils.storyAgent.storyMaterialState.invalidate({ storyId: activeStoryId }).catch(() => undefined);
              replyText = `已调整第 ${String(speedIntent.shotNo).padStart(2, "0")} 镜画面速度：${changes.join("，")}（免费，说「撤销」可恢复）。`;
            }
          }
        } catch (err) {
          replyText = `调速失败：${err instanceof Error ? err.message : "请稍后重试"}`;
        }
        const reply: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content: replyText, timestamp: Date.now() + 1 };
        appendMessagesDeduped(user, reply);
        void trialUtils.client.storyConversation.appendTurn.mutate({
          storyId: activeStoryId,
          userMessage: { clientMessageId: user.id, content: user.content },
          assistantMessage: { clientMessageId: reply.id, content: replyText },
        }).catch(() => undefined);
        return true;
      }

      if (chatIntent.action === "place_image_as_shot") {
        const imagePlacementIntent = chatIntent.intent;
        const state = storySpineStore.getState();
        const user: ChatMessage = {
          id: crypto.randomUUID(),
          role: "user",
          content: submittedInput,
          timestamp: Date.now(),
        };
        state.setMessages(rows => [...rows, user]);
        feedbackClock.change("");
        pausedFrameChat.change("");
        setInput("");
        chatImageRefsStore.getState().clear();
        resizeAndFocusInput();
        void (async () => {
          let replyText = "";
          let insertedShotQuote: ChatMessage["selectionQuote"] | undefined;
          let insertedInfo: {
            stableShotId: string;
            shotNo: number;
            timelineFrame: number;
          } | null = null;
          try {
            const mat = await trialUtils.storyAgent.storyMaterialState.fetch({
              storyId: activeStoryId,
            });
            const matItems = mat?.timeline?.items ?? [];
            const gaps = detectTimelineVisualGaps({
              items: matItems,
              subtitleTracks: mat?.timeline?.extensions?.subtitleTracks,
              audioTracks: mat?.timeline?.extensions?.audioTracks,
              minGapFrames: 15,
            });
            const playheadFrame =
              clock && typeof clock.positionMs === "number"
                ? Math.round((clock.positionMs / 1000) * 30)
                : null;
            const resolved = resolveVideoImageShotPlacement({
              intent: imagePlacementIntent,
              items: matItems,
              shots: creationEditor?.shots ?? [],
              gaps,
              playheadFrame,
            });
            if (!resolved) {
              replyText = "未找到对应的镜头或时间位置，请核对镜号后再试。";
            } else {
              const inserted = await trialUtils.client.storyAgent.insertStoryShotAfter.mutate({
                storyId: activeStoryId,
                stableShotId: resolved.anchorStableShotId,
                timelineFrame: resolved.timelineFrame,
                durationFrames: resolved.durationFrames,
                visualLayer: resolved.visualLayer,
                referencedImageId: imagePlacementIntent.imageId,
                rippleFollowingItems: resolved.rippleFollowingItems,
                subject: `图片 #${imagePlacementIntent.imageId}`,
                ...(resolved.dialogueSummary
                  ? {
                      dialogue: resolved.dialogueSummary,
                      scriptText: resolved.dialogueSummary,
                    }
                  : {}),
              });
              if (inserted.status !== "ok" || !inserted.insertedStableShotId) {
                throw new Error(
                  inserted.status === "error"
                    ? inserted.error
                    : "放入时间轴失败"
                );
              }
              const renumbered =
                await trialUtils.client.storyAgent.renumberShotsByTimeline.mutate({
                  storyId: activeStoryId,
                });
              const finalShotNo =
                renumbered.order.find(
                  o => o.stableShotId === inserted.insertedStableShotId
                )?.shotNo ?? inserted.insertedShotNo;
              const secText = (resolved.durationFrames / 30).toFixed(1);
              const code = String(finalShotNo).padStart(2, "0");
              replyText = resolved.filledExistingGap
                ? `已将图片 #${imagePlacementIntent.imageId} 放入${resolved.label}，作为独立的第 ${code} 镜（${secText}s，未移动后续音画）。点击该镜头即可直接开始制作视频。`
                : `已将图片 #${imagePlacementIntent.imageId} 插入${resolved.label}，作为独立的第 ${code} 镜（${secText}s，后续镜头已顺移避免重叠）。点击该镜头即可直接开始制作视频。`;
              insertedInfo = {
                stableShotId: inserted.insertedStableShotId,
                shotNo: finalShotNo,
                timelineFrame: resolved.timelineFrame,
              };
              insertedShotQuote = {
                sourceType: "shot",
                sourceId: inserted.insertedStableShotId,
                storyId: activeStoryId,
                stableShotId: inserted.insertedStableShotId,
                shotNo: finalShotNo,
                selectedText: `第 ${code} 镜`,
              };
            }
          } catch (err) {
            replyText = `放入时间轴失败：${err instanceof Error ? err.message : "请稍后重试"}`;
          }
          const reply: ChatMessage = {
            id: crypto.randomUUID(),
            role: "assistant",
            content: replyText,
            timestamp: Date.now() + 1,
            ...(insertedShotQuote ? { selectionQuote: insertedShotQuote } : {}),
          };
          // Persist the turn BEFORE loadStory replaces messages from server body.
          await trialUtils.client.storyConversation.appendTurn
            .mutate({
              storyId: activeStoryId,
              userMessage: { clientMessageId: user.id, content: user.content },
              assistantMessage: { clientMessageId: reply.id, content: replyText },
            })
            .catch(() => undefined);
          if (insertedInfo) {
            await Promise.all([
              loadStory(activeStoryId, {
                silent: true,
                expectedActiveStoryId: activeStoryId,
              }).catch(() => undefined),
              trialUtils.storyAgent.storyMaterialState
                .invalidate({ storyId: activeStoryId })
                .catch(() => undefined),
            ]);
            focusTimelineShot(insertedInfo);
          }
          appendMessagesDeduped(user, reply);
        })();
        return true;
      }

      if (chatIntent.action === "insert_blank_shot") {
        const insertBetweenIntent = chatIntent.intent;
        const state = storySpineStore.getState();
        const user: ChatMessage = {
          id: crypto.randomUUID(),
          role: "user",
          content: submittedInput,
          timestamp: Date.now(),
        };
        state.setMessages(rows => [...rows, user]);
        feedbackClock.change("");
        pausedFrameChat.change("");
        setInput("");
        chatImageRefsStore.getState().clear();
        resizeAndFocusInput();
        void (async () => {
          try {
            const mat = await trialUtils.storyAgent.storyMaterialState.fetch({
              storyId: activeStoryId,
            });
            const matItems = mat?.timeline?.items ?? [];
            const gaps = detectTimelineVisualGaps({
              items: matItems,
              subtitleTracks: mat?.timeline?.extensions?.subtitleTracks,
              audioTracks: mat?.timeline?.extensions?.audioTracks,
              minGapFrames: 15,
            });
            const playheadFrame =
              clock && typeof clock.positionMs === "number"
                ? Math.round((clock.positionMs / 1000) * 30)
                : null;
            const resolved = resolveVideoImageShotPlacement({
              intent: {
                imageId: 0,
                placement: insertBetweenIntent.placement,
                instruction: insertBetweenIntent.instruction,
              },
              items: matItems,
              shots: creationEditor?.shots ?? [],
              gaps,
              playheadFrame,
            });
            if (!resolved) {
              throw new Error("未找到对应的镜头位置，请核对镜号后再试。");
            }
            await sceneVisualHook.continueIntoTrailingGap({
              anchorStableShotId: resolved.anchorStableShotId,
              timelineFrame: resolved.timelineFrame,
              instruction: insertBetweenIntent.instruction,
              onShotFocused: focusTimelineShot,
              onAssistantReply: replyText => appendHookReply(user, replyText),
            });
          } catch (err) {
            const replyText = `新增镜头失败：${err instanceof Error ? err.message : "请稍后重试"}`;
            const reply: ChatMessage = {
              id: crypto.randomUUID(),
              role: "assistant",
              content: replyText,
              timestamp: Date.now() + 1,
            };
            if (
              storySpineStore.getState().storyScopeEpoch ===
                state.storyScopeEpoch &&
              storySpineStore.getState().activeStoryId === activeStoryId
            ) {
              state.setMessages(rows => [...rows, reply]);
            }
          }
        })();
        return true;
      }

      if (chatIntent.action === "refine_active_scene") {
        const activeRoute = chatIntent.route;
        const state = storySpineStore.getState();
        const user: ChatMessage = {
          id: crypto.randomUUID(),
          role: "user",
          content: submittedInput,
          timestamp: Date.now(),
        };
        state.setMessages(rows => [...rows, user]);
        feedbackClock.change("");
        pausedFrameChat.change("");
        setInput("");
        chatImageRefsStore.getState().clear();
        resizeAndFocusInput();
        const refIds =
          activeRoute.kind === "refine_candidate"
            ? [activeRoute.candidate.imageId, ...pinnedRefs.map(r => r.imageId)]
            : pinnedRefs.map(r => r.imageId);
        void sceneVisualHook.refineWithFeedback({
          feedback: cleanInstruction,
          referenceImageIds: Array.from(new Set(refIds)).slice(0, 4),
        });
        return true;
      }

      if (
        chatIntent.action === "continue_trailing_shot" ||
        chatIntent.action === "single_image_to_video" ||
        chatIntent.action === "plan_scene_visual"
      ) {
        const state = storySpineStore.getState();
        const user: ChatMessage = {
          id: crypto.randomUUID(),
          role: "user",
          content: submittedInput,
          timestamp: Date.now(),
        };
        state.setMessages(rows => [...rows, user]);
        feedbackClock.change("");
        pausedFrameChat.change("");
        setInput("");
        chatImageRefsStore.getState().clear();
        resizeAndFocusInput();
        const explicitShotNo = extractExplicitTargetShotNo(cleanInstruction);
        const explicitShot =
          explicitShotNo != null
            ? creationEditor?.shots.find(s => s.shotNo === explicitShotNo)
            : undefined;
        const explicitStableShotId =
          explicitShot?.stableShotId ?? explicitShot?.shotIdentity ?? undefined;
        const explicitItem = explicitStableShotId
          ? creationEditor?.materialState?.timeline?.items?.find(
              it => it.stableShotId === explicitStableShotId
            )
          : undefined;
        const rememberedRef = effectiveRefIds.length
          ? getRememberedFrameSeekDetail(effectiveRefIds[0])
          : null;
        const timelineFrame = explicitStableShotId
          ? (explicitItem?.timelineStartFrame ?? 0)
          : (rememberedRef?.timelineFrame ??
            (clock && typeof clock.positionMs === "number"
              ? Math.round((clock.positionMs / 1000) * 30)
              : undefined));
        void sceneVisualHook.start({
          instruction: cleanInstruction,
          stableShotId:
            explicitStableShotId ??
            rememberedRef?.stableShotId ??
            activeSelection?.stableShotId ??
            undefined,
          timelineFrame,
          referenceImageIds: effectiveRefIds,
          autoOpenComposer: chatIntent.action === "plan_scene_visual",
          onShotFocused: focusTimelineShot,
          onAssistantReply: replyText => appendHookReply(user, replyText),
        });
        return true;
      }
    }
    if (activeStoryId && !pendingMedia.length && !isImportingMedia && !voice.isBusy &&
      sendShotSoundChat({storyId: activeStoryId, text: submittedInput.trim()})) {
      setInput(""); resizeAndFocusInput(); return;
    }
    if ((workspaceContext==="book" || workspaceContext==="video") && accountId && activeStoryId && !pendingMedia.length &&
        !warehouseQuote && !pausedFrameChat.hasManualFrame && !composition && !voice.isBusy && !isImportingMedia &&
        requestedShotFilms(submittedInput).length) {
      const chapter = Number(new URLSearchParams(location.search).get("chapterId")) || useBookModuleActions.getState().session?.chapterId;
      const scope=chapter && Number.isSafeInteger(chapter) ? chapter : 0;
      const refs=chatImageRefsStore.getState();
      const text=hasInlineChatImages(submittedInput) || refs.storyId!==activeStoryId || !refs.refs.length || /#\s*\d/u.test(submittedInput)
        ? submittedInput : refs.refs.map(ref=>"#"+ref.imageId).join(" ")+" "+submittedInput;
      recordBookProductionTurn(activeStoryId,text,"正在核对镜头素材、时长和原任务。",user=>"book-shot-film:"+scope+":"+user);
      setInput("");resizeAndFocusInput();return;
    }
    if(workspaceContext==="video" && activeStoryId && onOpenPublishingWorkspace && !pendingMedia.length &&
      !pausedFrameChat.hasManualFrame && !warehouseQuote && !voice.isBusy && !isImportingMedia) {
      const photo=bookPhotoIntent(submittedInput);
      if(photo?.kind==="quote" && photo.shot) {
        fromVideoPhoto.current={storyId:activeStoryId,epoch:scopeEpoch,input:submittedInput};
        onOpenPublishingWorkspace();return;
      }
    }
    const inlineBook = workspaceContext==="book" && hasInlineChatImages(submittedInput) &&
      !(videoWorkspace?.view === "editing" && !/放(?:入|进|回|在|到).{0,6}(?:书稿|正文|文章)|采用这张|就用这张/u.test(submittedInput));
    const tray = chatImageRefsStore.getState();
    const implicitPrintTargets = workspaceContext === "book" && tray.storyId === activeStoryId &&
      !warehouseQuote && !pausedFrameChat.hasManualFrame && !composition ? tray.refs.map(ref=>ref.imageId) : [];
    const cleanup = !pendingMedia.length && !voice.isBusy && !isImportingMedia &&
      chatPrintCleanupRequest(submittedInput,implicitPrintTargets);
    if (cleanup && activeStoryId && accountId) {
      if (cleaningPrint.current === scopeEpoch || isReplying) return;
      cleaningPrint.current = scopeEpoch;
      setCleaningPrintScope(scopeEpoch);
      const current = () => {
        const scope = storySpineStore.getState();
        return scope.storyScopeEpoch === scopeEpoch && scope.activeStoryId === activeStoryId && scope.accountId === accountId;
      };
      try {
        const result = await trialUtils.client.storyAgent.visualUnderstanding.cleanPrint.mutate({
          storyId:activeStoryId,imageId:cleanup.imageId,instruction:cleanup.instruction,
        });
        if (!current()) return;
        const changes = [result.border && "裁去纸边",result.inscriptions > 0 && `清理了 ${result.inscriptions} 处边缘题字`].filter(Boolean).join("，");
        const reply = `已在本地为 #${cleanup.imageId} ${changes}。新候选 #${result.imageId}，0 算力。` +
          (cleanup.edit.text && !result.inscriptions ? "如果画面里还有字，请在引用图上框选。" : "");
        const id = "book-result:"+result.imageId;
        recordBookProductionTurn(activeStoryId,submittedInput,reply,
          messages.some(m=>m.id===id) ? undefined : id,result.imageUrl);
        setInput(value=>value===submittedInput ? "" : value);
        await Promise.allSettled([trialUtils.chapters.shotPictures.invalidate({storyId:activeStoryId,accountId}),
          trialUtils.bookMedia.feedbackHistory.invalidate({storyId:activeStoryId}),trialUtils.bookMedia.imageEditHistory.invalidate({storyId:activeStoryId}),
          trialUtils.storyAgent.storyImages.invalidate({storyId:activeStoryId}),trialUtils.storyAgent.storyMaterialState.invalidate({storyId:activeStoryId})]);
      } catch (error) {
        if (current()) recordBookProductionTurn(activeStoryId,submittedInput,error instanceof Error ? error.message : "本地清理遇到问题，请重试。");
      } finally {
        if (cleaningPrint.current === scopeEpoch) {cleaningPrint.current=null;setCleaningPrintScope(null);}
      }
      return;
    }
    if (workspaceContext === "book" && pausedFrameChat.hasManualFrame && !inlineBook && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      const handled = await pausedFrameChat.handle(submittedInput.trim());
      if (handled) {
        if (handled === "handled") setInput(current => current === submittedInput ? "" : current);
        return;
      }
    }
    if (warehouseQuote && submittedInput.trim() && !inlineBook && !pendingMedia.length && !pausedFrameChat.hasManualFrame) {
      if (voice.isBusy || isImportingMedia || isReplying) return;
      const take = completedTakeAssets.data?.find(t => t.id === warehouseQuote.videoTakeId && t.storyId === activeStoryId);
      if (!take?.videoUrl || take.status !== "available") { toast.info(completedTakeAssets.isFetching ? "正在读取引用的视频。" : "这条视频暂时不可用，请重新选择。"); return; }
      const words = submittedInput.trim();
      const quote = {...warehouseQuote, stableShotId: take.stableShotId};
      if (/^(?:请问|为什么|如何)|[?？]$/u.test(words)) {
        await sendMessage(words, undefined, undefined, {workspaceContext, selection: quote});
      } else if (!localFeedback.submitReference(quote, words)) { toast.info("未能提交视频修改，请核对引用和说明。"); return; }
      setInput(current => current === submittedInput ? "" : current);
      resizeAndFocusInput();
      return;
    }
    let filmRequest = submittedInput.trim();
    let inlinePalette: ReturnType<typeof parseColorTransferIntent> = null;
    let inlineRefs: typeof remix.refs | undefined;
    if (workspaceContext==="book" && activeStoryId && accountId && !pendingMedia.length && !isImportingMedia && !voice.isBusy && !composition) {
      let selected = chatImageRefsStore.getState().storyId===activeStoryId ? chatImageRefsStore.getState().refs : [];
      try {
        if (inlineBook) {
          filmRequest = bookInlineWords(submittedInput);
          if (!filmRequest) { toast.info("请在图片旁写下要采用哪张，或想怎么改。");return; }
          selected = inlineChatImageIds(submittedInput).map(id=>{
            const ref=inlineImages.find(i=>i.imageId===id) ?? selected.find(i=>i.imageId===id);
            if (!ref) throw new Error("图片 #"+id+" 尚未载入，请从当前书稿重新点选。");
            return {imageId:id,imageUrl:ref.imageUrl,label:ref.label};
          });
          inlineRefs = selected;
          inlinePalette = parseColorTransferIntent(bookMentionText(submittedInput));
        } else if (/^(?:满意[，,。\s]*|这张(?:图)?[，,。\s]*)?(?:放进|放入)(?:文章|书稿|正文)[吧。！!\s]*$/u.test(filmRequest)) {
          const last = imageHistory.at(-1);
          const offer = currentBookImageOffer(activeStoryId);
          const recent = offer?.images ?? (last && resultHistory.get(last.id)?.images);
          const finished = recent?.length === 1 ? recent[0] : last?.id.startsWith("book-image-progress:") && last.photoUrl
            ? {imageUrl:last.photoUrl} : undefined;
          if (finished && (!selected.length || bookPair?.status==="done" && sameBookRefs())) {
            const image=inlineImages.find(item=>item.imageUrl===finished.imageUrl);
            selected=image?.imageId ? [{imageId:image.imageId,imageUrl:image.imageUrl,label:image.label}] : [];
          }
        }
        const focusedDrawing = bookMedia?.candidateImageId ? {imageId:bookMedia.candidateImageId,imageUrl:bookMedia.imageUrl,label:"#"+bookMedia.candidateImageId} : undefined;
        if(bookPair?.status==="confirming" && bookPair.draft.shotLabel==="book-photo" && singleBookEdit &&
          sameBookRefs() && !inlineBook && keepQuotedPhotoStyle(submittedInput)) {
          const instruction=[singleBookEdit.instruction, "本次补充："+submittedInput].join("\n");
          if(instruction.length>2000) {toast.info("请精简本次补充。"); return;}
          if(twoImages.arm(singleBookEdit.refs,submittedInput,undefined,"book-photo",{singleOutput:{...singleBookEdit,instruction}})) setInput("");
          return;
        }
        const photoIntent=bookPhotoIntent(submittedInput);
        if(photoIntent) {
          if(!pictures.working) {toast.info("请回到当前可编辑的分镜稿。");return;}
          if(isReplying || addingBookPicture.current || bookPair?.status==="generating" || bookPair?.status==="uncertain" ||
            remix.status==="generating" || remix.status==="pending") {toast.info("请先核对当前任务。");return;}
          const sendEpoch=draftEpoch.current, version=selectedBookVersion(accountId,activeStoryId), reading=selectedReading(accountId,activeStoryId);
          const basket=chatImageRefsStore.getState().refs;
          const sameBook=()=>{const s=storySpineStore.getState();return s.accountId===accountId && s.activeStoryId===activeStoryId &&
            s.storyScopeEpoch===scopeEpoch && version===selectedBookVersion(accountId,activeStoryId) && reading===selectedReading(accountId,activeStoryId);};
          const sameDraft=()=>sameBook() && draftEpoch.current===sendEpoch && currentDraft.current===submittedInput && chatImageRefsStore.getState().refs===basket;
          addingBookPicture.current=true;
          try {
            const material=await trialUtils.storyAgent.storyMaterialState.fetch({storyId:activeStoryId});
            if(!sameDraft()) return;
            const assets=material?.warehouseImages?.filter(i=>i.availability!=="missing" && i.status!=="rejected") ?? [];
            const refs=photoReferences(photoIntent.words,selected,assets);
            if(!refs.length && !(photoIntent.kind==="quote" && photoIntent.toneShot)) {
              const recent=currentBookImageOffer(activeStoryId)?.images;
              const last=recent?.length===1 && recent[0];
              const current=focusedDrawing ?? (last && assets.find(i=>i.imageUrl===last.imageUrl));
              if(current) refs.push("imageId" in current ? current : {imageId:current.id,imageUrl:current.imageUrl,label:"#"+current.id});
            }
            let origin="";
            if(photoIntent.kind==="origin" || photoIntent.kind==="local" && photoIntent.asksModel) {
              if(refs.length!==1) throw Error("请点选要查看制作记录的那一张图。");
              const result=await trialUtils.client.storyAgent.bookPhotoOrigin.query({storyId:activeStoryId,imageId:refs[0].imageId});
              if(!sameDraft()) return;
              origin=`图片 #${refs[0].imageId}：${result.method ?? "现有回执未记录模型"}${result.parent ? "，底图 #"+result.parent : ""}。`;
            }
            if(photoIntent.kind==="origin") {
              recordBookProductionTurn(activeStoryId,submittedInput,origin);setInput("");return;
            }
            if(photoIntent.kind==="local") {
              const job=localPhotoRequest(photoIntent,submittedInput,refs,assets);
              setMatchingPalette(true);
              const result=await trialUtils.client.storyAgent.transferImageColor.mutate({...job,storyId:activeStoryId,bookCandidate:true,
                requestId:crypto.randomUUID(),instruction:photoIntent.words.slice(0,500)});
              const row=result.results[0];
              if(!row || row.status!=="ok") throw Error(row?.error ?? "这次局部修复暂未完成。");
              const applyToDraft=sameDraft();
              if(sameBook()) {
                recordBookProductionTurn(activeStoryId,submittedInput,origin+`已处理 #${job.targets[0].imageId}，新候选 #${row.imageId}，0 算力。`,
                  messages.some(m=>m.id==="book-result:"+row.imageId) ? undefined : "book-result:"+row.imageId,row.imageUrl);
                if(applyToDraft) {
                  setPhotoSelectionEpoch(null);
                  chatImageRefsStore.setState({storyId:activeStoryId,refs:[{imageId:row.imageId,imageUrl:row.imageUrl,label:"#"+row.imageId}]});
                  setInput("");
                  if(bookMedia) useBookMediaSession.getState().setSession(null);
                }
              }
              await Promise.allSettled([trialUtils.chapters.shotPictures.invalidate(pictures.scope),trialUtils.bookMedia.feedbackHistory.invalidate({storyId:activeStoryId}),
                trialUtils.bookMedia.imageEditHistory.invalidate({storyId:activeStoryId}),trialUtils.storyAgent.storyMaterialState.invalidate({storyId:activeStoryId}),
                trialUtils.storyAgent.storyImages.invalidate({storyId:activeStoryId})]);
            } else {
              const at=useBookPictureFocus.getState().at;
              const focus=at?.storyId===activeStoryId && at.epoch===scopeEpoch ? at : undefined;
              const shots=pictures.inlineShots.length ? pictures.inlineShots : await trialUtils.chapters.shotPictures.fetch(pictures.scope,{staleTime:0});
              if(!sameDraft()) return;
              const recalled=recalledPhoto.current;
              const hint=recalled && recalled.epoch===scopeEpoch && recalled.version===version && recalled.reading===reading &&
                refs.some(r=>r.imageId===recalled.imageId) ? recalled.shot : undefined;
              const dest=destinationPicture({...photoIntent,shot:photoIntent.shot ?? hint},shots,focus);
              if(photoIntent.toneShot && !refs.length) refs.push(paletteFrame(shots,photoIntent.toneShot,dest.shotNo));
              const basis=await trialUtils.client.storyAgent.bookModuleVisualBasis.query({storyId:activeStoryId,chapterId:dest.shot.chapterId,moduleId:dest.slot.moduleId});
              if(!sameDraft()) return;
              if(!basis) throw Error("图位已变化，请重新点选。");
              const output=crossShotPhotoQuote(photoIntent,dest,refs,basis);
              if(!twoImages.arm(output.refs,submittedInput,undefined,"book-photo",{singleOutput:output})) throw Error("请先核对当前报价。");
              chatImageRefsStore.setState({storyId:activeStoryId,refs:output.refs});
              remix.cancel(); if(bookMedia) useBookMediaSession.getState().setSession(null);
              setInput(""); resizeAndFocusInput();
            }
          } catch(error) {if(sameBook()) {
            const feedback=error instanceof Error ? error.message : "暂未完成，请重试。";
            if(photoIntent.kind==="local" && feedback.includes("框选")) setPhotoSelectionEpoch(scopeEpoch);
            recordBookProductionTurn(activeStoryId,submittedInput,feedback);
          }}
          finally {addingBookPicture.current=false;setMatchingPalette(false);}
          return;
        }
        const plan=bookInlinePicturePlan(submittedInput,selected,pictures.inlineShots,focusedDrawing);
        if (plan?.error) {toast.info(plan.error);return;}
        if (plan?.adopt || plan?.edit) {
          if (isReplying || addingBookPicture.current || bookPair?.status==="generating" || bookPair?.status==="uncertain" ||
              remix.status==="generating" || remix.status==="pending") {toast.info("请先核对当前任务。");return;}
          const epoch=draftEpoch.current;
          const basketAtSubmit=chatImageRefsStore.getState().refs;
          const versionAtSubmit=selectedBookVersion(accountId,activeStoryId), readingAtSubmit=selectedReading(accountId,activeStoryId);
          const writingAtSubmit=writingSession?.getSnapshot();
          const sameStory=()=>storySpineStore.getState().storyScopeEpoch===scopeEpoch &&
            storySpineStore.getState().activeStoryId===activeStoryId;
          const current=()=>sameStory() && draftEpoch.current===epoch && currentDraft.current===submittedInput &&
            selectedBookVersion(accountId,activeStoryId)===versionAtSubmit && selectedReading(accountId,activeStoryId)===readingAtSubmit &&
            (!writingAtSubmit || useDesktopWritingSession.getState().session?.getSnapshot().scope===writingAtSubmit.scope) &&
            basketAtSubmit===chatImageRefsStore.getState().refs;
          addingBookPicture.current=true;
          try {
            const place = plan.adopt && pictures.preparePlacement(plan.adopt,plan.adopt.ref.imageId);
            if (plan.edit?.keepDrawing) {
              const [base,...references]=plan.edit.refs;
              setMatchingPalette(true);
              try {
                const ids=references.map(ref=>ref.imageId);
                const {results}=await trialUtils.client.storyAgent.transferImageColor.mutate({
                  storyId:activeStoryId,requestId:crypto.randomUUID(),bookCandidate:true,matchTone:"ink",
                  source:{imageId:ids[0]},referenceImageIds:ids,targets:[{imageId:base.imageId}],instruction:filmRequest.slice(0,500),
                });
                const row=results[0];
                if (!row || row.status!=="ok") throw Error(row?.error ?? "画风候选未完成。");
                if (!sameStory()) return;
                const placement=place && current() && await place();
                if (!sameStory()) return;
                const reply=`已保留 #${base.imageId} 的构图，按 ${ids.map(id=>"#"+id).join("、")} 匹配色调、墨线和纸纹。新候选 #${row.imageId}，本地处理，0 算力。`;
                const resultId="book-result:"+row.imageId;
                recordBookProductionTurn(activeStoryId,submittedInput,[placement,reply].filter(Boolean).join("\n"),messages.some(m=>m.id===resultId)?undefined:resultId);
                if (current()) {
                  setInput("");
                  if (bookPair?.status==="confirming" && bookPair.draft.refs[0]?.imageId===base.imageId) twoImages.dismiss();
                }
                await Promise.allSettled([trialUtils.chapters.shotPictures.invalidate(pictures.scope),trialUtils.bookMedia.feedbackHistory.invalidate({storyId:activeStoryId}),
                  trialUtils.bookMedia.imageEditHistory.invalidate({storyId:activeStoryId}),trialUtils.storyAgent.storyMaterialState.invalidate({storyId:activeStoryId}),
                  trialUtils.storyAgent.storyImages.invalidate({storyId:activeStoryId})]);
              } finally {setMatchingPalette(false);}
              return;
            }
            let output;
            if (plan.edit) {
              const {slot,refs,style,words}=plan.edit;
              if (style) {
                const basis=await trialUtils.client.storyAgent.bookModuleVisualBasis.query({storyId:activeStoryId,...slot});
                if (!current()) return;
                if (!basis) throw new Error("请重新打开要修改的图位。");
                output=bookStyleEdit(refs[0],words,slot,basis,refs.slice(1),true,true);
              } else output={refs,bookPicture:slot,editSelectedFrame:true,instruction:words};
              if (!output || output.instruction.length>2000) throw new Error("请精简改图要求后重新报价。");
            }
            const receipt=place && await place();
            if (!sameStory()) return;
            if (receipt && (!output || !current())) recordBookProductionTurn(activeStoryId,submittedInput,receipt);
            if (!current()) return;
            if (output) {
              if (!twoImages.arm(output.refs,submittedInput,undefined,"",{singleOutput:output},receipt)) {
                if (receipt) recordBookProductionTurn(activeStoryId,submittedInput,receipt);
                throw new Error("请先核对当前改图任务。");
              }
              chatImageRefsStore.setState({storyId:activeStoryId,refs:output.refs});
              remix.cancel();
              if (bookMedia?.candidateImageId) useBookMediaSession.getState().setSession(null);
            } else if (plan.adopt) chatImageRefsStore.getState().remove(plan.adopt.ref.imageId);
            setInput(value=>value===submittedInput ? "" : value);
            resizeAndFocusInput();
          } finally {addingBookPicture.current=false;}
          return;
        }
      } catch (err) {toast.error(err instanceof Error ? err.message : "未能读取本次选图，请重试。");return;}
    }
    const stop = workspaceContext === "book" && bookPropStop(filmRequest);
    if (stop && activeStoryId && accountId && !pendingMedia.length && !voice.isBusy && !isImportingMedia && !composition) {
      if (stoppingBookProp.current === scopeEpoch) return;
      stoppingBookProp.current = scopeEpoch;
      try {
        if (await pictures.withdrawProp(filmRequest, stop, bookMedia?.candidateImageId)) {
          setInput(value => value === submittedInput ? "" : value);
          resizeAndFocusInput();
        }
      } catch (error) {
        if (storySpineStore.getState().storyScopeEpoch === scopeEpoch)
          toast.error(error instanceof Error ? error.message : "未能保存这条撤销要求。");
      } finally {
        if (stoppingBookProp.current === scopeEpoch) stoppingBookProp.current = null;
      }
      return;
    }
    if (workspaceContext === "book" && activeStoryId && accountId && !pendingMedia.length &&
        !voice.isBusy && !isImportingMedia && storyboardSequenceRequest(filmRequest)) {
      const reply = readVisibleStoryboardSequence(activeStoryId, accountId, storyboardSequenceShotNumber(filmRequest));
      recordBookProductionTurn(activeStoryId, filmRequest, reply ?? "请先打开要分析的分镜版本，我会按那一稿的画面顺序整理。");
      setInput("");
      resizeAndFocusInput();
      return;
    }
    const compound = bookToneThenMotion(filmRequest);
    if (compound && activeStoryId && accountId && (workspaceContext==="book" || workspaceContext==="video") &&
        !pendingMedia.length && !composition && !isImportingMedia && !voice.isBusy) {
      if (paletteJob.current===scopeEpoch) return;
      const tray = chatImageRefsStore.getState();
      const selected = bookMedia ? bookMedia.candidateImageId ?? pictures.shots.flatMap(s=>s.choices).find(c=>c.url===bookMedia.imageUrl)?.id
        : workspaceContext==="book" ? (tray.storyId===activeStoryId ? tray.refs[0]?.imageId : undefined) : activeSelection?.imageId;
      const explicitShot = /(?:第\s*)?(?<!\d)(\d{1,3})\s*镜/u.exec(filmRequest);
      const shotNo = explicitShot ? Number(explicitShot[1]) : !selected && workspaceContext==="video" ? activeSelection?.shotNo : undefined;
      const reading = selectedReading(accountId,activeStoryId);
      if (selectedBookVersion(accountId,activeStoryId) || (reading && workspaceContext==="book" && !pictures.shots.length)) {
        toast.info("请在当前已采用的分镜中选择要修改的画面。");
        return;
      }
      const current = ()=>storySpineStore.getState().storyScopeEpoch===scopeEpoch && storySpineStore.getState().activeStoryId===activeStoryId &&
        !selectedBookVersion(accountId,activeStoryId) && selectedReading(accountId,activeStoryId)===reading;
      paletteJob.current=scopeEpoch;
      setMatchingPalette(true);
      try {
        const made = await prepareBookToneMotion(trialUtils,{storyId:activeStoryId,accountId,imageId:selected ?? undefined,shotNo:shotNo ?? undefined,
          tone:compound.tone,cards:videoCards.latest,current});
        if (!current() || !made) return;
        const refs=chatImageRefsStore.getState();
        const editor=useBookMediaSession.getState();
        if (workspaceContext==="book" && made.imageUrl && editor.session?.key===bookMedia?.key &&
            refs.refs[0]?.imageId===tray.refs[0]?.imageId) {
          if (editor.session) editor.setSession(null);
          if (made.target!==made.result) refs.remove(made.target);
          selectBookCandidate({imageId:made.result,imageUrl:made.imageUrl},true);
        }
        recordBookProductionTurn(activeStoryId,filmRequest,`第 ${String(made.shotNo).padStart(2,"0")} 镜，第一步已按开场图 #${made.reference} 为后段图 #${made.target} 调色，结果 #${made.result}，0 算力。第二步已用这张新图准备后段动作，确认报价后渲染。`,made.replyId);
        setInput(value=>value===submittedInput ? "" : value);
        await Promise.allSettled([trialUtils.bookMedia.feedbackHistory.invalidate({storyId:activeStoryId}),
          trialUtils.chapters.shotPictures.invalidate(pictures.scope),trialUtils.bookMedia.imageEditHistory.invalidate({storyId:activeStoryId}),
          trialUtils.storyAgent.storyMaterialState.invalidate({storyId:activeStoryId})]);
      } catch (error) {if (current()) toast.error(error instanceof Error ? error.message : "暂未完成本次修改。");}
      finally {if (paletteJob.current===scopeEpoch) {paletteJob.current=null;setMatchingPalette(false);}}
      return;
    }
    const previousColors=previousPaletteRequest(filmRequest);
    if(previousColors && activeStoryId && accountId && workspaceContext==="book" && !composition &&
        !pendingMedia.length && !isImportingMedia && !voice.isBusy) {
      if(paletteJob.current===scopeEpoch) return;
      const reading=selectedReading(accountId,activeStoryId);
      if(selectedBookVersion(accountId,activeStoryId) || (reading && !pictures.shots.length)) {
        toast.info("请在当前采用的分镜中选择要调色的图片。"); return;
      }
      const scope={storyId:activeStoryId,accountId};
      const current=()=>storySpineStore.getState().storyScopeEpoch===scopeEpoch && storySpineStore.getState().activeStoryId===activeStoryId &&
        !selectedBookVersion(accountId,activeStoryId) && selectedReading(accountId,activeStoryId)===reading;
      const tray=chatImageRefsStore.getState();
      const focus=bookMedia ? {imageId:bookMedia.candidateImageId,imageUrl:bookMedia.imageUrl,chapterId:bookMedia.chapterId,blockId:bookMedia.moduleId} :
        {imageId:tray.storyId===activeStoryId ? tray.refs[0]?.imageId : undefined};
      paletteJob.current=scopeEpoch;setMatchingPalette(true);
      try {
        if(bookMedia?.prepare) await bookMedia.prepare();
        const done=await matchPreviousBookColors(trialUtils,scope,focus,previousColors,filmRequest,current,messages.at(-1));
        if(!done || !current()) return;
        const {at,refs,target,result,placed}=done;
        const resultId="book-result:"+result.imageId;
        const reply=`第 ${String(at.shotNo).padStart(2,"0")} 镜第 ${at.number} 张：原图 #${target.id}，参考 ${refs.map(id=>"#"+id).join("、")}。本地调色，0 算力。`+
          (placed ? `图位已使用 #${result.imageId}。` : `新候选 #${result.imageId}。`);
        recordBookProductionTurn(activeStoryId,filmRequest,reply,messages.some(m=>m.id===resultId) ? undefined : resultId);
        setInput(value=>value===submittedInput ? "" : value);
        await Promise.allSettled([trialUtils.chapters.shotPictures.invalidate(scope),trialUtils.bookMedia.feedbackHistory.invalidate({storyId:activeStoryId}),
          trialUtils.storyAgent.storyMaterialState.invalidate({storyId:activeStoryId}),trialUtils.bookMedia.imageEditHistory.invalidate({storyId:activeStoryId}),
          trialUtils.storyAgent.storyImages.invalidate({storyId:activeStoryId})]);
        if(current() && !bookMedia && chatImageRefsStore.getState().refs===tray.refs) {
          tray.remove(target.id);selectBookCandidate(result,true);
        }
      } catch(error) {
        if(current()) {recordBookProductionTurn(activeStoryId,filmRequest,error instanceof Error ? error.message : "未能完成本地调色。");setInput(value=>value===submittedInput ? "" : value);}
      } finally {if(paletteJob.current===scopeEpoch) {paletteJob.current=null;setMatchingPalette(false);}}
      return;
    }
    const grade=bookExposureGradeIntent(filmRequest);
    const exposure=grade ?? bookExposureIntent(filmRequest);
    if (exposure && activeStoryId && workspaceContext==="book" && !pendingMedia.length && !isImportingMedia && !voice.isBusy && !composition) {
      const page=new URLSearchParams(location.search);
      const modules=useBookModuleActions.getState().session;
      const chapterId=bookMedia?.chapterId ?? (modules?.storyId===activeStoryId ? modules.chapterId : undefined) ??
        (page.get("storyId")===String(activeStoryId) ? Number(page.get("chapterId")) : undefined);
      if (!chapterId) {toast.info("请打开这张图所在的书稿再确认明暗。");return;}
      if (paletteJob.current===scopeEpoch) return;
      const tray=chatImageRefsStore.getState();
      const selected = bookMedia
        ? bookMedia.candidateImageId ?? pictures.shots.flatMap(shot => shot.choices).find(image => image.url === bookMedia.imageUrl)?.id
        : tray.storyId === activeStoryId && tray.refs.length === 1 ? tray.refs[0].imageId : undefined;
      const selectedShot = locateBookImage(pictures.shots, selected);
      const imageId = exposure.imageId ?? (!exposure.shotNo || selectedShot?.shotNo === exposure.shotNo ? selected : undefined);
      const scope={storyId:activeStoryId,chapterId,imageId};
      const here=()=>storySpineStore.getState().storyScopeEpoch===scopeEpoch && storySpineStore.getState().activeStoryId===activeStoryId;
      paletteJob.current=scopeEpoch;
      try {
        if (grade) {
          const result=await trialUtils.client.storyAgent.matchBookExposure.mutate({...scope,shotNo:grade.shotNo,requestId:crypto.randomUUID()});
          if (here()) recordBookProductionTurn(activeStoryId,filmRequest,"第 "+grade.shotNo+" 镜的 #"+result.originalId+" 已按 #"+result.referenceId+
            " 的整体明暗调整。新候选 #"+result.imageId+"，本地调色，0 算力。","book-result:"+result.imageId);
          await Promise.all([trialUtils.bookMedia.feedbackHistory.invalidate({storyId:activeStoryId}),trialUtils.bookMedia.imageEditHistory.invalidate({storyId:activeStoryId}),
            trialUtils.chapters.shotPictures.invalidate({storyId:activeStoryId}),trialUtils.storyAgent.storyImages.invalidate({storyId:activeStoryId}),
            trialUtils.storyAgent.storyMaterialState.invalidate({storyId:activeStoryId})]);
        } else {
          const result=await trialUtils.client.storyAgent.confirmBookExposure.mutate({...scope,shotNo:exposure.shotNo});
          if (here()) recordBookProductionTurn(activeStoryId,filmRequest,"第 "+String(result.shotNo).padStart(2,"0")+" 镜的 #"+result.imageId+
            " 已设为后续画面的明暗参考。下一镜按自己的内容出图；确认新的明暗后从那一镜起更新。");
          await trialUtils.storyAgent.bookModuleVisualBasis.invalidate({storyId:activeStoryId});
        }
        if (here()) {setInput(value=>value===submittedInput ? "" : value);resizeAndFocusInput();}
      } catch (error) {if (here()) toast.error(error instanceof Error ? error.message : "暂时无法更新这镜的明暗。");}
      finally {if (paletteJob.current===scopeEpoch) paletteJob.current=null;}
      return;
    }
    if (activeStoryId && (workspaceContext==="book" || workspaceContext==="video") && !pendingMedia.length && !voice.isBusy &&
        !isImportingMedia && !composition && !bookMedia && videoCards.latest.size) {
      const number = /(?:第\s*(\d+)\s*镜|(?:^|\s)(\d{2})镜)/u.exec(filmRequest);
      const targetNo = number ? Number(number[1] ?? number[2]) : undefined;
      const last = messages.at(-1);
      const card = [...videoCards.byId.values()].reverse().find(item=>{
        if (videoCards.latest.get(item.root)?.id!==item.id) return false;
        const at=locateBookImage(pictures.shots,item.source.imageIds[0]);
        if (targetNo!==undefined) return at?.shotNo===targetNo;
        if (workspaceContext==="video" && activeSelection?.shotNo && at?.shotNo!==activeSelection.shotNo) return false;
        if (workspaceContext==="book" && editLocation && at?.shotId!==editLocation.shotId) return false;
        return last && (videoCards.byId.get(last.id)?.id===item.id || bookVideoResults.get(item.id)?.id===Number(/^warehouse-video-(\d+)-ready$/u.exec(last.id)?.[1]));
      });
      const change = card?.source.imageIds.length===2 && bookVideoChange(filmRequest,card.turnId ? card.part : undefined);
      if (card && change) {
        const epoch=draftEpoch.current;
        try {
          const assets=await trialUtils.client.storyAgent.storyVideoAssets.query({storyId:activeStoryId});
          if (epoch!==draftEpoch.current || storySpineStore.getState().storyScopeEpoch!==scopeEpoch) return;
          const receipt=selectedBookVideoResults(messages,assets).get(card.id) ?? assets.find(t=>{
            if (!["processing","submitted","available"].includes(t.status) || card.source.stableShotId && t.stableShotId!==card.source.stableShotId) return false;
            if (card.turnId) return t.parameterSnapshot?.bookEditTurnId===card.turnId;
            const ids=t.parameterSnapshot?.selectedBookImageIds;
            const start=messages.find(row=>row.id===card.id)?.timestamp;
            return !t.parameterSnapshot?.bookEditTurnId && Array.isArray(ids) && ids.length===2 &&
              card.source.imageIds.every(id=>ids.includes(id)) && start!==undefined && Date.parse(t.createdAt)>=start;
          });
          recordBookProductionTurn(activeStoryId,filmRequest,"已更新"+(change.part ? "第 "+change.part+" 段" : "整镜")+"的制作要求。可以继续修改，确认后按最新方案渲染。",
            user=>bookChangeReplyId(card,change.part,receipt?.id,user));
          setInput(value=>value===submittedInput ? "" : value); resizeAndFocusInput();
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "暂时读不到原片，修改要求仍在输入框中。");
        }
        return;
      }
    }
    const editReply = awaitingImageEdit.current;
    if (filmRequest) awaitingImageEdit.current = null;
    const nextStep = bookImageNextReply(filmRequest);
    if (nextStep && await continueBookImage(nextStep, filmRequest,inlineRefs)) return;
    if (workspaceContext === "book" && activeStoryId && !pendingMedia.length && !composition && !bookMedia &&
        !voice.isBusy && !isImportingMedia) {
      const tray = chatImageRefsStore.getState();
      const selected = inlineRefs ?? (tray.storyId === activeStoryId ? tray.refs : []);
      const step = nextBookPictureRequest(filmRequest);
      const implicitTone = bookPairPaletteIntent(filmRequest,selected);
      const palette = inlinePalette ?? implicitTone ?? (selected.length ? parseColorTransferIntent(filmRequest) : null);
      if (step || palette) {
        if (paletteJob.current === scopeEpoch || ["generating","pending"].includes(remix.status) ||
            bookPair?.status === "generating" || bookPair?.status === "uncertain") {toast.info(_ui("请等当前图片任务完成。"));return;}
        setInput("");
        const reply = (message:string,id?:string) => recordBookProductionTurn(activeStoryId,filmRequest,message,id);
        if (step) {
          const offer=currentBookImageOffer(activeStoryId)?.images;
          const recent = [...resultHistory.values()].at(-1)?.images;
          const empty = emptyPicture.current;
          const from = editLocation ?? (empty?.storyId === activeStoryId && empty.epoch === scopeEpoch ? empty : null) ?? (!selected.length && locateBookImage(pictures.shots,
            offer?.length === 1 ? offer[0].imageId : recent?.length === 1 ? recent[0].imageId : undefined));
          if (!from) { reply("先点选满意的图片，我会从它在书稿里的位置往下找。"); return; }
          const next = nextBookPicture(pictures.shots,from,step);
          if (!next) {reply("已经到这份分镜稿的最后一幅了。");return;}
          if (!next.at) {reply(`第 ${String(next.shotNo).padStart(2,"0")} 镜《${pictures.shots[next.shotNo-1].title}》还没有画面描述。`);return;}
          if (!next.image) {
            emptyPicture.current = {...next.at,storyId:activeStoryId,epoch:scopeEpoch};
            selectedResult.current = null;
            remix.cancel();
            tray.clear();
            if (bookPair?.status==="confirming") twoImages.dismiss();
            useBookPictureFocus.setState({at:emptyPicture.current});
            reply(bookPictureLabel(next.at)+" 还没有图，点书稿中高亮的画面描述即可准备出图。");return;
          }
          const previous = selected[0] ?? (offer?.length===1 ? offer[0] : recent?.length===1 ? recent[0] : undefined);
          tray.clear();
          if (previous?.imageId) tray.toggle(activeStoryId,{imageId:previous.imageId,imageUrl:previous.imageUrl,label:"#"+previous.imageId});
          selectBookCandidate({imageId:next.image.id,imageUrl:next.image.url},true);
          reply(`已定位《${pictures.shots[next.shotNo-1].title}》${bookPictureLabel(next.at)}，正在改 #${next.image.id}。`+
            (previous?.imageId ? `上张 #${previous.imageId} 已作为参考，回复“统一色调”即可。` : ""));
          return;
        }
        if (!palette || palette.kind === "ask") {if(palette) reply(palette.question);return;}
        const resolved = resolveColorTransferRefs(palette,selected);
        if (!resolved.ok) {reply(resolved.question);return;}
        paletteJob.current = scopeEpoch;
        setMatchingPalette(true);
        try {
          const result = await trialUtils.client.storyAgent.transferImageColor.mutate({storyId:activeStoryId,requestId:crypto.randomUUID(),
            source:resolved.source,targets:resolved.targets,instruction:filmRequest.slice(0,500),bookCandidate:true,matchTone:Boolean(implicitTone)});
          const current = () => storySpineStore.getState().storyScopeEpoch === scopeEpoch && storySpineStore.getState().activeStoryId === activeStoryId;
          if (!current()) return;
          const ok = result.results.filter(row=>row.status==="ok");
          const message = result.results.map(row=> row.status==="ok" ? `已按 #${result.sourceImageId} 的色调修改 #${row.targetImageId}，新候选 #${row.imageId}。本地调色，0 算力。` : row.error).join("\n");
          reply(message,ok.length===1 ? "book-result:"+ok[0].imageId : undefined);
          await Promise.allSettled([trialUtils.chapters.shotPictures.invalidate(pictures.scope),
            trialUtils.bookMedia.feedbackHistory.invalidate({storyId:activeStoryId}),trialUtils.storyAgent.storyMaterialState.invalidate({storyId:activeStoryId}),
            trialUtils.storyAgent.storyImages.invalidate({storyId:activeStoryId}),trialUtils.storyAgent.chatImageRevisions.invalidate({storyId:activeStoryId})]);
          if (current() && ok.length===1 && tray.refs===chatImageRefsStore.getState().refs && selected[0]?.imageId===ok[0].targetImageId) {
            tray.remove(ok[0].targetImageId);
            selectBookCandidate(ok[0],true);
          }
        } catch (error) {
          if (storySpineStore.getState().storyScopeEpoch===scopeEpoch) reply("调色未完成。"+(error instanceof Error ? error.message : "请再试一次。"));
        } finally {if (paletteJob.current === scopeEpoch) {paletteJob.current=null;setMatchingPalette(false);}}
        return;
      }
    }
    if (!pendingMedia.length && !voice.isBusy && !isImportingMedia && beginSelectedBookVideo(filmRequest)) {
      setInput(value=>value===submittedInput ? "" : value);
      resizeAndFocusInput();
      return;
    }
    if (workspaceContext === "book" && activeStoryId && !pendingMedia.length && !voice.isBusy &&
        !isImportingMedia && !composition && !hasInlineChatImages(filmRequest)) {
      const imageRequest = bookPictureLightingRequest(filmRequest);
      if (imageRequest) {
        const frames = resolveBookPictureLighting(imageRequest,pictures.shots);
        const content = frames.some(edit=>edit.frame?.imageId)
          ? "已按当前分镜找出原图，请核对每张的修改要求。"
          : "当前分镜没有找到这些已插入的画面。请核对镜号和图位。";
        followCurrentConversation(null);
        setInput(value => value === submittedInput ? "" : value);
        resizeAndFocusInput();
        recordBookProductionTurn(activeStoryId,filmRequest,content,userId => "book-lighting:" + userId);
        quoteIndependentBookImages(imageRequest,filmRequest);
        return;
      }
      const history = storySpineStore.getState().messages;
      const revised = bookCutRevisionReply(filmRequest,history);
      if (revised) {
        followCurrentConversation(null);
        setInput(value => value === submittedInput ? "" : value);
        resizeAndFocusInput();
        recordBookProductionTurn(activeStoryId,filmRequest,revised);
        return;
      }
      const latestUser = history.findLast(row => row.role === "user");
      const request = bookTailPlanRequest(filmRequest,latestUser?.content);
      if (request) {
        followCurrentConversation(null);
        setInput(value => value === submittedInput ? "" : value);
        resizeAndFocusInput();
        await sendBookTailPlan(activeStoryId,filmRequest,request);
        return;
      }
    }
    const merge = workspaceContext === "book" && !pendingMedia.length && parseBookCharacterMerge(filmRequest);
    if (merge && activeStoryId) {
      if (mergingBookPerson.current) return;
      mergingBookPerson.current = true;
      const epoch = storySpineStore.getState().storyScopeEpoch;
      try {
        const before = await trialUtils.client.bookWorkflow.get.query({storyId:activeStoryId});
        if (storySpineStore.getState().storyScopeEpoch !== epoch) return;
        const result = await trialUtils.client.bookWorkflow.editCharacter.mutate({storyId:activeStoryId,expected:before.state.revision,edit:merge});
        await Promise.all([
          trialUtils.bookWorkflow.get.invalidate({storyId:activeStoryId}),
          trialUtils.storyAgent.bookModuleVisualBasis.invalidate({storyId:activeStoryId}),
        ]);
        if (storySpineStore.getState().storyScopeEpoch !== epoch) return;
        const receipt = result.from === result.kept
          ? _ui("这两个称呼已共用「{0}」的人物档案。",[result.from])
          : _ui("已将「{0}」合并到「{1}」。原称呼保留为别名，已更新各图位的出场人物。",[result.from,result.kept ?? ""]);
        recordBookProductionTurn(activeStoryId,filmRequest,receipt);
        setInput(value=>value===submittedInput ? "" : value);
      } catch (cause) {
        if (storySpineStore.getState().storyScopeEpoch === epoch)
          toast.error(cause instanceof Error ? cause.message : _ui("人物暂未合并，请重试。"));
      } finally { mergingBookPerson.current = false; resizeAndFocusInput(); }
      return;
    }
    const placement = workspaceContext==="book" && bookPicturePlacementRequest(filmRequest);
    if (placement && activeStoryId) {
      if (addingBookPicture.current) return;
      const basket=chatImageRefsStore.getState();
      const refs=basket.storyId===activeStoryId ? basket.refs : [];
      if (refs.length!==1 || pendingMedia.length || isImportingMedia) {
        recordBookProductionTurn(activeStoryId,filmRequest,"请在对话框保留一张要放入该位置的仓库图片，再发送这条指令。");
        return;
      }
      const epoch=storySpineStore.getState().storyScopeEpoch;
      addingBookPicture.current=true;
      try {
        const place = pictures.preparePlacement(placement,refs[0].imageId);
        const receipt=await place();
        if (storySpineStore.getState().storyScopeEpoch!==epoch) return;
        recordBookProductionTurn(activeStoryId,filmRequest,receipt);
        const latest=chatImageRefsStore.getState();
        if (latest.storyId===activeStoryId && latest.refs===refs) latest.remove(refs[0].imageId);
        setInput(value=>value===submittedInput?"":value);
        resizeAndFocusInput();
      } catch (cause) {
        if (storySpineStore.getState().storyScopeEpoch===epoch) recordBookProductionTurn(activeStoryId,filmRequest,
          cause instanceof Error ? cause.message : "未能核对保存结果，请重新打开这张画面。");
      } finally { addingBookPicture.current=false; }
      return;
    }
    if (workspaceContext === "book" && activeStoryId && !pendingMedia.length && !voice.isBusy &&
        !isImportingMedia && !isReplying && !composition) {
      const basket = chatImageRefsStore.getState();
      const attached = basket.storyId === activeStoryId ? basket.refs : [];
      if (attached.length && requestsBookStyleMatch(filmRequest) && !asksForTwoImageOutputs(filmRequest)) {
        const base = attached[0];
        const slot = base && pictureSlot(base.imageId, pictures.shots);
        if (!slot) { toast.info("请先在本镜素材里把要改画风的原图加入对话。"); return; }
        if (remix.status === "generating" || remix.status === "pending") { toast.info("请先核对当前改图任务。"); return; }
        const epoch = draftEpoch.current;
        const current = () => epoch === draftEpoch.current && storySpineStore.getState().storyScopeEpoch === scopeEpoch &&
          chatImageRefsStore.getState().refs === attached;
        try {
          const basis = await trialUtils.client.storyAgent.bookModuleVisualBasis.query({storyId:activeStoryId,...slot});
          if (!current()) return;
          const revising = bookPair?.status === "confirming" && frameEditSource?.imageId === base.imageId && requestsBookStyleMatch(bookPair.draft.instruction);
          const edit = basis && bookStyleEdit(base, filmRequest, slot, basis, attached.slice(1), revising);
          if (!edit) { toast.info("这个图位还没有可用的画风定稿，请先确认画风。"); return; }
          if (edit.instruction.length > 2000) { toast.info("改图要求过长，请精简后再报价。"); return; }
          if (twoImages.arm(edit.refs, filmRequest, undefined, "", {singleOutput:edit})) {
            for (const ref of edit.refs.slice(attached.length)) basket.toggle(activeStoryId,ref);
            remix.cancel();
            if (bookMedia?.candidateImageId) useBookMediaSession.getState().setSession(null);
            setInput(value => value === submittedInput ? "" : value);
            resizeAndFocusInput();
          } else toast.info("请先核对当前改图任务。");
        } catch { if (current()) toast.error("未能读取本镜画风，请重新核对。"); }
        return;
      }
      const selected = bookMedia && inlineImages.find(image => image.imageUrl === bookMedia.imageUrl);
      const resultImageId = remix.status === "done" ? remix.result?.imageId : undefined;
      const continuation = bookRelightReference(filmRequest, inlineImages,
        attached.length ? attached[0].imageId : selected?.imageId || resultImageId);
      if (continuation) {
        if ("missing" in continuation) {
          toast.info(`图片 #${continuation.missing} 尚未加载，请在当前故事的仓库中重新选择。`);
        } else if (remix.status === "generating" || remix.status === "pending") {
          toast.info("请先核对上一笔改图任务，本次要求已保留。");
        } else if (twoImages.arm(continuation.refs, filmRequest, undefined, "", {singleOutput:{
          refs:continuation.refs, instruction:filmRequest, bookPicture:pictureSlot(continuation.refs[0].imageId,pictures.shots)
        }})) {
          remix.cancel();
          const tray = chatImageRefsStore.getState();
          tray.clear();
          tray.toggle(activeStoryId,continuation.refs[0]);
          setInput(current => current === submittedInput ? "" : current);
          resizeAndFocusInput();
        } else toast.info("暂未建立改图报价，请先核对当前图片任务。");
        return;
      }
    }
    const formatIntent = onSelectWorkFormat && !pendingMedia.length && !isImportingMedia && !voice.isBusy &&
      !composition && !hasInlineChatImages(filmRequest) && !warehouseFileChatIds(filmRequest).length
      ? workFormatIntent(filmRequest) : undefined;
    if (formatIntent && onSelectWorkFormat && (formatIntent.selectionOnly || formatIntent.format === "illustrated")) {
      if (filmStarting.current || isReplying) return;
      filmStarting.current = true;
      try {
        const storyId = await ensureActiveStoryPersisted();
        if (!await onSelectWorkFormat(formatIntent.format, storyId)) return;
        if (formatIntent.selectionOnly) {
          const reply = formatIntent.format === "video" ? "已打开视频分镜。" : "已打开书的文字版，可以继续写图文。";
          recordBookProductionTurn(storyId, filmRequest, _ui(reply));
        } else {
          // Never carry a selection or a pending rewrite from the previously visible edition.
          const session = useDesktopWritingSession.getState().session;
          const snapshot = session?.storyId === storyId && session.accountId === accountId ? session.getSnapshot() : undefined;
          if (!chatQueue.enqueue(filmRequest, snapshot?.manuscriptKind === "text" && !selectedBookVersion(accountId,storyId) ? snapshot : undefined, "book")) return;
        }
        setInput(current => current === submittedInput ? "" : current);
        resizeAndFocusInput();
      } catch (error) { toast.error(error instanceof Error ? error.message : _ui("操作未完成，原稿已保留")); }
      finally { filmStarting.current = false; }
      return;
    }
    const writingToBook = workspaceContext === "book" && !pendingMedia.length && !hasInlineChatImages(filmRequest);
    const bookSnapshot = writingToBook ? writingSession?.getSnapshot() : undefined;
    const plan = writingToBook && activeStoryId && !selectedBookVersion(accountId, activeStoryId) && (bookSnapshot?.manuscriptKind === "storyboard" || selectedReading(accountId, activeStoryId))
      && !previousTurn?.bookRewrite && !previousTurn?.bookRewriteChoices && !previousTurn?.bookRewriteFocus
      ? confirmedStoryboardPlan(filmRequest, previousTurn) : undefined;
    if (!plan && workspaceContext === "book" && !voice.isBusy && !pendingMedia.length && !isImportingMedia) {
      const references = chatImageRefsStore.getState();
      const prepared = !isReplying && !composition && pictures.prepare(filmRequest,{
        hasImageReferences:references.storyId===activeStoryId && references.refs.length>0,
      });
      if (prepared) {
        if (prepared === "opened") {
          if (bookPair?.status === "confirming") twoImages.dismiss();
          if (remix.status === "confirming") remix.cancel();
        } else resizeAndFocusInput();
        setInput(current => current === submittedInput ? "" : current);
        return;
      }
      const command = bookPair?.status === "confirming" && twoImageReply(filmRequest, "confirming");
      if (command) {
        if (command.kind === "confirm" && !sameBookRefs()) { toast.info(_ui("参考图已变化，请重新报价。")); return; }
        setInput(""); void twoImages.answer(filmRequest); return;
      }
      let basket = chatImageRefsStore.getState();
      const wantsPair = asksForTwoImageOutputs(filmRequest);
      // After a reload the receipt survives but the reference tray is empty.
      const requestedShot = mentionedShotNo(filmRequest);
      const previousPicture = singleBookEdit?.bookPicture;
      if (activeStoryId && !wantsPair && !basket.refs.length && bookPair?.status==="done" && previousPicture &&
          asksForPortraitCorrection(filmRequest) && (!requestedShot || pictures.shots[requestedShot-1]?.plan?.some(
            slot=>slot.moduleId===previousPicture.moduleId) && pictures.shots[requestedShot-1].chapterId===previousPicture.chapterId)) {
        const previous = singleBookEdit.portraitParentId
          ? [bookPair.draft.refs.find(ref=>ref.imageId===singleBookEdit.portraitParentId), singleBookEdit.refs[0]]
          : singleBookEdit.refs;
        const [original,scene] = previous;
        if (original && scene) {
          basket.toggle(activeStoryId,original);
          basket.toggle(activeStoryId,scene);
          basket = chatImageRefsStore.getState();
        }
      }
      let singleOutput = basket.storyId === activeStoryId && !wantsPair
        ? bookFrameEdit(basket.refs, filmRequest, pictures.shots) ?? bookBackgroundEdit(basket.refs, filmRequest, pictures.shots)
        : undefined;
      const answeringEdit = Boolean(editReply && editReply.epoch === scopeEpoch && basket.storyId === activeStoryId &&
        basket.refs.length === 1 && basket.refs[0].imageId === editReply.imageId && filmRequest &&
        !/[？?]$|视频|分镜|旁白|音效|取消|先不改/u.test(filmRequest) && !bookPicturePlacementRequest(filmRequest));
      if (answeringEdit && !wantsPair && !singleOutput) {
        const bookPicture = pictureSlot(basket.refs[0].imageId, pictures.shots);
        singleOutput = {refs:basket.refs, instruction:filmRequest, bookPicture};
      }
      if (activeStoryId && accountId && basket.storyId===activeStoryId && basket.refs.length===2 && !wantsPair && asksForPortraitCorrection(filmRequest)) {
        const sources = bookPortraitSources(basket.refs,filmRequest,pictures.shots);
        if (!sources) { toast.info("请先从本镜图位引用要修改的图，再引用背景图。"); return; }
        const epoch = draftEpoch.current;
        try {
          const [workflow,material] = await Promise.all([
            trialUtils.client.bookWorkflow.get.query({storyId:activeStoryId}),
            trialUtils.client.storyAgent.storyMaterialState.query({storyId:activeStoryId}),
          ]);
          if (epoch!==draftEpoch.current || storySpineStore.getState().activeStoryId!==activeStoryId ||
              chatImageRefsStore.getState().refs!==basket.refs) return;
          const {chapterId,moduleId} = sources.bookPicture;
          const names = workflow.state.pictureCast?.[pictureCastKey(chapterId,moduleId)]?.names ?? [];
          const portraits = material ? bookCastPortraits(material,activeStoryId,accountId,workflow.characters,true) : [];
          singleOutput = bookPortraitEdit(sources,filmRequest,names,portraits);
          if (!singleOutput) { toast.info("请在本图核对人物并指定本人面部参考图。若有多位人物，请写明要修改谁。"); return; }
        } catch { toast.info("未能读取本图人物参考，请重新核对。"); return; }
      }
      if (basket.storyId === activeStoryId && basket.refs.length && filmRequest && (answeringEdit || singleOutput || wantsPair || isVideoImageEditRequest(filmRequest))) {
        if (bookPair?.status === "generating" || bookPair?.status === "uncertain" || bookPair?.error || remix.status === "generating" || remix.status === "pending") {
          toast.info(_ui("请先核对这次双图任务。")); return;
        }
        if (singleOutput) {
          if (twoImages.arm(basket.refs, filmRequest, undefined, "", {singleOutput})) {
            remix.cancel();
            setInput("");
            resizeAndFocusInput();
          }
        } else if (wantsPair || bookPair?.status === "confirming" && !singleBookEdit && !/(?:一|1)\s*[张幅]/u.test(filmRequest)) quoteBookPair();
        else if (remix.arm(filmRequest,basket.refs)) { twoImages.dismiss(); setInput(""); resizeAndFocusInput(); }
        return;
      }
    }
    const explicitRewrite = requestsWholeStoryboardRewrite(filmRequest);
    const rewriteChapter = bookSnapshot?.manuscriptKind === "storyboard" &&
      (explicitRewrite || !bookSnapshot.selection && !bookSnapshot.module?.selection) &&
      requestsWholeStoryboardRewrite(filmRequest, true) ? Number(bookSnapshot.chapterId) || undefined : undefined;
    const canWritePicture = writingToBook && !rewriteChapter && !composition && !voice.isBusy && !isReplying && !isImportingMedia;
    const pictureAddition = canWritePicture && bookPictureAddRequest(filmRequest);
    const split = canWritePicture && !/[？?]$/u.test(filmRequest) && bookPictureSplitRequest(filmRequest);
    const picturePlan = split && split.every(Boolean)
      ? { descriptions: split, mode: "split" as const, shotNo: mentionedShotNo(filmRequest.split(/[，。；\n]/u, 1)[0]) }
      : pictureAddition && (!bookMedia || (pictureAddition.shotNo && pictureAddition.shotNo !== bookMedia.shotNo))
        ? { descriptions: [pictureAddition.description], mode: "append" as const, shotNo: pictureAddition.shotNo }
        : null;
    if (writingToBook && !plan && !rewriteChapter && !pictureAddition && !split &&
        await answerProductionQuestion(activeStoryId, filmRequest)) {
      setInput(current => current === submittedInput ? "" : current); resizeAndFocusInput(); return;
    }
    if (canWritePicture && !bookMedia && !pictureAddition && !split && pictures.answer(filmRequest, conversationMessages.at(-1))) {
      setInput(current => current === submittedInput ? "" : current);
      resizeAndFocusInput();
      return;
    }
    if (picturePlan && activeStoryId) {
      if (addingBookPicture.current) return;
      const editor = useBookModuleActions.getState().session;
      const scope = storySpineStore.getState();
      if (editor?.storyId !== activeStoryId || !editor.applyPicturePlan) {
        toast.info("请先打开这篇可编辑的书稿。");
        return;
      }
      addingBookPicture.current = true;
      try {
        await editor.applyPicturePlan(picturePlan.descriptions, picturePlan.mode, {
          shotNo: picturePlan.shotNo, moduleId: bookMedia?.moduleId ?? writingSession?.getSnapshot().module?.moduleId,
        });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "画面描述暂未保存。");
        return;
      } finally {
        addingBookPicture.current = false;
      }
      const current = storySpineStore.getState();
      if (current.storyScopeEpoch !== scope.storyScopeEpoch || current.accountId !== scope.accountId || current.activeStoryId !== activeStoryId) return;
      const user: ChatMessage = { id: crypto.randomUUID(), role: "user", content: filmRequest, timestamp: Date.now() };
      const content = picturePlan.mode === "split" ? `已把 ${picturePlan.descriptions.length} 张画面的描述写入右侧同一个镜头。`
        : picturePlan.descriptions[0] ? "已在同一镜加了一条画面描述。现在可以分别准备这几张图。"
        : "已在同一镜留出一条画面描述。可以在右边写下这张要交代什么。";
      const reply: ChatMessage = { id: "reply:" + user.id, role: "assistant", content, timestamp: user.timestamp + 1 };
      current.setMessages(rows => [...rows, user, reply]);
      setInput(value => value === submittedInput ? "" : value);
      void trialUtils.client.storyConversation.appendTurn.mutate({ storyId: activeStoryId,
        userMessage: { clientMessageId: user.id, content: user.content },
        assistantMessage: { clientMessageId: reply.id, content },
      }).catch(() => toast.info("画面描述已写入，聊天记录暂未同步。"));
      return;
    }
    const frame = workspaceContext === "book" && !rewriteChapter && !bookMedia && !composition && !pendingMedia.length &&
      !voice.isBusy && !hasInlineChatImages(filmRequest) && bookImageRatioRequest(filmRequest);
    if (frame && accountId && activeStoryId && !isReplying && !isImportingMedia) {
      const state = storySpineStore.getState();
      const current = () => storySpineStore.getState().storyScopeEpoch === state.storyScopeEpoch &&
        storySpineStore.getState().accountId === accountId && storySpineStore.getState().activeStoryId === activeStoryId;
      const user: ChatMessage = {id:crypto.randomUUID(),role:"user",content:filmRequest,timestamp:Date.now()};
      state.setMessages(rows => [...rows,user]);
      setInput(""); resizeAndFocusInput();
      const modules = useBookModuleActions.getState().session;
      const page = new URLSearchParams(location.search);
      const pageChapter = page.get("storyId") === String(activeStoryId) ? Number(page.get("chapterId")) || undefined : undefined;
      const chapterId = (modules?.storyId === activeStoryId ? modules.chapterId : undefined) ?? pageChapter;
      const moduleId = frame.current ? writingSession?.getSnapshot().module?.moduleId : undefined;
      let content: string;
      try {
        if (frame.current && !moduleId) throw Error("请带上镜号，例如“第 2 镜图片改成 " + frame.ratio + "”。");
        await trialUtils.client.storyAgent.setBookImageFrame.mutate({storyId:activeStoryId, ratio:frame.ratio,
          ...(frame.shotNo || moduleId ? {chapterId, moduleId, shotNo:frame.shotNo} : {})});
        await trialUtils.storyAgent.bookModuleVisualBasis.invalidate({storyId:activeStoryId});
        const scope = frame.shotNo ? "第 " + frame.shotNo + " 镜" : frame.current ? "本镜" : "这部作品";
        content = scope + "的新图片将按 " + frame.ratio + " 生成。";
      } catch (error) { content = error instanceof Error ? error.message : "图片画幅暂未保存，请重试。"; }
      const reply: ChatMessage = {id:crypto.randomUUID(),role:"assistant",content,timestamp:Date.now()};
      if (current()) state.setMessages(rows => [...rows,reply]);
      await trialUtils.client.storyConversation.appendTurn.mutate({storyId:activeStoryId,
        userMessage:{clientMessageId:user.id,content:user.content},assistantMessage:{clientMessageId:reply.id,content}}).catch(() => {
          if (current()) toast.info("这次调整的聊天记录暂未同步。");
        });
      return;
    }
    if (accountId && activeStoryId && !rewriteChapter && !pendingMedia.length && !composition && !bookMedia && !voice.isBusy &&
        !isReplying && !isImportingMedia && !hasInlineChatImages(filmRequest) && asksForStoryPictures(filmRequest)) {
      const scope = storySpineStore.getState(), userId = crypto.randomUUID();
      const user: ChatMessage = {id:userId, role:"user", content:filmRequest, timestamp:Date.now()};
      const reply: ChatMessage = {id:`picture-search:${accountId}:${activeStoryId}:${userId}`, role:"assistant", content:"已按来源整理相关图片。", interfaceAction:true, timestamp:user.timestamp+1};
      scope.setMessages(rows=>[...rows,user,reply]);
      setInput(""); resizeAndFocusInput();
      try {
        await trialUtils.client.storyConversation.appendTurn.mutate({storyId:activeStoryId,
          userMessage:{clientMessageId:user.id,content:user.content},assistantMessage:{clientMessageId:reply.id,content:reply.content}});
      } catch {
        if(storySpineStore.getState().storyScopeEpoch===scope.storyScopeEpoch) toast.info("找图记录已留在当前聊天，云端暂未同步。");
      }
      return;
    }
    const filmReply = isPurposeReply(filmRequest, messages) && requestsStoryFilm(messages.at(-2)?.content ?? "");
    const listShots = listsWholeStoryboard(filmRequest);
    const wholeStory = Boolean(rewriteChapter) || explicitRewrite || listShots || /整个故事|整部|整本|全片|这(?:个|段)故事|书稿|whole (?:story|book)/iu.test(filmRequest);
    const unscopedFilm = !pendingMedia.length && !(activeStoryId && readWarehouseChatSelection(activeStoryId)?.imageIds.length) && !hasInlineChatImages(filmRequest) && !warehouseFileChatIds(filmRequest).length &&
      !pausedFrameChat.hasManualFrame && !activeSelection?.imageId && (wholeStory || !activeSelection?.selection) &&
      !composition && !discussingBookVideo && !bookMedia && !mediaQuestion && !soundDirector.active;
    if ((unscopedFilm || (plan && !composition && !discussingBookVideo && !soundDirector.active)) &&
        !voice.isBusy && !isImportingMedia && !isReplying && !chatQueue.items.length) {
      const storyId = remoteStoryId ?? activeStoryId;
      const onBook = workspaceContext === "book" && storyId && accountId;
      const reading = onBook ? selectedReading(accountId,storyId) : "";
      const writingBoard = writingSession?.getSnapshot().manuscriptKind === "storyboard";
      const namedReading = /(?:试|看|选|打开|用|切到|切换到).{0,6}(?:结尾|版本|方案)?\s*[AB](?:版|方案|结尾|[，,。！!\s]|$)/iu.test(filmRequest);
      const compare = comparisonIntent(filmRequest);
      const writeStoryboard = Boolean(rewriteChapter) || requestsWrittenStoryboard(filmRequest);
      const pictureAsk = pictureOnlyQuestion(filmRequest);
      const pendingPicture = previousTurn?.role==="assistant" && previousTurn.id.startsWith("reading-picture:") ? previousTurn.id.split(":") : undefined;
      const previousAsk = pendingPicture && messages.find(turn=>turn.role==="user" && turn.id===pendingPicture[3]);
      const pictureAnswer = previousAsk && pictureFollowup(previousAsk.content,filmRequest);
      const action = plan || pictureAsk || pictureAnswer ? "write" : trialChatAction(filmRequest, Boolean(reading));
      if (onBook && !rewriteChapter && !filmStarting.current && (compare || namedReading || ((action || (listShots && reading)) && (reading || writingBoard || /分镜|试读稿/.test(filmRequest))))) {
        filmStarting.current = true;
        try {
          const scope = storySpineStore.getState();
          await prepareMountedBook(storyId, accountId);
          const data = await trialUtils.client.bookWorkflow.get.query({storyId});
          const now = storySpineStore.getState();
          if (now.accountId!==accountId || now.storyScopeEpoch!==scope.storyScopeEpoch || now.activeStoryId!==scope.activeStoryId) return;
          const named = trialChoice(filmRequest,data.state.conversions);
          const selected = data.state.conversions.find(d=>d.id===reading && d.target==="storyboard");
          const basis = named ?? (selected?.status === "review" ? selected : undefined);
          const user: ChatMessage = {id:crypto.randomUUID(), role:"user", content:filmRequest, timestamp:Date.now()};
          const recordReadingTurn = async (id: string, content: string) => {
            await trialUtils.client.storyConversation.appendTurn.mutate({
              storyId, userMessage: {clientMessageId:user.id, content:user.content},
              assistantMessage: {clientMessageId:id, content},
            });
            const latest = storySpineStore.getState();
            if (latest.accountId !== accountId || latest.storyScopeEpoch !== scope.storyScopeEpoch ||
                latest.activeStoryId !== scope.activeStoryId || selectedReading(accountId, storyId) !== reading) return false;
            const reply: ChatMessage = {id, role:"assistant", content, interfaceAction:true, timestamp:user.timestamp + 1};
            latest.setMessages(rows => [...rows.filter(row => row.id !== user.id && row.id !== id), user, reply]);
            setInput(current => current === submittedInput ? "" : current);
            resizeAndFocusInput();
            return true;
          };
          if (compare) {
            const candidates=data.state.conversions.filter(d=>d.status==="review" && d.target==="storyboard" && d.chapters && !d.chapters.some(c=>c.blocks.shotTextOrigin));
            const pair = comparisonPair(compare,candidates,basis);
            const content = pair.length===2 ? readingComparison(pair[0],pair[1]) : _ui(compare==="parent"
              ? "请打开一份从其他试稿续改的版本，我可以对照它的上一稿。"
              : "还不能确定要对照的两份试稿。请在全片试读中核对两个结尾的版本名。");
            await recordReadingTurn("reading-compare:" + user.id, content);
            return;
          }
          if (reading && !basis && !(plan && selected?.status === "adopted" && selected.adoptedId === data.state.current.storyboard)) {
            toast.info(_ui("请选择要继续试读的分镜版本。")); return;
          }
          if (named || (basis && (action==="read" || (listShots && action!=="write"))) || (action==="write" && (basis || data.drafts.storyboard.count))) {
            const show = Boolean(named || (basis && (action==="read" || (listShots && action!=="write"))));
            const base = basis?.id ?? "working";
            const label = basis?.trial?.label ?? basis?.chapters?.[0]?.title ?? _ui("本地分镜工作稿");
            const revision = String(basis?.revision ?? data.drafts.storyboard.fingerprint);
            if (!show && (pictureAsk || pictureAnswer && (pendingPicture?.[1]!==base || pendingPicture[2]!==revision))) {
              const ask = pictureAsk ? {id:"reading-picture:"+base+":"+revision+":"+user.id,content:_ui("《{0}》的{1}，你希望观众看到什么？可以说说画面，或用引号给我想保留的原句。",[label,pictureAsk])} :
                {id:"reading-changed:"+user.id,content:_ui("你刚才指的试稿已经切换或更新。请在想改的那份稿里重新指定镜头和画面。")};
              await recordReadingTurn(ask.id, ask.content);
              return;
            }
            if (plan && plan.length > 4000) { toast.info(_ui("这份方案超过 4000 字，请先缩短要执行的改动。")); return; }
            const replyId = (show ? "reading-open:" : plan ? "reading-plan:" : pictureAnswer ? "reading-answer:" : "reading-write:") +
              base + ":" + (pictureAnswer && !show ? previousAsk!.id + ":" : "") + user.id;
            const content = plan ?? (show ? _ui("已打开《{0}》，可以连读全片。",[label]) : _ui("从《{0}》试改，稍后可以读到完整分镜。",[label]));
            if (!(await recordReadingTurn(replyId, content))) return;
            onOpenPublishingWorkspace?.();
            if (show) openReading(accountId,storyId,base); else setNewFilmTurn(user.id);
            return;
          }
        } catch (cause) {toast.error(cause instanceof Error ? cause.message : _ui("读取试稿失败"));return;}
        finally {filmStarting.current=false;}
      }
      const scenes = sceneOutlineViewRequest(filmRequest);
      if (scenes !== undefined || listShots) {
        if (filmStarting.current) return;
        filmStarting.current = true;
        try {
          const storyId = await ensureActiveStoryPersisted();
          const scope = storySpineStore.getState();
          if (scope.accountId !== accountId || (scope.remoteStoryId ?? scope.activeStoryId) !== storyId) return;
          const user: ChatMessage = { id: crypto.randomUUID(), role: "user", content: filmRequest, timestamp: Date.now() };
          let replyId = "outline:" + user.id;
          let content = _ui(scenes ? "已打开分场视图。已有场次会显示，也可以在模块菜单里设置场。" : "已切换为连续镜头。");
          if (listShots) {
            await prepareMountedBook(storyId, accountId);
            const chapters = await trialUtils.client.chapters.list.query({ storyId, kind: "storyboard" });
            const main = chapters.filter(c => !c.blocks.shotTextOrigin && !isBlankShotTemplate(c.blocks.body));
            const shots = main.flatMap(c => bookManuscriptModules(c.blocks).filter(b => b.row?.format === "shot")
              .map(b => ({ chapterId: c.id, title: b.text })));
            replyId = "shot-index:" + (shots[0]?.chapterId ?? 0) + ":" + user.id;
            content = shots.length
              ? [_ui("当前整片工作稿共 {0} 镜。", [shots.length]), ...shots.map((shot, i) => _ui("第 {0} 镜", [String(i + 1).padStart(2, "0")]) + " · " + (shot.title || _ui("镜头")))].join("\n")
              : _ui("请提供整片分镜稿，我可以按原顺序整理镜头。");
            const latest = storySpineStore.getState();
            if (latest.accountId !== accountId || latest.storyScopeEpoch !== scope.storyScopeEpoch || latest.activeStoryId !== scope.activeStoryId) return;
          }
          if (scenes !== undefined) rememberStoryboardScenes(accountId, storyId, scenes, user.timestamp);
          const reply: ChatMessage = { id: replyId, role: "assistant", timestamp: Date.now(), content };
          scope.setMessages(rows => [...rows, user, reply]);
          setInput(""); resizeAndFocusInput(); if (!listShots) onOpenPublishingWorkspace?.();
        } catch (cause) { toast.error(cause instanceof Error ? cause.message : _ui("操作未完成，原稿已保留")); }
        finally { filmStarting.current = false; }
        return;
      }
      if (lastFilmReply?.id.startsWith("film-manuscript:") &&
          /^(?:(?:我觉得|这版分镜|分镜|这版)\s*)?(?:ok(?:ay)?|好(?:的)?|可以|没问题|确认(?:分镜)?|就用这版|进入视频)(?:了)?(?:[，,、\s]*(?:进入|打开)视频(?:界面)?)?[。.!！\s]*$/iu.test(filmRequest)) {
        if (!approveFilm.current) { toast.info(_ui("请先查看待确认的分镜版。")); return; }
        setInput(""); approveFilm.current(); return;
      }
      if ((formatIntent?.format === "video" || requestsStoryFilm(filmRequest) || writeStoryboard || filmReply) && (!showingShotHistory || wholeStory || formatIntent?.format === "video")) {
        if (filmStarting.current) return;
        filmStarting.current = true;
        try {
          const storyId = await ensureActiveStoryPersisted();
          const scope = storySpineStore.getState();
          if (scope.accountId !== accountId || (scope.remoteStoryId ?? scope.activeStoryId) !== storyId) return;
          const user: ChatMessage = { id: crypto.randomUUID(), role: "user", timestamp: Date.now(), content: filmRequest };
          const routedVideo = formatIntent?.format === "video" && onSelectWorkFormat;
          if (routedVideo && !await routedVideo("video", storyId)) return;
          const question = !routedVideo && !rewriteChapter && !filmReply && !confirmedIntent && !writingSession?.getSnapshot().draft.trim() &&
            !messages.some(m => m.role === "user") ? initialPurposeQuestion(filmRequest) : undefined;
          const reply: ChatMessage = question
            ? { id: crypto.randomUUID(), role: "assistant", timestamp: Date.now(), content: _ui(question) }
            : rewriteChapter
            ? { id: `reading-new:${rewriteChapter}:${user.id}`, role: "assistant", timestamp: user.timestamp + 1,
                content: "整片分镜 · 生成记录", interfaceAction: true }
            : { id: (writeStoryboard ? "reading-new:" : "film-manuscript:") + user.id, role: "assistant", timestamp: Date.now(), content: _ui(writeStoryboard ? "从当前文字和聊天整理一份全片试读稿。" : "先看分镜版，确认后进入视频。"), interfaceAction: true };
          scope.setMessages(rows => [...rows, user, reply]);
          if (rewriteChapter) void trialUtils.client.storyConversation.appendTurn.mutate({
            storyId, userMessage: { clientMessageId: user.id, content: user.content },
            assistantMessage: { clientMessageId: reply.id, content: reply.content },
          }).catch(() => {
            if (storySpineStore.getState().storyScopeEpoch === scope.storyScopeEpoch)
              toast.info(_ui("这条制作问答保存在当前浏览器，暂未同步。"));
          });
          setInput(""); resizeAndFocusInput();
          if (!question) { setNewFilmTurn(user.id); if (!routedVideo) onOpenPublishingWorkspace?.(); }
        } catch (cause) { toast.error(cause instanceof Error ? cause.message : _ui("操作未完成，原稿已保留")); }
        finally { filmStarting.current = false; }
        return;
      }
    }
    if (workspaceContext === "video" && pausedFrameChat.hasManualFrame && !input.trim() && !pendingMedia.length && !composition && !soundDirector.active) {
      if (!voice.isBusy && !isImportingMedia) await pausedFrameChat.handle("");
      return;
    }
    const writingShot = trialView?.key===trialStorageKey ? trialView.shotId : undefined;
    const selectedWritingTarget = activeSelection?.storyId===activeStoryId ? activeSelection?.stableShotId : undefined;
    const targetForWords=selectedWritingTarget ?? writingShot;
    let trial = shotTextTrialIntent(submittedInput, Boolean(targetForWords));
    if(trial?.revise && activeStoryId && targetForWords && targetForWords!==writingShot) {
      try {
        const drafts=await trialUtils.shotTextTrials.list.fetch({storyId:activeStoryId,shotId:targetForWords});
        if(!drafts.some(row=>row.source==="拾光" && row.request)) trial=shotTextTrialIntent(submittedInput);
      } catch {toast.info("未读到本镜稿件，请稍后重试。");return;}
    }
    if (trial && activeStoryId) {
      if (trialOpen.isPending || isImportingMedia || voice.isBusy) return;
      try {
        const row = await trialOpen.mutateAsync({storyId:activeStoryId,shotNo:trial.shotNo,
          shotId:(activeSelection?.storyId===activeStoryId ? activeSelection.stableShotId : undefined) ?? writingShot,
          opening:trial.opening,revise:trial.revise,retry:trial.retry,
          request:submittedInput,id:crypto.randomUUID()});
        if(storySpineStore.getState().activeStoryId!==activeStoryId || storySpineStore.getState().accountId!==accountId)return;
        await trialUtils.shotTextTrials.manuscript.invalidate({storyId:activeStoryId});
        showTrial({key:trialStorageKey,shotId:row.shotId,shotNo:trial.shotNo,requested:row.id});
        setInput(current=>current===submittedInput ? "" : current);
      } catch(e){toast.info(e instanceof Error?e.message:"未能打开镜头文字试稿")}
      return;
    }
    // A wish for a new work can mention images or music before any editing target exists.
    if (!activeSelection && !pendingMedia.length && !(activeStoryId && readWarehouseChatSelection(activeStoryId)?.imageIds.length) && !hasInlineChatImages(submittedInput) &&
        !warehouseFileChatIds(submittedInput).length && !pausedFrameChat.hasManualFrame && !composition && !bookMedia && !discussingBookVideo && !soundDirector.active && !layoutContext &&
        !isImportingMedia && !voice.isBusy && !creationFlow.busy) {
      const writing = writingSession?.getSnapshot();
      const hasSource = Boolean(confirmedIntent || hasStudioShots || cardRefs.length || writing?.draft.trim() ||
        messages.some(turn => turn.role === "user"));
      if (startsCreativeConversation(submittedInput, hasSource)) {
        const snapshot = chatWritingSnapshot();
        if (chatQueue.enqueue(submittedInput.trim(), snapshot, workspaceContext)) {
          setInput(""); resizeAndFocusInput();
        }
        return;
      }
    }
    let entered = creationFlow.resolveVersionReply?.(input.trim()) ?? input.trim();
    try { if (workspaceContext === "video") entered = resolveShotImageMentions(entered, imageNames); }
    catch (error) { toast.info(error instanceof Error ? error.message : "请从仓库重新选图"); return; }
    if (canLocateFeedback && !readWarehouseChatSelection(activeStoryId)?.imageIds.length && entered && !voice.isBusy && !isImportingMedia && !hasInlineChatImages(entered)) {
      const clock = feedbackClock.begin();
      const result = clock && locateTimelineFeedback(entered, clock, previousFeedback);
      if (result?.error) { toast.info(result.error); return; }
      if (result?.selection) {
        followCurrentConversation();
        if (isReplying || chatQueue.items.length) {
          if (!chatQueue.enqueue(entered, undefined, "video", undefined, undefined, result.selection)) return;
          setInput("");
        } else {
          await sendMessage(entered, undefined, undefined, { workspaceContext: "video", selection: result.selection,
            onMessageAdded: () => setInput(current => current === submittedInput ? "" : current) });
        }
        resizeAndFocusInput(); return;
      }
    }
    if (workspaceContext === "video" && activeStoryId && creationEditor?.activeStoryId === activeStoryId && !pendingMedia.length &&
        !composition && !soundDirector.active && !pausedFrameChat.hasManualFrame && !readWarehouseChatSelection(activeStoryId)?.imageIds.length && !activeSelection?.selection &&
        !activeSelection?.imageId && !hasInlineChatImages(entered) && !voice.isBusy && !isImportingMedia) {
      const shot = hasConversationShotReference(entered) ? resolveConversationShot(entered,creationEditor.shots) :
        selectedChatShot ?? cueShot ?? creationEditor.selectedShot;
      const stable = shot?.stableShotId ?? shot?.shotIdentity;
      const previous = messages.findLast(row=>row.id.startsWith(localReplyPrefix) && row.selectionQuote?.stableShotId === stable &&
        row.selectionQuote?.storyId === activeStoryId && row.content.startsWith("已"));
      const preview = stable && (cueShot?.stableShotId ?? cueShot?.shotIdentity) === stable && cueTurn ? reviewTakeId(cueTurn.request.content) : undefined;
      const latestPreview = previous && (!preview || previous.timestamp > (openedCue?.id === cueTurn?.reply.id && openedCue ? openedCue.openedAt : cueTurn?.request.timestamp ?? 0)) ? previous.selectionQuote?.videoTakeId : preview;
      const take = (activeSelection?.stableShotId === stable && activeSelection?.videoTakeId) || latestPreview || shot?.timelineItem?.primaryVideoEdit?.takeId;
      const known = messages.some(row=>row.role==="user" && row.id.endsWith("-feedback") && row.selectionQuote?.stableShotId===stable &&
        row.selectionQuote?.storyId===activeStoryId && sameVideoDirection(row.content,entered));
      if (shot && take && (looksLikeVideoFeedback(entered) || known) && localFeedback.submit(shot,take,entered)) {
        followCurrentConversation(shotConversationSelection(activeStoryId,shot));
        setInput(current=>current===submittedInput ? "" : current); resizeAndFocusInput(); return;
      }
    }
    if (workspaceContext === "video" && activeStoryId && creationEditor?.materialState?.storyId === activeStoryId && !pendingMedia.length) {
      let scan;
      try { scan = prepareKeyframeScan(entered, messages, activeStoryId, activeSelection?.stableShotId); }
      catch (error) { toast.info((error as Error).message); return; }
      if (scan) {
        if (scanInFlight.current) { toast.info("正在检查这组关键帧"); return; }
        const request = crypto.randomUUID();
        scanInFlight.current = request; setScanStatus(`正在检查同组 ${scan.ids.length} 张原图…`);
        const shot = scan.board.selectionQuote!;
        try {
          const rows = await scanReader.fetch({storyId:activeStoryId, shotId:shot.stableShotId!, boardId:scan.board.id,
            imageId:scan.imageId, region:scan.region}, {retry:false});
          const state = storySpineStore.getState();
          if (scanInFlight.current !== request || state.activeStoryId !== activeStoryId || state.accountId !== accountId ||
              state.storyScopeEpoch !== scopeEpoch || state.activeSelection?.stableShotId !== activeSelection?.stableShotId) return;
          const plan = scannedEditPlan(scan, rows, inlineImagesRef.current);
          const hits = rows.filter(row => row.status === "matched").length;
          const now = Date.now();
          state.setMessages(current => [...current,
            {id:request,role:"user",content:entered,timestamp:now,selectionQuote:shot},
            {id:"region-scan:"+request,role:"assistant",timestamp:now+1,selectionQuote:shot,imageEditPlan:plan,
              content:`检查了同组 ${rows.length} 张原图。除你圈的 #${scan.imageId} 外，${hits ? `另有 ${hits} 张定位到相同内容` : "没有可靠定位到其他相同内容"}。已勾选 ${hits+1} 张，可核对位置并调整本次修改范围。`}]);
          setInput(current => current === submittedInput ? "" : current);
          followCurrentConversation(shot);
        } catch (error) {
          if (scanInFlight.current === request) toast.error(error instanceof Error ? error.message : "这组图片未能检查，请重试");
        } finally {
          if (scanInFlight.current === request) { scanInFlight.current=null; setScanStatus(""); }
        }
        return;
      }
    }
    const regionDraft = hasInlineChatImages(entered) && withoutPictureRegionNotes(entered) !== entered;
    const keyframeScope = !regionDraft && workspaceContext === "video" && activeStoryId && creationEditor?.activeStoryId === activeStoryId &&
      !activeSelection?.selection && (!activeSelection || (activeSelection.storyId === activeStoryId &&
        ["shot", "storyboard-image", "animatic-video"].includes(activeSelection.sourceType)));
    const boardShot = keyframeScope ? cueTarget(entered, creationEditor.shots, selectedChatShot?.stableShotId ?? selectedChatShot?.shotIdentity) : undefined;
    const boardQuote = activeStoryId && boardShot ? shotConversationSelection(activeStoryId, boardShot) : undefined;
    const beats = keyframeScope ? shotKeyframeBeats(entered) : null;
    const appendBoard = (steps: string[], refs: Parameters<typeof keyframeChatTurns>[2]) => {
      const existing = matchingKeyframeReview(entered, refs, storySpineStore.getState().messages, boardQuote!);
      if (existing) {
        followCurrentConversation(boardQuote); setInput(""); requestAnimationFrame(() => messageNodes.current.get(existing.id)?.scrollIntoView({block:"center"})); return;
      }
      const rows = keyframeChatTurns(entered, steps, refs, boardQuote!);
      storySpineStore.getState().setMessages(current => [...current, ...rows]);
      followCurrentConversation(boardQuote); setInput(""); resizeAndFocusInput();
    };
    try {
      if (beats && !boardQuote) { toast.info("请点选一个镜头，再发送关键帧想法。"); return; }
      if (beats && pendingMedia.some(item => item.kind !== "image")) { toast.info("关键帧参考请使用图片，视频和文件请分开发送。"); return; }
      if (boardQuote && !pendingMedia.length) {
        const revisit = openKeyframeReview(entered, messages, boardQuote);
        if (revisit) { followCurrentConversation(boardQuote); setInput(""); requestAnimationFrame(() => messageNodes.current.get(revisit.id)?.scrollIntoView({block:"center"})); return; }
        const approval = !activeSelection?.imageId && keyframeApproval(entered, messages, boardQuote);
        if (approval) {
          const now = Date.now();
          storySpineStore.getState().setMessages(current => [...current,
            {id:crypto.randomUUID(),role:"user",content:entered,selectionQuote:boardQuote,timestamp:now},
            {id:crypto.randomUUID(),role:"assistant",content:approval,selectionQuote:boardQuote,timestamp:now+1}]);
          followCurrentConversation(boardQuote); setInput(""); resizeAndFocusInput(); return;
        }
        const group = !beats && keyframeGroupEdit(entered, messages, boardQuote, inlineImages, activeSelection?.imageId);
        if (group) {
          if (isReplying || voice.isBusy || isImportingMedia || creationEditor?.isLoading || mediaSubmissionRef.current || creationFlow.busy || busyImageBatch || imageEditPurchase) {
            toast.info("上一项仍在处理，整组要求已保留在输入框。"); return;
          }
          if (group.repeatId) {
            messageNodes.current.get(group.repeatId)?.scrollIntoView({ block: "center" });
          } else {
            storySpineStore.getState().setMessages(current => [...current, ...group.turns]);
          }
          followCurrentConversation(boardQuote); setInput(""); resizeAndFocusInput(); return;
        }
        const target = !beats && !activeSelection?.imageId ? reviewedKeyframeTarget(entered, messages, boardQuote, inlineImages) : null;
        if (beats || target) {
          if (isReplying || voice.isBusy || isImportingMedia || creationEditor?.isLoading || mediaSubmissionRef.current || creationFlow.busy) { toast.info("正在处理上一项，关键帧要求已留在输入框。"); return; }
          const refs = target ? [target] : orderedKeyframeRefs(entered, inlineImages, []);
          if (!refs.length && boardShot?.imageId && boardShot.imageUrl) refs.push({imageId:boardShot.imageId,imageUrl:boardShot.imageUrl,label:"本镜当前画面"});
          appendBoard(beats ?? [entered], refs); return;
        }
      }
    } catch (error) { toast.info(error instanceof Error ? error.message : "请核对关键帧参考图。"); return; }
    if (workspaceContext === "video" && activeStoryId && !pendingMedia.length && !regionDraft && requestsVideoCues(entered)) {
      if (voice.isBusy || isImportingMedia || creationEditor?.activeStoryId !== activeStoryId || creationEditor.isLoading) {
        toast.info("镜头正在加载，视频要求已留在输入框"); return;
      }
      const target = cueTarget(entered, creationEditor.shots, activeSelection?.storyId === activeStoryId ? activeSelection.stableShotId : null);
      if (!target) { toast.info("请点一个镜头，或写明镜号，再核对逐秒方案"); return; }
      try {
        const selected = readWarehouseChatSelection(activeStoryId);
        if (selected && !hasInlineChatImages(entered) && /参考.{0,5}(?:这些|这两张|所选)|选中的图/.test(entered) && selected.stableShotId === (target.stableShotId ?? target.shotIdentity))
          entered = [entered, ...selected.imageIds.map(inlineImageToken)].join(" ");
        const ids = cueReferences(entered);
        if (ids.some(id => !inlineImages.some(image => image.imageId === id))) throw new Error("引用图片不在当前故事，请从仓库重新选择");
      } catch (reason) { toast.info(reason instanceof Error ? reason.message : "请核对引用图片"); return; }
      const selectionQuote = shotConversationSelection(activeStoryId, target), id = crypto.randomUUID(), now = Date.now();
      const reviewId=reviewTakeId(entered);
      const reviewed=reviewId && /沿用已锁定主体/.test(entered) ? priorObjectOrigin(storySpineStore.getState().messages,activeStoryId,selectionQuote.stableShotId??"",cueReferences(entered)[0]) : undefined;
      storySpineStore.getState().setMessages(rows => [...rows,
        { id, role:"user", content:entered, selectionQuote, timestamp:now },
        { id:cueReplyId(id), role:"assistant", content:reviewId ? "回看候选 Take #"+reviewId+"。播放后可填写反馈。"+(reviewed?"\n"+originLine(reviewed):"") : "已收到视频要求。请核对总时长、逐秒画面和关键帧，再查看报价。尚未渲染。", selectionQuote, timestamp:now+1 }]);
      followCurrentConversation(selectionQuote); setInput(""); resizeAndFocusInput(); return;
    }
    let warehouseSelection: ReturnType<typeof readWarehouseChatSelection> = null;
    if (workspaceContext === "video" && activeStoryId && !hasInlineChatImages(entered) && !pendingMedia.length) {
      const selected = readWarehouseChatSelection(activeStoryId);
      try {
        const referenced = referenceWarehouseSelection(entered, selected?.imageIds ?? []);
        if (referenced !== entered) warehouseSelection = selected;
        entered = referenced;
      }
      catch (error) { toast.info(error instanceof Error ? error.message : "请先选择图片"); return; }
    }
    let reviewReply: string | null = null;
    if (inVideoEditor && activeStoryId && activeSelection?.storyId === activeStoryId &&
        activeSelection.imageId && activeSelection.stableShotId && hasInlineChatImages(entered)) {
      const review = latestFrameRegionReview(messages, activeStoryId, "", activeSelection.stableShotId);
      reviewReply = selectedRegionReply(entered, activeSelection.imageId, review);
    }
    const resolvedIntent =
      chatIntent ??
      classifyStoryChatIntent({
        rawInput: entered,
        workspaceContext,
        inVideoEditor,
        effectiveRefImageIds: extractInlineImageRefIds(entered),
        pinnedRefCount:
          chatImageRefsStore.getState().storyId === activeStoryId
            ? chatImageRefsStore.getState().refs.length
            : 0,
        hasInlineImageChips: hasInlineChatImages(entered),
        hasPausedFrame: Boolean(
          pausedFrameChat.hasManualFrame || pausedFrameChat.contextLabel
        ),
        hasSelectedSubtitleCue: Boolean(
          activeStoryId && readFeedbackClock(activeStoryId)?.selectedCueId
        ),
        hasTextSelection: Boolean(
          activeSelection?.selection?.kind === "text" ||
            (activeSelection?.selectedText && !activeSelection?.imageId)
        ),
        dialogueHookCanRefine: dialogueHook.canRefine,
        sceneVisualHookState: sceneVisualHook.active
          ? sceneVisualHook.state
          : null,
      });
    const blockInlineImageHijack =
      resolvedIntent.domain === "text_or_dialogue" ||
      resolvedIntent.domain === "audio_or_sound";
    const text = reviewReply ?? (inVideoEditor && !blockInlineImageHijack && activeSelection?.storyId === activeStoryId
      ? continueInlineImageEdit(entered, activeSelection.imageId, inlineImages, Boolean(activeSelection.selection) || usesPausedFrame(entered) || isFrameReferenceChat(entered) || Boolean(regionReviewDecision(entered)) || Boolean(regionInheritanceDecision(entered)))
      : entered);
    if (text || pendingMedia.length) followCurrentConversation();
    if (inVideoEditor && !beats && hasInlineChatImages(text)) {
      if (isReplying || voice.isBusy || isImportingMedia || creationFlow.busy || remix.status === "generating") { toast.info("正在处理上一条，图片和文字已保留"); return; }
      if (pendingMedia.length) { toast.info("请先发送或移除待上传附件，再发送仓库图片引用"); return; }
      try {
        const draft = compileInlineChatDraft(text, inlineImages);
        if (draft.edit) {
          const warehouseShot = warehouseSelection && creationEditor?.shots.find(shot => (shot.stableShotId ?? shot.shotIdentity) === warehouseSelection.stableShotId);
          const inferredTarget = inferImageEditTargetShot({
            refImageIds: draft.refs.map(r => r.imageId),
            shots: creationEditor?.shots ?? [],
            materialState: creationEditor?.materialState,
            activeStableShotId:
              activeSelection?.storyId === activeStoryId
                ? activeSelection.stableShotId
                : null,
            activeSelectionImageId: activeSelection?.imageId,
            warehouseStableShotId: warehouseShot
              ? warehouseSelection?.stableShotId
              : null,
            instruction: draft.instruction,
          });
          const target = inferredTarget
            ? {
                stableShotId: inferredTarget.stableShotId,
                shotNo: inferredTarget.shotNo,
                ...(inferredTarget.selectionImageId != null
                  ? { selectionImageId: inferredTarget.selectionImageId }
                  : {}),
              }
            : warehouseShot && warehouseSelection
              ? { stableShotId: warehouseSelection.stableShotId, shotNo: warehouseShot.shotNo }
              : activeSelection?.storyId === activeStoryId && activeSelection.stableShotId
                ? { stableShotId: activeSelection.stableShotId, shotNo: activeSelection.shotNo ?? 0, selectionImageId: activeSelection.imageId }
                : undefined;
          // Several pictures are ambiguous: they may be independent edit targets, not
          // one base plus context. Collect intent before creating any paid quote.
          const needsRemovalDetails = !regionDraft && isImageObjectRemoval(withoutPictureRegionNotes(draft.instruction));
          if (draft.refs.length > 1 || needsRemovalDetails) {
            const selectionQuote = target ? { sourceType: 'shot' as const, sourceId: target.stableShotId, storyId: activeStoryId!, stableShotId: target.stableShotId, shotNo: target.shotNo, selectedText: text } : undefined;
            const rawResolvedPlan = draft.plan ?? createChatImageEditPlan(draft.refs, draft.instruction);
            const targetShotLabel = target
              ? `第 ${String(target.shotNo).padStart(2, "0")} 镜`
              : undefined;
            const resolvedPlan = targetShotLabel
              ? { ...rawResolvedPlan, targetShotLabel }
              : rawResolvedPlan;
            const planFrameReferences = resolvedPlan.images.map((image, idx) => {
              const remembered = getRememberedFrameSeekDetail(image.imageId);
              const shot = creationEditor?.shots.find(s =>
                (remembered?.stableShotId && (s.stableShotId ?? s.shotIdentity) === remembered.stableShotId) ||
                s.imageId === image.imageId
              );
              const stableShotId = remembered?.stableShotId ?? shot?.stableShotId ?? shot?.shotIdentity ?? target?.stableShotId ?? `image-${image.imageId}`;
              const shotNo = shot?.shotNo ?? target?.shotNo ?? idx + 1;
              const timelineFrame = remembered?.timelineFrame ?? (remembered?.atMs != null ? Math.round((remembered.atMs * TIMELINE_FPS) / 1000) : 0);
              const shotTimeSec = remembered?.shotTimeSec ?? timelineFrame / TIMELINE_FPS;
              const caption = image.purpose.trim() || image.label || `图片 #${image.imageId}`;
              return {
                storyId: activeStoryId!,
                stableShotId,
                shotNo,
                imageId: image.imageId,
                imageUrl: image.imageUrl,
                origin: "paused-preview" as const,
                timelineVersion: creationEditor?.materialState?.timeline.version ?? 0,
                timelineFrame,
                sourceTimeSec: shotTimeSec,
                shotTimeSec,
                caption,
              };
            });
            remix.cancel();
            remixMessage.current = null;
            contentEdits.dismiss(); splitChat.dismiss();
            storySpineStore.getState().setMessages(current => [...current,
              { id: crypto.randomUUID(), role: 'user', content: text, timestamp: Date.now(), selectionQuote },
              { id: crypto.randomUUID(), role: 'assistant', content: needsRemovalDetails
                ? '已记录删除要求，旧粉色范围不用于这次改图。请在下方明确删哪个、留哪个（位置、大小或颜色），核对张数和预计费用后点击“确认并生成”。结果保留为候选。'
                : '请核对每张图的用途、输出张数、修改和保留要求。缩略图可放大查看；预计费用在下方，点击“确认并生成”后开始改图。', timestamp: Date.now() + 1,
                frameReferences: planFrameReferences,
                imageEditPlan: resolvedPlan, selectionQuote },
            ]);
            setInput('');
            resizeAndFocusInput(); return;
          }
          if (remix.arm(draft.instruction, draft.refs, target)) {
            contentEdits.dismiss(); splitChat.dismiss();
            const selectionQuote = target
              ? { sourceType: "shot" as const, sourceId: target.stableShotId, storyId: activeStoryId!, stableShotId: target.stableShotId, shotNo: target.shotNo, selectedText: text } : undefined;
            const quote = formatComputeQuote(estimateStoryboardMaskedEditCost().estimatedCny);
            const regionRef = regionDraft ? chatPictureParts(text).find(part => part.note) : undefined;
            const subject = regionRef?.note ? `已收到 1 张引用，修改图片 #${regionRef.imageId} 的选区（${pictureRegionLabel(regionRef.note, language === "en")}）。` : `已收到 ${draft.refs.length} 张引用，图1为底图。`;
            const quoteId = crypto.randomUUID();
            remixMessage.current = { storyId: activeStoryId!, quoteId, selection: storySpineStore.getState().activeSelection };
            storySpineStore.getState().setMessages(current => [...current,
              { id: crypto.randomUUID(), role: "user", content: text, timestamp: Date.now(), selectionQuote },
              { id: quoteId, role: "assistant", content: `${subject}预计 ${quote}，尚未开始改图。确认后提交，新图保留为候选。`, timestamp: Date.now() + 1, selectionQuote: selectionQuote ? { ...selectionQuote, selectedText: "图片修改报价" } : undefined },
            ]);
            setInput("");
          }
        } else {
          // Inline references are the complete image selection; the last clicked image cannot override them.
          const sent = await sendMessage(text, undefined, undefined, { workspaceContext, selection: selectedChatShot && activeStoryId ? shotConversationSelection(activeStoryId, selectedChatShot) : null });
          if (sent) setInput(current => current === submittedInput ? "" : current);
        }
      } catch (error) { toast.error(error instanceof Error ? error.message : "图片引用暂时无法发送"); }
      resizeAndFocusInput(); return;
    }
    if (inVideoEditor && activeStoryId) {
      const shot = conversationWarehouseShot(text, activeStoryId, creationEditor?.shots ?? [], activeSelection);
      const id = shot?.stableShotId ?? shot?.shotIdentity;
      if (id) openShotWarehouse(activeStoryId, id);
      if (shot && id && isShotConversationNavigation(text) && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
        setActiveSelection(shotConversationSelection(activeStoryId, shot));
        setInput("");
        focusShotChat(activeStoryId, id);
        setClosedShotHistory(null);
        resizeAndFocusInput();
        return;
      }
    }
    if ((isStudioAssistantRequest(text) || studioConfirmation(text)) && !isReplying && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      setInput("");
      await sendMessage(text, undefined, undefined, { workspaceContext, writingContext: chatWritingSnapshot() });
      resizeAndFocusInput();
      return;
    }
    let review;
    try { review = latestFrameRegionReview(messages, activeStoryId ?? 0, text, activeSelection?.stableShotId); }
    catch (error) { if (isFrameReferenceChat(text)) { toast.info(error instanceof Error ? error.message : "Choose one shot"); return; } }
    const unrelatedImage = activeSelection?.imageId && !isFrameRegionReviewImage(review, activeSelection.imageId);
    const explicitReview = isFrameReferenceChat(text) || Boolean(regionReviewDecision(text)) || Boolean(regionInheritanceDecision(text)) ||
      Boolean(review?.tasks.some(task=>task.shapeQuote)&&cloudShapeDecision(text)) || Boolean(review?.activeTarget==="cloud"&&isCloudAppearanceEdit(text));
    // A clicked review image is already a frozen frame, even when the user
    // calls it “this frame”. Do not send it back through content search.
    const reviewCanHandle = explicitReview || Boolean(activeSelection?.imageId && !unrelatedImage) ||
      (!unrelatedImage && !pausedFrameChat.hasManualFrame && !usesPausedFrame(text));
    if (workspaceContext === "video" && text && reviewCanHandle && isFrameRegionChat(text, review) && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      if (contentEdits.pending) contentEdits.dismiss();
      readingHistory.current = false;
      let shotNo: number | null;
      try { shotNo = explicitReferenceShotNumber(text); }
      catch (error) { toast.info(error instanceof Error ? error.message : "请指定一个镜头 / Choose one shot"); return; }
      const shot = shotNo == null ? undefined : creationEditor?.shots.find(shot => shot.shotNo === shotNo);
      const target = shot && activeStoryId ? shotConversationSelection(activeStoryId, shot) : activeSelection;
      if (target?.stableShotId && activeStoryId) {
        setActiveSelection(target); followCurrentConversation(target);
      }
      if (isReplying || chatQueue.items.length > 0) {
        if (!chatQueue.enqueue(text, undefined, workspaceContext, undefined, revisionProvider, target)) return;
      } else {
        setInput(""); resizeAndFocusInput();
        await sendMessage(text, undefined, undefined, { workspaceContext, selection: target });
        return;
      }
      setInput(""); resizeAndFocusInput(); return;
    }
    if (text && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      const frameResult = await pausedFrameChat.handle(text);
      if (frameResult) {
        if (frameResult === "handled") setInput(current => current.trim() === text ? "" : current);
        resizeAndFocusInput(); return;
      }
    }
    if (inVideoEditor && text && !pendingMedia.length && !voice.isBusy && !isImportingMedia && await splitChat.handle(text)) {
      contentEdits.dismiss();
      setInput(current => current.trim() === text ? "" : current); resizeAndFocusInput(); return;
    }
    if (inVideoEditor && text && !pendingMedia.length && !voice.isBusy && !isImportingMedia && await contentEdits.handle(text)) {
      splitChat.dismiss();
      setInput(current => current.trim() === text ? "" : current); resizeAndFocusInput(); return;
    }
    // 「只调亮度」「按图一的颜色改图二」走本地免费调色：排在选区改图、镜头对话之前，否则会被当成付费改图报价。
    if (text && activeStoryId && !pendingMedia.length && !voice.isBusy && !isImportingMedia && (parseRegionalGradeIntent(text) || parseLuminanceGradeIntent(text) || parseColorTransferIntent(text))) {
      setInput("");
      const surface = workspaceContext ?? "video";
      if (isReplying || creationFlow.busy) chatQueue.enqueue(text, undefined, surface);
      else await sendMessage(text, undefined, undefined, { workspaceContext: surface, selection: parseRegionalGradeIntent(text) ? activeSelection : null });
      resizeAndFocusInput();
      return;
    }
    if (text && parseVisualUnderstandingChat(text) && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      if (isReplying || chatQueue.items.length) chatQueue.enqueue(text, undefined, workspaceContext, undefined, revisionProvider, activeSelection);
      else { setInput(""); resizeAndFocusInput(); await sendMessage(text, undefined, undefined, { workspaceContext, selection: activeSelection }); return; }
      setInput(""); resizeAndFocusInput(); return;
    }
    if (warehouseFileChatIds(text).length && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      if (isReplying || chatQueue.items.length) chatQueue.enqueue(text,undefined,workspaceContext);
      else {setInput("");await sendMessage(text,undefined,undefined,{workspaceContext});resizeAndFocusInput();return;}
      setInput("");resizeAndFocusInput();return;
    }
    // A creative-emotion command can mention music, pictures or a selected shot.
    // It must reach the shared intention handler before editing/generation branches.
    if (parseCreationEmotionChat(text) && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      const named = workspaceContext === "video" ? resolveConversationShot(text, creationEditor?.shots ?? []) : undefined;
      const target = named && activeStoryId ? shotConversationSelection(activeStoryId, named) : undefined;
      if (target && activeStoryId) {
        setActiveSelection(target);
        followCurrentConversation(target);
      }
      if (isReplying || chatQueue.items.length > 0) {
        if (!chatQueue.enqueue(text, undefined, workspaceContext, undefined, revisionProvider, target)) return;
        setInput("");
        resizeAndFocusInput();
        return;
      }
      setInput("");
      resizeAndFocusInput();
      await sendMessage(text, undefined, undefined, { workspaceContext, ...(target ? { selection: target } : {}) });
      return;
    }
    // 「第 3 镜把图片 #2047 设为尾帧」：按编号设帧角色，免费，只改镜头设定。
    const explicitFrame = inVideoEditor && creationEditor && !isReplying && !pendingMedia.length ? explicitImageFrameRole(text) : null;
    if (explicitFrame && creationEditor) {
      const found = resolveExplicitFrameRole(explicitFrame, creationEditor.shots, selectedChatShot);
      if ("error" in found) { toast.info(found.error); return; }
      try {
        await creationEditor.updatePersistedShotFields(found.shot.stableShotId ?? found.shot.shotIdentity!, { generationParams: storyboardFrameRoleGenerationParams(found.shot.generationParams, found.images, explicitFrame.imageId, explicitFrame.role, found.shot.durationMs) });
        setInput(""); toast.success(`第 ${found.shot.shotNo} 镜：图片 #${explicitFrame.imageId} 已设为${explicitFrame.role === "first" ? "首帧" : explicitFrame.role === "last" ? "尾帧" : "参考帧"}`); resizeAndFocusInput();
      } catch (error) { toast.error(error instanceof Error ? error.message : "帧设置保存失败"); }
      return;
    }
    if (workspaceContext === "video" && text && !pendingMedia.length && !voice.isBusy && !isImportingMedia &&
      hasConversationShotReference(text) && !parseArtPreviewChat(text) && !parseImageRevisionDecision(text)) {
      const shot = resolveConversationShot(text, creationEditor?.shots ?? []);
      if (!shot || !activeStoryId) {
        toast.info(_ui("请说清一个镜号，我会打开它的对话；尚未修改。"));
        return;
      }
      const target = shotConversationSelection(activeStoryId, shot);
      setActiveSelection(target);
      setInput("");
      followCurrentConversation(target);
      if (isReplying) chatQueue.enqueue(text, undefined, workspaceContext, undefined, revisionProvider, target);
      else await sendMessage(text, undefined, undefined, {workspaceContext, selection: target});
      resizeAndFocusInput();
      return;
    }
    const frameRequest = selectedImageFrameRole(text);
    if (frameRequest && workspaceContext === "video" && activeSelection?.sourceType === "storyboard-image" && activeSelection.imageId && selectedChatShot && creationEditor && !isReplying && !pendingMedia.length) {
      const imageId = activeSelection.imageId;
      const shotId = activeSelection.stableShotId!;
      const imageUrl = selectedImage?.imageUrl ?? twoImages.state?.candidates.find(image => image.imageId === imageId)?.imageUrl;
      if (!imageUrl) { toast.error("图片尚未加载，请从仓库重新选择"); return; }
      try {
        const images = storyboardShotFrameImages(selectedChatShot);
        const sourceReference = selectedChatShot.imageVersions?.find(image => image.id === imageId && image.referenceOnly);
        if (sourceReference && !images.some(image => image.id === imageId)) images.push(sourceReference);
        if (!images.some(image => image.id === imageId)) {
          toast.error("这张图还未关联到该镜头，暂时无法设置帧角色。");
          return;
        }
        await creationEditor.updatePersistedShotFields(shotId, { generationParams: storyboardFrameRoleGenerationParams(selectedChatShot.generationParams, images, imageId, frameRequest, selectedChatShot.durationMs) });
        setInput(""); toast.success(`图片 #${imageId} 已设为${frameRequest === "first" ? "首帧" : frameRequest === "last" ? "尾帧" : "参考帧"}`); resizeAndFocusInput();
      } catch (error) { toast.error(error instanceof Error ? error.message : "参考帧保存失败"); }
      return;
    }
    if (workspaceContext === "video" && text && !pendingMedia.length && twoImages.state &&
      (twoImages.state.status === "confirming" || twoImages.state.status === "done") &&
      twoImageReply(text, twoImages.state.status)) {
      setInput("");
      void twoImages.answer(text);
      resizeAndFocusInput();
      return;
    }
    if (workspaceContext === "video" && twoImages.state?.status === "done" && rejectsBothImageCandidates(text)) {
      twoImages.dismiss();
    }
    if (workspaceContext === "video" && text && !pendingMedia.length && twoImages.revise(text)) {
      setInput(""); resizeAndFocusInput(); return;
    }
    if (mediaQuestion && text && activeStoryId) {
      if (answerMediaChatQuestion(activeStoryId, text) === "answered") {
        setInput(""); resizeAndFocusInput(); return;
      }
    }
    if (text || pendingMedia.length) readingHistory.current = false;
    if (text && !pendingMedia.length && !voice.isBusy && !isImportingMedia && isReplying) {
      const production = parseVisualProductionChat(text);
      const useSelectionEdit = activeSelection && !parseSoundChat(text) &&
        !(workspaceContext === "video" && activeSelection.sourceType === "shot" && !activeSelection.selection) &&
        !(workspaceContext === "video" && selectedChatShot && isShotConversationQuestion(text)) &&
        !parseArtPreviewChat(text) && !parseImageRevisionDecision(text) && !parseArtSystemChat(text, false) &&
        (!production || usesSelectedImageRevision(production, activeSelection) || activeSelection.selection);
      if (chatQueue.enqueue(text, undefined, workspaceContext, useSelectionEdit ? activeSelection : undefined, /\b(?:MJ|Midjourney)\b/i.test(text) ? "midjourney" : revisionProvider, workspaceContext === "video" ? activeSelection : null)) { setInput(""); resizeAndFocusInput(); }
      return;
    }
    if (workspaceContext === "video" && text && (parseArtPreviewChat(text) || parseImageRevisionDecision(text)) &&
        !isReplying && !voice.isBusy && !isImportingMedia && !pendingMedia.length) {
      setInput("");
      await sendMessage(text, undefined, undefined, { workspaceContext });
      resizeAndFocusInput();
      return;
    }
    if (text && parseArtSystemChat(text, Boolean(storySpineStore.getState().artDirection.recipe?.system) && !activeSelection) &&
        !isReplying && !voice.isBusy && !isImportingMedia && !pendingMedia.length) {
      setInput("");
      await sendMessage(text, undefined, undefined, { workspaceContext });
      resizeAndFocusInput();
      return;
    }
    if (workspaceContext === "video" && text && parseVisualProductionChat(text) &&
        !usesSelectedImageRevision(parseVisualProductionChat(text), activeSelection) &&
        !activeSelection?.selection && (!activeSelection || ["shot", "storyboard-image", "animatic-video"].includes(activeSelection.sourceType)) &&
        !isReplying && !voice.isBusy && !isImportingMedia && !pendingMedia.length) {
      if (activeSelection && !selectionBelongsToStory(activeSelection, activeStoryId)) {
        clearSelection(); toast.error("选区属于另一个故事，请重新选择"); return;
      }
      setInput("");
      await sendMessage(text, undefined, undefined, { workspaceContext });
      resizeAndFocusInput();
      return;
    }
    if (workspaceContext && text && (
      parseSoundChat(text) ||
      parseTimestampBridgeEdit(text) ||
      parseShotPaceEdit(text) ||
      parseGapFillIntent(text) ||
      (activeStoryId && (
        (getPendingMusicRegenQuote(activeStoryId) && (isMusicRegenConfirm(text) || isMusicRegenCancel(text))) ||
        (getPendingNarrationRegenQuote(activeStoryId) && (isNarrationRegenConfirm(text) || isMusicRegenCancel(text))) ||
        (getPendingSfxGenQuote(activeStoryId) && (isSfxGenConfirm(text) || isSfxGenCancel(text)))
      ))
    ) && !isReplying && !voice.isBusy && !isImportingMedia && !pendingMedia.length) {
      setInput("");
      await sendMessage(text, undefined, undefined, { workspaceContext });
      resizeAndFocusInput();
      return;
    }
    // A whole shot is a conversation target, not a highlighted text range.
    // It must work before the shot has an image, without fabricating a text selection.
    if (workspaceContext === "video" && selectedChatShot && (activeSelection?.sourceType === "shot" || isShotConversationQuestion(text)) &&
        text && !isReplying && !voice.isBusy && !isImportingMedia && !pendingMedia.length) {
      setInput("");
      await sendMessage(text, undefined, undefined, { workspaceContext, selection: activeSelection });
      resizeAndFocusInput();
      return;
    }
    if (text && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      if (composition) {
        if (compositionHandle.current?.submit(text)) { setInput(''); resizeAndFocusInput(); }
        return;
      }
      const modules = useBookModuleActions.getState().session;
      if (writingSession && modules?.storyId === activeStoryId && modules.composeImage && isBookImageCreationIntent(text)) {
        try { await modules.composeImage(text); setInput(''); resizeAndFocusInput(); }
        catch (e) { toast.error(e instanceof Error ? e.message : '未能整理素材'); }
        return;
      }
    }
    if (discussingBookVideo && text && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      await bookVideoHandle.current?.submit(submittedInput, record => {
        const scope = storySpineStore.getState();
        if (!activeStoryId || scope.activeStoryId !== activeStoryId || scope.accountId !== accountId || scope.storyScopeEpoch !== scopeEpoch) return;
        const user: ChatMessage = { id: "video-request:" + record.id, role: "user", content: submittedInput, timestamp: record.createdAt };
        const brief = record.brief;
        const content = brief
          ? [record.parentId ? brief.changes : brief.purpose, brief.question].filter(Boolean).join("\n\n")
          : record.error || _ui("正在整理创作方向…");
        const reply: ChatMessage = { id: "reply:" + user.id, role: "assistant", content, timestamp: user.timestamp + 1 };
        scope.setMessages(rows => [...rows.filter(row => row.id !== user.id && row.id !== reply.id), user, reply]);
        void trialUtils.client.storyConversation.appendTurn.mutate({ storyId: activeStoryId,
          userMessage: { clientMessageId: user.id, content: user.content },
          assistantMessage: { clientMessageId: reply.id, content },
        }).catch(() => {
          const latest = storySpineStore.getState();
          if (latest.activeStoryId === activeStoryId && latest.accountId === accountId && latest.storyScopeEpoch === scopeEpoch)
            toast.info(_ui("视频方案已保留，本轮对话暂未同步。"));
        });
        setInput(current => current === submittedInput ? "" : current);
        resizeAndFocusInput();
      });
      return;
    }
    if (bookMedia && text && !pendingMedia.length && !voice.isBusy && !isImportingMedia) {
      const feedback=bookMediaHandle.current?.submit(submittedInput);
      if (feedback && activeStoryId) {
        const request:ChatMessage={id:"book-image-request:"+crypto.randomUUID(),role:"user",content:submittedInput,timestamp:Date.now()};
        const reply:ChatMessage={id:"reply:"+request.id,role:"assistant",content:feedback,timestamp:request.timestamp+1};
        storySpineStore.getState().setMessages(rows=>[...rows,request,reply]);
        void trialUtils.client.storyConversation.appendTurn.mutate({storyId:activeStoryId,
          userMessage:{clientMessageId:request.id,content:request.content},assistantMessage:{clientMessageId:reply.id,content:feedback},
        }).catch(()=>{if(storySpineStore.getState().activeStoryId===activeStoryId) toast.info("改图反馈已保留在本机，暂未同步到故事聊天");});
        setInput(""); resizeAndFocusInput();
      }
      return;
    }
    if (text && creativeVersionIntent(text) && !isReplying && !voice.isBusy && !isImportingMedia && !pendingMedia.length) {
      if (creationFlow.busy) return;
      if (await creationFlow.submit(text, () => { setInput(""); resizeAndFocusInput(); })) return;
    }
    const ordinaryText = !pendingMedia.length &&
      (layoutContext || (!soundDirector.active && activeSelection == null));
    if (text && ordinaryText && !voice.isBusy && !isImportingMedia &&
      (writingSession || isReplying || chatQueue.items.length > 0)) {
      const snapshot = chatWritingSnapshot();
      if (chatQueue.enqueue(text, snapshot, workspaceContext)) {
        setInput("");
        resizeAndFocusInput();
      }
      return;
    }
    if (text && !isReplying && !voice.isBusy && !isImportingMedia && !pendingMedia.length) {
      if (creationFlow.busy) return;
      if (await creationFlow.submit(text, () => { setInput(""); resizeAndFocusInput(); })) return;
    }
    if (interactionMode === "publishing" && !pendingMedia.length && activeSelection?.sourceType !== "storyboard-image") {
      if (!text || voice.isBusy || isImportingMedia) return;
      if (chatQueue.enqueue(text, undefined, workspaceContext)) setInput("");
      resizeAndFocusInput();
      return;
    }
    if (
      shouldRouteChatToSoundDirector({
        active: soundDirector.active,
        hasQuestion: Boolean(soundDirector.session?.question),
        text,
      })
    ) {
      setInput("");
      const accepted = await soundDirector.answer({ freeText: text });
      if (!accepted) setInput(text);
      resizeAndFocusInput();
      return;
    }
    if (soundDirector.active) return;
    if (
      (!text && pendingMedia.length === 0) ||
      isReplying ||
      voice.isBusy ||
      isImportingMedia ||
      mediaSubmissionRef.current
    ) {
      return;
    }

    const videoImageEdit = workspaceContext === "video" && pendingMedia.some(item => item.kind === "image") && isVideoImageEditRequest(text);
    const savingPhotos = pendingMedia.length > 0 && pendingMedia.every(item => item.kind === "image") && isPhotoSaveOnlyReply(text);
    const selectionRoute = beats || videoImageEdit || savingPhotos ? { kind: "attachments" as const } : routeSelectionSubmission({
      selection: activeSelection,
      activeStoryId: creationEditor?.activeStoryId ?? remoteStoryId ?? null,
      pendingMediaCount: pendingMedia.length,
    });
    if (selectionRoute.kind === "blocked") {
      toast.error(selectionRoute.reason);
      if (selectionRoute.clearSelection) clearSelection();
      return;
    }

    const photoAction = beats || videoImageEdit ? "generate" : chatPhotoSubmissionAction(
      text,
      pendingMedia.some(item => item.kind === "image")
    );
    if (photoAction === "ask") {
      toast.info(PHOTO_EXTRACTION_QUESTION);
      resizeAndFocusInput();
      return;
    }
    if (photoAction === "extract" && text.length > 2000) {
      toast.error("请把提取范围控制在 2000 字以内");
      return;
    }

    if (
      selectionRoute.kind === "ordinary-chat" &&
      isPhotoAssetRequest(text) &&
      creationEditor?.activeStoryId
    ) {
      setPhotoAssetRequest({
        storyId: creationEditor.activeStoryId,
        instruction: text,
        notice:
          "请在下方展开对应资产，核对照片特征后确认生成费用；没有照片时，先用聊天框添加照片。",
      });
      setInput("");
      resizeAndFocusInput();
      return;
    }

    // 多图重组只在没有明确活动选区时接管；明确选区永远是唯一修改范围。
    if (selectionRoute.kind === "ordinary-chat" && remix.refs.length > 0) {
      if (remix.arm(text)) {
        setInput("");
        resizeAndFocusInput();
      }
      return;
    }

    if (
      selectionRoute.kind === "text-edit" ||
      selectionRoute.kind === "image-edit" ||
      selectionRoute.kind === "image-region-edit" ||
      selectionRoute.kind === "editing-command"
    ) {
      const routedSelection = selectionRoute.selection;
      const localImageIntent = parseChatImageLocalEditInstruction(text);
      if (
        selectionRoute.kind === "image-edit" &&
        localImageIntent &&
        routedSelection.imageId != null &&
        creationEditor
      ) {
        const selectedImageId = routedSelection.imageId;
        const shot = routedSelection.stableShotId
          ? creationEditor.shots.find(
              item =>
                (item.stableShotId ?? item.shotIdentity) ===
                routedSelection.stableShotId
            )
          : creationEditor.shots.find(
              item => item.shotNo === routedSelection.shotNo
            );
        const stableShotId =
          shot?.stableShotId ??
          shot?.shotIdentity ??
          routedSelection.stableShotId;
        if (!shot || !stableShotId) {
          toast.error("这张图片还没有可编辑的镜头位置");
          return;
        }
        const currentTransform = {
          ...DEFAULT_TIMELINE_TRANSFORM,
          ...(shot.timelineItem?.transform ?? {}),
          ...(shot.timelineItem?.imageTransforms?.[String(selectedImageId)] ??
            {}),
        };
        const rotationDeg = localImageIntent.rotate180
          ? rotateTimelineImage180(currentTransform.rotationDeg ?? 0)
          : (currentTransform.rotationDeg ?? 0);
        setInput("");
        setMediaProgress(
          localImageIntent.extractText
            ? "正在按当前方向提取文字…"
            : "正在倒转图片…"
        );
        try {
          if (localImageIntent.rotate180) {
            await creationEditor.updateTimelineImageTransform({
              stableShotId,
              imageId: selectedImageId,
              transform: { ...currentTransform, rotationDeg },
              textOverlay:
                shot.timelineItem?.imageTextOverlays?.[
                  String(selectedImageId)
                ] ?? null,
            });
          }
          const extracted = localImageIntent.extractText
            ? await creationEditor.extractImageText({
                imageId: selectedImageId,
                rotationDeg,
              })
            : null;
          setImageTextResult({
            imageId: selectedImageId,
            text: extracted?.text ?? "",
            rotated: localImageIntent.rotate180,
          });
          toast.success(
            localImageIntent.extractText
              ? localImageIntent.rotate180
                ? "图片已倒转，文字已提取"
                : "文字已提取"
              : "图片已倒转 180°"
          );
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "图片处理失败");
        } finally {
          setMediaProgress(null);
          resizeAndFocusInput();
        }
        return;
      }
      // 「换成素材里的那个人物」不是文字润色，是要绑资产 + 重画这一镜。
      // 必须排在 sendSelectionEdit 前面，否则会被当成普通选区改写送给 LLM。
      if (selectionRoute.kind === "image-edit" && assetSwap.arm(text)) {
        setInput("");
        resizeAndFocusInput();
        return;
      }
      setInput("");
      await sendSelectionEdit(text, { imageProvider: /\b(?:MJ|Midjourney)\b/i.test(text) ? "midjourney" : revisionProvider });
      resizeAndFocusInput();
      return;
    }

    if (selectionRoute.kind === "ordinary-chat") {
      if (chatQueue.enqueue(text, undefined, workspaceContext)) setInput("");
      resizeAndFocusInput();
      return;
    }

    const storyId = creationEditor?.activeStoryId;
    if (!creationEditor || storyId == null || storyId <= 0) {
      toast.error("先打开并保存一个故事，再把素材交给聊聊");
      return;
    }

    const targetShot =
      (activeSelection?.stableShotId
        ? creationEditor.shots.find(
            shot =>
              (shot.stableShotId ?? shot.shotIdentity) ===
              activeSelection.stableShotId
          )
        : null) ??
      creationEditor.selectedShot ??
      creationEditor.shots[0] ??
      null;
    const targetStableShotId = targetShot
      ? (targetShot.stableShotId ?? targetShot.shotIdentity ?? null)
      : null;
    const attachments = [...pendingMedia];
    const imported: Array<
      ImportedChatMedia & { attachment: PendingChatMedia }
    > = [];
    const failures: string[] = [];
    const mediaScopeEpoch = mediaScopeEpochRef.current;
    const isCurrentMediaScope = () =>
      mediaStoryIdRef.current === storyId &&
      mediaScopeEpochRef.current === mediaScopeEpoch;

    mediaSubmissionRef.current = true;
    setIsImportingMedia(true);
    setMediaProgress(`正在导入 0 / ${attachments.length}`);
    try {
      for (let index = 0; index < attachments.length; index += 1) {
        if (!isCurrentMediaScope()) return;
        const attachment = attachments[index];
        if (attachment.kind === "video" && !targetStableShotId) {
          failures.push(`${attachment.file.name}：请先选一个镜头`);
          continue;
        }
        try {
          const result = await creationEditor.importStoryMaterial({
            fileName: attachment.file.name,
            mimeType: attachment.mimeType,
            fileBase64: await readChatMediaBase64(attachment.file),
            targetStableShotId:
              attachment.kind === "video" ? targetStableShotId : null,
            note:
              text ||
              (attachment.kind === "video"
                ? "从聊聊对话导入，等待继续剪辑"
                : "从聊聊对话导入，等待导演归类"),
          });
          if (!isCurrentMediaScope()) return;
          imported.push({
            attachment,
            kind: result.kind,
            fileName: attachment.file.name,
            assetId: result.kind === "image" ? result.imageId : result.kind === "file" ? result.file.id : result.takeId,
            imageUrl: result.kind === "image" ? result.imageUrl : undefined,
            photoIndex:
              attachment.kind === "image"
                ? attachments
                    .slice(0, index + 1)
                    .filter(item => item.kind === "image").length
                : undefined,
            totalPhotos: attachments.filter(item => item.kind === "image")
              .length,
            targetShotNo:
              result.kind === "video" ? (targetShot?.shotNo ?? null) : null,
            targetCueCode:
              result.kind === "video" ? (targetShot?.cueCode ?? null) : null,
          });
          removePendingMedia(attachment.id);
        } catch (error) {
          failures.push(
            `${attachment.file.name}：${
              error instanceof Error ? error.message : "导入失败"
            }`
          );
        }
        if (beats && failures.length) break;
        setMediaProgress(`正在导入 ${index + 1} / ${attachments.length}`);
      }

      if (!isCurrentMediaScope()) return;
      if (failures.length > 0) {
        toast.error(failures.slice(0, 2).join("；"));
      }
      if (imported.length === 0) return;

      if (beats && boardQuote) {
        const refs = buildImportedImageRefs(imported);
        try {
          if (failures.length) throw Error("有参考图未导入。已入库图片保留在输入框，补齐后可继续。");
          if (storySpineStore.getState().activeSelection?.stableShotId !== activeSelection?.stableShotId)
            throw Error("镜头选区已变化。参考图已入库，请重新核对镜头。");
          appendBoard(beats, orderedKeyframeRefs(entered, inlineImages, refs));
        } catch (error) {
          setInput(current => [current, ...refs.map(ref => inlineImageToken(ref.imageId))].join(" ").trim());
          toast.info(error instanceof Error ? error.message : "请核对本组参考图。");
        }
        return;
      }
      const importedFiles = imported.filter(item => item.kind === "file");
      if (importedFiles.length) {
        setInput("");
        await sendMessage(warehouseFileChatRequest(importedFiles.map(file=>({id:file.assetId,name:file.fileName})),text),undefined,undefined,{workspaceContext});
        if(imported.length>importedFiles.length)toast.info("其他图片或视频也已保存，尚未分析 / Other media saved; not analyzed");
        resizeAndFocusInput(); return;
      }
      if (photoAction === "save") {
        const saved = imported.filter(item => item.kind === "image");
        if (saved.length && storySpineStore.getState().activeStoryId === storyId) {
          const refs = saved.map(item => inlineImageToken(item.assetId)).join(" ");
          storySpineStore.getState().setMessages(rows => [...rows, {
            id: `saved-photos:${crypto.randomUUID()}`, role: "assistant", timestamp: Date.now(),
            ...(targetShot && workspaceContext === "video" ? { selectionQuote: shotConversationSelection(storyId, targetShot) } : {}),
            content: (workspaceContext === "video" ? (language === "en" ? "Saved to Library. Click a photo to reference it in chat." : "已存入仓库，点图可引用到聊天。")
              : (language === "en" ? "Saved to Library. Select a photo to see it full size." : "已存入仓库，点图可看大图。")) + "\n" + refs,
          }]);
        }
        setPhotoAssetRequest({
          storyId,
          instruction: "",
          notice: "照片已保存到素材库，没有识图提取、生成新图或替换镜头。",
        });
        setInput("");
        resizeAndFocusInput();
        return;
      }

      if (
        photoAction === "extract" &&
        imported.some(item => item.kind === "image")
      ) {
        const extraction = await extractImportedPhotoFeatures({
          imported,
          focus: text,
          extract: photo => {
            if (!isCurrentMediaScope())
              throw new Error("已切换故事，停止提取后续照片");
            return creationEditor.extractPhotoVisualFeatures(photo);
          },
          onProgress: (completed, total) =>
            setMediaProgress(`正在按你的要求提取 ${completed} / ${total}`),
        });
        if (!isCurrentMediaScope()) return;
        setPhotoAssetRequest({
          storyId,
          instruction: text,
          notice: extraction.createdKinds.length
            ? "照片已入库，识别结果是待检查版本。展开对应资产核对特征，再确认艺术化要求和生成费用。"
            : "照片已保留，但没有找到符合要求的完整特征。请补充更清晰的照片或说明要保留哪一部分；不会编造看不见的外观。",
        });
        if (extraction.createdKinds.length > 0) {
          const labels = [
            extraction.createdKinds.includes("character") ? "人物" : "",
            extraction.createdKinds.includes("pet") ? "宠物" : "",
            extraction.createdKinds.includes("scene") ? "场景与物体" : "",
          ].filter(Boolean);
          toast.success(
            `已建立待检查的${labels.join("、")}资产；完成标准视图、锁定和绑定后，后续生成会自动关联`
          );
        }
        if (extraction.failures.length > 0) {
          toast.error(
            `${extraction.failures.slice(0, 2).join("；")}。图片已保留在素材库，可稍后重试。`
          );
        }
      }

      if (
        photoAction === "extract" &&
        imported.some(item => item.kind === "image")
      ) {
        setInput("");
        resizeAndFocusInput();
        return;
      }

      if (videoImageEdit && imported.some(item => item.kind === "image")) {
        const refs = buildImportedImageRefs(imported);
        // Preserve the already selected shot's visual style while keeping the
        // user's uploaded images first and their requested content in control.
        if (targetShot?.imageId && targetShot.imageUrl && refs.length < 4 && !refs.some(ref => ref.imageId === targetShot.imageId)) {
          refs.push({ imageId: targetShot.imageId, imageUrl: targetShot.imageUrl, label: "当前镜头已选画面（美术参考）" });
        }
        if (failures.length || !targetStableShotId || !targetShot || !twoImages.arm(refs, text, targetStableShotId, displayShotCode(targetShot))) {
          toast.error(failures.length ? "有图片未导入，请补齐后重试；已导入图片在仓库。" : "请先选择要放入的镜头");
          return;
        }
        setInput(""); resizeAndFocusInput(); return;
      }
      if (isImportedImageGenerationRequest({ instruction: text, imported })) {
        const store = chatImageRefsStore.getState();
        store.scopeToStory(storyId);
        for (const ref of buildImportedImageRefs(imported)) {
          const rejected = chatImageRefsStore.getState().toggle(storyId, ref);
          if (rejected) toast.error(rejected);
        }
        const refs = chatImageRefsStore.getState().refs;
        setInput("");
        if (remix.arm(text, refs)) {
          setMediaProgress("参考图已就绪，等待确认生成");
          resizeAndFocusInput();
          return;
        }
      }

      setInput("");
      setMediaProgress("聊聊正在看片并整理归属…");
      let visionPreview: ChatVisionPreview | null = null;
      try {
        visionPreview = await prepareChatVisionPreview(imported[0].attachment);
      } catch (error) {
        console.warn("[StoryAgentChat] 素材代表帧读取失败:", error);
      }
      const prompt = buildImportedMediaPrompt(text, imported);
      const imageIds = imported
        .filter(item => item.kind === "image")
        .map(item => item.assetId);
      const advicePromise =
        imageIds.length > 0
          ? creationEditor.adviseStoryImages({ imageIds })
          : Promise.resolve(null);
      const [, adviceResult] = await Promise.allSettled([
        sendMessage(
          prompt,
          visionPreview?.base64,
          visionPreview?.mimeType ?? "image/jpeg"
        ),
        advicePromise,
      ]);

      if (adviceResult.status === "fulfilled" && adviceResult.value) {
        if (adviceResult.value.status === "ok") {
          setMaterialAdvices(adviceResult.value.advices as MaterialAdvice[]);
        } else {
          toast.error(adviceResult.value.message);
        }
      } else if (adviceResult.status === "rejected") {
        toast.error(
          adviceResult.reason instanceof Error
            ? adviceResult.reason.message
            : "图片归类分析失败"
        );
      }
    } finally {
      mediaSubmissionRef.current = false;
      setIsImportingMedia(false);
      setMediaProgress(null);
    }
    resizeAndFocusInput();
  };

  useEffect(()=>{
    const pending=fromVideoPhoto.current;
    if(!pending || workspaceContext!=="book") return;
    fromVideoPhoto.current=null;
    if(activeStoryId===pending.storyId && scopeEpoch===pending.epoch && input===pending.input) void handleSubmit();
  },[workspaceContext,input,activeStoryId,scopeEpoch]);
  const handleKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      // Empty box + a paused playhead frame: Enter attaches the frame as a card.
      // With text, Enter still sends.
      if (!input.trim() && !pendingMedia.length && pausedFrameChat.pinLive()) return;
      handleSubmit();
    }
  };

  const renderQueueStatus = (id: string) => {
    const item = chatQueue.items.find(message => message.id === id);
    if (!item) return null;
    // Older queued book messages kept only text. Explicitly name the selected
    // image before rebinding one, without resuming any other pending work.
    const basket = chatImageRefsStore.getState();
    const recoverImage = chatQueue.paused && item.status === "queued" && item.workspaceContext === "book" &&
      workspaceContext === "book" && activeStoryId && basket.storyId === activeStoryId && basket.refs.length === 1 &&
      !item.selection && !item.productionSelection && !item.writingContext?.selection && !item.writingContext?.module?.selection &&
      !/#\s*\d|第\s*[一二三四五六七八九十\d]+\s*镜/u.test(item.text) && isBookImageToneEdit(item.text)
      ? basket.refs[0] : undefined;
    return <div className="mt-1 flex items-center gap-2 text-[10px] opacity-80">
      <span>{item.status === "failed" ? _ui("发送结果待核对，已暂停") :
        item.status === "sending" ? _ui("已发起发送，等待回复") :
        chatQueue.paused ? _ui("尚未发送，已暂停") : _ui("排队中")}</span>
      {item.status !== "sending" && <button type="button" onClick={() => {
        void navigator.clipboard.writeText(item.text).then(() => toast.success("已复制，原消息仍保留在队列中"), () => toast.error("请选中文字复制"));
      }}>{_ui("复制")}</button>}
      {item.status !== "sending" && <button type="button" onClick={() => chatQueue.takeBack(item.id)}>
        {item.status === "failed" ? _ui("已核对，移出队列") : _ui("取消排队")}
      </button>}
      {chatQueue.canMerge(item.id) && <button type="button" onClick={() => chatQueue.mergeWithPrevious(item.id)}>
        {_ui("与上一条合并")}
      </button>}
      {recoverImage ? <button type="button" disabled={Boolean(bookPair?.error) || bookPair?.status === "generating" || bookPair?.status === "uncertain" ||
        remix.status === "generating" || remix.status === "pending"} onClick={() => {
          const current = chatImageRefsStore.getState();
          if (current.storyId !== activeStoryId || current.refs.length !== 1 || current.refs[0].imageId !== recoverImage.imageId) return;
          const singleOutput = bookFrameEdit(current.refs, item.text, pictures.shots);
          if (singleOutput && twoImages.arm(current.refs, item.text, undefined, "", {singleOutput})) {
            remix.cancel();
            chatQueue.takeBack(item.id);
            resizeAndFocusInput();
          }
        }}>{_ui("用 #{0} 改图", [recoverImage.imageId])}</button> : chatQueue.paused && item.status === "queued" && chatQueue.items[0]?.id === item.id &&
        !chatQueue.items.some(message => message.status === "failed") &&
        <button type="button" onClick={chatQueue.resume}>{_ui("发送")}</button>}
    </div>;
  };

  const lastAssistantId = [...messages]
    .reverse()
    .find(message => message.role === "assistant")?.id;

  const creationBlocked = isReplying || chatQueue.items.length > 0 || voice.isBusy ||
    isImportingMedia || pendingMedia.length > 0 || soundDirector.active;

  const showWritingContext = !discussingBookVideo && writingSession && (!activeSelection || layoutContext);
  const writingSnapshot = showWritingContext ? writingSession.snapshot : null;
  const selectedImageFrame = selectedChatShot && activeSelection?.imageId
    ? findReviewImageFrame(messages.flatMap(message => message.frameReview ? [message.frameReview] : []), activeStoryId,
      selectedChatShot.stableShotId ?? selectedChatShot.shotIdentity ?? "", activeSelection.imageId)
    : undefined;
  const imageContext = selectedChatShot && activeSelection?.imageId
    ? (language === "en" ? `Current chat: Shot ${displayShotCode(selectedChatShot)} · Image #${activeSelection.imageId}` : `当前聊天：第 ${displayShotCode(selectedChatShot)} 镜 · 图片 #${activeSelection.imageId}`)
      + (selectedImageFrame ? ` · ${frameLocationLabel(selectedImageFrame, language === "en")}` : "")
    : undefined;
  const videoContext = pausedFrameChat.hasManualFrame ? [pausedFrameChat.contextLabel, activeSelection?.imageId ? (language === "en" ? `Image reference #${activeSelection.imageId}` : `图片引用 #${activeSelection.imageId}`) : undefined].filter(Boolean).join(" · ")
    : imageContext ?? (selectedChatShot ? (language === "en" ? `Current chat: Shot ${displayShotCode(selectedChatShot)}` : `当前聊天：第 ${displayShotCode(selectedChatShot)} 镜`) : pausedFrameChat.contextLabel);
  const bookEditImage = workspaceContext === "book" && !composition && !bookMedia &&
    (remix.refs.length ? remix.refs[0].imageId :
      remix.draft?.refs[0]?.imageId || (!remix.refs.length && remix.status === "done" && remix.result?.imageId));
  const contextStatus = bookEditImage ? [editLocation && bookPictureLabel(editLocation),_ui("当前图片 #{0}", [bookEditImage])].filter(Boolean).join(" · ") : composition ? _ui('正在创作图片 · 已带入 {0} 个模块', [composition.sources.length]) : discussingBookVideo ? _ui("正在讨论视频创作") : writingSnapshot
    ? writingSnapshot.module
      ? `${_ui("已定位：")}${writingSnapshot.module.selection ? layoutModuleLabel(writingSnapshot.module) : writingSnapshot.module.kind === "text" ? writingSnapshot.module.text || _ui("空白段落") : layoutModuleLabel(writingSnapshot.module)}${writingSnapshot.module.kind === "image" && !bookMedia && !writingSnapshot.module.pagePreview ? _ui("（画面暂不可用）") : ""}`
      : writingSnapshot.layoutMemory ? _ui("正在聊当前排版") : writingSnapshot.selection
        ? `${_ui("已选中：")}${writingSnapshot.draft.slice(writingSnapshot.selection.start, writingSnapshot.selection.end)}`
        : _ui(writingSnapshot?.chapterId ? "上下文：当前书稿" : "已定位：全文")
    : inVideoEditor ? videoContext || _ui("当前视频 · 可以直接说音乐小一点、旁白音量或淡入淡出") : activeSelection ? _ui("正在聊你选中的内容") : _ui("想聊什么？");
  const staticVideoContext = inVideoEditor && !composition && !discussingBookVideo && !writingSnapshot && !activeSelection?.selection ? videoContext : undefined;
  const companionMessages = [
    videoProgress,
    creationFlow.busy ? _ui("正在处理创作指令…") : generatingCount > 0 ? _ui("正在生成…") : "",
    isImportingMedia ? _ui("正在看你的素材…") : voice.isTranscribing ? _ui("正在听你说…") : mediaQuestion ? _ui("等待你的确认 · 也可以继续发送其他内容") : isReplying ? _ui("正在思考 · 可以继续输入") : "",
    staticVideoContext ? "" : contextStatus,
  ];
  const companionAvatar = desktopStoryMenu ? <StoryLogoMenu
    {...desktopStoryMenu} element={element} visualTheme={visualTheme} placement="top"
    trigger={awake => <ChatAssistantAvatar awake={awake} visualTheme={visualTheme} element={element}
      mood={isReplying || videoProgress ? "thinking" : undefined} notificationKey={lastAssistantId}
      activity={generatingCount > 0 || creationFlow.busy || videoProgress ? "generating" : isImportingMedia || voice.isTranscribing ? "reading" : isReplying ? "thinking" : "idle"}
      animated={isReplying || Boolean(videoProgress) || generatingCount > 0 || creationFlow.busy || isImportingMedia || voice.isTranscribing} />}
  /> : <ChatAssistantAvatar visualTheme={visualTheme} element={element}
    mood={isReplying ? "thinking" : undefined} notificationKey={lastAssistantId} animated={isReplying} />;
  const compactActivity = cutProgress || contentEdits.statusMessage || videoProgress || (isReplying ? _ui("已收到，正在处理 · 可以继续输入") : companionMessages.find(Boolean));
  const composerActivity = compactActivity ? (<p role="status" aria-live="polite" className="text-[11px] leading-4 text-muted-foreground" data-testid="chat-edit-status">
          {compactActivity}
          {contentEdits.resumeInstruction && <button type="button" disabled={Boolean(input.trim())} className="ml-1 text-primary underline disabled:opacity-40"
            onClick={() => { setInput(contentEdits.resumeInstruction!); resizeAndFocusInput(); }}>{language === "en" ? "Restore request" : "重填要求"}</button>}
        </p>) : null;
  const shotComposerContext = selectedChatShot ? (<div className="flex min-w-0 items-center gap-1" data-testid="chat-shot-context-row">
            {pausedFrameChat.panel}
            <button type="button" aria-expanded={showingShotHistory}
              title={videoContext}
              className="shrink-0 rounded px-1 text-left text-[11px] text-muted-foreground focus-visible:outline focus-visible:outline-2"
              onClick={() => { setClosedShotHistory(showingShotHistory ? shotHistoryKey : null); if (!showingShotHistory && activeStoryId && selectedChatShot) focusShotChat(activeStoryId, selectedChatShot.stableShotId ?? selectedChatShot.shotIdentity!); }}>
              {_ui("第 {0} 镜", [displayShotCode(selectedChatShot)])}{selectedImageFrame ? ` · ${selectedImageFrame.shotTimeSec.toFixed(2)}s` : activeSelection?.videoTakeId ? ` · Take ${activeSelection.videoTakeId}` : ""}
            </button>
            {workspaceContext === "video" && activeStoryId && creationEditor?.activeStoryId === activeStoryId && <>
              <span className="text-[11px] text-muted-foreground">·</span>
              <WarehouseCompletionNotice storyId={activeStoryId} shots={creationEditor.shots} materialState={creationEditor.materialState}
                stableShotId={selectedChatShot.stableShotId ?? selectedChatShot.shotIdentity} compact />
            </>}
            <button type="button" className="shrink-0 text-xs underline" onClick={()=>{
              const shotId=selectedChatShot.stableShotId ?? selectedChatShot.shotIdentity;
              if(shotId)showTrial({key:trialStorageKey,shotId,shotNo:selectedChatShot.shotNo});
            }}>文字试稿</button>
            <button type="button" aria-label={_ui("取消选中")} onClick={clearSelection} className="ml-auto shrink-0 rounded p-1 hover:bg-foreground/10"><X className="h-3 w-3" /></button>
          </div>) : null;

  return <ShotImageNames.Provider value={imageNames}>
    <div
      className="monitor-panel relative h-full flex flex-col"
      onDragEnter={
        interactionMode === "story" || showCreationActions ? handleMediaDragEnter : undefined
      }
      onDragOver={interactionMode === "story" || showCreationActions ? handleMediaDragOver : undefined}
      onDragLeave={
        interactionMode === "story" || showCreationActions ? handleMediaDragLeave : undefined
      }
      onDrop={interactionMode === "story" || showCreationActions ? handleMediaDrop : undefined}
      ref={chatRootRef}
      data-picture-regions={(workspaceContext === "video" || selectingPhotoRegion) && activeStoryId ? "true" : undefined}
      data-book-photo-selecting={selectingPhotoRegion || undefined}
      data-testid="story-agent-media-dropzone"
    >
      {workspaceContext==="book" && <span hidden ref={dropCaret} aria-hidden="true" data-testid="book-inline-drop-caret"
        className="pointer-events-none fixed z-[310] w-0.5 bg-current" style={{color:"var(--nayin-accent)",boxShadow:"0 0 0 1px white"}} />}
      {activeStoryId && (selectingPhotoRegion || workspaceContext === "video" && creationEditor?.materialState?.storyId === activeStoryId) &&
        <ChatImageRegionHover book={selectingPhotoRegion} key={`${accountId}:${activeStoryId}:${scopeEpoch}:${activeSelection?.stableShotId}:${activeSelection?.sourceId}`}
          root={chatRootRef} images={inlineImages} en={language === "en"}
          onPick={(image, region?: PictureRegion) => {
            if (!region) {
              if(selectingPhotoRegion) selectBookCandidate({imageId:image.imageId!,imageUrl:image.imageUrl});
              else void referenceChatImage(image.imageId!);
              return;
            }
            const current = inlineImagesRef.current.find(item => item.imageId === image.imageId && item.imageUrl === image.imageUrl);
            const state = storySpineStore.getState();
            if (!current || state.accountId !== accountId || state.activeStoryId !== activeStoryId) return;
            const en = language === "en";
            const epoch = draftEpoch.current;
            const note = pictureRegionNote(region, { text: "", object: "", available: false }, en);
            const update = inlineInputRef.current?.selectRegion(current, note);
            if (!update || selectingPhotoRegion) return;
            void pictureReader.fetch({ storyId: activeStoryId, imageId: image.imageId!, region }, { retry: false }).then(result => {
              const latest = storySpineStore.getState();
              if (epoch === draftEpoch.current && latest.storyScopeEpoch === state.storyScopeEpoch && latest.accountId === accountId &&
                  latest.activeStoryId === activeStoryId && latest.activeSelection?.sourceId === state.activeSelection?.sourceId)
                update(pictureRegionNote(region, result, en));
            }).catch(() => { /* The exact selection is already in the draft. */ });
          }} />}
      {(interactionMode === "story" || showCreationActions) && isMediaDragActive ? (
        <div
          className="pointer-events-none absolute inset-2 z-50 flex items-center justify-center rounded-md border-2 border-dashed bg-background/92"
          style={{ borderColor: "var(--nayin-accent)" }}
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <UploadCloud className="h-5 w-5 text-nayin-bright" />
            {_ui("放入聊聊素材篮")}</div>
        </div>
      ) : null}
      <div
        className={showHeader ? "monitor-panel-header" : "hidden"}
        aria-hidden={!showHeader}
      >
        <button
          type="button"
          onClick={backToList}
          className="flex items-center gap-0.5 text-[10px] opacity-60 hover:opacity-100 transition-opacity mr-1"
          title={_ui("返回列表")}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <div className="status-dot" />
        <span>{_ui("聊聊 · 创作对话")}</span>
        <span className="ml-auto flex items-center gap-2">
          {cardRefs.length > 0 && (
            <span
              className="text-[10px] font-mono px-1.5 py-0.5 rounded-full"
              style={{
                background: "var(--nayin-glow)",
                color: "var(--nayin-accent-bright)",
              }}
            >
              {cardRefs.length} {_ui("张卡片")}</span>
          )}
          <span
            className="hidden items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded-full sm:inline-flex"
            style={{
              background: "var(--nayin-glow)",
              color: "var(--nayin-accent-bright)",
            }}
            title={_ui(saveTitle)}
          >
            {saveStatus === "saving" ? (
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
            ) : (
              <Cloud className="h-2.5 w-2.5" />
            )}
            {_ui(saveLabel)}
          </span>
          <button
            type="button"
            onClick={resetConversation}
            className="text-[10px] opacity-50 hover:opacity-100 transition-opacity flex items-center gap-1"
            title={_ui("开始一个新故事，不删除云端故事库里的旧故事")}
          >
            <RefreshCcw className="w-3 h-3" />
            {_ui("新故事")}</button>
        </span>
      </div>

      <div
        className="border-b px-3 py-2.5"
        style={{ borderColor: "var(--panel-border)" }}
      >
        <section
          className="story-context-surface rounded-md border px-3 py-2"
          data-active-selection={activeSelection ? "true" : "false"}
          style={{
            borderColor: activeSelection
              ? "var(--nayin-accent-dim)"
              : "var(--panel-border)",
            background: activeSelection
              ? "var(--nayin-glow)"
              : "var(--panel-header)",
          }}
          aria-label={_ui("聊聊当前上下文")}
        >
          <div className="group flex items-start gap-2.5">
            {visualTheme === "shiguang" ? (
              <StoryCoverThumbnail
                src={activeStoryCoverImageUrl}
                className="h-[68px] w-[50px] rounded-[8px] shadow-[0_3px_10px_rgba(67,83,62,0.12)]"
              />
            ) : null}
            <span className="mt-0.5 shrink-0 text-nayin-bright">
              <Link2 className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[9px] font-mono uppercase tracking-wider text-muted-foreground">
                <span>{_ui("当前故事")}</span>
                <span>·</span>
                <span>{_ui(intentLabel(currentIntent))}</span>
              </div>
              {isRenamingTitle ? (
                <div className="mt-1 flex items-center gap-1" data-renaming="true">
                  <input
                    autoFocus
                    value={titleDraft}
                    maxLength={80}
                    disabled={isSavingTitle}
                    onChange={event => setTitleDraft(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void saveStoryTitle();
                      } else if (event.key === "Escape") {
                        cancelRenamingTitle();
                      }
                    }}
                    aria-label={_ui("故事名称")}
                    className="h-7 min-w-0 flex-1 rounded border border-[var(--nayin-accent-dim)] bg-background px-2 text-[12px] font-semibold outline-none ring-2 ring-[var(--nayin-glow)]"
                  />
                  <button
                    type="button"
                    onClick={() => void saveStoryTitle()}
                    disabled={isSavingTitle || !titleDraft.trim()}
                    aria-label={_ui("保存故事名称")}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-nayin-bright hover:bg-[var(--nayin-glow)] disabled:opacity-40"
                  >
                    {isSavingTitle ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={cancelRenamingTitle}
                    disabled={isSavingTitle}
                    aria-label={_ui("取消修改故事名称")}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted disabled:opacity-40"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="mt-0.5 flex min-w-0 items-center gap-1">
                  <p className="truncate text-[12px] font-semibold text-foreground">
                    {storyDisplayTitle}
                  </p>
                  <button
                    type="button"
                    onClick={startRenamingTitle}
                    aria-label={_ui("修改故事名称")}
                    title={_ui("修改故事名称")}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-65 transition hover:bg-[var(--nayin-glow)] hover:text-nayin-bright hover:opacity-100"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {workspaceContext === "video" ? <FrameReviewRecovery storyId={activeStoryId} busy={isReplying} /> : null}
      <div className="flex items-center justify-between gap-1 pr-2">
        <div className="min-w-0 flex-1">
          <StoryChatContents
            key={`${accountId}:${activeStoryId}`}
            messages={conversationMessages}
            onVideoHistoryTarget={setVideoDirectory}
            disabled={creationBlocked}
            onLocate={id => {
              const node = messageNodes.current.get(id);
              if (!node) return;
              const message = conversationMessages.find(message => message.id === id);
              if (message && activeStoryId) focusWarehouseConversation(message, activeStoryId);
              readingHistory.current = true;
              node.focus({ preventScroll: true });
              node.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
            }}
            onLatest={() => {
              readingHistory.current = false;
              scrollToLatestMessage();
            }}
          />
        </div>
        {conversationMessages.length > 0 && (
          <button
            type="button"
            aria-label={_ui("开启新对话")}
            title={_ui("收起旧记录，专注当下创作")}
            onClick={startFreshChatSession}
            className="shrink-0 rounded-md border border-border/70 px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {_ui("新对话")}
          </button>
        )}
      </div>
      <div
        ref={scrollRef}
        onLoadCapture={handleRevisionContentChange}
        onDragStartCapture={event => {
          if (event.target instanceof Element && event.target.closest("[data-book-message-drag] [draggable=true]")) {
            readingHistory.current = true;
          }
        }}
        onWheel={() => { readingHistory.current = true; }}
        onTouchMove={() => { readingHistory.current = true; }}
        className="monitor-panel-body story-chat-scroll-surface min-h-0 flex-1 overflow-y-auto custom-scrollbar space-y-3 pr-1"
      >
        {showingShotHistory && selectedChatShot && creationEditor && activeStoryId && (
          <ShotChatInspector key={`history:${shotHistoryKey}`}
            storyId={activeStoryId} shot={selectedChatShot} fields={creationEditor.storyboardFieldVersions}
            videoHistory={lazyVideoHistoryQuery.data?.videoEditHistory ?? creationEditor.materialState?.timeline.extensions?.videoEditHistory}
            archiveImages={creationEditor.materialState?.warehouseImages}
            relatedImageIds={[...[...(shotMaterial?.relatedImages ?? []), ...(shotMaterial?.imageVersions ?? [])].map(image => image.id), ...shotExplicitImageIds(selectedChatShot)]}
            imageUrl={selectedChatShot.imageUrl ?? undefined}
            selectedImageId={activeSelection?.imageId} onSelectImage={referenceCandidate}
            progress={selectedShotProgress}
            hasActiveTodo={Boolean(
              sceneVisualHook.state &&
                sceneVisualHook.state.stableShotId === selectedShotStableId
            )}
            busy={Boolean(
              sceneVisualHook.busy &&
                (!sceneVisualHook.busyShotId ||
                  sceneVisualHook.busyShotId === selectedShotStableId)
            )}
            planning={Boolean(
              sceneVisualHook.planningShotId &&
                sceneVisualHook.planningShotId === selectedShotStableId
            )}
            onJumpToShotTime={() => creationEditor.setSelectedShotNo(selectedChatShot.shotNo)}
            onStartKeyframePlan={() => {
              const prompt =
                selectedChatShot.scriptText?.trim() ||
                selectedChatShot.dialogue?.trim() ||
                selectedChatShot.subject?.trim() ||
                `为第 ${String(selectedChatShot.shotNo).padStart(2, "0")} 镜规划关键帧画面`;
              void sceneVisualHook.start({
                instruction: prompt,
                stableShotId: selectedShotStableId,
                autoOpenComposer: true,
                ...(!selectedShotStableId && selectedShotProgress?.startSec != null
                  ? { timelineFrame: Math.round(selectedShotProgress.startSec * 30) }
                  : {}),
              });
              requestAnimationFrame(() =>
                scrollRef.current?.scrollTo({
                  top: scrollRef.current.scrollHeight,
                  behavior: "smooth",
                })
              );
            }}
            onOpenImageProducer={refImage => {
              void sceneVisualHook.openComposerForShot({
                stableShotId: selectedShotStableId,
                shotNo: selectedChatShot.shotNo,
                title: selectedChatShot.subject || undefined,
                instruction:
                  selectedChatShot.promptDraft ||
                  selectedChatShot.scriptText ||
                  selectedChatShot.dialogue ||
                  "",
                ...(refImage ? { referenceImageIds: [refImage.imageId] } : {}),
              });
            }}
            onPlaceImageOnTimeline={img => {
              void sceneVisualHook.placeImageForShot({
                stableShotId: selectedShotStableId,
                shotNo: selectedChatShot.shotNo,
                imageId: img.imageId,
                imageUrl: img.imageUrl,
                timelineFrame:
                  selectedShotProgress?.startSec != null
                    ? Math.round(selectedShotProgress.startSec * 30)
                    : 0,
              });
            }}
            onStartVideoBridge={() => {
              const readyFrames = selectedShotProgress?.keyframes.readyFrames ?? [];
              if (readyFrames.length >= 1) {
                const first =
                  readyFrames.find(f => f.role === "first") ?? readyFrames[0];
                const last =
                  readyFrames.length >= 2
                    ? (readyFrames.find(f => f.role === "last") ??
                        readyFrames[readyFrames.length - 1])
                    : null;
                const middles = readyFrames.filter(
                  f => f.imageId !== first.imageId && f.imageId !== last?.imageId
                );
                void sceneVisualHook.startVideoPlanForShot({
                  stableShotId: selectedShotStableId,
                  shotNo: selectedChatShot.shotNo,
                  title: selectedChatShot.subject || undefined,
                  instruction:
                    selectedChatShot.scriptText?.trim() ||
                    selectedChatShot.dialogue?.trim() ||
                    selectedChatShot.subject?.trim() ||
                    `结合第 ${String(selectedChatShot.shotNo).padStart(2, "0")} 镜已选参考帧生成连贯动态视频`,
                  firstImageId: first.imageId,
                  firstImageUrl: first.imageUrl,
                  endImageId: last ? last.imageId : null,
                  endImageUrl: last ? last.imageUrl : null,
                  middleReferenceFrames: middles.map(m => ({
                    imageId: m.imageId,
                    imageUrl: m.imageUrl,
                  })),
                  durationSec: selectedShotProgress?.durationSec ?? undefined,
                  autoOpenComposer: true,
                });
                requestAnimationFrame(() =>
                  scrollRef.current?.scrollTo({
                    top: scrollRef.current.scrollHeight,
                    behavior: "smooth",
                  })
                );
              } else if (selectedShotProgress?.keyframes.bridgeableGapCount) {
                sceneVisualHook.bridgeFirstGap();
              } else if (selectedShotProgress?.video.status === "candidates_ready") {
                openShotWarehouse(activeStoryId, selectedShotStableId);
              } else {
                const prompt =
                  selectedChatShot.scriptText?.trim() ||
                  selectedChatShot.dialogue?.trim() ||
                  selectedChatShot.subject?.trim() ||
                  `为第 ${String(selectedChatShot.shotNo).padStart(2, "0")} 镜规划关键帧画面`;
                void sceneVisualHook.start({
                  instruction: prompt,
                  stableShotId: selectedShotStableId,
                  autoOpenComposer: true,
                  ...(!selectedShotStableId && selectedShotProgress?.startSec != null
                    ? { timelineFrame: Math.round(selectedShotProgress.startSec * 30) }
                    : {}),
                });
                requestAnimationFrame(() =>
                  scrollRef.current?.scrollTo({
                    top: scrollRef.current.scrollHeight,
                    behavior: "smooth",
                  })
                );
              }
            }}
            onContinueTrailingGap={() => {
              const refIds = selectedShotProgress?.continuityImageId
                ? [selectedShotProgress.continuityImageId]
                : [];
              void sceneVisualHook.continueIntoTrailingGap({
                anchorStableShotId: selectedShotStableId,
                ...(selectedShotProgress?.trailingGap
                  ? { timelineFrame: selectedShotProgress.trailingGap.startFrame }
                  : {}),
                referenceImageIds: refIds,
                onShotFocused: info => {
                  creationEditor.setSelectedShotNo(info.shotNo);
                  openConversationShot(info.stableShotId);
                  syncWarehouseShot(activeStoryId, info.stableShotId, info.shotNo);
                  seekChatReference({
                    timelineFrame: info.timelineFrame,
                    stableShotId: info.stableShotId,
                    autoPlay: false,
                  });
                },
              });
            }}
            onPrefillChatPrompt={text => {
              setInput(text);
              resizeAndFocusInput();
            }}
            onClose={() => setClosedShotHistory(shotHistoryKey)} />
        )}
        <ChatImageRevisionCards revisions={revisionSlots.get(null) ?? []} onContentChange={handleRevisionContentChange}
          onSelectImage={referenceCandidate} selectedImageId={activeSelection?.imageId} onOpenShot={openConversationShot} shotLabel={labelForShot} />
        {!showingOlderChat && chatSessionCutoff > 0 && conversationMessages.some(m => (m.timestamp ?? 0) < chatSessionCutoff) && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setShowingOlderChat(true)}
              className="rounded-full border border-border/70 px-2.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {_ui("查看更早对话记录 ({0} 条)", [conversationMessages.filter(m => (m.timestamp ?? 0) < chatSessionCutoff).length])}
            </button>
          </div>
        )}
        <AnimatePresence key={`messages:${showingShotHistory ? shotHistoryKey : "all"}`} initial={false}>
          {(showingOlderChat || !chatSessionCutoff ? conversationMessages : conversationMessages.filter(m => (m.timestamp ?? 0) >= chatSessionCutoff)).map(m => (
            <Fragment key={m.id}>
            <motion.div
              key={m.id}
              ref={node => { if (node) messageNodes.current.set(m.id, node); else messageNodes.current.delete(m.id); }}
              tabIndex={-1}
              data-chat-message-id={m.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className={`flex scroll-mt-3 items-start gap-2 rounded-md outline-none focus:ring-1 focus:ring-primary/40 ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed ${
                  m.role === "user" ? "rounded-tr-sm" : "desktop-companion-bubble border"
                }`}
                style={
                  m.role === "user"
                    ? {
                        background: "var(--nayin-accent)",
                        color: "var(--background)",
                        boxShadow: "0 1px 8px -2px var(--nayin-glow)",
                      }
                    : {
                        background: "var(--card)",
                        borderColor: "var(--panel-border)",
                        color: "var(--foreground)",
                      }
                }
              >
                {showingShotHistory && m.role === "user" && !m.selectionQuote && !m.imageRevision && !m.frameReview && !m.frameReferences?.length && (
                  <p className="mb-1 text-[10px] opacity-70">{_ui("旧对话中的镜号提及")}</p>
                )}
                {/* The opaque reply covers the character's lower body, never its text. */}
                {m.role === "user" && m.selectionQuote?.storyId === activeStoryId && m.selectionQuote?.videoTakeId &&
                  (m.id.startsWith(localNotePrefix) || isWarehouseVideoReference(m.selectionQuote, activeStoryId)) ?
                  <WarehouseVideoReference takeId={m.selectionQuote.videoTakeId} url={completedTakeAssets.data?.find(t => t.id === m.selectionQuote!.videoTakeId)?.videoUrl}/> :
                m.selectionQuote && !isFeedbackActivityId(m.id) && !m.id.startsWith(localNotePrefix) && !m.id.startsWith(localReplyPrefix) && !m.imageRevision && m.imageEditPlan?.status !== 'submitted' && m.id !== inlineQuoteMessage?.id && m.selectionQuote.selectedText !== m.content && (
                  <div className="mb-1.5">
                    <SelectionContextCard
                      selection={currentShotQuote(m.selectionQuote)}
                      onOpen={m.selectionQuote.storyId === activeStoryId && activeStoryId && isFeedbackQuote(m.selectionQuote)
                        ? () => toast.info(focusFeedbackQuote(activeStoryId, m.selectionQuote!))
                        : m.selectionQuote.storyId === activeStoryId && m.selectionQuote.stableShotId ? () => openConversationShot(m.selectionQuote!.stableShotId!) : undefined}
                      compact
                    />
                  </div>
                )}
                {!m.frameReview && m.frameReferences?.length ? <ChatFrameReferences shotLabel={labelForShot} showThumbnails={m.id.startsWith("first-draft:")} frames={m.frameReferences} storyId={activeStoryId} selectedImageId={activeSelection?.imageId} onSelect={referenceCandidate} /> : null}
                {m.imageRevision ? (
                  <div className="mb-1 flex items-center gap-2">
                    <ChatImageReferenceChip imageId={m.imageRevision.imageId} imageUrl={m.imageRevision.imageUrl} onReference={() => referenceCandidate(m.imageRevision!)} />
                    <button type="button" className="text-[10px] underline" aria-label={_ui("选中新版图片继续修改")}
                      disabled={m.imageRevision.storyId !== activeStoryId}
                      onClick={() => referenceCandidate(m.imageRevision!)}>
                      {_ui("继续修改")}
                    </button>
                  </div>
                ) : null}
                {m.role === "user" && m.photoUrl && (
                  <img
                    src={m.photoUrl}
                    alt={_ui("用户上传照片")}
                    className={`h-28 max-w-full rounded-xl border border-white/20 object-cover ${
                      m.content.trim() ? "mb-1.5" : ""
                    }`}
                  />
                )}
                {(m.id.startsWith("book-image-progress:") || m.role==="assistant" && !resultHistory.has(m.id) &&
                  (m.id.startsWith("book-result:") || m.id.startsWith("book-production:"))) && m.photoUrl && (() => {
                  const image = inlineImages.find(item => item.imageUrl === m.photoUrl);
                  const thumbnail = <img src={m.photoUrl} alt={_ui("本次书页改图")} className="mb-1.5 h-28 max-w-full rounded-xl border border-white/20 object-contain" />;
                  if (!image?.imageId) return thumbnail;
                  const imageId = image.imageId;
                  return <button type="button" aria-label={_ui("选中候选图 #{0}",[imageId])} data-thumbnail-trigger
                    aria-pressed={remix.refs.some(ref=>ref.imageId===imageId)} className="block rounded-xl aria-pressed:ring-2 aria-pressed:ring-primary"
                    onClick={()=>selectBookCandidate({imageId,imageUrl:image.imageUrl})}>{thumbnail}</button>;
                })()}
                {activeStoryId && m.id.startsWith("shot-sound-quote:") && latestSoundOffer === m.id &&
                  <button type="button" className="my-1 rounded border px-2 py-1 text-xs" onClick={() => {
                    if (!sendShotSoundChat({storyId: activeStoryId, text: "确认提交渲染", quoteId: m.id.slice("shot-sound-quote:".length)}))
                      toast.info("请打开这份视频分镜表后确认。");
                  }}>确认提交渲染</button>}
                {resultHistory.get(m.id)?.images.map(image =>
                  <button key={image.imageId} type="button" aria-label={_ui("选中候选图 #{0}",[image.imageId])}
                    data-thumbnail-trigger aria-pressed={remix.refs.some(ref=>ref.imageId===image.imageId)}
                    className="mb-1 mr-1 inline-flex flex-col rounded text-left focus-visible:outline aria-pressed:ring-2 aria-pressed:ring-primary"
                    onClick={()=>selectBookCandidate(image)}>
                    <img src={image.imageUrl} loading="lazy" alt={_ui("候选图 #{0}",[image.imageId])} className="h-28 max-w-full rounded object-contain"/>
                    <span className="px-1 text-xs">#{image.imageId}</span>
                  </button>)}
                {(() => {
                  const shot = pictures.atMessage(m) ?? receiptPictureShot(m, pictures.shots);
                  return shot && <ShotPictureVersions scope={pictures.scope} shot={shot} showChatReferences={workspaceContext === "book"} />;
                })()}
                {latestCue && m.id!==cueTurn?.reply.id && m.id.startsWith("video-cues:") && m.role==="assistant" && m.selectionQuote?.storyId===activeStoryId &&
                  <button type="button" className="mb-1 text-xs underline" aria-label={"继续此视频对话："+(messages.find(row=>cueReplyId(row.id)===m.id)?.content??"").slice(0,55)}
                    onClick={()=>setOpenedCue({id:m.id,latest:latestCue.reply.id,openedAt:Date.now()})}>继续此视频对话</button>}
                {(() => {
                  if (activeStoryId && m.role==="assistant" && (m.id.startsWith("book-shot-film:") ||
                      m.id.startsWith("interrupted:") && /未收到完整回复|执行结果待核对/u.test(m.content))) {
                    const interrupted=m.id.startsWith("interrupted:");
                    const key=interrupted ? m.id.slice("interrupted:".length) : m.id.split(":").slice(2).join(":");
                    const user=messages.find(row=>row.role==="user" && row.id===key);
                    const chapterId=interrupted ? undefined : Number(m.id.split(":")[1]) || undefined;
                    const plans=user && requestedShotFilms(user.content);
                    if(user && plans?.length) return <>{plans.map((req,index)=><BookShotFilmReply key={index} messageId={m.id} images={inlineImages}
                      request={{...req,chapterId,storyId:activeStoryId}} since={interrupted ? user.timestamp : undefined} onReady={handleRevisionContentChange}
                      onLocated={interrupted && chatQueue.items.some(item=>item.id===key && item.status==="failed")
                        ? ()=>chatQueue.takeBack(key) : undefined}/>)}</>;
                    if(interrupted && user) return <InterruptedTurnReply storyId={activeStoryId} turnId={key} text={user.content}
                      canRestore={!pendingMedia.length} onRecovered={chatQueue.items.some(i=>i.id===key && i.status==="failed")
                        ? ()=>chatQueue.takeBack(key) : undefined} restore={()=>{
                        const item=chatQueue.items.find(i=>i.id===key);
                        const original=item?.selection ?? item?.productionSelection;
                        const quote=user.selectionQuote;
                        setActiveSelection(original?.storyId===activeStoryId ? original : quote?.storyId===activeStoryId
                          ? {...quote,fullText:quote.selectedText} : null);
                        setInput(user.content);chatQueue.takeBack(key);resizeAndFocusInput();
                      }}/>;
                  }
                  const card = videoCards.byId.get(m.id);
                  const selection = card?.source;
                  const completed = bookVideoResults.get(card?.id ?? m.id);
                  if (completed && completed.storyId===activeStoryId) return <CompletedBookVideo take={completed}/>;
                  if (activeStoryId && selection && (workspaceContext === "book" || selection.stableShotId))
                    return <>{card?.tone && m.id===card.id && m.id.includes(":tone:") && <p data-chat-message-text>{m.content}</p>}
                      <BookSelectedVideoPlan storyId={activeStoryId} messageId={card?.id ?? m.id} card={card} superseded={card && videoCards.latestMessage.get(card.root)!==m.id} {...selection} onReady={handleRevisionContentChange}/></>;
                  if (m.role !== "assistant" || !activeStoryId ||
                      (m.selectionQuote?.storyId && m.selectionQuote.storyId !== activeStoryId)) return null;
                  const id = /^warehouse-video-([1-9]\d*)-ready$/u.exec(m.id)?.[1];
                  if (!id) return null;
                  const material = creationEditor?.materialState;
                  const take = completedTakeAssets.data?.find(row=>row.id === Number(id) && row.storyId === activeStoryId) ??
                    (material?.storyId === activeStoryId ? [
                      ...material.shots.flatMap(shot=>shot.videoTakes), ...(material.unassignedVideoTakes ?? []),
                    ].find(row=>row.id===Number(id)) : undefined);
                  const bookFrame = take?.parameterSnapshot?.bookCut as {chapterId:number;moduleId:string;feedback?:string} | undefined;
                  const stableId = take?.stableShotId ?? m.selectionQuote?.stableShotId;
                  const bookTake = take?.status === "available" && take.videoUrl && take.stableShotId.startsWith("book:") ? take : undefined;
                  if (!bookTake && !onPlaceTimelineTake) return null;
                  const later = stableId && messages.some(row=>row.timestamp > m.timestamp &&
                    row.selectionQuote?.stableShotId === stableId && /^warehouse-video-\d+-ready$/u.test(row.id));
                  const next = !later && nextBookShotAfterTake(pictures.shots,stableId ?? undefined,bookFrame);
                  const nextLabel = next ? String(next).padStart(2,"0") : "";
                  const feedbackPrefix = `book-cut-feedback:${id}:`;
                  const feedback = messages.findLast(row => row.role === "user" && row.id.startsWith(feedbackPrefix))?.content ??
                    bookFrame?.feedback;
                  return <div className="space-y-2">
                    <p data-chat-message-text>{_ui("视频 Take {0} 已完成并保存到仓库。",[id])}</p>
                    {bookTake ? <BookRenderAdoption storyId={activeStoryId} stableShotId={bookTake.stableShotId} takeId={bookTake.id}/>
                      : onPlaceTimelineTake && <button type="button" className="rounded-md border border-primary/40 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                      onClick={() => onPlaceTimelineTake(activeStoryId,Number(id))}>{_ui("放入剪辑线")}</button>}
                    {next && onOpenPublishingWorkspace && <BookCutNextShot label={nextLabel} feedback={feedback}
                      onSaveFeedback={content => {
                        const state = storySpineStore.getState();
                        if (state.activeStoryId !== activeStoryId || state.accountId !== accountId) return;
                        state.setMessages(rows => [...rows, {
                          id: feedbackPrefix + crypto.randomUUID(), role: "user", content, timestamp: Date.now(),
                          selectionQuote: { sourceType: "animatic-video", sourceId: m.id, storyId: activeStoryId,
                            stableShotId: stableId, videoTakeId: Number(id), selectedText: content },
                        }]);
                      }}
                      onOpen={() => {
                        followCurrentConversation(null);
                        if (pictures.answer(`查看第 ${nextLabel} 镜的图片`,undefined,true)) onOpenPublishingWorkspace();
                      }} />}
                  </div>;
                })() ?? (
                accountId && activeStoryId && m.role==="assistant" && m.id.startsWith(`picture-search:${accountId}:${activeStoryId}:`) ?
                  <StoryPictureReply accountId={accountId} storyId={activeStoryId} onReference={workspaceContext === "book" ? (image,query)=>{
                    selectBookCandidate(image);
                    recalledPhoto.current={epoch:scopeEpoch,imageId:image.imageId,shot:recalledShotNumber(query),
                      version:selectedBookVersion(accountId,activeStoryId),reading:selectedReading(accountId,activeStoryId)};
                  } : undefined} query={messages.find(row=>row.id===m.id.split(":").at(-1) && row.role==="user")?.content ?? ""} />
                  : m.role==="assistant" && m.id.startsWith("reading-open:") && activeStoryId ? <button className="text-left underline" onClick={()=>{openReading(accountId,activeStoryId,m.id.split(":")[1]);onOpenPublishingWorkspace?.();}}>{m.content}</button> : m.role === "assistant" && /^(film-manuscript|reading-new|reading-write|reading-answer|reading-plan):/.test(m.id) && (remoteStoryId ?? activeStoryId ?? 0) > 0 ? (() => {
                  const answer = m.id.startsWith("reading-answer:");
                  const plan = m.id.startsWith("reading-plan:");
                  const base = plan || m.id.startsWith("reading-write:") || answer ? m.id.split(":")[1] : undefined;
                  const turn = messages.find(row => row.id === m.id.split(":").at(-1) && row.role === "user");
                  const original = answer ? messages.find(row=>row.id===m.id.split(":")[2] && row.role==="user") : undefined;
                  const request = turn && (plan ? m.content : answer ? original && pictureFollowup(original.content,turn.content) : turn.content);
                  const sourceChapterId = m.id.startsWith("reading-new:") ? Number(m.id.split(":")[1]) || undefined : undefined;
                  return turn && request && <FilmVersionDraft key={`${accountId}:${scopeEpoch}:${m.id}`} storyId={(remoteStoryId ?? activeStoryId)!}
                    writingOnly={m.id.startsWith("reading-new:")} trialBase={base} request={request} sourceChapterId={sourceChapterId} chatTurnId={turn.id} startOnOpen={newFilmTurn === turn.id}
                    approveRef={m.id.startsWith("film-manuscript:") && lastFilmReply?.id === m.id ? approveFilm : undefined}
                    blocked={isImportingMedia || voice.isBusy} onDone={() => setNewFilmTurn(null)} />;
                })() : m.id === startMessage.messageId ? <section aria-label={_ui("视频制作起点")}>
                  {startMessage.expanded ? <>
                    <p data-chat-message-text>{_ui(m.content)}</p>
                    <div ref={videoStartHost} hidden={Boolean(mediaQuestion)} />
                    <button type="button" className="mt-1 text-xs text-muted-foreground underline" onClick={() => { startMessage.setExpanded(false); focusInput(); }}>{_ui("先跳过")}</button>
                  </> : <button type="button" className="text-xs underline" onClick={() => startMessage.setExpanded(true)}>{_ui("查看视频制作建议")}</button>}
                </section> : m.role === "assistant" && m.id.startsWith(localReplyPrefix) && activeStoryId && accountId ? (() => {
                  const note = messages.find(row=>row.id===localNotePrefix+m.id.slice(localReplyPrefix.length));
                  const shot = creationEditor?.shots.find(s=>(s.stableShotId ?? s.shotIdentity) === m.selectionQuote?.stableShotId);
                  const pending = m.selectionQuote?.objectVersion === "local-feedback-pending" || (note && m.content === startingLocalFeedback(note.content));
                  const source = !pending && !shot && completedTakeAssets.data?.find(t => t.id === m.selectionQuote?.videoTakeId && t.storyId === activeStoryId);
                  return <div className="space-y-1">{pending && !localFeedback.errors[m.id]
                    ? <VideoFeedbackActivity localEdit storyId={activeStoryId} id={feedbackActivityId(m.id.slice(localReplyPrefix.length))} text={"制作中\n"+m.content}/>
                    : <p role="status">{pending && localFeedback.errors[m.id] || m.content}</p>}
                    {pending && localFeedback.errors[m.id] && <button type="button" className="underline" onClick={()=>localFeedback.retry(m.id)}>重新连接</button>}
                    {source && source.videoUrl && <><ReviewFrameVideo storyId={activeStoryId} takeId={source.id} url={source.videoUrl}
                      label={"播放视频 #" + source.id} className="max-h-56 w-full"/>
                      {source.stableShotId.startsWith("book:") && m.selectionQuote?.objectVersion === "local-feedback-ready" &&
                        <BookRenderAdoption storyId={activeStoryId} stableShotId={source.stableShotId} takeId={source.id}/>}</>}
                    {!pending && shot && m.selectionQuote?.videoTakeId && <VideoTakeChatReview key={m.selectionQuote.videoTakeId} takeId={m.selectionQuote.videoTakeId}
                      accountId={accountId} storyId={activeStoryId} shot={shot} savedText="" images={[]} onFeedback={localFeedback.submit}/>}
                  </div>;
                })() : m.role === "assistant" && activeStoryId && isFeedbackActivityId(m.id) ? (
                  <VideoFeedbackActivity id={m.id} storyId={activeStoryId} text={m.content} />
                ) : m.id === cueTurn?.reply.id && cueShot && activeStoryId && accountId ? (reviewTakeId(cueTurn.request.content)
                  ? <VideoTakeChatReview key={`${accountId}:${activeStoryId}:${cueTurn.request.id}`} accountId={accountId} storyId={activeStoryId} shot={cueShot} request={cueTurn.request} savedText={m.content} images={inlineImages} onFeedback={localFeedback.submit}/>
                  : <ChatVideoCuePlan key={`${accountId}:${activeStoryId}:${cueTurn.request.id}`} accountId={accountId} storyId={activeStoryId} shot={cueShot} request={cueTurn.request} savedText={m.content} images={inlineImages} />) : m.content.trim() && !(workspaceContext === "book" && activeStoryId && (bookCutReceipt(m) ||
                  /^对话引用栏里还没有图/u.test(m.content) && bookPictureLightingRequest(messages[messages.indexOf(m)-1]?.content ?? "") && pictures.shots.length)) && m.imageEditPlan?.status !== 'submitted' && !(m.id === inlineQuoteMessage?.id && ["generating", "pending", "done", "error"].includes(remix.status)) && (
                  <p
                    className="whitespace-pre-wrap"
                    data-book-message-drag={workspaceContext==="book" && m.role==="user" && hasInlineChatImages(m.content) && !m.id.startsWith("saved-photos:") ? m.id : undefined}
                    data-book-inline-preview={workspaceContext==="book" && m.role==="user" && hasInlineChatImages(m.content) || undefined}
                    data-chat-message-text
                    data-selection-source={`chat:${m.id}`}
                  >
                    {(m.role === 'user' || m.id.startsWith('saved-photos:')) && hasInlineChatImages(m.content) ? chatPictureParts(repositionedMessage===m.id && input ? input : m.content).map((part, index) => {
                      const image = part.imageId && inlineImages.find(image => image.imageId === part.imageId);
                      const pick = image && workspaceContext === "book" ? () => selectBookCandidate({imageId:part.imageId!,imageUrl:image.imageUrl}) : undefined;
                      if (image && m.id.startsWith('saved-photos:')) return <ChatPhotoPreview key={index} src={image.imageUrl} imageId={part.imageId} name={`#${part.imageId}`} saved onReference={pick ?? (workspaceContext === "video" ? () => referenceChatImage(part.imageId!, m.selectionQuote?.stableShotId) : undefined)} />;
                      const videoPick = inVideoEditor ? () => { seekChatReference({ imageId: part.imageId! }); void referenceChatImage(part.imageId!, undefined, part.note); } : undefined;
                      return image ? <ChatImageReferenceChip key={`${m.id}:${index}`} imageId={part.imageId!} imageUrl={image.imageUrl} note={part.note} movable={workspaceContext==="book" && m.role==="user"} onReference={videoPick ?? pick} /> : part.imageId ? `图片 #${part.imageId}` : workspaceContext === "video" && m.id.startsWith("saved-photos:") ? part.text.replace(/点放大镜看原图|点缩略图(?:可看原图|看大图)/g, "悬停放大，拖框可选区域").replace("Select a photo to see it full size.", "Hover to enlarge and drag to select an area.") : part.text;
                    }) : m.role === 'assistant' && m.bookRewrite ? <BookFormattedText text={displayAssistantName(stripAssistantReasoning(m.content))} /> : tokenizeChatMessageText(
                      m.role === "assistant"
                        ? displayAssistantName(stripAssistantReasoning(m.content))
                        : m.content
                    ).map((segment, index) =>
                      segment.emphasis ? (
                        <strong
                          key={`${m.id}:emphasis:${index}`}
                          className="font-semibold"
                        >
                          {segment.text}
                        </strong>
                      ) : (
                        segment.text
                      )
                    )}
                  </p>
                ))}
                {repositionedMessage===m.id && input && <p className="mt-1 text-[10px]" role="status">正在调整这条消息，发送后按新位置处理。</p>}
                {workspaceContext === "book" && activeStoryId && m.role === "assistant" && (() => {
                  const original = m.id.startsWith("book-lighting:")
                    ? messages.find(row=>row.id===m.id.slice("book-lighting:".length))
                    : /^对话引用栏里还没有图/u.test(m.content)
                      ? messages[messages.indexOf(m)-1] : undefined;
                  const request = original?.role === "user" && bookPictureLightingRequest(original.content);
                  const edits = request ? resolveBookPictureLighting(request,pictures.shots) : [];
                  if (!request || !edits.length) return null;
                  return <section aria-label="书稿图片修改方案" className="mt-2 space-y-2">
                    {edits.map(({number,text,frame,moduleId}) => {
                      const label = `第 ${String(request.shotNo).padStart(2,"0")} 镜第 ${number} 张`;
                      return frame?.imageId ? <div key={number} className="flex items-start gap-2 text-xs">
                        <button type="button" className="shrink-0 rounded border p-1 hover:bg-muted"
                          aria-label={`准备修改${label}`}
                          disabled={remix.status === "generating" || remix.status === "pending"}
                          onClick={() => {
                            if (bookPair?.status === "generating" || bookPair?.status === "uncertain") return;
                            const chapterId = pictures.shots[request.shotNo-1]?.chapterId;
                            if (remix.arm(text,[{imageId:frame.imageId!,imageUrl:frame.url,label}],
                              chapterId && moduleId ? {stableShotId:moduleId,shotNo:request.shotNo,
                                selectionImageId:frame.imageId,bookPicture:{chapterId,moduleId}} : undefined))
                              twoImages.dismiss();
                          }}>
                          <img src={frame.url} alt={label} className="size-8 rounded object-cover"/>
                        </button>
                        <p><span className="font-medium">{label}</span><br/>{text}</p>
                      </div> : <p key={number} className="text-xs">{label} 还没有可引用的已插入图片。</p>;
                    })}
                    {edits.length === 2 && edits.every(edit=>edit.frame?.imageId) && original &&
                      <button type="button" className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
                        disabled={remix.status === "generating" || remix.status === "pending" ||
                          bookPair?.status === "generating" || bookPair?.status === "uncertain"}
                        onClick={() => quoteIndependentBookImages(request,original.content)}>两张一起修改</button>}
                  </section>;
                })()}
                {workspaceContext === "book" && activeStoryId && (() => {
                  const receipt = bookCutReceipt(m);
                  return receipt && <BookCutReceipt storyId={activeStoryId} receipt={receipt} shots={pictures.shots}
                    content={m.content} onReady={handleRevisionContentChange}
                    offerModel={modelReceiptByShot.get(receipt.shotNo) === m.id} />;
                })()}
                {m.role === "assistant" && previousTurn?.id === m.id &&
                  <VisualIntentChoices reply={m.content} disabled={isReplying || chatQueue.items.length > 0} onAnswer={answer => {
                    const state = storySpineStore.getState();
                    if (state.isReplying || state.messages.at(-1)?.id !== m.id) return;
                    void sendMessage(answer, undefined, undefined, { workspaceContext, writingContext: chatWritingSnapshot(), selection: null });
                  }} />}
                {workspaceContext !== "video" && m.role === "assistant" && messages.at(-1)?.id === m.id &&
                  bookVideoFrameChoices(m.id).map(option => <button key={option.value} type="button"
                    className="mt-2 block rounded-md border px-2 py-1 text-left hover:bg-muted disabled:opacity-50"
                    disabled={isReplying} onClick={() => {
                      if (storySpineStore.getState().messages.at(-1)?.id !== m.id) return;
                      followCurrentConversation();
                      void answerProductionQuestion(activeStoryId, option.label);
                    }}>{_ui(option.label)}</button>)}
                {workspaceContext === "video" && m.role === "assistant" && m.id.startsWith("start-shot:") && activeStoryId && accountId && m.selectionQuote?.storyId === activeStoryId && creationEditor?.activeStoryId === activeStoryId && (
                  <NextShotDraftButton message={m} storyId={activeStoryId} accountId={accountId} shots={creationEditor.shots} hasDraft={messages.some(row => row.id === "first-draft:" + m.id)} />
                )}
                {workspaceContext === 'video' && m.imageEditPlan && !messages.some(message => message.id === confirmedImageEditPlanId(m.id) || message.id === adjustedImageEditPlanId(m.id) || message.id === localEraseReceiptId(m.id)) && <KeyframePlanDisclosure message={m}><ChatImageEditPlanCard storyId={m.selectionQuote?.storyId} plan={m.imageEditPlan} planId={m.id} onReference={referenceChatImage}
                  onErased={receipt => {
                    const state = storySpineStore.getState();
                    if (state.accountId !== accountId || state.storyScopeEpoch !== scopeEpoch || state.activeStoryId !== m.selectionQuote?.storyId) return;
                    state.setMessages(rows => rows.some(row => row.id === receipt.id) ? rows : [...rows, {
                      id: receipt.id, role: "assistant", content: receipt.text, timestamp: receipt.timestamp, selectionQuote: m.selectionQuote,
                    }]);
                    if (state.activeSelection?.stableShotId === activeSelection?.stableShotId) followCurrentConversation(m.selectionQuote);
                  }}
                  disabled={isReplying || remix.status === 'generating' || Boolean(busyImageBatch) || Boolean(imageEditPurchase) || Boolean(m.selectionQuote && m.selectionQuote.storyId !== activeStoryId)}
                  batch={m.imageEditPlan.status === 'submitted' && activeStoryId && m.selectionQuote?.storyId === activeStoryId ? <ChatImageEditBatch
                    key={`${activeStoryId}:${m.id}`} storyId={activeStoryId} planMessageId={m.id}
                    disabled={isReplying || remix.status === 'generating' || Boolean(busyImageBatch && busyImageBatch !== m.id) || Boolean(imageEditPurchase && imageEditPurchase.planMessageId !== m.id)}
                    purchase={imageEditPurchase?.storyId === activeStoryId && imageEditPurchase.planMessageId === m.id ? imageEditPurchase : undefined}
                    onPurchaseConsumed={() => setImageEditPurchase(current => current?.planMessageId === m.id ? null : current)}
                    onBusyChange={busy => setBusyImageBatch(current => busy ? m.id : current === m.id ? null : current)}
                    onImageCompleted={m.imageEditPlan.attachAsMiddleReference && creationEditor ? completed => {
                      const targetShot = creationEditor.shots.find(s => (s.stableShotId ?? s.shotIdentity) === completed.stableShotId);
                      if (!targetShot) return;
                      const images = storyboardShotFrameImages(targetShot);
                      if (!images.some(img => img.id === completed.imageId)) {
                        images.push({
                          id: completed.imageId,
                          imageUrl: completed.imageUrl,
                          shotNo: completed.shotNo,
                        });
                      }
                      void (async () => {
                        try {
                          await creationEditor.updatePersistedShotFields(completed.stableShotId, {
                            generationParams: storyboardFrameRoleGenerationParams(
                              targetShot.generationParams,
                              images,
                              completed.imageId,
                              "reference",
                              targetShot.durationMs
                            ),
                          });
                          const tlItem = creationEditor.materialState?.timeline?.items.find(i => i.stableShotId === completed.stableShotId) ?? targetShot.timelineItem;
                          if (tlItem && typeof tlItem.timelineStartFrame === "number") {
                            const durF = tlItem.durationFrames ?? Math.max(30, Math.round(((tlItem.plannedDurationMs ?? 3000) / 1000) * 30));
                            const midFrame = Math.max(0, Math.round(tlItem.timelineStartFrame + durF / 2));
                            await sceneVisualHook.placeImageForShot({
                              stableShotId: completed.stableShotId,
                              shotNo: completed.shotNo,
                              clipId: `mid-ref-${completed.imageId}`,
                              label: `第 ${String(completed.shotNo).padStart(2, "0")} 镜 · 中间参考`,
                              imageId: completed.imageId,
                              imageUrl: completed.imageUrl,
                              timelineFrame: midFrame,
                            });
                          }
                          toast.success(`新图 #${completed.imageId} 已自动加入第 ${String(completed.shotNo).padStart(2, "0")} 镜「中间参考」，后续生成视频将自动识别`);
                        } catch {
                          toast.error(`新图 #${completed.imageId} 已保存，但自动加入中间参考失败，请在仓库手动「上轨」`);
                        }
                      })();
                    } : undefined}
                    onSelect={referenceCandidate} /> : undefined}
                  onChange={plan => {
                    if (!activeStoryId || storySpineStore.getState().activeStoryId !== activeStoryId) return;
                    storySpineStore.getState().setMessages(current => m.imageEditPlan?.status === 'submitted'
                      ? current.some(message => message.id === adjustedImageEditPlanId(m.id)) ? current : [...current, { ...m, id: adjustedImageEditPlanId(m.id), timestamp: Date.now(), imageEditPlan: plan }]
                      : current.map(message => message.id === m.id ? { ...message, imageEditPlan: plan } : message));
                  }}
                  onSubmit={() => {
                    const state = storySpineStore.getState();
                    if (!activeStoryId || state.activeStoryId !== activeStoryId || isReplying || remix.status === 'generating' || busyImageBatch || imageEditPurchase) return;
                    const saved = state.messages.find(message => message.id === m.id);
                    const plan = saved?.imageEditPlan;
                    const selectionQuote = saved?.selectionQuote;
                    const planMessageId = confirmedImageEditPlanId(m.id);
                    if (!plan || plan.status !== 'draft' || imageEditGenerationError(plan) || state.messages.some(message => message.id === planMessageId || message.id === adjustedImageEditPlanId(m.id)) || selectionQuote?.storyId !== activeStoryId || !selectionQuote.stableShotId) return;
                    const { unitCny: unitEstimatedCny, totalCny } = imageEditPlanQuote(plan);
                    state.setMessages(current => [...current,
                      { id: crypto.randomUUID(), role: 'user', content: imageEditPlanReply(plan, totalCny), timestamp: Date.now(), selectionQuote },
                      { id: planMessageId, role: 'assistant', content: '修改要求和预计费用已确认，正在提交生成。结果会显示在这里并存入仓库，不替换剪辑。', imageEditPlan: { ...plan, status: 'submitted' as const }, timestamp: Date.now() + 1, selectionQuote },
                    ]);
                    setImageEditPurchase({ storyId: activeStoryId, planMessageId, stableShotId: selectionQuote.stableShotId, unitEstimatedCny, plan });
                    followCurrentConversation();
                  }}
                  onQuote={(imageId, copy) => {
                    if (!activeStoryId || storySpineStore.getState().activeStoryId !== activeStoryId || remix.status === 'generating') return;
                    const saved = storySpineStore.getState().messages.find(message => message.id === m.id);
                    if (!saved?.imageEditPlan || saved.selectionQuote?.storyId !== activeStoryId || !saved.selectionQuote.stableShotId) return;
                    const plan = saved.imageEditPlan;
                    const selectionQuote = saved.selectionQuote;
                    try {
                      const output = imageEditPlanOutput(plan, imageId, copy);
                      const shot = creationEditor?.shots.find(shot => (shot.stableShotId ?? shot.shotIdentity) === selectionQuote.stableShotId);
                      if (!shot) throw new Error('原镜头已变化，请先重新核对。');
                      const target = { stableShotId: saved.selectionQuote.stableShotId, shotNo: shot.shotNo };
                      if (!remix.arm(output.instruction, output.refs, target)) return;
                      const quoteId = crypto.randomUUID();
                      remixMessage.current = { storyId: activeStoryId, quoteId, selection: storySpineStore.getState().activeSelection };
                      const quote = formatComputeQuote(estimateStoryboardMaskedEditCost().estimatedCny);
                      storySpineStore.getState().setMessages(current => [...current,
                        { id: crypto.randomUUID(), role: 'user', content: `${output.refs.map(ref => `[[ref:image%3A${ref.imageId}]]`).join(' ')}\n${output.instruction}`, timestamp: Date.now(), selectionQuote },
                        { id: quoteId, role: 'assistant', content: `已收到 ${output.refs.length} 张引用，仅修改图片 #${imageId}，生成第 ${copy} 张候选。预计 ${quote}，尚未开始改图。确认后提交，原图与剪辑保留。`, timestamp: Date.now() + 1, selectionQuote: { ...selectionQuote, selectedText: '图片修改报价' } },
                      ]);
                      followCurrentConversation();
                    } catch (error) { toast.error(error instanceof Error ? error.message : '无法准备这张图片的报价'); }
                  }} /></KeyframePlanDisclosure>}
                {workspaceContext === 'video' && failedImageEdit && messages.at(-1)?.id === m.id &&
                  (failedImageEdit.failureId === m.id || (failedImageEdit.quoteId === m.id && remix.status === 'idle')) && <ChatImageEditRecovery request={failedImageEdit}
                  disabled={isReplying || voice.isBusy || isImportingMedia || creationFlow.busy || remix.status === 'generating' || Boolean(input.trim()) || pendingMedia.length > 0}
                  onQuote={() => {
                    const state = storySpineStore.getState();
                    if (state.activeStoryId !== activeStoryId || isReplying || voice.isBusy || isImportingMedia || creationFlow.busy || input.trim() || pendingMedia.length > 0 || remix.status === 'generating') return;
                    const request = failedImageEditRecovery(state.messages, activeStoryId, inlineImages) ?? quotedImageEditRecovery(state.messages, activeStoryId, inlineImages);
                    if (!request || (request.failureId !== m.id && request.quoteId !== m.id) || creationEditor?.activeStoryId !== request.storyId) return;
                    const shot = creationEditor?.shots.find(shot => (shot.stableShotId ?? shot.shotIdentity) === request.stableShotId);
                    if (!shot) { toast.error('原镜头已变化，请先重新核对。'); return; }
                    if (!remix.arm(request.instruction, [request.ref], {stableShotId:request.stableShotId,shotNo:shot.shotNo,selectionImageId:request.ref.imageId})) return;
                    remixMessage.current = {storyId:request.storyId,quoteId:request.quoteId,selection:state.activeSelection};
                    const quoteMessages = recoveredImageEditQuoteMessages(request, formatComputeQuote(estimateStoryboardMaskedEditCost().estimatedCny), Date.now());
                    storySpineStore.getState().setMessages(current => current.some(message => message.id === request.quoteId) ? current : [...current,...quoteMessages]);
                    followCurrentConversation();
                  }} />}
                {inVideoEditor && m.id === inlineQuoteMessage?.id && (
                  remix.status === "confirming" ? <div className="mt-2 flex gap-2">
                    <button type="button" className="rounded bg-primary px-2 py-1 text-xs text-primary-foreground" onClick={() => void remix.confirm(m.id)}>确认并生成</button>
                    {inlineQuoteRequest && m.selectionQuote?.stableShotId && <button type="button" className="rounded border px-2 py-1 text-xs" onClick={() => {
                      const selectionQuote = m.selectionQuote;
                      if (storySpineStore.getState().activeStoryId !== selectionQuote?.storyId) return;
                      try {
                        const { refs, instruction } = compileInlineChatDraft(inlineQuoteRequest, inlineImages);
                        const plan = createChatImageEditPlan(refs, instruction);
                        plan.renderRoute = 'storyboard';
                        if (refs.length > 1) {
                          plan.mode = 'compose';
                          plan.images = plan.images.map((image, index) => index === 0
                            ? { ...image, role: 'target' }
                            : { ...image, role: 'reference', purpose: '按原话中对这张图的说明参考。' });
                        }
                        plan.preserve ||= '沿用原图美术风格，保留用户未要求改动的内容。';
                        remix.cancel();
                        storySpineStore.getState().setMessages(rows => [...rows, { id: crypto.randomUUID(), role: 'assistant', content: '请核对出图流程和合计费用。', timestamp: Date.now(), selectionQuote, imageEditPlan: plan }]);
                      } catch (error) { toast.error(error instanceof Error ? error.message : '请重新核对参考图。'); }
                    }}>查看省算力报价</button>}
                    <button type="button" className="rounded border px-2 py-1 text-xs" onClick={() => {
                      remix.cancel();
                      storySpineStore.getState().setMessages(current => [...current, { id: crypto.randomUUID(), role: "assistant", content: "已取消这次图片修改报价，未生成、未扣费，原图和剪辑保留。", timestamp: Date.now(), selectionQuote: m.selectionQuote }]);
                    }}>取消</button>
                  </div> : remix.status !== "idle" ? <ChatImageRemixTray onReference={referenceChatImage} remix={{ ...remix, refs: [] }} />
                    : inlineQuoteRequest && failedImageEdit?.quoteId !== m.id ? <button type="button" disabled={Boolean(input.trim())} className="mt-1 text-xs underline disabled:opacity-40"
                      onClick={() => { setInput(inlineQuoteRequest); resizeAndFocusInput(); }}>重填要求，重新核对报价</button> : null
                )}
                {m.frameReview ? (
                  !m.id.startsWith("region-review:") && m.id === conversationMessages.at(-1)?.id ? (
                    <div className="mt-2">
                      <ChatFrameRegionReview shotLabel={labelForShot} onContentChange={handleRevisionContentChange} review={m.frameReview} storyId={activeStoryId} selectedImageId={activeSelection?.imageId} onSelect={referenceCandidate}
                        onFeedback={frame => { if (frame.storyId === activeStoryId) selectConversationImage(frame, true); }} imageRevisions={frameImageRevisions.data} pendingCloudRequests={pendingCloudRequests} />
                    </div>
                  ) : (
                    <details className="mt-1.5 text-[11px] text-muted-foreground">
                      <summary className="cursor-pointer hover:text-foreground">{_ui("历史局部改图记录（点击展开）")}</summary>
                      <div className="mt-2">
                        <ChatFrameRegionReview shotLabel={labelForShot} onContentChange={handleRevisionContentChange} review={m.frameReview} storyId={activeStoryId} selectedImageId={activeSelection?.imageId} onSelect={referenceCandidate}
                          onFeedback={frame => { if (frame.storyId === activeStoryId) selectConversationImage(frame, true); }} imageRevisions={frameImageRevisions.data} pendingCloudRequests={pendingCloudRequests} />
                      </div>
                    </details>
                  )
                ) : null}
                {activeStoryId && m.role === "assistant" && /^shot-index:[1-9]\d*:/u.test(m.id) &&
                  <a className="text-sm underline underline-offset-2" href={`/editing?storyId=${activeStoryId}&chapterId=${m.id.split(":")[1]}`}>{_ui("打开整片工作稿")}</a>}
                {m.role === "user" && renderQueueStatus(m.id)}
                {m.role === 'assistant' && m.bookRewrite && !isInlineBookRewrite(m.bookRewrite) && <BookRewriteButton proposal={m.bookRewrite} storyId={activeStoryId} />}
                {m.role === 'assistant' && m.bookDocument?.storyId === activeStoryId && (
                  <a className="mt-2 inline-block text-primary underline underline-offset-2"
                    href={`/editing?storyId=${m.bookDocument.storyId}&chapterId=${m.bookDocument.chapterId}`}>
                    {m.bookDocument.title}
                  </a>
                )}
                {m.promptCandidate ? (
                  <div className="mt-2 border-t border-border/60 pt-2">
                    <div className="text-[10px] text-muted-foreground">
                      {m.promptCandidate.label}
                      {m.promptCandidate.status === "pending"
                        ? _ui(" · 等待确认")
                        : m.promptCandidate.status === "confirmed"
                          ? _ui(" · 已确认")
                          : _ui(" · 已拒绝")}
                    </div>
                    {m.promptCandidate.status === "pending" ? (
                      <div className="mt-1.5 flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void confirmSelectionCandidate(m.id)}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--nayin-accent)] px-2 text-[10px] font-medium text-background"
                        >
                          <Check className="h-3 w-3" />
                          {_ui("确认修改")}</button>
                        <button
                          type="button"
                          onClick={() => void rejectSelectionCandidate(m.id)}
                          className="inline-flex h-7 items-center rounded-md border border-border px-2 text-[10px] text-muted-foreground"
                        >
                          {_ui("不采用")}</button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {!workspaceContext && m.imageRerenderAction &&
                m.promptCandidate?.status !== "rejected" ? (
                  <div className="mt-2 border-t border-border/60 pt-2">
                    <button
                      type="button"
                      disabled={
                        m.promptCandidate?.status === "pending" ||
                        rerenderingMessageId != null
                      }
                      onClick={() =>
                        void handleImageRerender(m.id, m.imageRerenderAction!)
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--nayin-accent)] px-2.5 text-[11px] font-medium text-background disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {rerenderingMessageId === m.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCcw className="h-3.5 w-3.5" />
                      )}
                      {m.promptCandidate?.status === "pending"
                        ? _ui("确认修改后可重渲")
                        : _ui("重新渲染 {0}", [m.imageRerenderAction.cueCode ??
                            String(m.imageRerenderAction.shotNo).padStart(
                              4,
                              "0"
                            )])}
                    </button>
                    <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                      {_ui("点击后先核对参考帧和预计算力消耗；确认后才提交，旧候选会保留。")}</p>
                    {rerenderResultByMessageId[m.id] ? (
                      <p
                        className={`mt-1 text-[10px] leading-relaxed ${
                          rerenderResultByMessageId[m.id].status === "error"
                            ? "text-destructive"
                            : rerenderResultByMessageId[m.id].status ===
                                "success"
                              ? "text-emerald-700"
                              : "text-muted-foreground"
                        }`}
                      >
                        {rerenderResultByMessageId[m.id].message}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {m.editingTransitionCandidate ? (
                  <div className="mt-2 border-t border-border/60 pt-2">
                    <EditingTransitionCandidateCard
                      candidate={{
                        sourceShotNo: labelForShot(
                          Number(m.editingTransitionCandidate.source.shotNo),
                          m.editingTransitionCandidate.source.stableShotId
                        ),
                        targetShotNo: labelForShot(
                          Number(m.editingTransitionCandidate.target.shotNo),
                          m.editingTransitionCandidate.target.stableShotId
                        ),
                        firstImageUrl:
                          m.editingTransitionCandidate.source.imageUrl,
                        lastImageUrl:
                          m.editingTransitionCandidate.target.imageUrl,
                        instruction: m.editingTransitionCandidate.instruction,
                        modelEngine: m.editingTransitionCandidate.modelEngine,
                        movementAmplitude:
                          m.editingTransitionCandidate.movementAmplitude,
                        prompt: m.editingTransitionCandidate.prompt,
                        durationSec: m.editingTransitionCandidate.durationSec,
                        resolution: m.editingTransitionCandidate.resolution,
                        estimatedCredits:
                          m.editingTransitionCandidate.estimatedCredits,
                        estimatedCny: m.editingTransitionCandidate.estimatedCny,
                        status: m.editingTransitionCandidate.status,
                        error: m.editingTransitionCandidate.error,
                        retryable: m.editingTransitionCandidate.retryable,
                      }}
                      onConfirm={modelEngine =>
                        confirmEditingTransitionCandidate(m.id, { modelEngine })
                      }
                      onReject={() =>
                        void rejectEditingTransitionCandidate(m.id)
                      }
                      onModify={() => {
                        setInput(m.editingTransitionCandidate!.instruction);
                        void rejectEditingTransitionCandidate(m.id);
                        window.requestAnimationFrame(() =>
                          inputRef.current?.focus()
                        );
                      }}
                    />
                  </div>
                ) : null}
                {m.spawnedCardId && (
                  <div
                    className="mt-2 pt-2 border-t flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider"
                    style={{ borderColor: "var(--panel-border)" }}
                  >
                    <Sparkles className="w-3 h-3 text-nayin-bright" />
                    <span className="text-nayin-bright">{_ui("+ 1 张卡片入册")}</span>
                  </div>
                )}
              </div>
            </motion.div>
            <ChatImageRevisionCards revisions={revisionSlots.get(m.id) ?? []} onContentChange={handleRevisionContentChange}
              onSelectImage={referenceCandidate} selectedImageId={activeSelection?.imageId} onOpenShot={openConversationShot} shotLabel={labelForShot} />
            </Fragment>
          ))}
        </AnimatePresence>
        {activeStoryId != null && activeStoryId > 0 && <BookVideoChat
          key={`${accountId}:${activeStoryId}:${scopeEpoch}`} storyId={activeStoryId}
          accountId={accountId} epoch={scopeEpoch} session={bookVideo} handle={bookVideoHandle}
          directory={videoDirectory} onProgressChange={onVideoProgressChange}
          onContinueDiscussion={() => {
            if (workspaceContext === "video") videoWorkspace?.openReview();
            resizeAndFocusInput();
          }}
          onAdopt={async()=>{await loadStory(activeStoryId,{silent:true,expectedActiveStoryId:activeStoryId})}}
        />}
        {activeStoryId != null && activeStoryId > 0 && <BookImageCompositionHistory key={`images:${accountId}:${activeStoryId}:${scopeEpoch}`} storyId={activeStoryId} manuscriptKind={workspaceContext==='video'?'storyboard':writingSession?.snapshot.manuscriptKind} chapterId={Number(writingSession?.snapshot.chapterId)} session={composition} handle={compositionHandle} onContinue={()=>resizeAndFocusInput()}
          onEditCandidate={workspaceContext !== "book" ? undefined : candidate=>{
            if (bookPair?.status === "generating" || bookPair?.status === "uncertain" || remix.status === "generating" || remix.status === "pending") return false;
            if (bookPair) twoImages.dismiss();
            useBookImageCompositionSession.getState().setSession(null);
            useBookMediaSession.getState().setSession(null);
            selectBookCandidate(candidate);
            awaitingImageEdit.current = {imageId:candidate.imageId,epoch:scopeEpoch};
            recordBookProductionTurn(activeStoryId,`修改图片 #${candidate.imageId}`,`已选图片 #${candidate.imageId}。你想改哪里？`);
            return true;
          }} />}


        {soundDirector.active ? (
          <div className="space-y-2" aria-live="polite">
            <SoundDirectorQuestionCard director={soundDirector} />
            <SoundPlanTable director={soundDirector} />
            {soundDirector.conflictRevision != null ? (
              <section
                role="alert"
                className="w-[96%] rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[10px] leading-relaxed text-amber-900"
              >
                {_ui("另一处页面已经更新了声音方案。你当前输入还保留在本页，请先载入较新的版本再决定如何合并。")}<button
                  type="button"
                  onClick={() => void soundDirector.refreshAfterConflict()}
                  className="ml-2 underline underline-offset-2"
                >
                  {_ui("载入最新方案")}</button>
              </section>
            ) : null}
            {soundDirector.error ? (
              <p
                role="alert"
                className="w-[96%] text-[10px] leading-relaxed text-destructive"
              >
                {soundDirector.error}
              </p>
            ) : null}
          </div>
        ) : null}

        {materialAdvices.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex justify-start"
            data-testid="story-agent-material-advice"
          >
            <section
              className="w-[96%] overflow-hidden rounded-lg border bg-card text-foreground"
              style={{ borderColor: "var(--panel-border)" }}
              aria-label={_ui("聊聊素材归类建议")}
            >
              <header className="flex items-center gap-1.5 px-2.5 py-2">
                {visualTheme === "nayin" ? (
                  <EmotiveWuxingIcon
                    element={element}
                    size={26}
                    mood="thinking"
                  />
                ) : null}
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold">{_ui("素材归类建议")}</p>
                  <p className="text-[9.5px] text-muted-foreground">
                    {_ui("采纳后才会进入对应镜头")}</p>
                </div>
              </header>
              {materialAdvices.map(advice => (
                <article
                  key={advice.imageId}
                  className="flex gap-2 border-t px-2.5 py-2"
                  style={{ borderColor: "var(--panel-border)" }}
                >
                  <img
                    src={advice.imageUrl}
                    alt={_ui("待归类图片")}
                    className="h-11 w-11 shrink-0 rounded object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1 text-[9.5px] font-medium">
                      <span className="text-nayin-bright">
                        {_ui(materialAdviceLabel(advice.verdict))}
                      </span>
                      {advice.targetShotNo != null ? (
                        <span className="font-mono text-muted-foreground">
                          {labelForShot(
                            advice.targetShotNo,
                            advice.targetStableShotId
                          )}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[10.5px] leading-4 text-foreground">
                      {advice.reason}
                    </p>
                    {advice.videoDirection ? (
                      <p className="mt-0.5 truncate text-[9px] text-muted-foreground">
                        {advice.videoDirection.cameraMove || _ui("固定镜头")} ·{" "}
                        {advice.videoDirection.durationSec}s ·{" "}
                        {advice.videoDirection.emotionalTone || _ui("情绪待定")}
                      </p>
                    ) : null}
                    {advice.verdict !== "skip" &&
                    advice.targetShotNo != null &&
                    advice.targetStableShotId ? (
                      <button
                        type="button"
                        onClick={() => void applyMaterialAdvice(advice)}
                        disabled={applyingAdviceImageId != null}
                        className="mt-1.5 inline-flex h-6 items-center gap-1 rounded-md bg-[var(--nayin-accent)] px-2 text-[9.5px] font-medium text-background disabled:opacity-50"
                      >
                        {applyingAdviceImageId === advice.imageId ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )}
                        {_ui("放入")}{" "}
                        {labelForShot(
                          advice.targetShotNo,
                          advice.targetStableShotId
                        )}
                      </button>
                    ) : null}
                  </div>
                </article>
              ))}
            </section>
          </motion.div>
        ) : null}

        {mediaProgress ? (
          <div className="flex justify-start" role="status" aria-live="polite">
            <div
              className="flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[10.5px] text-muted-foreground"
              style={{ borderColor: "var(--panel-border)" }}
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-nayin-bright" />
              {mediaProgress}
            </div>
          </div>
        ) : null}

        {showJobIntake && <StoryJobIntakePrompt />}

        {interactionMode === "story" &&
        pendingIntentDraft &&
        proposedNarrativeIntent &&
        !isReplying ? (
          <>
            <PublishingIntentProposalDialog
              presentation="inline"
              open={closedIntentProposalId !== pendingIntentDraft.proposal?.id}
              current={currentNarrativeIntent}
              proposed={proposedNarrativeIntent}
              evidence={
                pendingIntentDraft.proposal?.evidence ??
                pendingIntentDraft.evidence
              }
              hasPublishingVersion={hasPublishingVersion}
              busy={
                pendingIntentCommitProposalId ===
                pendingIntentDraft.proposal?.id
              }
              acceptLabel={
                hasPublishingVersion ? _ui("到发布工作区确认新版本") : undefined
              }
              onOpenChange={open => {
                if (!open && pendingIntentDraft.proposal?.id) {
                  setClosedIntentProposalId(pendingIntentDraft.proposal.id);
                }
              }}
              onAccept={() => {
                if (hasPublishingVersion) {
                  if (onOpenPublishingWorkspace) onOpenPublishingWorkspace();
                  else toast.info("请到发布工作区确认并创建新版本");
                  return;
                }
                confirmPendingIntent();
              }}
              onReject={dismissPendingIntent}
            />
            {closedIntentProposalId === pendingIntentDraft.proposal?.id ? (
              <button
                type="button"
                onClick={() => setClosedIntentProposalId(null)}
                className="self-start rounded-md border px-2.5 py-1.5 text-[11px] text-[var(--nayin-accent)] hover:bg-[var(--nayin-glow)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35"
                style={{ borderColor: "var(--nayin-accent-dim)" }}
              >
                {_ui("查看用途或观众变化建议")}</button>
            ) : null}
          </>
        ) : null}

        {/* 第二步：老用户点回旧故事时，聊聊「我还记得上次……」的再问候。
            轻染色背景 + 「接着上次聊」分隔线，读起来是「聊聊此刻刚说的」，区别于上面恢复的历史。
            这条只活在内存里，不进 messages、不落库（见 StoryAgentContext）。 */}
        {returningGreeting && !isReplying && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col gap-2"
          >
            <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
              <span
                className="flex-1 border-t"
                style={{ borderColor: "var(--panel-border)" }}
              />
              <span className="font-mono uppercase tracking-[0.16em]">
                {_ui("接着上次聊")}</span>
              <span
                className="flex-1 border-t"
                style={{ borderColor: "var(--panel-border)" }}
              />
            </div>
            <div className="flex items-start justify-start gap-2">
              <div
                className="desktop-companion-bubble max-w-[85%] rounded-2xl border px-3 py-2 text-[12.5px] leading-relaxed"
                style={{
                  background: "var(--card)",
                  borderColor: "var(--nayin-accent-dim)",
                  color: "var(--foreground)",
                }}
              >
                <p className="whitespace-pre-wrap">{returningGreeting}</p>
              </div>
            </div>
          </motion.div>
        )}

        {workspaceContext === "video" && activeStoryId != null && activeStoryId > 0 && <ChatImageRevisionGallery key={`revisions:${accountId}:${activeStoryId}`} storyId={activeStoryId} hidden onContentChange={handleRevisionContentChange} />}

        {workspaceContext === "video" && twoImages.state && (!showingShotHistory || twoImages.state.draft.shotId === activeSelection?.stableShotId) && <section className="mt-2 space-y-2 rounded-md border border-border p-2" aria-label={_ui("对话图片候选")}>
          {twoImages.state.status === "confirming" && <p className="text-xs">{_ui("第 {0} 镜生成两张图，预计 {1}。回复“确认”或“取消”。", [twoImages.state.draft.shotLabel, formatComputeQuote(twoImages.state.draft.unitCost * 2).replace(/算力$/, _ui("算力"))])}</p>}
          {twoImages.state.status === "generating" && <p className="text-xs">{_ui("正在生成两张图，你可以继续聊天。")}</p>}
          {twoImages.state.candidates.length > 0 && <div className="grid grid-cols-2 gap-2">{twoImages.state.candidates.map(image => <figure key={image.imageId}><button type="button" aria-pressed={activeSelection?.imageId === image.imageId} className="block w-full rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--nayin-accent)] aria-pressed:ring-2 aria-pressed:ring-[var(--nayin-accent)]" onClick={() => referenceChatImage(image.imageId, twoImages.state!.draft.shotId)}><img src={image.imageUrl} alt={_ui("第 {0} 张", [image.index + 1])} className="w-full rounded object-contain" /></button><figcaption className="text-xs">{_ui("第 {0} 张", [image.index + 1])}{twoImages.state?.adopted.includes(image.index) ? ` · ${_ui("已加入镜头")}` : ""}</figcaption></figure>)}</div>}
          {twoImages.state.status === "done" && <p className="text-xs">{_ui("图片已完成并保存到仓库。点击图片，再说出你的想法。")}</p>}
          {twoImages.state.error && <p role="status" className="text-xs text-muted-foreground">{_ui(twoImages.state.error)}</p>}
        </section>}

        {workspaceContext === "video" && splitChat.panel}
        {workspaceContext === "video" && contentEdits.panel}
        {(workspaceContext === "video" || Boolean(videoWorkspace)) && dialogueHook.panel}
        {(workspaceContext === "video" || Boolean(videoWorkspace)) && sceneVisualHook.panel}
        {workspaceContext === "video" &&
          !sceneVisualHook.active &&
          !dialogueHook.active &&
          !showingShotHistory &&
          shortFilmProgressionPlan && (
            <ShortFilmProgressionCard
              plan={shortFilmProgressionPlan}
              onSelectAction={(action: ShortFilmNextAction) => {
                if (action.kind === "resume_parked") {
                  sceneVisualHook.resumeFirstSaved();
                  return;
                }
                if (action.kind === "preview_film") {
                  seekChatReference({ timelineFrame: 0, autoPlay: true });
                  toast.success(_ui("已从 00:00 开始播放全片预演"));
                  return;
                }
                if (action.kind === "continue_gap") {
                  void sceneVisualHook.continueIntoTrailingGap({
                    anchorStableShotId: action.stableShotId,
                    timelineFrame: action.timelineFrame,
                    onShotFocused: info => {
                      if (creationEditor?.setSelectedShotNo) {
                        creationEditor.setSelectedShotNo(info.shotNo);
                      }
                      if (activeStoryId) {
                        openConversationShot(info.stableShotId);
                        syncWarehouseShot(activeStoryId, info.stableShotId, info.shotNo);
                      }
                      seekChatReference({
                        timelineFrame: info.timelineFrame,
                        stableShotId: info.stableShotId,
                        autoPlay: false,
                      });
                    },
                  });
                  return;
                }
                if (action.kind === "focus_gap") {
                  seekChatReference({
                    timelineFrame: action.timelineFrame ?? 0,
                    autoPlay: false,
                  });
                  if (action.prefill) {
                    setInput(action.prefill);
                    resizeAndFocusInput();
                  }
                  toast.info(_ui("已跳到末尾留白位置，可在下方直接发送讨论"));
                  return;
                }
                if (action.kind === "send_prompt") {
                  if (action.prefill && !isReplying && !pendingMedia.length) {
                    void sendMessage(action.prefill, undefined, undefined, {
                      workspaceContext: "video",
                      selection: null,
                    });
                    return;
                  }
                  if (action.prefill) {
                    setInput(action.prefill);
                    resizeAndFocusInput();
                  }
                  return;
                }
                const targetShot =
                  (action.stableShotId
                    ? creationEditor?.shots.find(
                        s => (s.stableShotId ?? s.shotIdentity) === action.stableShotId
                      )
                    : undefined) ??
                  (action.shotNo != null
                    ? creationEditor?.shots.find(s => s.shotNo === action.shotNo)
                    : undefined);
                const targetId =
                  action.stableShotId ??
                  targetShot?.stableShotId ??
                  targetShot?.shotIdentity ??
                  undefined;
                const targetShotNo = targetShot?.shotNo ?? action.shotNo;
                if (
                  sceneVisualHook.state &&
                  targetId &&
                  sceneVisualHook.state.stableShotId !== targetId
                ) {
                  sceneVisualHook.parkCurrent();
                }
                if (targetShotNo != null && creationEditor?.setSelectedShotNo) {
                  creationEditor.setSelectedShotNo(targetShotNo);
                }
                if (targetId && activeStoryId) {
                  openConversationShot(targetId);
                  if (targetShotNo != null) {
                    syncWarehouseShot(activeStoryId, targetId, targetShotNo);
                  }
                } else if (shotHistoryKey) {
                  setClosedShotHistory(shotHistoryKey);
                }
                if (action.timelineFrame != null || targetId) {
                  seekChatReference({
                    timelineFrame: action.timelineFrame,
                    stableShotId: targetId,
                    autoPlay: false,
                  });
                }
                requestAnimationFrame(() =>
                  scrollRef.current?.scrollTo({
                    top: 0,
                    behavior: "smooth",
                  })
                );
              }}
            />
          )}

        {chatQueue.items.filter(item => !messages.some(message => message.id === item.id)).map(item => (
          <div key={item.id} className="flex justify-end"
            ref={node => { if (node) messageNodes.current.set(item.id, node); else messageNodes.current.delete(item.id); }}>
            <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[var(--nayin-accent)] px-3 py-2 text-[12.5px] text-[var(--background)]">
              <p className="whitespace-pre-wrap" data-chat-message-text>{item.text}</p>
              {renderQueueStatus(item.id)}
            </div>
          </div>
        ))}

      </div>

      {/* Input */}
      <div className="story-chat-composer px-3 pb-2 min-h-0 flex flex-col gap-1.5 bg-transparent" data-compact-video={workspaceContext === "video" || undefined}>
        {interactionMode === "publishing" ? (
          <div className="pt-2.5">
            <PublishingPlatformPicker compact />
          </div>
        ) : null}
        {bookMedia && <BookMediaChat key={`${bookMedia.key}:${bookMedia.imageUrl}`} session={bookMedia} handle={bookMediaHandle} />}
        {/* Quote block */}
        {warehouseQuote?.videoTakeId && !pausedFrameChat.hasManualFrame ? <WarehouseVideoReference takeId={warehouseQuote.videoTakeId}
          url={completedTakeAssets.data?.find(t => t.id === warehouseQuote.videoTakeId)?.videoUrl} onClear={clearSelection}/> :
        interactionMode === "story" && !selectedChatShot && activeSelection && !layoutContext && (
          <div className="mt-2.5">
            <SelectionContextCard
              selection={activeSelection}
              onClear={clearSelection}
              compact={activeSelection.sourceType === "storyboard-image"}
              imageUrl={selectedImage?.imageUrl}
              readiness={activeSelectionReadiness}
              productionContext={workspaceContext === "video" && !activeSelection.selection && ["shot", "storyboard-image", "animatic-video"].includes(activeSelection.sourceType) && activeSelectionReadiness?.status !== "stale"}
            />
          </div>
        )}

        {!selectedChatShot && workspaceContext === "video" && contentEdits.statusMessage && composerActivity}

        {(interactionMode === "story" || workspaceContext === "book") && workspaceContext !== "video" && !bookInlineDraft && !(bookPair?.status==="confirming" && singleBookEdit?.editSelectedFrame) ? (
          <ChatImageRemixTray remix={{...remix, removeRef: id => {
            if (bookPair?.status === "confirming" && frameEditSource?.imageId === id) twoImages.dismiss();
            remix.removeRef(id);
          }}} book={workspaceContext==="book"} storyId={activeStoryId ?? undefined} />
        ) : null}
        {matchingPalette && <p role="status" className="text-xs">正在本地匹配色调…</p>}
        {cleaningPrintScope===scopeEpoch && <p role="status" className="text-xs">正在本地清理图片…</p>}
        {hasVideoSequenceSelection && !pendingMedia.length && <button type="button"
          className="self-start rounded-md border px-2 py-1 text-xs hover:bg-muted"
          onClick={() => beginSelectedBookVideo("用选中的图制作视频")}>{selectedBookVideoRefs.length===2 ? "用这两张制作视频" : `用这 ${selectedBookVideoRefs.length} 张制作视频`}</button>}
        {workspaceContext === "book" && !bookInlineDraft && remix.refs?.length >= 2 && !pendingMedia.length &&
          (!bookPair || bookPair.status === "confirming" && (!sameBookRefs() || Boolean(input.trim())) || (bookPair.status === "done" && !bookPair.error)) &&
          <button type="button" className="self-start rounded border px-2 py-1 text-xs disabled:opacity-50"
            disabled={(!input.trim() && bookPair?.status !== "confirming") || voice.isBusy || isImportingMedia || remix.status === "generating" || remix.status === "pending"}
            onClick={quoteBookPair}>{_ui("按这些参考图生成两张 · 查看报价")}</button>}
        {bookPair && !bookMedia?.candidateImageId && (bookPair.status !== "generating" || !bookPair.draft.bookEdits) && <section className="space-y-1 rounded-md border p-2 text-xs" aria-label={_ui(frameEditSource ? "改图候选" : singleBookEdit?.portraitParentId ? "人物校正候选图" : singleBookEdit ? "换背景候选图" : "两张候选图")}>
          {bookPair.status === "confirming" && <>
            <p>{frameEditSource ? _ui("修改图片 #{0} · 1 张候选图",[frameEditSource.imageId]) : singleBookEdit?.portraitParentId ? _ui("按本人原照校正 · 1 张候选图") : singleBookEdit ? _ui("换背景 · 1 张候选图") : bookPair.draft.bookEdits ? "一起修改两张原图" : _ui("生成两张候选图")} · {formatComputeQuote(bookPair.draft.unitCost * (singleBookEdit ? 1 : 2))}</p>
                    {bookPair.draft.shotLabel==="book-photo" && <p>GPT Image 2</p>}
                    {singleBookEdit?.editSelectedFrame && singleBookEdit.refs.length>1 && <p aria-label="本次图片分工">待改图 #{singleBookEdit.refs[0].imageId} · 参考图 {singleBookEdit.refs.slice(1).map(ref=>"#"+ref.imageId).join("、")}</p>}
                    {singleBookEdit ? <p className="whitespace-pre-wrap">{singleBookEdit.instruction}</p> : bookPair.draft.bookEdits ? <ul className="space-y-1">{bookPair.draft.refs.map((ref,index)=>
              <li key={index} className="flex gap-2"><img src={ref.imageUrl} alt={ref.label} className="size-8 rounded object-cover"/>
                <p>{ref.label} · #{ref.imageId}<br/>{bookPair.draft.bookEdits!.instructions[index]}</p></li>)}</ul> : <>
              <p>{bookPair.draft.refs.map((ref,i)=>(i === 0 ? _ui("图1（底图）") : _ui("图{0}",[i+1])) + " #" + ref.imageId).join(" · ")}</p>
              <p className="whitespace-pre-wrap">{bookPair.draft.instruction}</p>
            </>}
            {(!sameBookRefs() || input.trim() && input.trim() !== bookPair.draft.instruction) && <p>{_ui("参考图或要求有变化，请重新报价。")}</p>}
            <button type="button" className="rounded bg-primary px-2 py-1 text-primary-foreground disabled:opacity-50"
              disabled={!sameBookRefs() || Boolean(input.trim() && input.trim() !== bookPair.draft.instruction)}
              onClick={()=>void twoImages.answer("确认")}>{_ui(singleBookEdit ? "确认生成一张" : "确认生成两张")}</button>
            <button type="button" className="ml-2 underline" onClick={()=>{if (!input.trim()) setInput(bookPair.draft.instruction); twoImages.dismiss();}}>{_ui("返回修改")}</button>
          </>}
          {bookPair.status === "generating" && !bookPair.draft.bookEdits && <p role="status">{frameEditSource ? _ui("正在修改图片 #{0}",[frameEditSource.imageId]) : _ui(singleBookEdit?.portraitParentId ? "正在按本人原照校正人物。" : singleBookEdit ? "正在生成换背景候选图。" : "正在生成两张图，你可以继续聊天。")}</p>}
          {receiptImages.length > 0 && <div className="grid grid-cols-2 gap-2">{receiptImages.map(c=><figure key={c.imageId}>
            <button type="button" aria-label={_ui("选中候选图 #{0} 继续修改",[c.imageId])}
              data-thumbnail-trigger aria-pressed={remix.refs.some(ref=>ref.imageId===c.imageId)}
              disabled={bookPair.status!=="done" || Boolean(bookPair.error) || remix.status==="generating" || remix.status==="pending"}
              className="block rounded focus-visible:outline aria-pressed:ring-2 aria-pressed:ring-primary" onClick={()=>selectBookCandidate(c)}>
              <img src={c.imageUrl} alt={c.caption} className="max-h-40 object-contain" />
            </button>
            <figcaption>{c.caption} · #{c.imageId}{!c.source && " · "+_ui("已存入仓库")}{!bookPair.error && (bookInlineDraft && input.includes(inlineImageToken(c.imageId)) ? _ui(" · 已加入本条消息") : remix.refs[0]?.imageId===c.imageId ? _ui(" · 已选作底图") : remix.refs.some(ref=>ref.imageId===c.imageId) ? _ui(" · 参考图") : _ui(" · 点图续改"))}</figcaption>
          </figure>)}</div>}
          {activeStoryId && bookPair.status==="done" && !bookPair.error && <BookImageNextStep storyId={activeStoryId} images={bookPair.candidates} />}
          {bookPair.error && <p role="status">{bookPair.error}</p>}
          {(bookPair.status === "uncertain" || bookPair.status === "done" && bookPair.error) && <button type="button" className="underline" onClick={()=>void twoImages.recover()}>{_ui("查询原单")}</button>}
          {(bookPair.status === "done" || bookPair.status === "uncertain") && <button type="button" className="ml-2 underline" onClick={twoImages.dismiss}>{_ui("收起")}</button>}
        </section>}
        {interactionMode === "story" && imageTextResult ? (
          <article
            className="mt-1.5 rounded-md border border-border bg-background px-2.5 py-2"
            aria-label={_ui("图片本地编辑结果")}
            data-testid="chat-image-local-edit-result"
          >
            <div className="flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-wider text-muted-foreground">
              {imageTextResult.rotated ? (
                <RotateCw className="h-3 w-3" />
              ) : (
                <ScanText className="h-3 w-3" />
              )}
              <span>
                {_ui("图片 #")}{imageTextResult.imageId}
                {imageTextResult.rotated ? _ui(" · 已倒转 180°") : ""}
              </span>
              <button
                type="button"
                onClick={() => setImageTextResult(null)}
                className="ml-auto rounded p-1 hover:bg-muted"
                aria-label={_ui("关闭图片处理结果")}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            {imageTextResult.text ? (
              <>
                <textarea
                  value={imageTextResult.text}
                  onChange={event =>
                    setImageTextResult(current =>
                      current
                        ? { ...current, text: event.target.value }
                        : current
                    )
                  }
                  rows={5}
                  aria-label={_ui("聊天框 OCR 识别结果")}
                  className="mt-2 w-full resize-y rounded-md border border-border bg-muted/20 px-2.5 py-2 text-[11px] leading-5 outline-none focus:border-[var(--nayin-accent)]"
                />
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard.writeText(imageTextResult.text)
                  }
                  className="mt-1.5 inline-flex items-center gap-1 rounded px-2 py-1 text-[9.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Copy className="h-3 w-3" />
                  {_ui("复制文字")}</button>
              </>
            ) : (
              <p className="mt-1.5 text-[10px] text-muted-foreground">
                {imageTextResult.rotated
                  ? _ui("构图变换已保存。")
                  : _ui("没有识别到文字。")}
              </p>
            )}
          </article>
        ) : null}
        {interactionMode === "story" ? (
          <AssetSwapProposalCard swap={assetSwap} />
        ) : null}

        {interactionMode === "story" && pendingMedia.length > 0 ? (
          <div
            className={`min-w-0 ${!activeSelection ? "mt-2.5" : "mt-1.5"}`}
            data-testid="story-agent-media-tray"
          >
            <div className="flex gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
              {pendingMedia.map(attachment => (
                <figure
                  key={attachment.id}
                  className="group relative h-13 w-13 shrink-0 overflow-hidden rounded-md bg-muted"
                  title={`${attachment.file.name} · ${formatBytes(attachment.file.size)}`}
                >
                  {attachment.kind === "image" ? (
                    <ChatPhotoPreview src={attachment.previewUrl} name={attachment.file.name} />
                  ) : attachment.kind === "file" ? (
                    <span className="flex h-full items-center justify-center p-1 text-[10px] break-all">{attachment.file.name}</span>
                  ) : (
                    <video
                      src={attachment.previewUrl}
                      aria-label={attachment.file.name}
                      className="h-full w-full object-cover"
                      muted
                      playsInline
                      preload="metadata"
                    />
                  )}
                  <span className="pointer-events-none absolute bottom-1 left-1 flex h-4 w-4 items-center justify-center rounded bg-black/65 text-white">
                    {attachment.kind === "image" ? (
                      <ImageIcon className="h-2.5 w-2.5" />
                    ) : (
                      <Video className="h-2.5 w-2.5" />
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => removePendingMedia(attachment.id)}
                    disabled={isImportingMedia}
                    className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded bg-black/65 text-white opacity-85 transition-opacity hover:opacity-100 disabled:opacity-40"
                    aria-label={_ui("移除 {0}", [attachment.file.name])}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </figure>
              ))}
            </div>
            <p className="mt-0.5 truncate text-[9.5px] text-muted-foreground">
              {pendingMedia.length} {pendingMedia.some(item => item.kind === "video") ? _ui("个素材待发送 · 视频暂放当前镜头") : _ui("个文件待发送")}</p>
          </div>
        ) : null}


        {voice.isBusy && (
          <div
            className={`flex items-center gap-1.5 text-[10px] ${!activeSelection && pendingMedia.length === 0 ? "mt-2.5" : "mt-1.5"}`}
            style={{ color: "var(--nayin-accent-bright)" }}
          >
            {voice.isRecording ? (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-nayin animate-pulse" />
                {_ui(voice.isLive ? "听写中，文字会显示在输入框" : "录音中，点停止后文字会出现在聊天输入框里")}</>
            ) : (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                {_ui(voice.status === "requesting" ? "等待浏览器启动语音输入，再点一次可取消" : "正在把声音转成文字…")}</>
            )}
          </div>
        )}

        {pinnedChatImageRefs.length > 0 &&
          chatImageRefsStore.getState().storyId === activeStoryId && (
            <div
              data-testid="chat-pinned-image-chips"
              className="mb-1.5 space-y-1 rounded-lg border border-border/80 bg-background/95 px-2 py-1.5"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {pinnedChatImageRefs.map((ref, idx) => (
                  <span
                    key={ref.imageId}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nayin-accent)]/50 bg-[var(--nayin-accent)]/10 py-0.5 pl-1 pr-1.5 text-[11px] text-foreground"
                  >
                    <img
                      src={ref.imageUrl}
                      alt={ref.label}
                      className="h-5 w-5 rounded-full object-cover"
                    />
                    <span className="max-w-[110px] truncate font-medium">
                      图{idx + 1} · #{ref.imageId}
                    </span>
                    <button
                      type="button"
                      aria-label={`移除参考图 #${ref.imageId}`}
                      onClick={() => chatImageRefsStore.getState().remove(ref.imageId)}
                      className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
              <p className="text-[10px] text-muted-foreground">
                已加入 {pinnedChatImageRefs.length} 张参考图（可继续点其他镜/章的图），直接输入想分别提取的元素发送即可
              </p>
            </div>
          )}

        {activeStoryId && trialView?.key===trialStorageKey && <ShotTextTrials key={trialStorageKey+trialView.shotId+String(trialView.requested)}
          storyId={activeStoryId} shotId={trialView.shotId} shotNo={trialView.shotNo ?? creationEditor?.shots.find(shot=>(shot.stableShotId ?? shot.shotIdentity)===trialView.shotId)?.shotNo} requested={trialView.requested} onClose={()=>showTrial(null)}/>}
        <ChatComposerDock enabled={Boolean(selectedChatShot)} avatar={companionAvatar}
          activityText={compactActivity ?? ""} summary={<>{shotComposerContext}{composerActivity}</>}>
          <ChatComposerTools horizontal={workspaceContext === "video"}
            showAttachments={interactionMode === "story" || showCreationActions}
            isReplying={isReplying} isImportingMedia={isImportingMedia}
            soundDirectorActive={soundDirector.active} voice={voice}
            voiceOptions={!voice.isBusy && <ChatVoiceOptions key={`${accountId}:${activeStoryId}`}
              notice={voiceNotice?.message ?? ""} allowLocal={allowLocalTranscription} disabled={isImportingMedia}
              onFocusDraft={voiceNotice?.recovery === "keyboard" ? resizeAndFocusInput : undefined}
              onDismiss={() => setVoiceNotice(null)} onFile={file => { feedbackClock.begin(!input.trim()); void voice.transcribeLocalFile(file); }}
              onRecord={() => {
                feedbackClock.begin(!input.trim());
                pausedFrameChat.begin();
                if (allowLocalTranscription) void voice.startLocalRecording();
                else voice.toggleRecording();
              }} />}
            onFiles={stageMediaFiles} onVoice={() => {
              setVoiceNotice(null);
              if (voice.status === "idle") { feedbackClock.begin(!input.trim()); pausedFrameChat.begin(); }
              voice.toggleRecording();
            }} />
          <div className="chat-dock-editor desktop-companion-input min-w-0 flex-1">
        {!selectedChatShot && <div className="desktop-companion-composer flex min-w-0 items-end gap-1.5 pl-3" data-testid="chat-composer-companion" data-theme={visualTheme}>
          {companionAvatar}
          <section aria-label={_ui(bookEditImage ? "当前图片上下文" : layoutContext ? "当前模块上下文" : "当前文字上下文")} className="min-w-0 flex-1 space-y-1">
            {!pausedFrameChat.livePanel && staticVideoContext && <p className="text-[11px] leading-relaxed text-muted-foreground" aria-live="polite">{staticVideoContext}</p>}
            {(isReplying || companionMessages.some(Boolean)) && <ChatCompanionStatus key={videoProgressScope} messages={companionMessages}
              priority={cutProgress || (isReplying ? _ui("已收到，正在处理 · 可以继续输入") : undefined)} />}
            {writingSnapshot?.layoutMemory && <LayoutMemoryDetails memory={writingSnapshot.layoutMemory} accountId={accountId} />}
          </section>
        </div>}
          {mediaQuestion && <article className="mb-3 max-h-56 overflow-y-auto rounded-lg border border-border bg-background p-3 text-xs leading-relaxed" aria-label={_ui("制作确认")}>
            <p className="whitespace-pre-wrap">{mediaQuestion.text}</p>
            {mediaQuestion.bookReview && <BookImportMaterials review={mediaQuestion.bookReview} />}
            {(mediaQuestion.kind === "placement" || mediaQuestion.kind === "cost") && <div className="my-2 flex gap-3">
              <button type="button" className="rounded border px-2 py-1" onClick={() => answerMediaChatQuestion(mediaQuestion.storyId, mediaQuestion.kind === "cost" ? "确认" : "放入")}>{_ui(mediaQuestion.kind === "cost" ? "确认报价并生成" : "确认放入")}</button>
              <button type="button" onClick={() => answerMediaChatQuestion(mediaQuestion.storyId, "取消")}>{_ui(mediaQuestion.kind === "cost" ? "取消" : "先保留")}</button>
            </div>}
            {mediaQuestion.videoUrl && <video src={mediaQuestion.videoUrl} controls preload="metadata" className="mt-2 max-h-48 w-full rounded" />}
            <p className="mt-2 text-muted-foreground">{_ui(mediaQuestion.kind === "placement" ? "回复“放入”或“先保留”即可。" : "回复“确认”开始，或回复“取消”。")}</p>
          </article>}
          {!selectedChatShot && pausedFrameChat.panel}
          {scanStatus && <p role="status" className="text-xs text-muted-foreground">{scanStatus}</p>}
          {feedbackPreview && <p role="status" data-testid="timeline-feedback-location" className="text-[11px] text-muted-foreground">
            {feedbackPreview.error ?? feedbackPreview.label}
          </p>}
          {workspaceContext === "video" || workspaceContext === "book" || videoWorkspace?.view === "editing" ? <InlineChatComposer
            attachedFrame={pausedFrameChat.livePanel}
            key={`${workspaceContext}:${accountId}:${activeStoryId}`} ref={inlineInputRef} value={[input, voicePreview].filter(Boolean).join(" ")}
            images={inlineImages} sharedThumbnailPreview={workspaceContext==="book"} placeholder={_ui(inputPlaceholder)}
            disabled={isImportingMedia || Boolean(voicePreview) || (soundDirector.active && !soundDirector.session?.question && !parseSoundChat(input))}
            onChange={text => {
              if (workspaceContext==="book") for (const ref of chatImageRefsStore.getState().refs) {
                const token=inlineImageToken(ref.imageId);
                if (input.includes(token) && !text.includes(token)) chatImageRefsStore.getState().remove(ref.imageId);
              }
              feedbackClock.change(text); pausedFrameChat.change(text); setInput(text);
            }}
            onEnterBeforeSubmit={() => {
              if (!input.trim()) return false;
              if (
                hasInlineChatImages(input) ||
                (chatImageRefsStore.getState().storyId === activeStoryId &&
                  chatImageRefsStore.getState().refs.length > 0) ||
                Boolean(
                  activeStoryId &&
                    readWarehouseChatSelection(activeStoryId)?.imageIds.length
                )
              ) {
                return false;
              }
              return pausedFrameChat.pinLiveOnEnter();
            }}
            onSubmit={() => { if (!input.trim() && !pendingMedia.length && pausedFrameChat.pinLive()) return; void handleSubmit(); }} onError={message => toast.info(message)}
          /> : <textarea
            ref={inputRef}
            rows={3}
            value={[input, voicePreview].filter(Boolean).join(" ")}
            readOnly={Boolean(voicePreview)}
            onChange={e => {
              pausedFrameChat.change(e.target.value);
              setInput(e.target.value);
              // auto-resize
              const ta = e.currentTarget;
              ta.style.height = "auto";
              ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
            }}
            onKeyDown={handleKey}
            placeholder={_ui(inputPlaceholder)}
            disabled={
              isImportingMedia ||
              (soundDirector.active && !soundDirector.session?.question && !(workspaceContext && parseSoundChat(input)))
            }
            className={`relative z-[1] block w-full min-h-[68px] max-h-40 resize-none rounded-lg border px-3 py-2 text-xs leading-relaxed bg-transparent focus:outline-none focus:ring-2 transition-shadow disabled:opacity-60`}
            style={{
              borderColor: "var(--panel-border)",
              // @ts-expect-error custom prop for tailwind ring color via inline style
              "--tw-ring-color": "var(--nayin-accent)",
            }}
          />}
          </div>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={
              (!input.trim() && pendingMedia.length === 0) ||
              (isReplying && pendingMedia.length > 0) ||
              (soundDirector.active && !layoutContext && !soundDirector.session?.question && !(workspaceContext && parseSoundChat(input))) ||
              voice.isBusy ||
              isImportingMedia
            }
            className="chat-dock-send shiguang-ink-button shiguang-ink-button--round h-8 w-8 shrink-0 rounded-full flex items-center justify-center transition-all disabled:opacity-40 disabled:cursor-not-allowed hover:shadow-nayin"
            style={{
              background: "var(--nayin-accent)",
              color: "var(--background)",
              boxShadow: "0 2px 12px -4px var(--nayin-glow)",
            }}
            aria-label={_ui("发送")}
          >
            {isImportingMedia ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
          </button>
        </ChatComposerDock>
        {activeSelection?.sourceType === "storyboard-image" && workspaceContext !== "video" ? (
          <div className="mt-1 flex items-center justify-end gap-2">
            <select
              aria-label={_ui("改图模型")}
              value={revisionProvider}
              onChange={event => setRevisionProvider(event.target.value as "midjourney" | "gpt-image")}
              disabled={isReplying}
              className="h-7 min-w-0 rounded-md border border-[var(--panel-border)] bg-background px-1 text-[11px]"
            >
              <option value="gpt-image">{_ui("GPT Image · 改图")}</option>
              <option value="midjourney">{_ui("MJ · 重绘")}</option>
            </select>
            <button
              type="button"
              className="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md border border-[var(--panel-border)] px-2 text-[11px] font-medium text-[var(--nayin-accent)] transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)] disabled:cursor-not-allowed disabled:opacity-45"
              onClick={() => void handleRegenerateImage()}
              disabled={isReplying || voice.isBusy || isImportingMedia || pendingMedia.length > 0 || soundDirector.active}
            >
              {isReplying ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCcw className="h-3 w-3" />}
              {isReplying ? _ui("生成中…") : _ui("重新生成图")}
            </button>
          </div>
        ) : null}
        <div className="flex flex-wrap items-start justify-end gap-2" data-testid="chat-creation-actions">
        <div className={activeSelection?.sourceType === "storyboard-image" ? "hidden" : "contents"}>
        <button type="button" disabled={!input.trim() || isReplying}
          className="mt-1 inline-flex h-7 shrink-0 items-center rounded-md border border-[var(--panel-border)] px-2 text-[11px] transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)] disabled:opacity-45"
          onClick={() => requestMemoryCard({ content: input, origin: "note", sourceStoryId: (remoteStoryId ?? activeStoryId ?? 0) > 0 ? (remoteStoryId ?? activeStoryId) : null })}>
          {_ui("单独记一条")}</button>
        <TextDraftVersions
          key={`${remoteStoryId ?? activeStoryId}:${publishing?.activePlatform ?? "xiaohongshu"}`}
          storyId={remoteStoryId ?? activeStoryId ?? null}
          input={input}
          blocked={isReplying || chatQueue.items.length > 0 || voice.isBusy || isImportingMedia || pendingMedia.length > 0 || soundDirector.active}
        />
        </div>
        {showCreationActions && <StudioCreateMenu
          storyId={remoteStoryId ?? activeStoryId ?? null}
          input={input}
          blocked={creationBlocked}
          hasShots={hasStudioShots}
          onShareSettings={workspaceContext === "book" && activeStoryId && (remoteStoryId ?? activeStoryId) === activeStoryId
            ? () => window.dispatchEvent(new CustomEvent(OPEN_BOOK_SHARE_SETTINGS, { detail: { storyId: activeStoryId } }))
            : undefined}
          onCreate={request=>{
            if (workspaceContext==="book" && request.storyId===activeStoryId && request.kind==="image" &&
                pictures.prepare(request.instruction,{menu:true})) {
              setInput(value=>value.trim()===request.instruction ? "" : value);
              return;
            }
            window.dispatchEvent(new CustomEvent(STUDIO_CREATE_EVENT,{detail:request}));
          }}
        />}
        </div>

      </div>
    </div>
  </ShotImageNames.Provider>;
}
