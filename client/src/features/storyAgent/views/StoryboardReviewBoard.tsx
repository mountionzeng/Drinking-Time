import { selectEditionShot } from "@/features/bookVideo/editionTimeline";
import { useBookVideoWorkspace } from "@/features/bookVideo/BookVideoWorkspace";
import { bookSourceCell } from "@/features/bookVideo/bookSourceField";
import { useCollaborationVideoTracks } from "@/features/storyMailbox/useCollaborationVideoTracks";
import { useStoryboardPlaybackFollow } from "./useStoryboardPlaybackFollow";
import { videoSubmitNoticeKey } from "./videoSubmitNotice";
import { useVideoSubmitNotices } from "./useVideoSubmitNotices";
import { CollaborationUpdateNotice } from "@/features/storyMailbox/CollaborationUpdateNotice";
import { VideoSubmitNotices } from "./VideoSubmitNotices";
import { useStoryboardViewportGestures } from "./useStoryboardViewportGestures";
import { bindStoryboardClickToSeek } from "./storyboardClickToSeek";
import { prepareVideoFrame } from "./prepareVideoFrame";
import { estimateStoryboardMaskedEditCost } from "@shared/imageRenderCost";
import { StoryboardPreflightTimeout, withStoryboardPreflightTimeout } from "./storyboardPreflightTimeout";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { shotVideoPriceProfile, storyboardVideoRenderMode, type ShotVideoRenderMode } from "@shared/shotDirector";
import { formatComputeQuote } from "@shared/computeMoney";
import { useStoryboardImageRerenderRunner } from "./useStoryboardImageRerenderRunner";
import { useVisualProductionWorkflow } from "./useVisualProductionWorkflow";
import { askMediaChatConfirmation } from "../mediaChatSession";
import { completeChatVideo } from "./chatVideoCompletion";
import { useShotImageRender } from "./useShotImageRender";
import { startEndFrameRiskAlternatives } from "./startEndFrameRiskAlternatives";
import { ShotImageRenderControl, loadShotRenderSettings, shotRenderReferenceOptions } from "./ShotImageRenderControl";
import { quoteShotImages, type ShotImageRenderSettings, type ShotRenderReferences } from "@shared/shotImageRender";
import type { StoryMaterialState } from "@shared/storyMaterial";
/**
 * Full storyboard review and directed media workflow.
 * Kept separate so card-list changes do not load the entire review workspace.
 */
import { StoryboardManuscriptSection } from "./StoryboardManuscriptSection";
import {
  StoryboardTimelineRulerRow,
  StoryboardTimelineZoomBar,
  useStoryboardTimelineViewport,
  storyboardZoomViewport,
} from "./StoryboardTimelineRuler";
import React, {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  X,
  Loader2,
  Clapperboard,
  ImagePlus,
  Trash2,
  ListPlus,
  Video,
  Sparkles,
  Check,
  Focus,
  SkipBack,
  SkipForward,
  Copy,
  ClipboardPaste,
} from "lucide-react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import type {
  StoryboardImageRerenderResult,
  StoryboardImageRerenderRunner,
} from "@/features/storyAgent/StoryAgentContext";
import type { StoryShotEditableField } from "@shared/shotDirector";
import { toast } from "sonner";
import type {
  ChatMessage,
  GeneratedScript,
  StoryShot,
} from "@/features/storyAgent/types";
import { creationTimelineShotId } from "@/features/creationEditor/CreationEditorContext";
import type {
  CreationEditorImage,
  CreationEditorShot,
  ImportedStoryMaterialResult,
} from "@/features/creationEditor/types";
import {
  MAX_CONCURRENT_STORYBOARD_RENDERS,
  addShotToRenderSlots,
  canStartShotRender,
  mergeActiveRenderShotNos,
  removeShotFromRenderSlots,
} from "@/features/creationEditor/renderSlots";
import { buildPromptTable } from "@/features/creationEditor/promptTable/buildPromptTable";
import {
  mjVideoVariantLabel,
  videoTakeCandidateToAdopt,
  videoTakeAffordance,
  videoTakeErrorMessage,
  videoTakeFailureLabel,
  clipPosterUrl,
  videoTakeFrameUrl,
  videoTakeProgress,
} from "@/features/creationEditor/videoAssetViewModel";
import {
  cropFrameQuadrant,
  FRAME_QUADRANTS,
  type FrameQuadrant,
} from "@/features/creationEditor/video/frameCrop";
import { isFrameCandidateSheet } from "@/features/creationEditor/frameCandidate";
import type { PromptRow } from "@/features/creationEditor/promptTable/types";
import {
  videoClipEditorTargetForTake,
  videoClipEditorTargetForVisualClip,
  type VideoClipEditorTarget,
} from "@/features/creationEditor/videoClipEditorModel";
import {
  imageClipEditorTargetForShot,
  timelineTransformStyle,
  type ImageClipEditorTarget,
} from "@/features/creationEditor/imageClipEditorModel";
import {
  isVideoTakeTerminal,
  type ShotVideoProviderStatus,
} from "@shared/videoAsset";
import type {
  ShotConsistencyAnalysis,
  ShotConsistencyMismatch,
} from "@shared/shotConsistency";
import type { ShotDirectorResult } from "@shared/shotDirector";
import {
  parseStartEndVideoConfig,
  type StartEndShotVideoEstimate,
} from "@shared/startEndVideo";
import { displayShotCode } from "@shared/shotIdentity";
import { framePx } from "@shared/timelineViewport";
import type { ShotPendingCandidate } from "../shotCandidateSummary";
import ShotCandidateBadge from "./ShotCandidateBadge";
import type { GeneratedImageItem } from "@/features/storyAgent/storyTypes";
import type { ImageProvider, ImageProviderStatus } from "@shared/imageProvider";
import {
  createStoryboardEditMaskDataUrl,
  storyboardExactEditMaskPlan,
} from "@/features/creationEditor/editMask";
import {
  hasVideoTakeDragPayload,
  readVideoTakeDragPayload,
  writeVideoTakeDragPayload,
} from "./videoTakeDrag";
import {
  buildStoryboardTimingRows,
  storyboardTimingTotalMs,
  storyboardTimingWinnerAt,
} from "../storyboardTiming";
import {
  StoryboardEditRow,
  STORYBOARD_TRACK_HEADER_WIDTH,
  StoryboardEditTransport,
  type StoryboardBoardTimeline,
  type StoryboardEditShot,
  type StoryboardEditShotActions,
} from "@/features/creationEditor/views/StoryboardEditRow";
import {
  storyboardExtractedFrameTimeMs,
  storyboardTimelineContentTotalMs,
  type StoryboardShotTimingPreview,
} from "@/features/creationEditor/storyboardEditRow";
import {
  StoryboardFieldVersionSelect,
  StoryboardCostCell,
  StoryboardVideoButtonContent,
  StoryboardVideoBlockHint,
  StoryboardMatrixFieldCell,
  StoryboardVoiceCell,
  STORYBOARD_MATRIX_VISIBLE_ROWS,
  storyboardMatrixSwapPlan,
  type StoryboardMatrixField,
  type StoryboardMatrixRow,
} from "./StoryboardMatrix";
import {
  isStoryboardVersionedField,
  type StoryboardFieldVersions,
  type StoryboardVersionedField,
} from "@shared/storyboardFieldVersions";
import {
  StoryboardMediaPreviewDialog,
  StoryboardMediaSelectionIndicator,
  StoryboardVideoThumbnail,
  type StoryboardMediaPreview,
} from "./StoryboardMediaPreview";
import {
  isStoryboardMediaSelected,
  storyboardMediaSelection,
  storyboardMediaShotExpanded,
  type StoryboardMediaSelectionTarget,
} from "./storyboardMediaSelection";
import {
  hasStoryboardImageDragPayload,
  importStoryboardMediaFiles,
  readStoryboardMediaBase64,
  readStoryboardImageDragPayload,
  writeStoryboardImageDragPayload,
} from "../storyboardLocalMedia";
import {
  characterContinuityMismatches,
  storyboardContinuityOptions,
  StoryboardContinuityDialog,
  type StoryboardContinuityOption,
} from "./StoryboardContinuityDialog";

import {
  autoScrollElementAtPoint,
  autoScrollElementHorizontallyAtPoint,
  hasStoryboardScrollableDragPayload,
  latestStoryboardFrames,
  quickShotVideoRenderPlan,
  scrollElementHorizontallyIntoView,
  shortText,
  storyboardCandidateImageStyle,
  storyboardCharacterContinuityGenerationParams,
  storyboardCharacterContinuityMatchesTarget,
  storyboardCharacterContinuityReference,
  storyboardDragScrollSpeedMultiplier,
  storyboardExplicitImageInstruction,
  storyboardFrameOrderGenerationParams,
  storyboardFrameOrdersAfterMove,
  storyboardFrameParamsAfterDelete,
  shouldDetachStoryboardImage,
  storyboardFrameRoleForImage,
  storyboardFrameRoleGenerationParams,
  storyboardInheritedStartEndGenerationParams,
  storyboardImageGenerationReferences,
  storyboardRenderIntentSummary,
  storyboardDraftCostEstimate,
  storyboardVideoStartEndConfig,
  storyboardRenderShotWithDraft,
  storyboardRerenderRequestId,
  storyboardShotFrameImages,
  storyboardEditableImage,
  STORYBOARD_CONTINUITY_REQUEST_INTERRUPTED,
  STORYBOARD_START_END_AMPLITUDE_OPTIONS,
  STORYBOARD_START_END_DURATION_OPTIONS,
  storyboardStartEndAmplitude,
  storyboardStartEndDurationSec,
  storyboardStartEndFrameIssue,
  storyboardStartEndGenerationParams,
  storyboardStartEndTuningGenerationParams,
  type StoryboardStartEndAmplitude,
  storyboardVideoIntentPatch,
  storyboardVideoRenderBlockReason,
  storyboardAutomaticVideoShot,
  storyboardVideoPreparationBlockReason,
  storyboardVideoSourceFrame,
  shouldAnnounceVideoGenerationCancellation,
  shouldUseSingleImageFallback,
  storyShotInsertIdentity,
  storyboardPrimaryFrameSource,
  type StoryboardFrameRole,
  type StoryboardNeighborFrameSource,
  type StoryboardContinuityResolution,
} from "./storyboardReviewModel";
import {
  buildStoryboardImageRenderPlan,
  buildSheSelf02ImageEditInstruction,
  isSheSelf02ImageEditTemplateEnabled,
  SHE_SELF_02_0201_IMAGE_EDIT_TEMPLATE_LABEL,
  storyboardExactEditConstraint,
  storyboardImageRenderBlockReason,
  storyboardInstructionImageIds,
  storyboardReferenceContext,
  storyboardReferenceManifest,
} from "./storyboardImageRenderPlan";
import {
  AddShotButton,
  DeleteShotButton,
  SimpleStoryboardBoard,
  StoryboardMediaDropOverlay,
} from "./SimpleStoryboardBoard";
import {
  buildStoryboardMatrixLayout,
  shouldCompactStoryboardMatrixForShot,
  updateStoryboardMatrixTimingPreview,
  type StoryboardMatrixTimingPreviewState,
} from "./storyboardMatrixLayout";
import {
  StoryboardImageRenderMonitor,
  type StoryboardImageRenderMonitorState,
} from "./StoryboardImageRenderMonitor";

/**
 * 用户自己滚看板的时候，播放跟随让出这么久再接着跟。
 * 一镜通常几秒，太短等于没让、太长又会让人以为跟随坏了。
 */
const MANUAL_BOARD_SCROLL_GRACE_MS = 2_500;

// A closed Radix menu should not build all its command elements at every cut.
function MediaMenuItems({ children }: { children: () => ReactNode }) {
  return children();
}

export function StoryboardReviewBoard({
  storyId,
  materialState,
  images,
  shots,
  latestScript,
  isGeneratingScript,
  storyTitle = null,
  onRegisterImageRerenderRunner,
  selectedShotNo = null,
  onSelectShot,
  onUpdateShotField,
  onGenerateShotVoice,
  generatingVoiceShotIds = [],
  voiceGenerationErrors = {},
  storyboardFieldVersions,
  onRestoreStoryboardFieldVersion,
  creationShots = [],
  timelineShotIds = [],
  onAddShotToTimeline,
  onInsertShotAfter,
  onDeleteShot,
  generatingImageShotNos = [],
  onGenerateShotImages,
  continuityAnchor = null,
  onAnalyzeShotConsistency,
  generatingVideoShotNos = [],
  onGenerateShotVideo,
  onEstimateStartEndShotVideo,
  onGenerateStartEndShotVideo,
  onRefreshShotVideoStatus,
  onMoveStoryImage,
  onPromoteStoryImage,
  onDeleteStoryImage,
  onMoveVideoTake,
  onAdoptVideoTake,
  onMarkVideoTakeUnusable,
  onRemoveTimelineVideoClip,
  onEditVideo,
  onEditImage,
  onSelectImageForChat,
  onCopyVideo,
  onPasteVideo,
  videoClipboardLabel = null,
  onPromoteFrameCrop,
  onImportStoryMaterial,
  onUpdateShotFields,
  promotingFrameCropShotNo = null,
  shotVideoProviderStatus = null,
  imageProviderStatus = null,
  defaultViewMode = "simple",
  embeddedEditorMode = false,
  editionSource,
  presentation = "editing",
  headerAction,
  inheritedPublishingCover = null,
  inheritedPublishingCoverCandidates = [],
  className = "",
  candidatesByShot,
  onConfirmCandidate,
  onRejectCandidate,
  boardTimeline,
}: {
  storyId?: number | null;
  materialState?: StoryMaterialState | null;
  images: GeneratedImageItem[];
  shots: StoryShot[];
  latestScript: GeneratedScript | null;
  isGeneratingScript: boolean;
  storyTitle?: string | null;
  onRegisterImageRerenderRunner?: (
    runner: StoryboardImageRerenderRunner
  ) => () => void;
  selectedShotNo?: number | null;
  onSelectShot?: (shotNo: number | null) => void;
  onUpdateShotField?: (
    index: number,
    field: StoryShotEditableField,
    value: string
  ) => void | Promise<void>;
  onGenerateShotVoice?: (
    stableShotId: string,
    text: string
  ) => void | Promise<void>;
  generatingVoiceShotIds?: readonly string[];
  voiceGenerationErrors?: Readonly<Record<string, string>>;
  storyboardFieldVersions?: StoryboardFieldVersions;
  onRestoreStoryboardFieldVersion?: (
    field: StoryboardVersionedField,
    revision: number
  ) => Promise<void>;
  creationShots?: CreationEditorShot[];
  timelineShotIds?: string[];
  /** 传进来就在完整视图里长出「剪辑」行；不传就是纯故事版看板。 */
  boardTimeline?: StoryboardBoardTimeline;
  onAddShotToTimeline?: (shotNo: number, stableShotId?: string | null) => void;
  onInsertShotAfter?: (
    shotNo: number,
    stableShotId?: string | null
  ) => void | Promise<void>;
  onDeleteShot?: (
    shotNo: number,
    stableShotId?: string | null
  ) => number | null | void | Promise<number | null | void>;
  generatingImageShotNos?: readonly number[];
  onGenerateShotImages?: (input: {
    shotNo: number;
    rows: PromptRow[];
    explicitInstruction: string;
    exactFrameEdit?: boolean;
    candidateCount?: 4;
    imageProvider?: ImageProvider;
    gptImageQuality?: "medium" | "high";
    remixEdit?: boolean;
    editMaskImageUrl?: string;
    multiFrameSlot?: number;
    reference?: {
      selection?: ShotRenderReferences;
      referenceRevision?: boolean;
      imageUrl?: string;
      identityImageUrl?: string;
      contextImageUrls?: string[];
      storyStyleImageUrl?: string;
    };
    costConfirmation: {
      accepted: true;
      estimatedCny: number;
    };
  }) => Promise<{
    generatedCount: number;
    failedCount: number;
    imageId?: number;
    imageUrl?: string;
  }>;
  continuityAnchor?: {
    label: string;
    imageUrl: string;
  } | null;
  onAnalyzeShotConsistency?: (input: {
    anchorImageUrl?: string | null;
    targetImage?: {
      imageId: number;
      imageUrl: string;
      shotNo?: string | null;
    };
    maxShots?: number;
  }) => Promise<ShotConsistencyAnalysis>;
  generatingVideoShotNos?: readonly number[];
  onGenerateShotVideo?: (input: {
    renderMode?: ShotVideoRenderMode;
    shotNo: number;
    imageId: number;
    characterReferenceImageUrl?: string;
    storyStyleReferenceImageUrl?: string;
    prompt: string;
    subtitle?: string;
    durationSec?: number;
    motion?: "low" | "high";
    aspectRatio?: "1:1";
    directorPromptApproved?: boolean;
    rerenderRequestId?: string;
    costConfirmation: {
      accepted: true;
      estimatedCny: number;
    };
  }) => Promise<unknown>;
  onEstimateStartEndShotVideo?: (
    stableShotId: string
  ) => Promise<StartEndShotVideoEstimate>;
  onGenerateStartEndShotVideo?: (input: {
    shotNo: number;
    stableShotId: string;
    rerenderRequestId?: string;
    costConfirmation: {
      accepted: true;
      estimatedCny: number;
    };
  }) => Promise<unknown>;
  onRefreshShotVideoStatus?: (takeId: number) => Promise<void>;
  onMarkVideoTakeUnusable?: (takeId: number) => Promise<void>;
  onRemoveTimelineVideoClip?: (input: {
    stableShotId: string;
    clipId: string;
  }) => Promise<void>;
  onEditVideo?: (target: VideoClipEditorTarget) => void;
  onEditImage?: (target: ImageClipEditorTarget) => void;
  onSelectImageForChat?: (target: ImageClipEditorTarget) => void;
  onCopyVideo?: (target: VideoClipEditorTarget) => void;
  onPasteVideo?: (input: {
    stableShotId: string;
    shotNo: number;
    mode?: "replace" | "append";
    targetOffsetMs?: number;
  }) => Promise<void>;
  videoClipboardLabel?: string | null;
  onMoveStoryImage?: (input: {
    imageId: number;
    targetStableShotId: string;
  }) => Promise<void>;
  onPromoteStoryImage?: (imageId: number) => Promise<void>;
  onDeleteStoryImage?: (imageId: number) => Promise<void>;
  onMoveVideoTake?: (input: {
    takeId: number;
    targetStableShotId: string;
  }) => Promise<void>;
  onAdoptVideoTake?: (input: {
    stableShotId: string;
    takeId: number;
    plannedDurationSec: number; replacePrimary?: boolean;
  }) => Promise<void>;
  onPromoteFrameCrop?: (input: {
    shotNo: number;
    imageBase64: string;
    mimeType: "image/png" | "image/jpeg" | "image/webp";
    parentImageId?: number;
    quadrant?: FrameQuadrant;
  }) => Promise<{ imageId: number; imageUrl: string }>;
  onImportStoryMaterial?: (input: {
    fileName: string;
    mimeType: string;
    fileBase64: string;
    targetStableShotId?: string | null;
    note?: string;
  }) => Promise<ImportedStoryMaterialResult>;
  onAnalyzeShotVideoDirection?: (input: {
    shotNo: number;
    stableShotId: string;
    draftPrompt: string;
    subtitle?: string;
  }) => Promise<ShotDirectorResult>;
  onUpdateShotFields?: (
    stableShotId: string,
    patch: Partial<Record<StoryShotEditableField, string>>
  ) => Promise<void>;
  promotingFrameCropShotNo?: number | null;
  shotVideoProviderStatus?: ShotVideoProviderStatus | null;
  imageProviderStatus?: ImageProviderStatus | null;
  defaultViewMode?: "full" | "simple";
  embeddedEditorMode?: boolean;
  editionSource?: "working" | "manuscript" | "video";
  presentation?: "manuscript" | "editing";
  headerAction?: ReactNode;
  inheritedPublishingCover?: { imageUrl: string } | null;
  inheritedPublishingCoverCandidates?: readonly {
    id: number;
    imageUrl: string;
  }[];
  className?: string;
  /** 阶段 E：每个镜头（按 stableShotId）待确认候选；缺省当作没有候选。 */
  candidatesByShot?: Map<string, ShotPendingCandidate[]>;
  onConfirmCandidate?: (candidate: ShotPendingCandidate) => Promise<void>;
  onRejectCandidate?: (candidate: ShotPendingCandidate) => Promise<void>;
}) {
  const sharedVideo = useBookVideoWorkspace();
  const _ui = useDesktopUiText();
  const [previewMedia, setPreviewMedia] =
    useState<StoryboardMediaPreview | null>(null);
  const [selectedStoryboardMedia, setSelectedStoryboardMedia] =
    useState<ReturnType<typeof storyboardMediaSelection> | null>(null);
  const [imageEditDialog, setImageEditDialog] = useState<{
    shotNo: number;
    shotIndex: number;
    imageId: number;
    imageUrl: string;
    label: string;
  } | null>(null);
  const [imageEditInstruction, setImageEditInstruction] = useState("");
  const [imageEditSubmitting, setImageEditSubmitting] = useState(false);
  const [, refreshImageSettings] = useState(0);
  const { confirmImageCost, setImageRenderError, render: renderImageBatch, dialogs: imageRenderDialogs } = useShotImageRender(
    storyId, creationShots.map((shot, index) => storyShotInsertIdentity(shot, index)).join(",")
  );
  const [publishingCoverReferenceDialog, setPublishingCoverReferenceDialog] =
    useState<{
      shot: StoryShot;
      creationShot: CreationEditorShot;
      shotIndex: number;
      request?: NonNullable<ChatMessage["imageRerenderAction"]>;
    } | null>(null);
  const [selectedPublishingCoverCandidateId, setSelectedPublishingCoverCandidateId] =
    useState<number | null>(null);
  const [imageRenderMonitor, setImageRenderMonitor] =
    useState<StoryboardImageRenderMonitorState | null>(null);
  const [restoringStoryboardField, setRestoringStoryboardField] =
    useState<StoryboardVersionedField | null>(null);
  const [hoveredImagePreview, setHoveredImagePreview] = useState<{
    imageUrl: string;
    label: string;
    left: number;
    top: number;
    cropStyle?: CSSProperties;
  } | null>(null);
  const [continuityDialog, setContinuityDialog] = useState<{
    shotLabel: string;
    renderKind: "image" | "video";
    options: StoryboardContinuityOption[];
    mismatches: ShotConsistencyMismatch[];
  } | null>(null);
  const continuityChoiceResolverRef = useRef<
    ((resolution: StoryboardContinuityResolution) => void) | null
  >(null);
  const continuityAnalysisCacheRef = useRef(
    new Map<string, Promise<ShotConsistencyAnalysis>>()
  );
  const [viewMode, setViewMode] = useState<"full" | "simple">(defaultViewMode);
  const [compactShots, setCompactShots] = useState(false);
  const [simplifiedDisplay, setSimplifiedDisplay] = useState(true);
  const [shotTimingPreview, setShotTimingPreview] =
    useState<StoryboardMatrixTimingPreviewState | null>(null);
  const updateShotTimingPreview = useCallback(
    (preview: StoryboardShotTimingPreview | null, gestureId: symbol) => {
      setShotTimingPreview(current =>
        updateStoryboardMatrixTimingPreview(current, preview, gestureId)
      );
    },
    []
  );
  // 保持当前展开/精简状态稳定，拖拽视频时不临时切换视口或列宽以免界面跳动。
  const renderCompactShots = compactShots || simplifiedDisplay;
  const [compactExpandedShotNo, setCompactExpandedShotNo] = useState<number | null>(null);
  const [insertingAfterShotNo, setInsertingAfterShotNo] = useState<number | null>(null);
  const [deletingShotId, setDeletingShotId] = useState<string | null>(null);
  const [videoTakeDropTargetId, setVideoTakeDropTargetId] = useState<string | null>(null);
  const [localMediaDropTargetId, setLocalMediaDropTargetId] = useState<string | null>(null);
  const [imageFrameDropTargetId, setImageFrameDropTargetId] = useState<
    string | null
  >(null);
  const [importingMediaShotId, setImportingMediaShotId] = useState<
    string | null
  >(null);
  const [movingImageId, setMovingImageId] = useState<number | null>(null);
  const [updatingFrameImageId, setUpdatingFrameImageId] = useState<
    number | null
  >(null);
  const [movingVideoTakeId, setMovingVideoTakeId] = useState<number | null>(
    null
  );
  const [refreshingVideoTakeId, setRefreshingVideoTakeId] = useState<
    number | null
  >(null);
  const [adoptingVideoTakeId, setAdoptingVideoTakeId] = useState<number | null>(
    null
  );
  const [pastingVideoShotId, setPastingVideoShotId] = useState<string | null>(
    null
  );
  const [previewVideoTakeByShot, setPreviewVideoTakeByShot] = useState<
    Record<string, number>
  >({});
  const [expandedVideoCandidatesByShot, setExpandedVideoCandidatesByShot] =
    useState<Record<string, boolean>>({});
  const [removingVideoKey, setRemovingVideoKey] = useState<string | null>(null);
  const [rerenderingShotNos, setRerenderingShotNos] = useState<number[]>([]);
  const { videoSubmitNotices, recordVideoSubmitNotice } = useVideoSubmitNotices();
  const [continuityCheckingByShot, setContinuityCheckingByShot] = useState<
    Record<number, "image" | "video">
  >({});
  const continuityCheckingShotNos = useMemo(
    () => Object.keys(continuityCheckingByShot).map(Number),
    [continuityCheckingByShot]
  );
  const backgroundVideoRenderShotNos = useMemo(
    () =>
      creationShots
        .filter(shot =>
          shot.videoTakes?.some(take => !isVideoTakeTerminal(take.status))
        )
        .map(shot => shot.shotNo),
    [creationShots]
  );
  const activeRenderShotNos = useMemo(
    () =>
      mergeActiveRenderShotNos(
        generatingImageShotNos,
        generatingVideoShotNos,
        rerenderingShotNos,
        continuityCheckingShotNos,
        backgroundVideoRenderShotNos
      ),
    [
      backgroundVideoRenderShotNos,
      continuityCheckingShotNos,
      generatingImageShotNos,
      generatingVideoShotNos,
      rerenderingShotNos,
    ]
  );
  const continuityWorkflowLocked =
    continuityCheckingShotNos.length > 0 || continuityDialog != null;
  const isShotRenderActive = useCallback(
    (shotNo: number) => activeRenderShotNos.includes(shotNo),
    [activeRenderShotNos]
  );
  const canStartRenderForShot = useCallback(
    (shotNo: number) =>
      !continuityWorkflowLocked &&
      canStartShotRender({
        shotNo,
        activeShotNos: activeRenderShotNos,
      }),
    [activeRenderShotNos, continuityWorkflowLocked]
  );
  const beginShotRender = useCallback((shotNo: number) => {
    setRerenderingShotNos(current => addShotToRenderSlots(current, shotNo));
  }, []);
  const canStartImageRenderRef = useRef(canStartRenderForShot);
  canStartImageRenderRef.current = canStartRenderForShot;
  const finishShotRender = useCallback((shotNo: number) => {
    setRerenderingShotNos(current =>
      removeShotFromRenderSlots(current, shotNo)
    );
  }, []);

  const beginContinuityCheck = useCallback(
    (shotNo: number, renderKind: "image" | "video") => {
      setContinuityCheckingByShot(current => ({
        ...current,
        [shotNo]: renderKind,
      }));
    },
    []
  );
  const finishContinuityCheck = useCallback((shotNo: number) => {
    setContinuityCheckingByShot(current => {
      const next = { ...current };
      delete next[shotNo];
      return next;
    });
  }, []);
  const [draggedMatrixCell, setDraggedMatrixCell] = useState<{
    sourceIndex: number;
    field: StoryboardMatrixField;
  } | null>(null);

  const [matrixDropTarget, setMatrixDropTarget] = useState<{
    targetIndex: number;
    field: StoryboardMatrixField;
  } | null>(null);
  const matrixDraftsRef = useRef(
    new Map<string, Partial<Record<StoryboardMatrixField, string>>>()
  );
  const [, refreshMatrixDraftGuards] = useState(0);
  const videoSingleClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const settleContinuityChoice = useCallback(
    (option: StoryboardContinuityOption | null) => {
      const resolve = continuityChoiceResolverRef.current;
      continuityChoiceResolverRef.current = null;
      setContinuityDialog(null);
      resolve?.(option);
    },
    []
  );
  const requestContinuityChoice = useCallback(
    (request: NonNullable<typeof continuityDialog>) =>
      new Promise<StoryboardContinuityResolution>(resolve => {
        continuityChoiceResolverRef.current?.(
          STORYBOARD_CONTINUITY_REQUEST_INTERRUPTED
        );
        continuityChoiceResolverRef.current = resolve;
        setContinuityDialog(request);
      }),
    []
  );
  useEffect(
    () => () => {
      continuityChoiceResolverRef.current?.(
        STORYBOARD_CONTINUITY_REQUEST_INTERRUPTED
      );
      continuityChoiceResolverRef.current = null;
    },
    []
  );
  useEffect(() => setViewMode(defaultViewMode), [defaultViewMode]);
  const cancelDeferredVideoSingleClick = useCallback(() => {
    if (videoSingleClickTimerRef.current === null) return;
    clearTimeout(videoSingleClickTimerRef.current);
    videoSingleClickTimerRef.current = null;
  }, []);
  const deferVideoSingleClick = useCallback(
    (action: () => void) => {
      cancelDeferredVideoSingleClick();
      videoSingleClickTimerRef.current = setTimeout(() => {
        videoSingleClickTimerRef.current = null;
        action();
      }, 220);
    },
    [cancelDeferredVideoSingleClick]
  );
  const selectStoryboardMedia = useCallback(
    (target: StoryboardMediaSelectionTarget, shotNo: number) => {
      onSelectShot?.(shotNo);
      setSelectedStoryboardMedia(storyboardMediaSelection(target));
      setHoveredImagePreview(null);
    },
    [onSelectShot]
  );
  useEffect(
    () => () => cancelDeferredVideoSingleClick(),
    [cancelDeferredVideoSingleClick]
  );
  const pasteVideoIntoShot = useCallback(
    async (
      stableShotId: string,
      shotNo: number,
      mode: "replace" | "append"
    ) => {
      if (!onPasteVideo || !videoClipboardLabel) return;
      setPastingVideoShotId(stableShotId);
      try {
        await onPasteVideo({ stableShotId, shotNo, mode });
      } finally {
        setPastingVideoShotId(current =>
          current === stableShotId ? null : current
        );
      }
    },
    [onPasteVideo, videoClipboardLabel]
  );
  const boardRef = useRef<HTMLElement | null>(null);
  const boardScrollRef = useRef<HTMLDivElement | null>(null);
  /** 手动滚动的宽限截止时间戳；0 表示跟随照常。 */
  const manualBoardScrollUntilRef = useRef(0);
  const dragScrollFrameRef = useRef<number | null>(null);
  const dragScrollClientYRef = useRef<number | null>(null);
  const dragScrollStartedAtRef = useRef<number | null>(null);
  const frames = useMemo(
    () => latestStoryboardFrames(images, shots),
    [images, shots]
  );
  const frameByShotNo = useMemo(
    () => new Map(frames.map(({ shotNo, image }) => [shotNo, image])),
    [frames]
  );
  const creationShotByNo = useMemo(
    () => new Map(creationShots.map(shot => [shot.shotNo, shot])),
    [creationShots]
  );
  const timelineShotIdSet = useMemo(
    () => new Set(timelineShotIds),
    [timelineShotIds]
  );
  const storyboardTimingRows = useMemo(
    () =>
      buildStoryboardTimingRows(
        creationShots,
        timelineShotIds,
        creationShots.flatMap(shot =>
          shot.timelineItem ? [shot.timelineItem] : []
        )
      ),
    [creationShots, timelineShotIds]
  );
  // 整条片长按最大结束时间算：移动之后靠前的镜头完全可能结束得最晚。
  const storyboardTimelineDurationMs = storyboardTimelineContentTotalMs(
    storyboardTimingTotalMs(storyboardTimingRows),
    boardTimeline
  );
  // 剪辑时间条按成片顺序铺开，所以这里用时间线顺序而不是镜头列顺序。
  const storyboardEditShots = useMemo<StoryboardEditShot[]>(() => storyboardTimingRows.flatMap(timing => {
    const creationShot = creationShots.find(shot => creationTimelineShotId(shot) === timing.stableShotId);
    if (!creationShot) return [];
    const { dialogue, emotion, beat, emotionCharge, emotionDelta, mood, intent } = creationShot;
    return [{
      timing, shotLabel: displayShotCode(creationShot), shotNo: creationShot.shotNo,
      stableShotId: timing.stableShotId, timelineItem: creationShot.timelineItem ?? null,
      posterUrl: creationShot.imageUrl ?? null, primaryFrameSource: storyboardPrimaryFrameSource(creationShot),
      storyArc: { dialogue, emotion, beat, emotionCharge, emotionDelta, mood, intent },
      extractedFrames: (creationShot.imageVersions ?? []).flatMap(image => {
        const atMs = storyboardExtractedFrameTimeMs(image.prompt);
        return atMs == null ? [] : [{ id: `image-${image.id}`, imageId: image.id, imageUrl: image.imageUrl, atMs }];
      }),
    }];
  }), [creationShots, storyboardTimingRows]);
  const previousCreationShotsByNo = useMemo(() => {
    const byShotNo = new Map<number, CreationEditorShot[]>();
    const previous: CreationEditorShot[] = [];
    for (const shot of creationShots) {
      byShotNo.set(shot.shotNo, [...previous]);
      previous.push(shot);
    }
    return byShotNo;
  }, [creationShots]);
  const shouldShow =
    frames.length > 0 || isGeneratingScript || shots.length > 0 || latestScript;
  // 滚轮/触摸滑动是「我自己在翻表格」，跟随先让开；按下去点某一镜是
  // 明确要定位到它，立刻把宽限收回来，否则点完还得等两秒才滚过去。
  useEffect(() => {
    const scroller = boardScrollRef.current;
    if (!scroller) return;
    const holdAutoFollow = () => {
      manualBoardScrollUntilRef.current =
        Date.now() + MANUAL_BOARD_SCROLL_GRACE_MS;
    };
    const releaseAutoFollow = () => {
      manualBoardScrollUntilRef.current = 0;
    };
    scroller.addEventListener("wheel", holdAutoFollow, { passive: true });
    scroller.addEventListener("touchmove", holdAutoFollow, { passive: true });
    scroller.addEventListener("pointerdown", releaseAutoFollow);
    return () => {
      scroller.removeEventListener("wheel", holdAutoFollow);
      scroller.removeEventListener("touchmove", holdAutoFollow);
      scroller.removeEventListener("pointerdown", releaseAutoFollow);
    };
  }, [shouldShow, viewMode]);

  useStoryboardPlaybackFollow(
    viewMode === "full",
    boardTimeline,
    boardScrollRef,
    boardRef,
    manualBoardScrollUntilRef,
  );

  // 用户正按着时间线（点击、拖播放头、拖镜头）时，选中镜头或展开列的变化不能把视图拽走，
  // 否则落点或被拖的镜头会离开光标，整条剪辑栏横向跳一下。松手后再留一小段，等重渲染稳定。
  const trackPointerRef = useRef({ downAt: 0, releasedAt: 0, down: false });
  // 播放刚停（按空格）时播放头已经钉在中间，选中镜头的滚入视野不能在这一刻把视图拽回去。
  const playbackStoppedAtRef = useRef(0);
  const wasPlayingRef = useRef(false);
  const isBoardPlaying = Boolean(boardTimeline?.isPlaying);
  useLayoutEffect(() => {
    if (wasPlayingRef.current && !isBoardPlaying) playbackStoppedAtRef.current = Date.now();
    wasPlayingRef.current = isBoardPlaying;
  }, [isBoardPlaying]);
  const userHoldingTrack = () => {
    const state = trackPointerRef.current;
    const now = Date.now();
    if (now - playbackStoppedAtRef.current < 1500) return true;
    if (state.down) return now - state.downAt < 60_000;
    return now - state.releasedAt < 1500;
  };
  useEffect(() => {
    const onDown = (event: Event) => {
      const scroller = boardScrollRef.current;
      if (!scroller || !(event.target instanceof Node) || !scroller.contains(event.target)) return;
      trackPointerRef.current = { downAt: Date.now(), releasedAt: 0, down: true };
    };
    const onRelease = () => {
      const state = trackPointerRef.current;
      if (state.down) trackPointerRef.current = { ...state, down: false, releasedAt: Date.now() };
    };
    window.addEventListener("pointerdown", onDown, true);
    for (const type of ["pointerup", "pointercancel", "dragend", "drop"]) window.addEventListener(type, onRelease, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      for (const type of ["pointerup", "pointercancel", "dragend", "drop"]) window.removeEventListener(type, onRelease, true);
    };
  }, []);
  useEffect(() => {
    if (selectedShotNo == null || boardTimeline?.isPlaying) return;
    let nestedFrame = 0;
    const frame = window.requestAnimationFrame(() => {
      nestedFrame = window.requestAnimationFrame(() => {
        if (Date.now() < manualBoardScrollUntilRef.current || userHoldingTrack()) return;
        const target = boardRef.current?.querySelector<HTMLElement>(
          `[data-storyboard-shot-no="${selectedShotNo}"]`
        );
        if (viewMode === "full") {
          scrollElementHorizontallyIntoView(
            boardScrollRef.current,
            target ?? null,
            STORYBOARD_TRACK_HEADER_WIDTH
          );
          return;
        }
        target?.scrollIntoView({
          block: "nearest",
          inline: "nearest",
        });
      });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (nestedFrame) window.cancelAnimationFrame(nestedFrame);
    };
  }, [boardTimeline?.isPlaying, selectedShotNo, viewMode]);
  useEffect(() => {
    if (
      viewMode !== "full" ||
      selectedShotNo == null ||
      boardTimeline?.isPlaying ||
      typeof ResizeObserver === "undefined"
    ) {
      return;
    }
    const scroller = boardScrollRef.current;
    if (!scroller) return;
    let frame = 0;
    const keepSelectedShotVisible = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (Date.now() < manualBoardScrollUntilRef.current || userHoldingTrack()) return;
        const target = boardRef.current?.querySelector<HTMLElement>(
          `[data-storyboard-shot-no="${selectedShotNo}"]`
        );
        scrollElementHorizontallyIntoView(scroller, target ?? null, STORYBOARD_TRACK_HEADER_WIDTH);
      });
    };
    const observer = new ResizeObserver(keepSelectedShotVisible);
    observer.observe(scroller);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [boardTimeline?.isPlaying, selectedShotNo, shots.length, viewMode]);

  const stopStoryboardDragScroll = useCallback(() => {
    dragScrollClientYRef.current = null;
    dragScrollStartedAtRef.current = null;
    if (dragScrollFrameRef.current != null) {
      window.cancelAnimationFrame(dragScrollFrameRef.current);
      dragScrollFrameRef.current = null;
    }
  }, []);

  const tickStoryboardDragScroll = useCallback(() => {
    const clientY = dragScrollClientYRef.current;
    if (clientY == null) {
      dragScrollFrameRef.current = null;
      return;
    }
    const now = window.performance.now();
    const startedAt = dragScrollStartedAtRef.current ?? now;
    dragScrollStartedAtRef.current = startedAt;
    const delta = autoScrollElementAtPoint(
      boardScrollRef.current,
      clientY,
      storyboardDragScrollSpeedMultiplier(now - startedAt)
    );
    if (delta === 0) {
      dragScrollStartedAtRef.current = null;
      dragScrollFrameRef.current = null;
      return;
    }
    dragScrollFrameRef.current = window.requestAnimationFrame(
      tickStoryboardDragScroll
    );
  }, []);

  const startStoryboardDragScroll = useCallback(
    (clientY: number) => {
      dragScrollClientYRef.current = clientY;
      if (dragScrollFrameRef.current == null) {
        dragScrollFrameRef.current = window.requestAnimationFrame(
          tickStoryboardDragScroll
        );
      }
    },
    [tickStoryboardDragScroll]
  );

  useEffect(() => stopStoryboardDragScroll, [stopStoryboardDragScroll]);

  const preparingVideo = useRef(new Set<string>());
  const [preparingVideoShots, setPreparingVideoShots] = useState<number[]>([]);
  const videoScope = useRef(0);
  const videoScopeKey = `${storyId}:${creationShots.map(shot => shot.stableShotId ?? shot.shotNo).join(",")}`;
  useEffect(() => { setPreparingVideoShots([]); return () => { videoScope.current += 1; preparingVideo.current.clear(); }; }, [videoScopeKey]);

  if (!shouldShow) return null;

  const labelForShotNo = (shotNo: number) =>
    displayShotCode(shots.find(shot => shot.shotNo === shotNo) ?? { shotNo });

  const openShotEditor = (shotNo: number) => {
    onSelectShot?.(shotNo);
    setViewMode("full");
  };

  const resolveGenerationContinuity = async (input: {
    shot: StoryShot;
    creationShot: CreationEditorShot;
    renderKind: "image" | "video";
  }): Promise<StoryboardContinuityResolution> => {
    const persistedReference = storyboardCharacterContinuityReference(
      input.creationShot.generationParams
    );
    const creationShotIdentity =
      input.creationShot.stableShotId ??
      input.creationShot.shotIdentity ??
      null;
    const currentIndex = creationShots.findIndex(candidate => {
      const candidateIdentity =
        candidate.stableShotId ?? candidate.shotIdentity ?? null;
      return creationShotIdentity
        ? candidateIdentity === creationShotIdentity
        : candidate === input.creationShot;
    });
    const previousShotWithImage =
      currentIndex > 0
        ? [...creationShots.slice(0, currentIndex)]
            .reverse()
            .find(candidate => Boolean(candidate.imageUrl))
        : undefined;
    const usingPreviousShotFallback =
      !persistedReference &&
      !continuityAnchor &&
      Boolean(previousShotWithImage?.imageUrl);
    const referenceAnchor =
      persistedReference ??
      continuityAnchor ??
      (previousShotWithImage?.imageUrl
        ? {
            label: `${displayShotCode(previousShotWithImage)} 人物版本`,
            imageUrl: previousShotWithImage.imageUrl,
          }
        : null);
    if (!referenceAnchor?.imageUrl) return undefined;
    const frameImages = storyboardShotFrameImages(input.creationShot);
    const options = storyboardContinuityOptions({
      anchor: referenceAnchor,
      frames: frameImages,
      currentImageId: input.creationShot.imageId,
    });
    const anchorOption = options.find(option => option.kind === "anchor");
    if (!anchorOption) return undefined;
    if (
      input.creationShot.imageId == null ||
      !input.creationShot.imageUrl ||
      input.creationShot.imageUrl === referenceAnchor.imageUrl
    ) {
      return anchorOption;
    }
    if (
      persistedReference &&
      storyboardCharacterContinuityMatchesTarget(
        input.creationShot.generationParams,
        {
          imageId: input.creationShot.imageId,
          imageUrl: input.creationShot.imageUrl,
        }
      )
    ) {
      return anchorOption;
    }
    if (!onAnalyzeShotConsistency) return anchorOption;

    const cacheKey = JSON.stringify([
      referenceAnchor.imageUrl,
      input.creationShot.imageId,
      input.creationShot.imageUrl,
    ]);
    let analysisPromise = continuityAnalysisCacheRef.current.get(cacheKey);
    try {
      if (!analysisPromise) {
        analysisPromise = onAnalyzeShotConsistency({
          anchorImageUrl: referenceAnchor.imageUrl,
          targetImage: {
            imageId: input.creationShot.imageId,
            imageUrl: input.creationShot.imageUrl,
            shotNo: displayShotCode(input.shot),
          },
        });
        continuityAnalysisCacheRef.current.set(cacheKey, analysisPromise);
        void analysisPromise.catch(() => {
          if (
            continuityAnalysisCacheRef.current.get(cacheKey) === analysisPromise
          ) {
            continuityAnalysisCacheRef.current.delete(cacheKey);
          }
        });
      }
      const analysis = await withStoryboardPreflightTimeout(analysisPromise);
      if (analysis.status !== "ok") {
        toast.info("人物一致性暂时无法自动判断，本次仍按人物基准约束");
        return anchorOption;
      }
      const finding =
        analysis.findings.find(
          candidate => candidate.imageId === input.creationShot.imageId
        ) ?? analysis.findings[0];
      if (finding?.verdict === "unknown" && usingPreviousShotFallback) {
        return undefined;
      }
      const mismatches = characterContinuityMismatches(finding);
      if (mismatches.length === 0) return anchorOption;
      const conversation = storyId ? askMediaChatConfirmation({ storyId, kind: "continuity",
        text: `${displayShotCode(input.shot)} 的人物外观与已选基准有差异。继续沿用「${anchorOption.label}」生成吗？回复“确认”继续，或回复“取消”后描述你想更换的基准。` }) : null;
      if (conversation) return await conversation ? anchorOption : null;
      return requestContinuityChoice({
        shotLabel: displayShotCode(input.shot),
        renderKind: input.renderKind,
        options,
        mismatches,
      });
    } catch (error) {
      if (error instanceof StoryboardPreflightTimeout) {
        // Do not advance to confirmation or submit a video when preflight hangs.
        if (continuityAnalysisCacheRef.current.get(cacheKey) === analysisPromise) {
          continuityAnalysisCacheRef.current.delete(cacheKey);
        }
        toast.error(_ui("人物检查超时，请稍后重试；本次未提交视频生成。"));
        return STORYBOARD_CONTINUITY_REQUEST_INTERRUPTED;
      }
      console.warn("[storyboard-continuity] preflight failed", error);
      toast.info("人物一致性检查未完成，本次仍按人物基准约束");
      return anchorOption;
    }
  };

  const insertShotAfter = async (
    shotNo: number,
    stableShotId?: string | null
  ) => {
    if (!onInsertShotAfter || insertingAfterShotNo != null || deletingShotId)
      return;
    setInsertingAfterShotNo(shotNo);
    try {
      await onInsertShotAfter(shotNo, stableShotId);
      toast.success(`已在 ${labelForShotNo(shotNo)} 后添加镜头`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "添加镜头失败，请稍后再试"
      );
    } finally {
      setInsertingAfterShotNo(null);
    }
  };

  const deleteShot = async (shotNo: number, stableShotId?: string | null) => {
    if (!onDeleteShot || deletingShotId || insertingAfterShotNo != null) return;
    if (shots.length <= 1) {
      toast.error("至少保留一个镜头");
      return;
    }
    const label = labelForShotNo(shotNo);
    // 不使用 window.confirm：剪辑台嵌入式页面中的原生确认框会阻塞渲染，
    // 用户看不到确认按钮，最终表现为点击删除没有反应。删除前的最后一道
    // 业务保护仍由服务端的“至少保留一个镜头”校验负责。
    const shotId = stableShotId ?? `shot-${shotNo}`;
    setDeletingShotId(shotId);
    try {
      await onDeleteShot(shotNo, stableShotId);
      toast.success(`已删除 ${label}`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "删除镜头失败，请稍后再试"
      );
    } finally {
      setDeletingShotId(null);
    }
  };

  // 剪辑行右键菜单里的「加一镜 / 删掉这一镜」，复用镜头行上那两个按钮的逻辑。
  // 增删镜头认的是 storyShotInsertIdentity，跟时间线用的 stableShotId 不是一个，
  // 所以这里按镜号回查一次。
  // 不 memo：insertShotAfter / deleteShot 闭包里读的是本次渲染的进行中状态，
  // 缓存住反而会拿到过期的守卫值。
  const storyboardEditShotActions: StoryboardEditShotActions = (() => {
    const insertIdentityByShotNo = new Map(shots.map((shot, index) => [shot.shotNo, storyShotInsertIdentity(shot, index)]));
    return {
      onInsertShotAfter: onInsertShotAfter ? (input: { shotNo: number }) => insertShotAfter(input.shotNo, insertIdentityByShotNo.get(input.shotNo)) : undefined,
      onDeleteShot: onDeleteShot ? (input: { shotNo: number }) => deleteShot(input.shotNo, insertIdentityByShotNo.get(input.shotNo)) : undefined,
      onUpdateShotFields,
    };
  })();

  const importLocalMediaToShot = async (input: {
    shot: StoryShot;
    stableShotId: string;
    shotTimelineId: string;
    isOnTimeline: boolean;
    files: File[];
  }) => {
    if (!onImportStoryMaterial) return;
    if (importingMediaShotId) {
      toast.info("上一个本地素材仍在导入");
      return;
    }
    const label = displayShotCode(input.shot);
    setImportingMediaShotId(input.stableShotId);
    onSelectShot?.(input.shot.shotNo);
    try {
      const result = await importStoryboardMediaFiles({
        files: input.files,
        stableShotId: input.stableShotId,
        note: `${label} 表格拖入`,
        importMaterial: onImportStoryMaterial,
        adoptVideoTake: onAdoptVideoTake,
      });
      const creationShot = creationShotByNo.get(input.shot.shotNo);
      let lockedStartEndFrames = false;
      if (result.images.length > 0 && creationShot && onUpdateShotFields) {
        const existingFrames = storyboardShotFrameImages(creationShot);
        const importedFrames = result.images.map(image => ({
          id: image.imageId,
          imageUrl: image.imageUrl,
        }));
        const orderedFrames =
          importedFrames.length >= 2
            ? importedFrames
            : [...existingFrames, ...importedFrames];
        const generationParams = storyboardStartEndGenerationParams(
          creationShot.generationParams,
          orderedFrames,
          creationShot.durationMs
        );
        if (generationParams) {
          await onUpdateShotFields(input.stableShotId, { generationParams });
          lockedStartEndFrames = true;
        }
      }
      if (!input.isOnTimeline && onAddShotToTimeline) {
        onAddShotToTimeline(input.shot.shotNo, input.shotTimelineId);
      }
      const imported = [
        result.imageCount > 0 ? `${result.imageCount} 张图片` : null,
        result.videoCount > 0 ? `${result.videoCount} 条视频` : null,
      ]
        .filter(Boolean)
        .join("、");
      const outcomes = [
        result.imageCount > 0 ? "图片已设为主图" : null,
        lockedStartEndFrames ? "首尾帧已按素材顺序锁定" : null,
        result.adoptedVideoCount > 0 ? "视频已进入动态分镜" : null,
        result.videoCount > result.adoptedVideoCount
          ? "视频已保存为候选 Take"
          : null,
      ]
        .filter(Boolean)
        .join("，");
      toast.success(`${label} 已导入 ${imported}；${outcomes}`);
      if (result.rejected.length > 0) {
        toast.info(`另有 ${result.rejected.length} 个文件未导入`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "素材导入失败");
    } finally {
      setImportingMediaShotId(null);
      setLocalMediaDropTargetId(null);
    }
  };

  const moveStoryboardImageToShot = async (input: {
    imageId: number;
    sourceStableShotId: string;
    sourceShotNo: number;
    targetShot: StoryShot;
    targetStableShotId: string;
  }) => {
    if (!onMoveStoryImage) return;
    if (input.sourceStableShotId === input.targetStableShotId) {
      toast.info("这个画面已经在当前镜头");
      return;
    }
    if (movingImageId != null) {
      toast.info("上一个画面仍在移动");
      return;
    }
    const sourceShot =
      creationShots.find(
        shot =>
          shot.stableShotId === input.sourceStableShotId ||
          shot.shotIdentity === input.sourceStableShotId
      ) ?? creationShotByNo.get(input.sourceShotNo);
    const targetShot = creationShotByNo.get(input.targetShot.shotNo);
    const frameOrders =
      sourceShot &&
      storyboardFrameOrdersAfterMove(
        storyboardShotFrameImages(sourceShot),
        targetShot ? storyboardShotFrameImages(targetShot) : [],
        input.imageId
      );
    setMovingImageId(input.imageId);
    onSelectShot?.(input.targetShot.shotNo);
    try {
      await onMoveStoryImage({
        imageId: input.imageId,
        targetStableShotId: input.targetStableShotId,
      });
      setSelectedStoryboardMedia(current => {
        if (
          !isStoryboardMediaSelected(current, {
            shotIdentity: input.sourceStableShotId,
            kind: "image",
            id: input.imageId,
          })
        ) {
          return current;
        }
        return storyboardMediaSelection({
          shotIdentity: input.targetStableShotId,
          kind: "image",
          id: input.imageId,
        });
      });
      if (frameOrders && onUpdateShotFields) {
        await onUpdateShotFields(input.sourceStableShotId, {
          generationParams: storyboardFrameOrderGenerationParams(
            sourceShot.generationParams,
            frameOrders.sourceImages,
            sourceShot.durationMs
          ),
        });
        await onUpdateShotFields(input.targetStableShotId, {
          generationParams: storyboardFrameOrderGenerationParams(
            targetShot?.generationParams,
            frameOrders.targetImages,
            targetShot?.durationMs
          ),
        });
      }
      toast.success(
        `已把图片 #${input.imageId} 移到 ${displayShotCode(input.targetShot)}`
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "画面移动失败，请稍后再试"
      );
    } finally {
      setMovingImageId(null);
      setImageFrameDropTargetId(null);
    }
  };

  const setStoryboardFrameRole = async (input: {
    shot: StoryShot;
    creationShot: CreationEditorShot;
    stableShotId: string;
    frameImages: Array<Pick<CreationEditorImage, "id" | "imageUrl">>;
    imageId: number;
    role: StoryboardFrameRole;
  }) => {
    if (!onUpdateShotFields || updatingFrameImageId != null) return;
    setUpdatingFrameImageId(input.imageId);
    onSelectShot?.(input.shot.shotNo);
    try {
      const generationParams = storyboardFrameRoleGenerationParams(
        input.creationShot.generationParams,
        input.frameImages,
        input.imageId,
        input.role,
        input.creationShot.durationMs
      );
      await onUpdateShotFields(input.stableShotId, { generationParams });
      const roleLabel =
        input.role === "first"
          ? "首帧"
          : input.role === "last"
            ? "尾帧"
            : "中间参考";
      toast.success(`图片 #${input.imageId} 已设为${roleLabel}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "画面角色保存失败");
    } finally {
      setUpdatingFrameImageId(null);
    }
  };

  const deleteStoryboardFrame = async (input: {
    shot: StoryShot;
    creationShot: CreationEditorShot;
    stableShotId: string;
    frameImages: Array<Pick<CreationEditorImage, "id" | "imageUrl">>;
    imageId: number;
  }) => {
    if (
      !onDeleteStoryImage ||
      !onUpdateShotFields ||
      updatingFrameImageId != null
    )
      return;
    setUpdatingFrameImageId(input.imageId);
    onSelectShot?.(input.shot.shotNo);
    try {
      const generationParams = storyboardFrameParamsAfterDelete(
        input.creationShot.generationParams,
        input.frameImages,
        input.imageId,
        input.creationShot.durationMs
      );
      await onUpdateShotFields(input.stableShotId, { generationParams });
      const image = input.creationShot.imageVersions?.find(item => item.id === input.imageId);
      if (shouldDetachStoryboardImage(image, input.stableShotId)) {
        await onDeleteStoryImage(input.imageId);
      }
      setSelectedStoryboardMedia(current => {
        if (!current || current.shotIdentity !== input.stableShotId) {
          return current;
        }
        const deletedImageId = String(input.imageId);
        if (current.kind === "image" && current.id === deletedImageId) {
          return null;
        }
        if (
          current.kind === "candidate" &&
          current.id.startsWith(`${deletedImageId}:`)
        ) {
          return null;
        }
        return current;
      });
      if (
        previewMedia?.kind === "image" &&
        input.frameImages.find(
          frame =>
            frame.id === input.imageId && frame.imageUrl === previewMedia.url
        )
      ) {
        setPreviewMedia(null);
      }
      toast.success(`图片 #${input.imageId} 已从镜头移除，原图保留在仓库`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "图片删除失败");
    } finally {
      setUpdatingFrameImageId(null);
    }
  };

  const shotMediaDropHandlers = (
    shot: StoryShot,
    stableShotId: string | null | undefined,
    shotTimelineId: string,
    isOnTimeline: boolean
  ) => {
    if (!stableShotId) return {};
    const isImageFrameDrag = (event: DragEvent<HTMLElement>) =>
      hasStoryboardImageDragPayload(event.dataTransfer);
    const isVideoTakeDrag = (event: DragEvent<HTMLElement>) =>
      hasVideoTakeDragPayload(event.dataTransfer);
    const isLocalMediaDrag = (event: DragEvent<HTMLElement>) =>
      Array.from(event.dataTransfer.types).includes("Files");
    return {
      onDragEnter: (event: DragEvent<HTMLElement>) => {
        const localMedia = isLocalMediaDrag(event);
        const imageFrame = isImageFrameDrag(event);
        const videoTake = isVideoTakeDrag(event);
        if (
          (!localMedia || !onImportStoryMaterial) &&
          (!imageFrame || !onMoveStoryImage) &&
          (!videoTake || !onMoveVideoTake)
        ) {
          return;
        }
        event.preventDefault();
        if (localMedia) setLocalMediaDropTargetId(stableShotId);
        if (imageFrame) setImageFrameDropTargetId(stableShotId);
        if (videoTake) setVideoTakeDropTargetId(stableShotId);
      },
      onDragOver: (event: DragEvent<HTMLElement>) => {
        const localMedia = isLocalMediaDrag(event);
        const imageFrame = isImageFrameDrag(event);
        const videoTake = isVideoTakeDrag(event);
        if (
          (!localMedia || !onImportStoryMaterial) &&
          (!imageFrame || !onMoveStoryImage) &&
          (!videoTake || !onMoveVideoTake)
        ) {
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = localMedia ? "copy" : "move";
        startStoryboardDragScroll(event.clientY);
        autoScrollElementHorizontallyAtPoint(
          boardScrollRef.current,
          event.clientX
        );
        if (localMedia) setLocalMediaDropTargetId(stableShotId);
        if (imageFrame) setImageFrameDropTargetId(stableShotId);
        if (videoTake) setVideoTakeDropTargetId(stableShotId);
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        const nextTarget = event.relatedTarget;
        if (
          nextTarget instanceof Node &&
          event.currentTarget.contains(nextTarget)
        ) {
          return;
        }
        setVideoTakeDropTargetId(current =>
          current === stableShotId ? null : current
        );
        setImageFrameDropTargetId(current =>
          current === stableShotId ? null : current
        );
        setLocalMediaDropTargetId(current =>
          current === stableShotId ? null : current
        );
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        const localMedia = isLocalMediaDrag(event);
        const imageFrame = isImageFrameDrag(event);
        const videoTake = isVideoTakeDrag(event);
        if (
          (!localMedia || !onImportStoryMaterial) &&
          (!imageFrame || !onMoveStoryImage) &&
          (!videoTake || !onMoveVideoTake)
        ) {
          return;
        }
        event.preventDefault();
        // stopPropagation 会拦住看板容器上的 onDrop={stopStoryboardDragScroll}，
        // 这里必须自己停掉拖拽自动滚动，否则循环带着最后的坐标一路滚到底。
        event.stopPropagation();
        stopStoryboardDragScroll();
        setVideoTakeDropTargetId(null);
        setImageFrameDropTargetId(null);
        setLocalMediaDropTargetId(null);
        if (localMedia) {
          const files = Array.from(event.dataTransfer.files);
          void importLocalMediaToShot({
            shot,
            stableShotId,
            shotTimelineId,
            isOnTimeline,
            files,
          });
          return;
        }
        if (imageFrame) {
          const payload = readStoryboardImageDragPayload(event.dataTransfer);
          if (!payload) return;
          void moveStoryboardImageToShot({
            ...payload,
            targetShot: shot,
            targetStableShotId: stableShotId,
          });
          return;
        }
        const payload = readVideoTakeDragPayload(event.dataTransfer);
        if (!payload || !onMoveVideoTake) return;
        if (payload.sourceStableShotId === stableShotId) {
          toast.info("这个 Take 已经在当前镜头下");
          return;
        }
        setMovingVideoTakeId(payload.takeId);
        void onMoveVideoTake({
          takeId: payload.takeId,
          targetStableShotId: stableShotId,
        })
          .then(() => {
            setSelectedStoryboardMedia(current => {
              if (
                !isStoryboardMediaSelected(current, {
                  shotIdentity: payload.sourceStableShotId,
                  kind: "video",
                  id: `take-${payload.takeId}`,
                })
              ) {
                return current;
              }
              return storyboardMediaSelection({
                shotIdentity: stableShotId,
                kind: "video",
                id: `take-${payload.takeId}`,
              });
            });
            onSelectShot?.(shot.shotNo);
            const shotLabel = displayShotCode(shot);
            toast.success(`已移动 Take ${payload.takeId} 到 ${shotLabel}`);
          })
          .catch(error => {
            toast.error(
              error instanceof Error ? error.message : "视频 Take 移动失败"
            );
          })
          .finally(() => setMovingVideoTakeId(null));
      },
    };
  };

  const { tracks: collaborationTracks, syncFailed: collaborationSyncFailed } = useCollaborationVideoTracks(storyId, Boolean(shouldShow && boardTimeline && (presentation === "manuscript" || viewMode === "full")));
  const matrixShotColumnWidth = embeddedEditorMode ? 196 : 248;
  const [boardAvailableWidth, setBoardAvailableWidth] = useState(720);
  useLayoutEffect(() => {
    const scroller = presentation === "manuscript" ? boardRef.current : boardScrollRef.current;
    if (!scroller) return;
    const measure = () => setBoardAvailableWidth(Math.max(1, scroller.clientWidth - STORYBOARD_TRACK_HEADER_WIDTH));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [viewMode, shots.length, presentation]);
  // 简化显示里时间条总宽 = 镜头数 × 72 + 展开列多出的宽度。播放头落在空档时如果不展开任何一列，
  // 总宽会少 124 像素，点击按旧宽度换算、落点后宽度变回来，播放头就偏离光标。空档时保持上一个展开的镜头。
  const lastExpandedShotNoRef = useRef<number | null>(null);
  const winnerShotNo = simplifiedDisplay
    ? storyboardTimingWinnerAt(storyboardTimingRows, boardTimeline?.playheadMs ?? 0, boardTimeline?.visualLayerState?.hidden)?.shotNo ?? null
    : null;
  if (winnerShotNo != null) lastExpandedShotNoRef.current = winnerShotNo;
  const expandedShotNo = simplifiedDisplay
    ? winnerShotNo ??
      (shots.some(shot => shot.shotNo === lastExpandedShotNoRef.current) ? lastExpandedShotNoRef.current : shots[0]?.shotNo ?? null)
    : compactExpandedShotNo;
  const {
    viewport: zoomedStoryboardViewport,
    scale: timelineScale,
    setScale: setTimelineScale,
  } = useStoryboardTimelineViewport(storyboardTimelineDurationMs, boardAvailableWidth);
  // Compact information columns are a reading view; the editable time strip
  // remains proportional and fits their combined width.
  const storyboardViewport = useMemo(() => presentation === "manuscript"
    ? storyboardZoomViewport(storyboardTimelineDurationMs, boardAvailableWidth, 0)
    : simplifiedDisplay
    ? storyboardZoomViewport(storyboardTimelineDurationMs,
        Math.max(1, shots.length * 72 + (expandedShotNo == null ? 0 : matrixShotColumnWidth - 72)), 0)
    : zoomedStoryboardViewport,
    [presentation, boardAvailableWidth, simplifiedDisplay, storyboardTimelineDurationMs, shots.length, expandedShotNo, matrixShotColumnWidth, zoomedStoryboardViewport]);
  useStoryboardViewportGestures({
    scroller: boardScrollRef,
    scope: storyId,
    enabled: Boolean(shouldShow && shots.length && viewMode === "full" && presentation !== "manuscript"),
    blocked: Boolean(shotTimingPreview),
    viewport: storyboardViewport,
    availableWidth: boardAvailableWidth,
    headerWidth: STORYBOARD_TRACK_HEADER_WIDTH,
    onZoom: next => { setTimelineScale(next); setCompactShots(false); setSimplifiedDisplay(false); },
    onInteraction: () => { manualBoardScrollUntilRef.current = Date.now() + MANUAL_BOARD_SCROLL_GRACE_MS; },
  });
  // 滑块和 ± 缩放：以播放头（不在视野里就以视野中心）为锚，缩放前后它在屏幕上的位置不变。
  // 捏合手势自己有锚点；这里没有的话 scrollLeft 不动、总宽变化，视野会飘到完全别的时间。
  const zoomAnchorRef = useRef<{ scale: number; timeSec: number; x: number } | null>(null);
  const changeTimelineScale = (next: number) => {
    const scroller = boardScrollRef.current;
    const from = storyboardViewport;
    const nextViewport = storyboardZoomViewport(from.totalMs, boardAvailableWidth, next);
    if (scroller && next > 0 && from.scale > 0) {
      const visibleWidth = Math.max(1, scroller.clientWidth - STORYBOARD_TRACK_HEADER_WIDTH);
      const playheadMs = boardTimeline?.playheadMs ?? 0;
      const playheadX = (playheadMs / 1000) * from.scale - scroller.scrollLeft;
      const x = playheadX >= 0 && playheadX <= visibleWidth ? playheadX : visibleWidth / 2;
      zoomAnchorRef.current = { scale: nextViewport.scale, timeSec: (scroller.scrollLeft + x) / from.scale, x };
    } else {
      zoomAnchorRef.current = null;
    }
    setTimelineScale(next);
    setCompactShots(false);
    setSimplifiedDisplay(false);
    if (next === 0 && scroller) scroller.scrollLeft = 0;
  };
  useLayoutEffect(() => {
    const target = zoomAnchorRef.current;
    const scroller = boardScrollRef.current;
    if (!target || !scroller || Math.abs(target.scale - storyboardViewport.scale) > 1e-6) return;
    scroller.scrollLeft = Math.max(0, target.timeSec * target.scale - target.x);
    zoomAnchorRef.current = null;
  }, [storyboardViewport.scale]);
  // 编辑视图里点到时间轴任何位置（空轨道、片段、字幕、音频、剧情带），播放头都落到这一点。
  const clickSeekLive = useRef({ viewport: storyboardViewport, onSeek: boardTimeline?.onSeek, blocked: Boolean(shotTimingPreview) });
  clickSeekLive.current = { viewport: storyboardViewport, onSeek: boardTimeline?.onSeek, blocked: Boolean(shotTimingPreview) };
  const clickSeekEnabled = Boolean(shouldShow && shots.length && viewMode === "full" && presentation === "editing" && boardTimeline?.onSeek);
  useLayoutEffect(() => {
    const element = boardScrollRef.current;
    if (!clickSeekEnabled || !element) return;
    return bindStoryboardClickToSeek(element, {
      contentLeft: () => element.getBoundingClientRect().left + STORYBOARD_TRACK_HEADER_WIDTH - element.scrollLeft,
      viewport: () => clickSeekLive.current.viewport,
      blocked: () => clickSeekLive.current.blocked,
      onSeek: ms => clickSeekLive.current.onSeek?.(ms),
    });
  }, [clickSeekEnabled, storyId]);
  useLayoutEffect(() => {
    // 播放时由 useStoryboardPlaybackFollow 把播放头钉在中间，这里不能再拽一次。
    if (!simplifiedDisplay || expandedShotNo == null || boardTimeline?.isPlaying) return;
    if (userHoldingTrack()) return;
    const scroller = boardScrollRef.current;
    const header = scroller?.querySelector<HTMLElement>(`[data-storyboard-shot-no="${expandedShotNo}"]`);
    if (!scroller || !header) return;
    const bounds = scroller.getBoundingClientRect();
    const cell = header.getBoundingClientRect();
    if (cell.left < bounds.left + STORYBOARD_TRACK_HEADER_WIDTH) scroller.scrollLeft += cell.left - bounds.left - STORYBOARD_TRACK_HEADER_WIDTH;
    else if (cell.right > bounds.right) scroller.scrollLeft += cell.right - bounds.right;
  }, [simplifiedDisplay, expandedShotNo, boardTimeline?.isPlaying]);
  const matrixShotEntries = useMemo(() => {
    const entries = shots.map((shot, originalIndex) => ({
      shot,
      originalIndex,
      stableShotId:
        storyShotInsertIdentity(shot, originalIndex) ??
        `story-shot-${originalIndex}`,
    }));
    return buildStoryboardMatrixLayout({
      entries,
      timings: storyboardTimingRows.map(timing => ({
        stableShotId: timing.stableShotId,
        startFrame: timing.startFrame,
        endFrame: timing.startFrame + timing.durationFrames,
      })),
      pixelsPerFrame: framePx(storyboardViewport),
      // 总宽来自时间视口，不再是「镜头数 × 固定列宽」。
      targetWidth: storyboardViewport.contentWidth,
    });
  }, [shots, storyboardTimingRows, storyboardViewport]);
  const hasMatrixLeadingGap = matrixShotEntries.leadingWidth > 0;
  const matrixColumnSpan =
    matrixShotEntries.entries.length + (hasMatrixLeadingGap ? 1 : 0);
  const matrixGridTemplateColumns = useMemo(() => {
    const leadingGap = hasMatrixLeadingGap
      ? `${Math.max(1, matrixShotEntries.leadingWidth)}px `
      : "";
    if (renderCompactShots) {
      return `${STORYBOARD_TRACK_HEADER_WIDTH}px ${leadingGap}${matrixShotEntries.entries
        .map(({ shot }) =>
          shot.shotNo === expandedShotNo
            ? `${matrixShotColumnWidth}px`
            : "72px"
        )
        .join(" ")}`;
    }
    return `${STORYBOARD_TRACK_HEADER_WIDTH}px ${leadingGap}${matrixShotEntries.widths
      .map(width => `${Math.max(1, width)}px`)
      .join(" ")}`;
  }, [
    expandedShotNo,
    hasMatrixLeadingGap,
    matrixShotEntries,
    matrixShotColumnWidth,
    renderCompactShots,
  ]);
  const openShot = selectEditionShot(editionSource ? boardTimeline : undefined, storyboardTimingRows, onSelectShot);
  const selectMatrixShot = (shotNo: number | null, fromTimeline = false) => {
    if (shotNo == null) {
      setCompactExpandedShotNo(null);
      onSelectShot?.(null);
      return;
    }
    const entryIndex = matrixShotEntries.entries.findIndex(
      entry => entry.shot.shotNo === shotNo
    );
    const alignedWidth = matrixShotEntries.widths[entryIndex] ?? 0;
    if (
      compactShots ||
      shouldCompactStoryboardMatrixForShot(alignedWidth, matrixShotColumnWidth)
    ) {
      setCompactShots(true);
      setCompactExpandedShotNo(shotNo);
    }
    if (fromTimeline) onSelectShot?.(shotNo);
    else openShot(shotNo);
  };

  const showImageHoverPreview = (
    event: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>,
    imageUrl: string,
    label: string,
    cropStyle?: CSSProperties
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const previewSize = 280;
    const gutter = 12;
    const left = Math.max(
      gutter,
      Math.min(
        window.innerWidth - previewSize - gutter,
        rect.left + rect.width / 2 - previewSize / 2
      )
    );
    const top =
      rect.top - previewSize - gutter >= gutter
        ? rect.top - previewSize - gutter
        : Math.min(
            window.innerHeight - previewSize - gutter,
            rect.bottom + gutter
          );
    setHoveredImagePreview({
      imageUrl,
      label,
      left,
      top,
      cropStyle,
    });
  };

  // Hover 预览是辅助信息，不应在焦点切换、滚动或窗口失焦后继续遮挡编辑器。
  useEffect(() => {
    if (!hoveredImagePreview) return;
    const clearHoverPreview = () => setHoveredImagePreview(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      clearHoverPreview();
    };
    document.addEventListener("pointerdown", clearHoverPreview, true);
    window.addEventListener("scroll", clearHoverPreview, true);
    window.addEventListener("blur", clearHoverPreview);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", clearHoverPreview, true);
      window.removeEventListener("scroll", clearHoverPreview, true);
      window.removeEventListener("blur", clearHoverPreview);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [hoveredImagePreview]);

  /** 把用户在指令里点名的图片编号翻成真正的参考图。 */
  const instructionNamedImageReferences = (ids: readonly number[]) => {
    if (ids.length === 0) return [];
    const byId = new Map<
      number,
      { imageUrl: string; cueCode: string | null; shotNo: number }
    >();
    for (const shot of creationShots) {
      for (const frame of storyboardShotFrameImages(shot)) {
        if (!byId.has(frame.id)) {
          byId.set(frame.id, {
            imageUrl: frame.imageUrl,
            cueCode: shot.cueCode ?? null,
            shotNo: shot.shotNo,
          });
        }
      }
    }
    return ids.flatMap(id => {
      const found = byId.get(id);
      return found
        ? [
            {
              imageUrl: found.imageUrl,
              source: "instruction" as const,
              cueCode: found.cueCode,
              shotNo: found.shotNo,
              imageId: id,
            },
          ]
        : [];
    });
  };

  const resolvePersistedNeighborImageReferences = async (
    creationShot: CreationEditorShot
  ) => {
    const currentIdentity =
      creationShot.stableShotId ?? creationShot.shotIdentity ?? null;
    const currentIndex = creationShots.findIndex(
      candidate =>
        candidate === creationShot ||
        (currentIdentity != null &&
          (candidate.stableShotId ?? candidate.shotIdentity) ===
            currentIdentity)
    );
    if (currentIndex < 0) return null;

    let generationParams: Record<string, unknown>;
    try {
      const parsed = creationShot.generationParams
        ? JSON.parse(creationShot.generationParams)
        : {};
      generationParams =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
    } catch {
      return null;
    }
    const frameSources =
      generationParams.startEndFrameSources &&
      typeof generationParams.startEndFrameSources === "object" &&
      !Array.isArray(generationParams.startEndFrameSources)
        ? (generationParams.startEndFrameSources as Record<string, unknown>)
        : null;
    const firstSource =
      frameSources?.first &&
      typeof frameSources.first === "object" &&
      !Array.isArray(frameSources.first)
        ? (frameSources.first as Record<string, unknown>)
        : null;
    const lastSource =
      frameSources?.last &&
      typeof frameSources.last === "object" &&
      !Array.isArray(frameSources.last)
        ? (frameSources.last as Record<string, unknown>)
        : null;
    const parsedConfig = parseStartEndVideoConfig(generationParams);
    const firstFrameImageId =
      (Number.isInteger(firstSource?.imageId)
        ? Number(firstSource?.imageId)
        : null) ?? parsedConfig?.firstFrameImageId;
    const lastFrameImageId =
      (Number.isInteger(lastSource?.imageId)
        ? Number(lastSource?.imageId)
        : null) ?? parsedConfig?.lastFrameImageId;
    if (
      firstFrameImageId == null ||
      lastFrameImageId == null ||
      frameSources?.policyVersion !== "neighbor-boundary-frames/v1"
    ) {
      return null;
    }

    const resolveBoundary = async (
      boundary: "first" | "last",
      source: "previous-last" | "next-first"
    ) => {
      const sourceConfig =
        frameSources[boundary] &&
        typeof frameSources[boundary] === "object" &&
        !Array.isArray(frameSources[boundary])
          ? (frameSources[boundary] as Record<string, unknown>)
          : null;
      const configuredImageId =
        boundary === "first" ? firstFrameImageId : lastFrameImageId;
      const expectedSource =
        boundary === "first" ? "previous-last" : "next-first";
      if (sourceConfig?.source !== expectedSource) return null;
      const neighborBoundary: "first" | "last" =
        source === "previous-last" ? "last" : "first";

      const configuredStableShotId =
        typeof sourceConfig.stableShotId === "string"
          ? sourceConfig.stableShotId
          : null;
      const candidates =
        boundary === "first"
          ? [...creationShots.slice(0, currentIndex)].reverse()
          : creationShots.slice(currentIndex + 1);
      const neighbor =
        candidates.find(candidate => {
          const identity =
            candidate.stableShotId ?? candidate.shotIdentity ?? null;
          return (
            configuredStableShotId == null ||
            identity === configuredStableShotId
          );
        }) ?? null;
      if (!neighbor) return null;

      const existing = storyboardShotFrameImages(neighbor).find(
        image => image.id === configuredImageId && Boolean(image.imageUrl)
      );
      if (existing) {
        return {
          imageId: existing.id,
          imageUrl: existing.imageUrl,
          source,
          cueCode: neighbor.cueCode?.trim() || null,
          shotNo: neighbor.shotNo,
        };
      }

      const take = neighbor.selectedVideoTake;
      const stableShotId =
        neighbor.stableShotId ?? neighbor.shotIdentity ?? null;
      if (
        !take ||
        take.status !== "available" ||
        !take.videoUrl ||
        !stableShotId ||
        !onImportStoryMaterial
      ) {
        return null;
      }
      const selectedRange =
        take.selectedRangeId == null
          ? null
          : (take.ranges.find(range => range.id === take.selectedRangeId) ??
            null);
      const startSec = selectedRange?.startSec ?? 0;
      const endSec =
        selectedRange?.endSec ??
        (typeof take.durationSec === "number" ? take.durationSec : null);
      if (endSec == null || endSec <= startSec) return null;
      const atSec =
        neighborBoundary === "first"
          ? startSec
          : Math.max(startSec, endSec - 1 / 30);
      const rangeQuery =
        selectedRange == null ? "" : `&rangeId=${selectedRange.id}`;
      const response = await fetch(
        `/api/video-frames/${take.id}?atSec=${atSec.toFixed(3)}${rangeQuery}`
      );
      if (!response.ok) {
        throw new Error(
          `${displayShotCode(neighbor)} 的${neighborBoundary === "first" ? "首帧" : "尾帧"}提取失败`
        );
      }
      const frameBlob = await response.blob();
      const mimeType = frameBlob.type || "image/png";
      const imported = await onImportStoryMaterial({
        fileName: `${displayShotCode(neighbor)}-${neighborBoundary === "first" ? "first" : "last"}-frame.png`,
        mimeType,
        fileBase64: await readStoryboardMediaBase64(
          new File([frameBlob], "neighbor-frame.png", { type: mimeType })
        ),
        targetStableShotId: stableShotId,
        note: `${displayShotCode(neighbor)} 已采用 Take ${take.id} 的${neighborBoundary === "first" ? "首帧" : "尾帧"}，供相邻镜头连续性生成`,
      });
      if (imported.kind !== "image") return null;

      if (onUpdateShotFields) {
        const neighborFrames = [
          ...storyboardShotFrameImages(neighbor),
          { id: imported.imageId, imageUrl: imported.imageUrl },
        ];
        await onUpdateShotFields(stableShotId, {
          generationParams: storyboardFrameRoleGenerationParams(
            neighbor.generationParams,
            neighborFrames,
            imported.imageId,
            neighborBoundary,
            neighbor.durationMs
          ),
        });
      }
      return {
        imageId: imported.imageId,
        imageUrl: imported.imageUrl,
        source,
        cueCode: neighbor.cueCode?.trim() || null,
        shotNo: neighbor.shotNo,
      };
    };

    const [previousLast, nextFirst] = await Promise.all([
      resolveBoundary("first", "previous-last"),
      resolveBoundary("last", "next-first"),
    ]);
    if (!previousLast || !nextFirst) return null;

    if (onUpdateShotFields && currentIdentity) {
      const nextFrameSources = {
        ...frameSources,
        first: {
          ...((frameSources.first as Record<string, unknown> | undefined) ??
            {}),
          imageId: previousLast.imageId,
        },
        last: {
          ...((frameSources.last as Record<string, unknown> | undefined) ?? {}),
          imageId: nextFirst.imageId,
        },
      };
      await onUpdateShotFields(currentIdentity, {
        generationParams: JSON.stringify({
          ...generationParams,
          firstFrameImageId: previousLast.imageId,
          lastFrameImageId: nextFirst.imageId,
          startEndFrameSources: nextFrameSources,
        }),
      });
    }

    return {
      // 0201 需要向第二幕的红黑人物世界落地：下一镜首帧负责锁人物、
      // 服装和材质，上一镜尾帧负责交代从哪里进入。
      primary: nextFirst,
      context: [previousLast],
    };
  };

  const currentCreationShots = useRef(creationShots);
  currentCreationShots.current = creationShots;
  const storyWarehouseImage = (id: number) => materialState?.warehouseImages?.find(i => i.id === id && i.availability !== "missing" && i.status !== "rejected");
  const renderConfiguredShotImages = async (
    shot: StoryShot, creationShot: CreationEditorShot | undefined, index: number, settings: ShotImageRenderSettings, request?: NonNullable<ChatMessage["imageRerenderAction"]>, skipCostConfirmation?: boolean, automaticVideoFrame = false
  ): Promise<StoryboardImageRerenderResult> => {
    if (!creationShot || !onGenerateShotImages || !canStartImageRenderRef.current(shot.shotNo)) return { status: "cancelled", message: "镜头正在渲染或尚未加载" };
    if (request?.imageId && !storyboardEditableImage(creationShot, request.imageId) && !storyWarehouseImage(request.imageId))
      return { status: "error", message: "所选图片已不可用，请重新选择" };
    const pending = matrixDraftsRef.current.get(storyShotInsertIdentity(shot, index) ?? "");
    const effective = storyboardRenderShotWithDraft(creationShot, shot, pending);
    if (automaticVideoFrame && !effective.promptDraft?.trim()) effective.promptDraft = storyboardAutomaticVideoShot(effective).videoPrompt;
    return renderImageBatch({ label: displayShotCode(shot), settings, shot: effective, material: materialState, revisionInstruction: request?.instruction ?? undefined, revisionProvider: request?.imageProvider, skipCostConfirmation, preconfirmedRevision: request?.preconfirmed, readingQuote: request?.readingQuote, continueAfterUnknownRequestId: request?.continueAfterUnknownRequestId,
      generationProvider: automaticVideoFrame && shouldUseSingleImageFallback(imageProviderStatus) ? "gpt-image" : undefined,
      previousShots: creationShots.slice(0, Math.max(0, creationShots.indexOf(creationShot))),
      canStart: () => canStartImageRenderRef.current(shot.shotNo) && (!request?.imageId || currentCreationShots.current.some(current =>
        (current.stableShotId ?? current.shotIdentity) === (creationShot.stableShotId ?? creationShot.shotIdentity) &&
        Boolean(storyboardEditableImage(current, request.imageId!) || storyWarehouseImage(request.imageId!)))),
      start: () => { beginShotRender(shot.shotNo); onSelectShot?.(shot.shotNo); },
      finish: () => finishShotRender(shot.shotNo), generate: onGenerateShotImages,
    });
  };
  const renderShotImageCandidates = async (
    shot: StoryShot,
    creationShot: CreationEditorShot | undefined,
    shotIndex: number,
    request?: NonNullable<ChatMessage["imageRerenderAction"]>,
    options: {
      skipCostConfirmation?: boolean;
      publishingCoverCandidate?: { id: number; imageUrl: string };
    } = {}
  ): Promise<
    StoryboardImageRerenderResult & { imageId?: number; imageUrl?: string }
  > => {
    const label = displayShotCode(shot);
    if (!creationShot || !onGenerateShotImages) {
      const message = `${label} 还没有可渲染的镜头记录`;
      setImageRenderError(message);
      toast.error(message);
      return { status: "error", message };
    }
    if (!canStartRenderForShot(shot.shotNo)) {
      const message = isShotRenderActive(shot.shotNo)
        ? `${label} 已在渲染线上`
        : continuityWorkflowLocked
          ? "正在确认人物连续性，确认后即可使用另一条渲染线"
          : `两条渲染线都在使用，请等待其中一条完成`;
      toast.info(message);
      return { status: "cancelled", message };
    }
    if ((creationShot.publishingVideo?.continuityImageId || creationShot.publishingVideo?.referenceImageIds?.length) && !creationShot.imageId && !request?.imageId) {
      const stableId = storyShotInsertIdentity(shot, shotIndex) ?? String(shot.shotNo);
      const settings = loadShotRenderSettings(storyId ?? 0, stableId, materialState);
      return renderConfiguredShotImages(shot, creationShot, shotIndex,
        { ...settings, count: 4 }, request, options.skipCostConfirmation);
    }
    const stableShotId = storyShotInsertIdentity(shot, shotIndex);
    const pendingDrafts = stableShotId
      ? matrixDraftsRef.current.get(stableShotId)
      : undefined;
    const imageRequirement = (
      pendingDrafts?.promptDraft ??
      shot.promptDraft ??
      ""
    ).trim();
    if (!imageRequirement) {
      const message = `请先在 ${label} 的“图片要求”中写清楚要怎样生成或修改`;
      setImageRenderError(message);
      toast.error(message);
      return { status: "error", message };
    }
    const effectiveShot = storyboardRenderShotWithDraft(
      creationShot,
      shot,
      pendingDrafts
    );
    const selectedFrames = storyboardShotFrameImages(creationShot);
    const selectedFrame = request?.imageId != null
      ? selectedFrames.find(frame => frame.id === request.imageId) ?? storyWarehouseImage(request.imageId) : undefined;
    if (request?.imageId != null && !selectedFrame) {
      const message = `所选图片 #${request.imageId} 已不可用，请重新选择；本次不会提交付费生成`;
      setImageRenderError(message);
      toast.error(message); return { status: "error", message };
    }
    const selectedFrameRole = selectedFrame
      ? storyboardFrameRoleForImage(
          creationShot.generationParams,
          selectedFrames,
          selectedFrame.id
        )
      : null;
    const exactEditInstruction = request?.instruction?.trim(); const isExactFrameEdit = Boolean(selectedFrame && exactEditInstruction);
    const instructionImageIds = storyboardInstructionImageIds(
      exactEditInstruction ?? ""
    );
    const instructionReferences =
      instructionNamedImageReferences(instructionImageIds);
    const foundInstructionImageIds = new Set(
      instructionReferences.map(reference => reference.imageId)
    );
    const missingInstructionImageIds = instructionImageIds.filter(
      imageId => !foundInstructionImageIds.has(imageId)
    );
    if (missingInstructionImageIds.length > 0) {
      const message = `找不到用户点名的图片 #${missingInstructionImageIds.join("、#")}，本次不会提交付费生成`;
      setImageRenderError(message);
      toast.error(message);
      return { status: "error", message };
    }
    const editMaskPlan =
      isExactFrameEdit &&
      exactEditInstruction &&
      instructionReferences.length === 0
        ? storyboardExactEditMaskPlan(exactEditInstruction, {
            cueCode: label,
            frameRole: selectedFrameRole,
          })
        : undefined;
    let editMaskImageUrl: string | undefined;
    if (selectedFrame && editMaskPlan) {
      try {
        editMaskImageUrl = await createStoryboardEditMaskDataUrl(
          selectedFrame.imageUrl,
          editMaskPlan
        );
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : "裙子区域遮罩创建失败";
        toast.warning(`${reason}，已改用整帧参考编辑；尚未提交付费任务`);
      }
    }
    const templateEnabled = isSheSelf02ImageEditTemplateEnabled(
      storyTitle,
      label
    );
    const imageInstruction = buildSheSelf02ImageEditInstruction({
      storyTitle,
      shotCode: label,
      currentInstruction: imageRequirement,
    });
    const boardInstruction = storyboardExplicitImageInstruction({
      ...effectiveShot,
      promptDraft: imageInstruction,
    });
    const useSingleImageFallback =
      !isExactFrameEdit && shouldUseSingleImageFallback(imageProviderStatus);
    const explicitInstruction = [
      exactEditInstruction
        ? `本次对话修改（最高优先级，必须实际应用）：${exactEditInstruction}`
        : "",
      boardInstruction,
      useSingleImageFallback
        ? "单帧参考编辑保护：只生成一张完整的电影静帧；禁止四宫格、分屏、拼贴、漫画格和联系表。"
        : "",
      isExactFrameEdit
        ? storyboardExactEditConstraint(exactEditInstruction ?? "")
        : "",
    ]
      .filter(Boolean)
      .join("\n");
    const neighborReferences =
      (await resolvePersistedNeighborImageReferences(creationShot)) ??
      storyboardImageGenerationReferences(creationShot, creationShots);
    const publishingCoverStyle =
      options.publishingCoverCandidate ?? inheritedPublishingCover;
    const coverReference = publishingCoverStyle?.imageUrl
      ? {
          imageUrl: publishingCoverStyle.imageUrl,
          source: options.publishingCoverCandidate
            ? ("publishing-cover-candidate" as const)
            : ("publishing-cover" as const),
          cueCode: null,
          shotNo: creationShot.shotNo,
        }
      : null;
    const primaryReference = selectedFrame
      ? {
          imageUrl: selectedFrame.imageUrl,
          source: "current" as const,
          cueCode: creationShot.cueCode ?? null,
          shotNo: creationShot.shotNo,
        }
      : (neighborReferences?.primary ?? coverReference);
    if (!primaryReference) {
      if (inheritedPublishingCoverCandidates.length > 0) {
        setSelectedPublishingCoverCandidateId(null);
        setPublishingCoverReferenceDialog({
          shot,
          creationShot,
          shotIndex,
          request,
        });
        const message = `${label} 没有镜头参考，请先选择一张已有封面候选作为本次风格参考`;
        toast.info(message);
        return { status: "cancelled", message };
      }
      const message = `${label} 及相邻镜头还没有可信画面。请先拖入一张属于当前故事的图片；本次不会提交付费任务。`;
      setImageRenderError(message);
      toast.error(message);
      return { status: "error", message };
    }
    const imageReferences = {
      primary: primaryReference,
      context: storyboardReferenceContext({
        primaryImageUrl: primaryReference.imageUrl,
        instructionReferences: selectedFrame ? instructionReferences : [],
        continuityReferences: selectedFrame
          ? neighborReferences
            ? [neighborReferences.primary, ...neighborReferences.context]
            : []
          : (neighborReferences?.context ?? []),
        coverReference,
      }),
    };
    const imageProvider =
      isExactFrameEdit || useSingleImageFallback
        ? ("gpt-image" as const)
        : ("midjourney" as const);
    // MJ 的主图锁会主动舍弃上下文图，带遮罩的 GPT 编辑也只发送底图；
    // 只有真正走多图编辑时才附清单，避免提示词引用模型没收到的「图2」。
    const instructionWithReferences = [
      imageProvider === "gpt-image" && !editMaskImageUrl
        ? storyboardReferenceManifest(imageReferences)
        : "",
      explicitInstruction,
    ]
      .filter(Boolean)
      .join("\n\n");
    const providerBlockReason =
      storyboardImageRenderBlockReason(imageProviderStatus);
    if (providerBlockReason) {
      const message = `图片生成当前不可提交：${providerBlockReason}`;
      setImageRenderError(message);
      toast.error(message);
      return { status: "error", message };
    }
    const imageRenderPlan = buildStoryboardImageRenderPlan({
      label,
      isExactFrameEdit,
      exactEditInstruction,
      selectedFrameId: selectedFrame?.id ?? null,
      selectedFrameRole,
      editMaskPlan,
      editMaskImageUrl,
      useSingleImageFallback,
      imageReferences,
      explicitInstruction,
      templateLabel: templateEnabled
        ? SHE_SELF_02_0201_IMAGE_EDIT_TEMPLATE_LABEL
        : undefined,
    });
    const { editRoleLabel, estimate: imageEstimate } = imageRenderPlan;
    const confirmed =
      options.skipCostConfirmation ||
      await confirmImageCost(imageRenderPlan.confirmation);
    if (!confirmed) {
      return {
        status: "cancelled",
        message: `${label} 已取消，本次未提交付费生成`,
      };
    }

    // Another render may have occupied the slot while the quote was open.
    if (!canStartImageRenderRef.current(shot.shotNo)) {
      const message = `${label} 当前没有可用渲染线，请等待正在进行的任务完成`;
      setImageRenderError(message);
      return { status: "cancelled", message };
    }
    beginShotRender(shot.shotNo);
    onSelectShot?.(shot.shotNo);
    try {
      if (onUpdateShotField && pendingDrafts) {
        for (const field of [
          "action",
          "performance",
          "cameraMove",
          "transitionOut",
          "promptDraft",
        ] as const) {
          const pendingValue = pendingDrafts[field];
          if (
            typeof pendingValue === "string" &&
            pendingValue !== (shot[field] ?? "")
          ) {
            await onUpdateShotField(shotIndex, field, pendingValue);
          }
        }
      }
      const creationShotIdentity =
        creationShot.stableShotId ?? creationShot.shotIdentity ?? null;
      const creationShotIndex = creationShots.findIndex(
        candidate =>
          candidate === creationShot ||
          (creationShotIdentity != null &&
            (candidate.stableShotId ?? candidate.shotIdentity) ===
              creationShotIdentity)
      );
      const rows = buildPromptTable(effectiveShot, {
        previousShots:
          creationShotIndex > 0
            ? creationShots.slice(0, creationShotIndex)
            : [],
      });
      const generation = await onGenerateShotImages({
        shotNo: shot.shotNo,
        rows,
        explicitInstruction: instructionWithReferences,
        exactFrameEdit: isExactFrameEdit,
        candidateCount: imageRenderPlan.candidateCount,
        imageProvider,
        editMaskImageUrl,
        reference: {
          imageUrl:
            imageReferences.primary.source === "publishing-cover" ||
            imageReferences.primary.source === "publishing-cover-candidate"
              ? undefined
              : imageReferences.primary.imageUrl,
          identityImageUrl:
            imageReferences.primary.source === "publishing-cover" ||
            imageReferences.primary.source === "publishing-cover-candidate"
              ? undefined
              : imageReferences.primary.imageUrl,
          contextImageUrls: imageReferences.context.map(
            reference => reference.imageUrl
          ),
          storyStyleImageUrl: publishingCoverStyle?.imageUrl,
        },
        costConfirmation: {
          accepted: true,
          estimatedCny: imageEstimate.estimatedCny,
        },
      });
      if (
        isExactFrameEdit &&
        selectedFrameRole &&
        generation.imageId != null &&
        generation.imageUrl &&
        stableShotId &&
        onUpdateShotFields
      ) {
        const nextFrames = [
          ...selectedFrames.filter(frame => frame.id !== generation.imageId),
          {
            id: generation.imageId,
            imageUrl: generation.imageUrl,
          },
        ];
        await onUpdateShotFields(stableShotId, {
          generationParams: storyboardFrameRoleGenerationParams(
            creationShot.generationParams,
            nextFrames,
            generation.imageId,
            selectedFrameRole,
            creationShot.durationMs ?? 5_000
          ),
        });
      }
      if (isExactFrameEdit) {
        const message = `${label} 的${editRoleLabel}已生成新版本并放回“画面”行，旧图仍然保留`;
        toast.success(message);
        return {
          status: "success",
          message,
          imageId: generation.imageId,
          imageUrl: generation.imageUrl,
        };
      }
      if (generation.failedCount > 0) {
        const message = `${label} 已生成 ${generation.generatedCount} 张候选，另有 ${generation.failedCount} 张失败；现有结果已放入“画面”行`;
        toast.warning(message);
        return {
          status: "success",
          message,
          imageId: generation.imageId,
          imageUrl: generation.imageUrl,
        };
      } else {
        const message = `${label} 已生成 ${generation.generatedCount} 张候选图，请在“画面”行选择`;
        toast.success(message);
        return {
          status: "success",
          message,
          imageId: generation.imageId,
          imageUrl: generation.imageUrl,
        };
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : `${label} 图片生成失败`;
      setImageRenderError(message);
      toast.error(message);
      return { status: "error", message };
    } finally {
      finishShotRender(shot.shotNo);
    }
  };

  const continueWithPublishingCoverCandidate = async () => {
    const dialog = publishingCoverReferenceDialog;
    const candidate = inheritedPublishingCoverCandidates.find(
      item => item.id === selectedPublishingCoverCandidateId
    );
    if (!dialog || !candidate) return;
    setPublishingCoverReferenceDialog(null);
    setSelectedPublishingCoverCandidateId(null);
    await renderShotImageCandidates(
      dialog.shot,
      dialog.creationShot,
      dialog.shotIndex,
      dialog.request,
      { publishingCoverCandidate: candidate }
    );
  };

  const submitSelectedImageEdit = useCallback(async () => {
    const dialog = imageEditDialog;
    const instruction = imageEditInstruction.trim();
    if (!dialog || !instruction || imageEditSubmitting) return;
    const shot = shots[dialog.shotIndex];
    const creationShot = creationShots.find(
      candidate => candidate.shotNo === dialog.shotNo
    );
    if (!shot || !creationShot) {
      toast.error("当前镜头还没有可升级的图像版本");
      return;
    }
    const monitorId = `${dialog.shotNo}-${Date.now()}`;
    const monitorStartedAt = Date.now();
    setImageRenderMonitor({
      id: monitorId,
      label: dialog.label,
      imageUrl: dialog.imageUrl,
      startedAt: monitorStartedAt,
      // 这是基于当前 GPT-image 编辑链路的保守估算，不代表供应商承诺时长。
      estimatedSeconds: 90,
      status: "running",
    });
    setImageEditSubmitting(true);
    try {
      const renderPromise = renderShotImageCandidates(
        shot,
        creationShot,
        dialog.shotIndex,
        {
          storyId: null,
          stableShotId:
            creationShot.stableShotId ?? creationShot.shotIdentity ?? null,
          shotNo: dialog.shotNo,
          cueCode: creationShot.cueCode ?? null,
          imageId: dialog.imageId,
          instruction,
        }
      );
      // 费用确认通过后立即收起大弹窗；任务继续由右下角监控条承载。
      setImageEditDialog(null);
      setImageEditInstruction("");
      const result = await renderPromise;
      if (result.status === "cancelled") {
        setImageRenderMonitor(null);
        return;
      }
      setImageRenderMonitor(current =>
        current?.id === monitorId
          ? {
              ...current,
              imageUrl: result.imageUrl ?? current.imageUrl,
              status: result.status === "success" ? "success" : "error",
              message: result.message,
            }
          : current
      );
    } finally {
      setImageEditSubmitting(false);
    }
  }, [
    creationShots,
    imageEditDialog,
    imageEditInstruction,
    imageEditSubmitting,
    renderShotImageCandidates,
    shots,
  ]);

  useStoryboardImageRerenderRunner({ shots, creationShots, register: onRegisterImageRerenderRunner,
    render: (shot, creationShot, index, request) => request.imageId && request.instruction
      ? renderConfiguredShotImages(shot, creationShot, index, { count: 1, references: { imageIds: [request.imageId], assets: {} } }, request)
      : renderShotImageCandidates(shot, creationShot, index, request),
  });

  const promoteStoryboardFrameCandidate = async (input: {
    shot: StoryShot;
    shotIdentity: string;
    imageId: number;
    imageUrl: string;
    quadrant: FrameQuadrant;
  }) => {
    if (!onPromoteFrameCrop) return;
    onSelectShot?.(input.shot.shotNo);
    try {
      const cropped = await cropFrameQuadrant(input.imageUrl, input.quadrant);
      const promoted = await onPromoteFrameCrop({
        shotNo: input.shot.shotNo,
        imageBase64: cropped.imageBase64,
        mimeType: cropped.mimeType,
        parentImageId: input.imageId,
        quadrant: input.quadrant,
      });
      setSelectedStoryboardMedia(
        storyboardMediaSelection({
          shotIdentity: input.shotIdentity,
          kind: "image",
          id: promoted.imageId,
        })
      );
      toast.success(
        `${displayShotCode(input.shot)} 已采用${FRAME_QUADRANTS.find(item => item.value === input.quadrant)?.label ?? ""}候选`
      );
    } catch (error) {
      setSelectedStoryboardMedia(current =>
        isStoryboardMediaSelected(current, {
          shotIdentity: input.shotIdentity,
          kind: "candidate",
          id: `${input.imageId}:${input.quadrant}`,
        })
          ? null
          : current
      );
      toast.error(error instanceof Error ? error.message : "候选图片保存失败");
    }
  };

  /**
   * 首尾帧的时长与运动幅度。以前只能从镜头时长和 motion 推导，想跑 8 秒或加大
   * 幅度只能去脚本里改；这里让故事版直接写 generationParams，
   * `parseStartEndVideoConfig` 本来就读这两个键。
   *
   * 两个下拉是挨着放的，用户会连着改。所以写入必须串行，而且每次都把这一镜
   * **累积的**选择整体写回——只写当次改动的话，第二次写入会基于还没回读到的旧
   * generationParams，把第一次的选择盖掉（实测：先改时长再改幅度，时长会丢）。
   */
  const [startEndTuningOverrides, setStartEndTuningOverrides] = useState<
    Record<
      string,
      { durationSec?: number; movementAmplitude?: StoryboardStartEndAmplitude; videoRenderMode?: ShotVideoRenderMode }
    >
  >({});
  const startEndTuningOverridesRef = useRef(startEndTuningOverrides);
  startEndTuningOverridesRef.current = startEndTuningOverrides;
  const startEndTuningQueueRef = useRef<Promise<void>>(Promise.resolve());

  const updateStartEndTuning = (
    creationShot: CreationEditorShot | undefined,
    tuning: {
      videoRenderMode?: ShotVideoRenderMode;
      durationSec?: number;
      movementAmplitude?: StoryboardStartEndAmplitude;
    }
  ) => {
    const stableShotId =
      creationShot?.stableShotId ?? creationShot?.shotIdentity ?? null;
    if (!creationShot || !stableShotId || !onUpdateShotFields) return;
    setStartEndTuningOverrides(previous => ({
      ...previous,
      [stableShotId]: { ...previous[stableShotId], ...tuning },
    }));
    startEndTuningQueueRef.current = startEndTuningQueueRef.current
      .then(async () => {
        const accumulated =
          startEndTuningOverridesRef.current[stableShotId] ?? tuning;
        await onUpdateShotFields(stableShotId, {
          generationParams: storyboardStartEndTuningGenerationParams(
            creationShot.generationParams,
            accumulated
          ),
        });
      })
      .catch(error => {
        toast.error(
          error instanceof Error ? error.message : "保存视频时长或运动幅度失败"
        );
      });
  };

  const videoMode = (shot: CreationEditorShot | undefined): ShotVideoRenderMode =>
    startEndTuningOverridesRef.current[shot?.stableShotId ?? shot?.shotIdentity ?? ""]?.videoRenderMode ?? storyboardVideoRenderMode(shot?.generationParams);
  const videoPriceProfile = (shot: CreationEditorShot | undefined) => videoMode(shot) === "economy" ? "vidu-economy" as const : shotVideoPriceProfile(shotVideoProviderStatus?.submitPath);
  const singleVideoReady = (shot: CreationEditorShot | undefined) => Boolean(shotVideoProviderStatus &&
    (videoMode(shot) === "economy" ? !shotVideoProviderStatus.missing.includes("API302_KEY") : shotVideoProviderStatus.ready));

  const matrixCostEstimate = (shot: StoryShot) => {
    const index = shots.indexOf(shot);
    const identity =
      storyShotInsertIdentity(shot, index) ?? String(shot.shotNo);
    const source = creationShotByNo.get(shot.shotNo);
    return storyboardDraftCostEstimate(
      source, shot, matrixDraftsRef.current.get(identity),
      startEndTuningOverrides[source?.stableShotId ?? source?.shotIdentity ?? ""] ?? {},
      creationShots,
      loadShotRenderSettings(storyId ?? 0, identity, materialState).count,
      videoPriceProfile(source)
    );
  };

  const videoPreparationBlockReason = (shot: CreationEditorShot, provider: { ready: boolean; reason?: string | null }) =>
    storyboardVideoPreparationBlockReason(shot, provider, Boolean(imageProviderStatus?.ready && onGenerateShotImages));
  const automaticVideoCost = (shot: StoryShot, creationShot?: CreationEditorShot) => {
    const index = shots.indexOf(shot);
    const effective = creationShot && storyboardAutomaticVideoShot(storyboardRenderShotWithDraft(creationShot, shot,
      matrixDraftsRef.current.get(storyShotInsertIdentity(shot, index) ?? "")));
    return matrixCostEstimate(shot).videoCny + (effective && !storyboardVideoSourceFrame(effective)
      ? shouldUseSingleImageFallback(imageProviderStatus) ? estimateStoryboardMaskedEditCost().estimatedCny : quoteShotImages(4).estimatedCny : 0);
  };
  const rerenderShotVideo = async (
    shot: StoryShot, creationShot: CreationEditorShot | undefined,
    options: { skipCostConfirmation?: boolean; approvedVideoCny?: number; approvedImageCny?: number; sourceImage?: { imageId: number; imageUrl: string }; onSubmitted?: (takeId: number) => void } = {}
  ) => {
    if (!creationShot) return false;
    const scope = videoScope.current;
    const key = `${scope}:${creationShot.stableShotId ?? creationShot.shotNo}`;
    if (preparingVideo.current.has(key)) return false;
    preparingVideo.current.add(key);
    setPreparingVideoShots(current => [...current, shot.shotNo]);
    try {
      const index = shots.findIndex((item, i) => item === shot || storyShotInsertIdentity(item, i) === (creationShot.stableShotId ?? creationShot.shotIdentity));
      const effective = storyboardAutomaticVideoShot(storyboardRenderShotWithDraft(creationShot, shot,
        matrixDraftsRef.current.get(storyShotInsertIdentity(shot, index) ?? "")));
      if (!options.sourceImage && !storyboardVideoSourceFrame(effective)) {
        const reason = videoPreparationBlockReason(effective, { ready: singleVideoReady(effective), reason: shotVideoProviderStatus?.missing.join("、") });
        if (reason) { toast.error(reason); return false; }
        const imageCny = shouldUseSingleImageFallback(imageProviderStatus) ? estimateStoryboardMaskedEditCost().estimatedCny : quoteShotImages(4).estimatedCny;
        const videoCny = matrixCostEstimate(shot).videoCny;
        return await prepareVideoFrame({
          current: () => videoScope.current === scope,
          confirm: () => options.skipCostConfirmation && imageCny <= (options.approvedImageCny ?? -1) + 0.001 ? Promise.resolve(true) : confirmImageCost(`${displayShotCode(shot)} · ${_ui("自动准备画面并生成视频")}\n${_ui("这一镜还没有画面，将按现有描述补图，自动采用一张，再继续生成视频。旧版本保留。")}\n${_ui("图片与视频合计约 {0}", [formatComputeQuote(Math.round((imageCny + videoCny) * 100) / 100)])}`),
          generate: () => renderConfiguredShotImages(shot,
            { ...effective, promptDraft: effective.promptDraft?.trim() || effective.videoPrompt }, index,
            loadShotRenderSettings(storyId ?? 0, effective.stableShotId ?? effective.shotIdentity ?? String(effective.shotNo), materialState), undefined, true, true),
          submit: sourceImage => submitPreparedShotVideo(shot, effective, { sourceImage, skipCostConfirmation: true,
            approvedVideoCny: options.approvedVideoCny ?? videoCny, isCurrent: () => videoScope.current === scope, onSubmitted: options.onSubmitted }),
        });
      }
      return await submitPreparedShotVideo(shot, effective, { ...options, isCurrent: () => videoScope.current === scope });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : _ui("视频准备失败"));
      return false;
    } finally { preparingVideo.current.delete(key); if (videoScope.current === scope) setPreparingVideoShots(current => current.filter(no => no !== shot.shotNo)); }
  };
  const submitPreparedShotVideo = async (
    shot: StoryShot,
    creationShot: CreationEditorShot | undefined,
    options: {
      isCurrent?: () => boolean;
      skipCostConfirmation?: boolean;
      approvedVideoCny?: number;
      sourceImage?: { imageId: number; imageUrl: string };
      singleImageOnly?: boolean;
      onSubmitted?: (takeId: number) => void;
    } = {}
  ) => {
    const label = displayShotCode(shot);
    const noticeKey = videoSubmitNoticeKey(storyId, creationShot ?? shot);
    if (!creationShot) {
      toast.error(`${label} 还没有可渲染的镜头记录`);
      return false;
    }
    if (!canStartRenderForShot(shot.shotNo)) {
      toast.info(
        isShotRenderActive(shot.shotNo)
          ? `${label} 已在渲染线上`
          : continuityWorkflowLocked
            ? "正在确认人物连续性，确认后即可使用另一条渲染线"
            : "两条渲染线都在使用，请等待其中一条完成"
      );
      return false;
    }
    const stableShotId =
      creationShot.stableShotId ?? creationShot.shotIdentity ?? null;
    const shotIndex = shots.findIndex(candidate => candidate === shot);
    const draftKey =
      (shotIndex >= 0 ? storyShotInsertIdentity(shot, shotIndex) : null) ??
      stableShotId;
    let effectiveShot = storyboardAutomaticVideoShot(storyboardRenderShotWithDraft(
      creationShot,
      shot,
      draftKey ? matrixDraftsRef.current.get(draftKey) : undefined
    ));
    if (stableShotId && startEndTuningOverridesRef.current[stableShotId]) {
      effectiveShot = { ...effectiveShot, generationParams: storyboardStartEndTuningGenerationParams(
        effectiveShot.generationParams, startEndTuningOverridesRef.current[stableShotId]
      ) };
    }
    if (options.sourceImage) {
      effectiveShot = {
        ...effectiveShot,
        imageId: options.sourceImage.imageId,
        imageUrl: options.sourceImage.imageUrl,
      };
    }
    const videoSourceFrame = storyboardVideoSourceFrame(effectiveShot);
    if (
      videoSourceFrame &&
      (effectiveShot.imageId !== videoSourceFrame.id ||
        effectiveShot.imageUrl !== videoSourceFrame.imageUrl)
    ) {
      effectiveShot = {
        ...effectiveShot,
        imageId: videoSourceFrame.id,
        imageUrl: videoSourceFrame.imageUrl,
      };
    }
    const videoBlockReason = storyboardVideoRenderBlockReason(effectiveShot, {
      ready: singleVideoReady(effectiveShot),
      reason:
        shotVideoProviderStatus?.missing.filter(Boolean).join("、") ||
        "视频模型状态尚未就绪",
    });
    if (videoBlockReason) {
      toast.error(`${label} ${videoBlockReason}`);
      return false;
    }
    beginShotRender(shot.shotNo);
    onSelectShot?.(shot.shotNo);
    try {
      beginContinuityCheck(shot.shotNo, "video");
      let continuityChoice: StoryboardContinuityResolution;
      try {
        continuityChoice = await resolveGenerationContinuity({
          shot,
          creationShot: effectiveShot,
          renderKind: "video",
        });
      } finally {
        finishContinuityCheck(shot.shotNo);
      }
      if (options.isCurrent?.() === false || continuityChoice === STORYBOARD_CONTINUITY_REQUEST_INTERRUPTED) {
        return false;
      }
      if (shouldAnnounceVideoGenerationCancellation(continuityChoice)) {
        toast.info(`${label} 已取消视频生成，未产生费用`);
        return false;
      }
      if (continuityChoice) {
        effectiveShot = {
          ...effectiveShot,
          generationParams: storyboardCharacterContinuityGenerationParams(
            effectiveShot.generationParams,
            continuityChoice,
            {
              imageId: effectiveShot.imageId,
              imageUrl: effectiveShot.imageUrl,
            }
          ),
        };
      }
      const intentSummary = storyboardRenderIntentSummary(effectiveShot);
      const currentFrameImages = storyboardShotFrameImages(effectiveShot);
      const creationShotIndex = creationShots.findIndex(candidate => {
        const candidateStableShotId =
          candidate.stableShotId ?? candidate.shotIdentity ?? null;
        return stableShotId
          ? candidateStableShotId === stableShotId
          : candidate === creationShot;
      });
      const neighborFrameSource = (
        candidate: CreationEditorShot | undefined
      ): StoryboardNeighborFrameSource | null =>
        candidate
          ? {
              generationParams: candidate.generationParams,
              images: storyboardShotFrameImages(candidate),
              stableShotId:
                candidate.stableShotId ?? candidate.shotIdentity ?? null,
              cueCode: displayShotCode(candidate),
            }
          : null;
      const derivedGenerationParams =
        storyboardStartEndGenerationParams(
          effectiveShot.generationParams,
          currentFrameImages,
          effectiveShot.durationMs
        ) ??
        storyboardInheritedStartEndGenerationParams(
          effectiveShot.generationParams,
          currentFrameImages,
          neighborFrameSource(
            creationShotIndex >= 0
              ? creationShots[creationShotIndex - 1]
              : undefined
          ),
          neighborFrameSource(
            creationShotIndex >= 0
              ? creationShots[creationShotIndex + 1]
              : undefined
          ),
          effectiveShot.durationMs
        );
      if (onUpdateShotFields && !stableShotId) {
        throw new Error(`${label} 缺少稳定镜头编号，无法先保存再重新渲染`);
      }
      if (stableShotId && onUpdateShotFields) {
        await onUpdateShotFields(
          stableShotId,
          storyboardVideoIntentPatch(
            effectiveShot,
            derivedGenerationParams ??
              effectiveShot.generationParams ??
              undefined
          )
        );
      }
      if (options.isCurrent?.() === false) return false;
      const effectiveGenerationParams =
        derivedGenerationParams ?? effectiveShot.generationParams;
      const startEndConfig = parseStartEndVideoConfig(
        effectiveGenerationParams,
        Math.max(0.1, (effectiveShot.durationMs ?? 5_000) / 1_000)
      );
      if (startEndConfig && !options.singleImageOnly) {
        if (
          !stableShotId ||
          !onEstimateStartEndShotVideo ||
          !onGenerateStartEndShotVideo
        ) {
          throw new Error("这个首尾帧镜头暂时无法提交视频生成");
        }
        const estimate = await onEstimateStartEndShotVideo(stableShotId);
        if (options.skipCostConfirmation && estimate.estimatedCny > (options.approvedVideoCny ?? -1) + 0.001) throw new Error("本镜费用已变化，请单独确认后生成");
        const usesLocalTransform =
          estimate.renderStrategy === "local-transform";
        const frameConstraintNotice = [estimate.orderNotice, estimate.frameConstraintWarning, estimate.consistencyWarning]
          .filter(Boolean).map(notice => `\n\n${notice}`).join("");
        const riskAlternatives = startEndFrameRiskAlternatives({ estimate, singleImage: frame => void submitPreparedShotVideo(shot, creationShot, { sourceImage: frame, singleImageOnly: true, isCurrent: options.isCurrent }), sameSceneAngle: (id, instruction) => void renderConfiguredShotImages(shot, creationShot, shotIndex, loadShotRenderSettings(storyId ?? 0, stableShotId ?? String(shot.shotNo), materialState), { storyId: storyId ?? null, stableShotId, shotNo: shot.shotNo, cueCode: label, imageId: id, instruction }) });
        const confirmed =
          options.skipCostConfirmation ||
          await confirmImageCost(
            usesLocalTransform
              ? `${label} 已判断为简单缩放、平移或定格：${estimate.renderReason} 将在本机免费生成，0.00 算力，不会请求 302；会创建新 Take 并保留旧版本。确认生成？`
              : `${label} 已先保存本镜文字，视频模型会收到：\n${intentSummary || "当前镜头表格中的动作与运镜"}\n\n人物版本：${continuityChoice?.label ?? "当前镜头"}。并使用首帧 ${estimate.firstFrame.label}（图 #${estimate.firstFrame.imageId}）和末帧 ${estimate.lastFrame.label}（图 #${estimate.lastFrame.imageId}）重新渲染。${frameConstraintNotice}\n\n判断：${estimate.renderReason} 预计${formatComputeQuote(estimate.estimatedCny).replace(/算力$/, _ui("算力"))}，时长 ${estimate.durationSec} 秒、${estimate.resolution}、1:1；会创建新 Take 并保留旧版本。确认提交？`,
            `第 ${label} 镜将按最新要求生成 1 条 ${estimate.durationSec} 秒视频，预计最多 ${formatComputeQuote(estimate.estimatedCny)}${estimate.analysisEstimatedCny ? "（含导演读图）" : ""}。使用本镜图片 #${estimate.firstFrame.imageId} 和 #${estimate.lastFrame.imageId} 作为首尾参考。${frameConstraintNotice}\n生成后在这里预览，再决定是否放入镜头。`, riskAlternatives
          );
        if (!confirmed || options.isCurrent?.() === false) {
          toast.info(`${label} 已取消视频生成，未产生费用`);
          return false;
        }
        const result = (await onGenerateStartEndShotVideo({
          shotNo: effectiveShot.shotNo,
          stableShotId,
          rerenderRequestId: storyboardRerenderRequestId(effectiveShot.shotNo),
          costConfirmation: {
            accepted: true,
            estimatedCny: estimate.estimatedCny,
            ...(estimate.consistencyWarning ? { confirmedFrameRisk: `${estimate.firstFrame.imageId}:${estimate.lastFrame.imageId}:${estimate.consistencyWarning}` } : {}),
          },
        })) as { takeId?: number } | undefined;
        if (result?.takeId) options.onSubmitted?.(result.takeId);
        toast.success(
          result?.takeId
            ? usesLocalTransform
              ? `${label} 已在本机生成候选 Take ${result.takeId}，未调用 302`
              : `${label} 已提交为候选 Take ${result.takeId}`
            : usesLocalTransform
              ? `${label} 已完成本地镜头生成`
              : `${label} 首尾帧视频已提交`
        );
        recordVideoSubmitNotice(noticeKey, null);
        return true;
      }

      const startEndFrameIssue = storyboardStartEndFrameIssue(
        effectiveGenerationParams,
        currentFrameImages
      );
      if (startEndFrameIssue) throw new Error(startEndFrameIssue);

      if (!onGenerateShotVideo) {
        throw new Error("视频生成链路尚未连接");
      }
      if (effectiveShot.imageId == null || !effectiveShot.imageUrl) {
        throw new Error(`${label} 需要先选择一张当前主图`);
      }
      const plan = quickShotVideoRenderPlan(
        effectiveShot,
        previousCreationShotsByNo.get(effectiveShot.shotNo) ?? [],
        videoPriceProfile(effectiveShot)
      );
      if (plan.missing.length > 0) {
        throw new Error(`${label} 还缺少：${plan.missing.join("、")}`);
      }
      if (
        plan.renderDecision.strategy === "paid-302" &&
        !singleVideoReady(effectiveShot)
      ) {
        const missing = shotVideoProviderStatus?.missing
          .filter(Boolean)
          .join("、");
        throw new Error(
          missing ? `视频模型未就绪：${missing}` : "视频模型状态尚未就绪"
        );
      }
      if (options.skipCostConfirmation && plan.estimatedCny > (options.approvedVideoCny ?? -1) + 0.001) throw new Error("本镜费用已变化，请单独确认后生成");
      const confirmed =
        options.skipCostConfirmation ||
        await confirmImageCost(
          plan.renderDecision.strategy === "local-transform"
            ? `${label} 已判断为简单缩放、平移或定格：${plan.renderDecision.reason} 将在本机免费生成，0.00 算力，不会请求 302；会创建新 Take 并保留旧版本。确认生成？`
            : `${label} 已先保存本镜文字，首帧 #${effectiveShot.imageId}，视频模型会收到：\n${intentSummary || "当前镜头表格中的动作与运镜"}\n\n${videoMode(effectiveShot) === "economy" ? "Vidu Q2 Pro Fast · 720p · 生成1条视频" : videoPriceProfile(effectiveShot) === "mj-turbo" ? "MJ · 一次生成4条候选，每条5秒" : "当前配置的视频模型"}。总计约${formatComputeQuote(plan.estimatedCny).replace(/算力$/, _ui("算力"))}，${plan.durationSec}秒。人物版本：${continuityChoice?.label ?? "当前镜头"}。会保留旧版本，生成后由你选择采用。确认提交？`,
          `第 ${label} 镜将用首帧 #${effectiveShot.imageId} 按最新要求生成${videoPriceProfile(effectiveShot) === "mj-turbo" ? " 4 条候选" : " 1 条视频"}，每条 ${plan.durationSec} 秒，预计 ${formatComputeQuote(plan.estimatedCny)}。\n生成后在这里预览，再决定是否放入镜头，旧版本保留。`
        );
      if (!confirmed || options.isCurrent?.() === false) {
        toast.info(`${label} 已取消视频生成，未产生费用`);
        return false;
      }
      const result = (await onGenerateShotVideo({
        renderMode: videoMode(effectiveShot),
        shotNo: effectiveShot.shotNo,
        imageId: effectiveShot.imageId,
        characterReferenceImageUrl: continuityChoice?.imageUrl,
        storyStyleReferenceImageUrl: inheritedPublishingCover?.imageUrl,
        prompt: plan.prompt,
        subtitle: effectiveShot.dialogue || undefined,
        durationSec: plan.durationSec,
        motion: plan.motion,
        aspectRatio: plan.aspectRatio,
        directorPromptApproved: false,
        rerenderRequestId: storyboardRerenderRequestId(effectiveShot.shotNo),
        costConfirmation: {
          accepted: true,
          estimatedCny: plan.estimatedCny,
        },
      })) as { takeId?: number } | undefined;
      if (result?.takeId) options.onSubmitted?.(result.takeId);
      toast.success(
        result?.takeId
          ? plan.renderDecision.strategy === "local-transform"
            ? `${label} 已在本机生成候选 Take ${result.takeId}，未调用 302`
            : `${label} 已提交为候选 Take ${result.takeId}`
          : plan.renderDecision.strategy === "local-transform"
            ? `${label} 已完成本地镜头生成`
            : `${label} 视频已提交；结果会显示在画面 / Take 行`
      );
      recordVideoSubmitNotice(noticeKey, null);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : `${label} 视频提交失败`;
      recordVideoSubmitNotice(noticeKey, message);
      toast.error(message);
      return false;
    } finally {
      finishShotRender(shot.shotNo);
    }
  };

  useVisualProductionWorkflow({
    storyId, selectedShotNo,
    referenceImageIds: materialState ? shotRenderReferenceOptions(materialState).flatMap(ref => ref.imageId ? [ref.imageId] : []) : [],
    shots: shots.flatMap((shot, index) => {
      const stableShotId = storyShotInsertIdentity(shot, index);
      const source = creationShots.find(s => (s.stableShotId ?? s.shotIdentity) === stableShotId);
      return stableShotId && source ? [{ stableShotId, shotNo: shot.shotNo, cueCode: shot.cueCode,
        promptDraft: shot.promptDraft, videoPrompt: shot.videoPrompt,
        imageIds: storyboardShotFrameImages(source).map(image => image.id),
        takeIds: (source.videoTakes ?? []).map(take => take.id),
        generationParams: source.generationParams,
        motionFields: { action: shot.action, cameraMove: shot.cameraMove, videoStart: shot.videoStart, videoEnd: shot.videoEnd, transitionIn: shot.transitionIn, transitionOut: shot.transitionOut } }] : [];
    }),
    save: async (shot, field, value) => {
      if (!onUpdateShotFields) throw new Error("镜头尚不能保存，请稍后重试");
      await onUpdateShotFields(shot.stableShotId, { [field]: value });
    },
    saveFields: async (shot, fields) => {
      if (!onUpdateShotFields) throw new Error("镜头尚不能保存，请稍后重试");
      await onUpdateShotFields(shot.stableShotId, fields);
    },
    render: async (target, kind, _instruction, referenceImageIds) => {
      const index = shots.findIndex((shot, i) => storyShotInsertIdentity(shot, i) === target.stableShotId);
      const original = shots[index];
      const source = creationShots.find(s => (s.stableShotId ?? s.shotIdentity) === target.stableShotId);
      if (!original || !source) throw new Error("镜头已变化，请重新选择");
      const effective = { ...original, ...target.motionFields, promptDraft: target.promptDraft ?? undefined, videoPrompt: target.videoPrompt ?? undefined };
      const effectiveSource = { ...source, promptDraft: effective.promptDraft, videoPrompt: effective.videoPrompt };
      if (kind === "image") {
        const settings = loadShotRenderSettings(storyId!, target.stableShotId, materialState);
        if (referenceImageIds?.length) {
          const available = materialState ? shotRenderReferenceOptions(materialState).map(ref => ref.imageId) : [];
          if (referenceImageIds.length > 4 || referenceImageIds.some(id => !available.includes(id)))
            throw new Error("请在当前故事选取 1–4 张可用参考图；本次未提交生成");
          if (JSON.stringify(settings.references.imageIds) !== JSON.stringify(referenceImageIds))
            settings.references = { imageIds: referenceImageIds, assets: {} };
        }
        const result = await renderConfiguredShotImages(effective, effectiveSource, index,
          settings);
        return result.message;
      }
      const scope = videoScope.current;
      let takeId: number | undefined;
      const accepted = await rerenderShotVideo(effective, effectiveSource, { onSubmitted: id => { takeId = id; } });
      if (!accepted) return "视频尚未提交。要求已保存，可调整后继续；没有自动重试。";
      if (!takeId) return "视频任务已提交，正在核对结果编号，尚未放入镜头。";
      const label = displayShotCode(original);
      return completeChatVideo({ takeId, label,
        current: () => videoScope.current === scope,
        read: () => currentCreationShots.current.find(s => (s.stableShotId ?? s.shotIdentity) === target.stableShotId)?.videoTakes?.find(t => t.id === takeId),
        confirm: take => askMediaChatConfirmation({ storyId: storyId!, kind: "placement", videoUrl: take.videoUrl ?? undefined,
          text: `视频 Take ${take.id} 已生成并保存在仓库。是否放入第 ${label} 镜？` }) ?? Promise.resolve(false),
        adopt: async take => {
          if (!onAdoptVideoTake) throw new Error("视频已保存在仓库，剪辑线暂未载入，尚未放入镜头");
          await onAdoptVideoTake({ stableShotId: target.stableShotId, takeId: take.id, replacePrimary: true,
            plannedDurationSec: Math.max(0.1, take.durationSec ?? (source.durationMs ?? 5000) / 1000) });
        },
      });
    },
    adopt: async (target, asset) => {
      const scope = videoScope.current;
      if (asset.imageId) {
        if (!onPromoteStoryImage) throw new Error("图片采用入口尚未加载");
        await onPromoteStoryImage(asset.imageId);
        if (asset.timeline) {
          if (videoScope.current !== scope) throw new Error("图片已在原故事采用；工作区已切换，未继续加入剪辑线");
          if (!onAddShotToTimeline) throw new Error("图片已采用，但剪辑线尚未载入");
          await onAddShotToTimeline(target.shotNo, target.stableShotId);
        }
      } else if (asset.takeId) {
        if (!onAdoptVideoTake) throw new Error("视频采用入口尚未加载");
        const source = creationShots.find(s => (s.stableShotId ?? s.shotIdentity) === target.stableShotId);
        const take = source?.videoTakes?.find(t => t.id === asset.takeId);
        if (!take || take.status !== "available" || !take.videoUrl) throw new Error("这条视频还未生成完成，暂未放入剪辑线");
        await onAdoptVideoTake({ stableShotId: target.stableShotId, takeId: asset.takeId, replacePrimary: true,
          plannedDurationSec: Math.max(0.1, take.durationSec ?? (source?.durationMs ?? 5000) / 1000) });
      }
    },
  });

  const dropMatrixCell = (
    targetIndex: number,
    row: StoryboardMatrixRow,
    event: DragEvent<HTMLDivElement>
  ) => {
    event.preventDefault();
    event.stopPropagation();
    stopStoryboardDragScroll();
    const dragged = draggedMatrixCell;
    setMatrixDropTarget(null);
    setDraggedMatrixCell(null);
    if (!dragged || dragged.field !== row.field || !onUpdateShotField) return;
    const plan = storyboardMatrixSwapPlan(
      shots,
      dragged.sourceIndex,
      targetIndex,
      row.field
    );
    if (!plan) return;
    const sourceShot = shots[dragged.sourceIndex];
    const targetShot = shots[targetIndex];
    if (!sourceShot || !targetShot) return;
    const sourceLabel = displayShotCode(sourceShot);
    const targetLabel = displayShotCode(targetShot);
    const operation = plan.targetValue ? "交换" : "移动";
    const confirmed = window.confirm(
      `${operation} ${sourceLabel} 与 ${targetLabel} 的“${_ui(row.label)}”内容？`
    );
    if (!confirmed) return;
    onUpdateShotField(dragged.sourceIndex, row.field, plan.targetValue);
    onUpdateShotField(targetIndex, row.field, plan.sourceValue);
    onSelectShot?.(targetShot.shotNo);
    toast.success(`已${operation}“${_ui(row.label)}”`);
  };

  return (
    <section
      ref={boardRef}
      className={`creation-board-panel h-full min-h-0 flex flex-col ${className}`.trim()}
      aria-label={_ui("故事版看板")}
      onDragOver={event => {
        if (!hasStoryboardScrollableDragPayload(event.dataTransfer)) return;
        if (hasVideoTakeDragPayload(event.dataTransfer)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
        startStoryboardDragScroll(event.clientY);
      }}
      onDragLeave={event => {
        const nextTarget = event.relatedTarget;
        if (
          nextTarget instanceof Node &&
          event.currentTarget.contains(nextTarget)
        ) {
          return;
        }
        stopStoryboardDragScroll();
      }}
      onDrop={stopStoryboardDragScroll}
    >
      <div className="creation-board-panel-header shrink-0 justify-between gap-1 overflow-x-auto px-1.5">
        <div
          className={
            presentation === "editing" && shots.length > 0 && viewMode === "full"
              ? "hidden"
              : "creation-board-panel-title"
          }
        >
          <Clapperboard className="creation-board-panel-icon" />
          <span className="creation-board-panel-title-text">{_ui("故事版看板")}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {headerAction}
          {inheritedPublishingCover ? (
            <span
              className="hidden items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[9px] text-muted-foreground sm:inline-flex"
              style={{ borderColor: "var(--panel-border)" }}
              title={_ui("人物设计、色板、材质、光线与情绪继承自文字稿正式封面")}
            >
              <img
                src={inheritedPublishingCover.imageUrl}
                alt=""
                className="h-4 w-4 rounded-[2px] object-cover"
              />
              {_ui("继承文字稿封面")}</span>
          ) : null}
          {!headerAction && !(presentation === "editing" && shots.length > 0 && viewMode === "full") ? (
            <span className="creation-board-panel-status">
              {isGeneratingScript
                ? _ui("生成故事版中")
                : storyboardTimelineDurationMs > 0
                  ? _ui("{0} 镜 · {1}s · {2} 图", [shots.length, (storyboardTimelineDurationMs / 1000).toFixed(1), frames.length])
                  : _ui("{0} 镜 · {1} 图", [shots.length, frames.length])}
            </span>
          ) : null}
          {activeRenderShotNos.length > 0 ? (
            <span
              className="creation-board-panel-status shrink-0 whitespace-nowrap"
              aria-label={_ui("渲染线状态")}
            >
              {_ui("渲染线")}{" "}{activeRenderShotNos.length}/
              {MAX_CONCURRENT_STORYBOARD_RENDERS}
            </span>
          ) : null}
          {boardTimeline && shots.length > 0 && viewMode === "full" ? (
            <StoryboardEditTransport
              timeline={boardTimeline}
              totalMs={
                presentation === "editing"
                  ? storyboardViewport.totalMs
                  : undefined
              }
            />
          ) : null}
          {presentation === "editing" && shots.length > 0 && viewMode === "full" ? (
            <StoryboardTimelineZoomBar
              inline
              viewport={storyboardViewport}
              scale={timelineScale}
              onScaleChange={changeTimelineScale}
              simplified={simplifiedDisplay}
              onSimplifiedChange={setSimplifiedDisplay}
            />
          ) : null}
          {presentation === "editing" && shots.length > 0 ? (
            <span
              className="inline-flex shrink-0 whitespace-nowrap rounded-sm bg-muted/45 p-0.5 text-[10px]"
              aria-label={_ui("故事版看板视图")}
            >
              <button
                type="button"
                aria-pressed={viewMode === "full"}
                onClick={() => setViewMode("full")}
                className="whitespace-nowrap rounded-sm px-1.5 py-0.5"
                style={{
                  background:
                    viewMode === "full" ? "var(--nayin-accent)" : "transparent",
                  color:
                    viewMode === "full"
                      ? "var(--background)"
                      : "var(--muted-foreground)",
                }}
              >
                {_ui("完整")}</button>
              <button
                type="button"
                aria-pressed={viewMode === "simple"}
                onClick={() => setViewMode("simple")}
                className="whitespace-nowrap rounded-sm px-1.5 py-0.5"
                style={{
                  background:
                    viewMode === "simple"
                      ? "var(--nayin-accent)"
                      : "transparent",
                  color:
                    viewMode === "simple"
                      ? "var(--background)"
                      : "var(--muted-foreground)",
                }}
              >
                {_ui("简读")}</button>
            </span>
          ) : null}
        </div>
      </div>

      {!editionSource && !imageProviderStatus?.ready ? (
        <div
          className="shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[10px] text-amber-900 dark:text-amber-200"
          role="status"
          data-testid="storyboard-image-provider-blocked"
        >
          {_ui("图片付费生成已暂停：")}{imageProviderStatus?.reason ?? _ui("正在确认图片供应商状态")}
          {imageProviderStatus?.retryAt
            ? _ui("；系统将在 {0} 后自动重试状态", [new Date(imageProviderStatus.retryAt).toLocaleTimeString()])
            : ""}
        </div>
      ) : null}

      {storyId ? <CollaborationUpdateNotice key={storyId} storyId={storyId} /> : null}
      <VideoSubmitNotices storyId={storyId} shots={creationShots} notices={videoSubmitNotices} onDismiss={key => recordVideoSubmitNotice(key, null)} />
      <StoryboardManuscriptSection visible={presentation === "manuscript"} timeline={boardTimeline}
        timelineDurationMs={storyboardTimelineDurationMs} collaborationTracks={collaborationTracks} collaborationSyncFailed={collaborationSyncFailed} timingGestureBlocked={Boolean(shotTimingPreview)}
        shots={storyboardEditShots} selectedShotNo={selectedShotNo} selectMatrixShot={selectMatrixShot}
        shotActions={storyboardEditShotActions} updateShotTimingPreview={updateShotTimingPreview}
        entries={matrixShotEntries.entries} timings={storyboardTimingRows} onSelectShot={onSelectShot}
        onUpdateShotFields={onUpdateShotFields} isShotRenderActive={isShotRenderActive}
        generatingVoiceShotIds={generatingVoiceShotIds} voiceGenerationErrors={voiceGenerationErrors} storyId={storyId}
        creationShots={creationShotByNo} setPreviewMedia={setPreviewMedia} renderImage={renderShotImageCandidates}
        renderVideo={rerenderShotVideo} onGenerateShotVoice={onGenerateShotVoice} />
      <div
        hidden={presentation === "manuscript"}
        ref={viewMode === "simple" ? boardScrollRef : undefined}
        className={`creation-board-panel-body min-h-0 flex-1 custom-scrollbar ${
          viewMode === "full" ? "overflow-hidden" : "overflow-y-auto"
        }`}
      >
        {shots.length > 0 && viewMode === "simple" ? (
          <SimpleStoryboardBoard
            shots={shots}
            frameByShotNo={frameByShotNo}
            creationShotByNo={creationShotByNo}
            timelineShotIdSet={timelineShotIdSet}
            selectedShotNo={selectedShotNo}
            videoTakeDropTargetId={videoTakeDropTargetId}
            imageFrameDropTargetId={imageFrameDropTargetId}
            localMediaDropTargetId={localMediaDropTargetId}
            importingMediaShotId={importingMediaShotId}
            isGeneratingScript={isGeneratingScript}
            insertingAfterShotNo={insertingAfterShotNo}
            deletingShotId={deletingShotId}
            shotMediaDropHandlers={shotMediaDropHandlers}
            onOpenShot={openShotEditor}
            onMediaDragEnd={() => {
              stopStoryboardDragScroll();
              setImageFrameDropTargetId(null);
              setVideoTakeDropTargetId(null);
            }}
            onSelectShot={openShot}
            onAddShotToTimeline={onAddShotToTimeline}
            onInsertShotAfter={onInsertShotAfter ? insertShotAfter : undefined}
            onDeleteShot={onDeleteShot ? deleteShot : undefined}
            onEditVideo={onEditVideo}
            onEditImage={onEditImage}
            deferSingleClick={deferVideoSingleClick}
            cancelDeferredSingleClick={cancelDeferredVideoSingleClick}
            candidatesByShot={candidatesByShot}
            onConfirmCandidate={onConfirmCandidate}
            onRejectCandidate={onRejectCandidate}
          />
        ) : shots.length > 0 ? (
          <div className="flex h-full min-h-0 flex-col">
            {presentation !== "editing" ? (
              <StoryboardTimelineZoomBar
                viewport={storyboardViewport}
                scale={timelineScale}
                onScaleChange={changeTimelineScale}
                simplified={simplifiedDisplay}
                onSimplifiedChange={setSimplifiedDisplay}
              />
            ) : null}
            <div
              ref={boardScrollRef}
              tabIndex={-1}
              onPointerDownCapture={event => {
                if (event.button !== 0) return;
                const target = event.target as Element;
                const control = target.closest(
                  'button, a, input, textarea, select, [contenteditable]:not([contenteditable="false"]), [tabindex], [role="button"]'
                );
                if (!control || control === event.currentTarget) {
                  event.currentTarget.focus({ preventScroll: true });
                }
              }}
              className="min-h-0 flex-1 overflow-auto outline-none custom-scrollbar [container-type:inline-size]"
              style={{ scrollPaddingLeft: STORYBOARD_TRACK_HEADER_WIDTH, overscrollBehaviorX: "contain" }}
              data-storyboard-edit-surface data-testid="storyboard-scroll-viewport"
            >
              <div
                role="table"
                aria-label={_ui("完整故事版横向分镜表")}
                className="grid min-w-max"
                style={{
                  gridTemplateColumns: matrixGridTemplateColumns,
                }}
              >
                <StoryboardTimelineRulerRow
                  viewport={storyboardViewport}
                  columnSpan={matrixColumnSpan}
                  playheadMs={boardTimeline?.playheadMs} position={boardTimeline?.position}
                  onSeek={boardTimeline?.onSeek} onTogglePlay={boardTimeline?.onTogglePlay}
                  compact={presentation === "editing" && Boolean(boardTimeline)}
                />
                {!(presentation === "editing" && boardTimeline) ? (
                  <>
                <div
                  role="columnheader"
                  className="sticky left-0 top-0 z-40 flex min-h-14 items-end border-b border-r px-2 py-2 text-[9px] font-semibold text-muted-foreground"
                  style={{
                    borderColor:
                      "color-mix(in srgb, var(--panel-border) 72%, transparent)",
                    background: "var(--panel-header)",
                  }}
                >
                  {_ui("镜头")}</div>
                {hasMatrixLeadingGap ? (
                  <div
                    aria-hidden="true"
                    role="columnheader"
                    className="sticky top-0 z-30 min-h-14 border-b border-r"
                    style={{
                      borderColor:
                        "color-mix(in srgb, var(--panel-border) 72%, transparent)",
                      background: "var(--panel-header)",
                    }}
                  />
                ) : null}
                {matrixShotEntries.entries.map(({ shot, originalIndex }) => {
                  const index = originalIndex;
                  const creationShot = creationShotByNo.get(shot.shotNo);
                  const title = shortText(
                    editionSource ? (shot.scriptText?.split("\n")[0] || shot.subject) : shot.dialogue,
                    shortText(shot.action, shortText(shot.subject, "关键镜头"))
                  );
                  const shotLabel = displayShotCode(shot);
                  const selected = selectedShotNo === shot.shotNo;
                  const shotIsCompact =
                    renderCompactShots && expandedShotNo !== shot.shotNo;
                  const shotTimelineId = creationShot
                    ? creationTimelineShotId(creationShot)
                    : (shot.stableShotId ??
                      shot.shotIdentity ??
                      "legacy-sh" + String(shot.shotNo).padStart(2, "0"));
                  const insertStableShotId = storyShotInsertIdentity(
                    shot,
                    index
                  );
                  const isOnTimeline = timelineShotIdSet.has(shotTimelineId);
                  const headerVideoBlockReason = creationShot
                    ? videoPreparationBlockReason(creationShot, {
                        ready: Boolean(shotVideoProviderStatus?.ready),
                        reason:
                          shotVideoProviderStatus?.missing
                            .filter(Boolean)
                            .join("、") || "视频模型状态尚未就绪",
                      })
                    : "还没有可渲染的镜头记录";
                  return (
                    <div
                      key={
                        "matrix-header-" +
                        (shot.stableShotId ??
                          shot.shotIdentity ??
                          shot.shotNo) +
                        "-" +
                        index
                      }
                      role="columnheader"
                      data-storyboard-shot-no={shot.shotNo}
                      data-storyboard-shot-header="two-row"
                      data-storyboard-shot-compact={shotIsCompact}
                      className="sticky top-0 z-30 min-w-0 border-b border-r px-2 py-1.5"
                      style={{
                        borderColor:
                          "color-mix(in srgb, var(--panel-border) 72%, transparent)",
                        background: selected
                          ? "color-mix(in srgb, var(--nayin-accent) 14%, var(--panel-header))"
                          : "var(--panel-header)",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => selectMatrixShot(shot.shotNo)}
                        data-playback-space="true"
                        className="flex w-full min-w-0 items-baseline gap-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35"
                        aria-label={_ui("选择 {0} {1}", [shotLabel, title])}
                      >
                        <span className="shrink-0 font-mono text-[10px] font-semibold text-foreground">
                          {shotLabel}
                        </span>
                        {!shotIsCompact ? (
                          <span className="min-w-0 flex-1 truncate text-[9px] leading-relaxed text-muted-foreground">
                            {title}
                          </span>
                        ) : null}
                      </button>
                      <div
                        className="mt-1 flex h-6 items-center gap-1"
                        data-storyboard-shot-actions="true"
                      >
                        {!shotIsCompact &&
                        onConfirmCandidate &&
                        onRejectCandidate ? (
                          <ShotCandidateBadge
                            compact
                            shotLabel={shotLabel}
                            candidates={
                              (insertStableShotId &&
                                candidatesByShot?.get(insertStableShotId)) ||
                              []
                            }
                            onConfirm={onConfirmCandidate}
                            onReject={onRejectCandidate}
                          />
                        ) : null}
                        {!shotIsCompact &&
                        onAddShotToTimeline &&
                        !isOnTimeline ? (
                          <button
                            type="button"
                            onClick={event => {
                              event.stopPropagation();
                              onAddShotToTimeline(shot.shotNo, shotTimelineId);
                              onSelectShot?.(shot.shotNo);
                            }}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-muted-foreground transition hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35"
                            aria-label={_ui("把 {0} 加入时间轴", [shotLabel])}
                            title={_ui("加入时间轴")}
                          >
                            <ListPlus className="h-3 w-3" />
                          </button>
                        ) : null}
                        {onInsertShotAfter ? (
                          <AddShotButton
                            compact
                            shotLabel={shotLabel}
                            inserting={insertingAfterShotNo === shot.shotNo}
                            disabled={
                              insertingAfterShotNo != null ||
                              deletingShotId != null
                            }
                            onClick={event => {
                              event.stopPropagation();
                              void insertShotAfter(
                                shot.shotNo,
                                insertStableShotId
                              ).then(() => {
                                if (compactShots) {
                                  setCompactExpandedShotNo(shot.shotNo + 1);
                                }
                              });
                            }}
                          />
                        ) : null}
                        {onDeleteShot ? (
                          <DeleteShotButton
                            compact
                            shotLabel={shotLabel}
                            deleting={deletingShotId === insertStableShotId}
                            disabled={
                              insertingAfterShotNo != null ||
                              deletingShotId != null ||
                              shots.length <= 1
                            }
                            onClick={event => {
                              event.stopPropagation();
                              void deleteShot(shot.shotNo, insertStableShotId);
                            }}
                          />
                        ) : null}
                        {!shotIsCompact &&
                        creationShot &&
                        (onGenerateShotVideo ||
                          (onEstimateStartEndShotVideo &&
                            onGenerateStartEndShotVideo)) ? (
                          <button
                            type="button"
                            data-testid={`storyboard-header-generate-video-${insertStableShotId}`}
                            disabled={
                              Boolean(headerVideoBlockReason) ||
                              !canStartRenderForShot(shot.shotNo)
                            }
                            onClick={event => {
                              event.stopPropagation();
                              void rerenderShotVideo(shot, creationShot);
                            }}
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-sm text-muted-foreground transition hover:bg-background hover:text-[var(--nayin-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 disabled:opacity-45 ${headerVideoBlockReason ? "disabled:cursor-not-allowed" : "disabled:cursor-wait"}`}
                            aria-label={_ui("根据当前图片、正式封面和视频要求生成 {0} 视频", [shotLabel])}
                            title={
                              (headerVideoBlockReason ? _ui(headerVideoBlockReason) : null) ??
                              _ui("以当前主图为首帧，继承正式封面风格并按视频要求生成")
                            }
                          >
                            {continuityCheckingByShot[shot.shotNo] ===
                              "video" ||
                            rerenderingShotNos.includes(shot.shotNo) ||
                            generatingVideoShotNos.includes(shot.shotNo) ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Video className="h-3 w-3" />
                            )}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                  </>
                ) : null}

                {presentation === "editing" && boardTimeline ? (
                  <StoryboardEditRow
                    timeline={boardTimeline}
                    viewport={storyboardViewport}
                    collaborationStoryId={storyId} collaborationTracks={collaborationTracks} collaborationSyncFailed={collaborationSyncFailed}
                    shots={storyboardEditShots}
                    selectedShotNo={selectedShotNo}
                    onSelectShot={no => selectMatrixShot(no, true)}
                    columnSpan={matrixColumnSpan}
                    shotActions={storyboardEditShotActions}
                    onShotTimingPreviewChange={updateShotTimingPreview}
                  />
                ) : null}

                <div
                  role="rowheader"
                  className="sticky left-0 z-20 flex items-start overflow-hidden border-b border-r px-1.5 py-2 text-[9px] font-semibold text-muted-foreground"
                  style={{
                    borderColor:
                      "color-mix(in srgb, var(--panel-border) 62%, transparent)",
                    background: "var(--background)",
                  }}
                >
                  {_ui("画面")}</div>
                {hasMatrixLeadingGap ? (
                  <div
                    aria-hidden="true"
                    role="cell"
                    className="border-b border-r"
                    style={{
                      borderColor:
                        "color-mix(in srgb, var(--panel-border) 62%, transparent)",
                      background: "var(--background)",
                    }}
                  />
                ) : null}
                {matrixShotEntries.entries.map(({ shot, originalIndex }) => {
                  const index = originalIndex;
                  const image = frameByShotNo.get(shot.shotNo);
                  const creationShot = creationShotByNo.get(shot.shotNo);
                  const selected = selectedShotNo === shot.shotNo;
                  const insertStableShotId = storyShotInsertIdentity(
                    shot,
                    index
                  );
                  const shotTimelineId = creationShot
                    ? creationTimelineShotId(creationShot)
                    : (shot.stableShotId ??
                      shot.shotIdentity ??
                      `legacy-sh${String(shot.shotNo).padStart(2, "0")}`);
                  const mediaShotIdentity =
                    insertStableShotId ?? shotTimelineId;
                  const mediaExpanded = simplifiedDisplay ? expandedShotNo === shot.shotNo : storyboardMediaShotExpanded(
                    selectedStoryboardMedia,
                    mediaShotIdentity
                  );
                  const isOnTimeline = timelineShotIdSet.has(shotTimelineId);
                  const isVideoTakeDropTarget =
                    insertStableShotId != null &&
                    videoTakeDropTargetId === insertStableShotId;
                  const isImageFrameDropTarget =
                    insertStableShotId != null &&
                    imageFrameDropTargetId === insertStableShotId;
                  const isLocalMediaDropTarget =
                    insertStableShotId != null &&
                    localMediaDropTargetId === insertStableShotId;
                  const isImportingMedia =
                    insertStableShotId != null &&
                    importingMediaShotId === insertStableShotId;
                  const videoTakes = creationShot?.videoTakes ?? [];
                  const playableTakes = videoTakes.filter(
                    take => videoTakeAffordance(take.status).canPlay
                  );
                  const statusTakes = videoTakes
                    .filter(
                      take =>
                        !videoTakeAffordance(take.status).canPlay &&
                        take.status !== "unfollowable"
                    )
                    .slice(0, 3);
                  const explicitlySelectedTakeId = insertStableShotId
                    ? previewVideoTakeByShot[insertStableShotId]
                    : undefined;
                  const readyCandidate = videoTakeCandidateToAdopt(
                    playableTakes,
                    explicitlySelectedTakeId
                  );
                  const selectedPlayableTakes = playableTakes.filter(
                    take =>
                      take.isTimelineSelected ||
                      creationShot?.selectedVideoTake?.id === take.id
                  );
                  const unselectedPlayableTakes = playableTakes.filter(
                    take => !selectedPlayableTakes.includes(take)
                  );
                  const videoCandidatesExpanded = Boolean(
                    expandedVideoCandidatesByShot[mediaShotIdentity]
                  );
                  const isSubmittingVideo =
                    rerenderingShotNos.includes(shot.shotNo) ||
                    generatingVideoShotNos.includes(shot.shotNo);
                  const isCheckingVideoContinuity =
                    continuityCheckingByShot[shot.shotNo] === "video";
                  const isAwaitingVideoContinuityChoice =
                    continuityDialog?.renderKind === "video" &&
                    continuityDialog.shotLabel === displayShotCode(shot);
                  const timelineVisualClips =
                    creationShot?.timelineItem?.visualClips ?? [];
                  const bookFrames = editionSource === "working" || editionSource === "manuscript";
                  const shotFrameImages = bookFrames ? creationShot?.imageVersions ?? [] : creationShot ? storyboardShotFrameImages(creationShot) : [];
                  const frameImages =
                    shotFrameImages.length > 0
                      ? shotFrameImages
                      : image?.imageUrl
                        ? [
                            {
                              id: image.id,
                              imageUrl: image.imageUrl,
                            },
                          ]
                        : [];
                  const candidateSheetIds = new Set(
                    frameImages
                      .filter(frame =>
                        isFrameCandidateSheet(
                          frame,
                          creationShot?.promptRun?.imageId
                        )
                      )
                      .map(frame => frame.id)
                  );
                  return (
                    <div
                      key={
                        "matrix-media-" +
                        (shot.stableShotId ??
                          shot.shotIdentity ??
                          shot.shotNo) +
                        "-" +
                        index
                      }
                      role="cell"
                      {...shotMediaDropHandlers(
                        shot,
                        insertStableShotId,
                        shotTimelineId,
                        isOnTimeline
                      )}
                      aria-busy={isImportingMedia}
                      data-storyboard-shot-no={shot.shotNo}
                      data-storyboard-media-drop-target={displayShotCode(shot)}
                      data-storyboard-media-expanded={mediaExpanded}
                      onClickCapture={() => {
                        if (compactShots) {
                          setCompactExpandedShotNo(shot.shotNo);
                        }
                        onSelectShot?.(shot.shotNo);
                      }}
                      className={`relative min-w-0 border-b border-r p-2 transition-[height] duration-200 ${
                        mediaExpanded ? "h-[164px]" : "h-[75px]"
                      }`}
                      style={{
                        borderColor:
                          "color-mix(in srgb, var(--panel-border) 62%, transparent)",
                        background:
                          isVideoTakeDropTarget ||
                          isImageFrameDropTarget ||
                          isLocalMediaDropTarget
                            ? "var(--nayin-glow)"
                            : selected
                              ? "color-mix(in srgb, var(--nayin-glow) 46%, transparent)"
                              : "transparent",
                      }}
                    >
                      {isLocalMediaDropTarget ||
                      isImageFrameDropTarget ||
                      isImportingMedia ? (
                        <StoryboardMediaDropOverlay
                          shotLabel={displayShotCode(shot)}
                          importing={isImportingMedia}
                          moving={isImageFrameDropTarget}
                        />
                      ) : null}
                      <div
                        className={`flex items-center gap-1 overflow-x-auto overflow-y-hidden transition-[height] duration-200 custom-scrollbar ${
                          mediaExpanded ? "h-[148px]" : "h-[59px]"
                        }`}
                        data-storyboard-media-layout="start-end-strip"
                        data-storyboard-media-height={
                          mediaExpanded ? "expanded" : "compact"
                        }
                      >
                        {isSubmittingVideo ? (
                          <div
                            className="flex h-[59px] w-[72px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-sm bg-amber-500/10 px-1 text-amber-700 dark:text-amber-300"
                            data-video-take-stage="submitting"
                            role="status"
                            aria-live="polite"
                            title={
                              isAwaitingVideoContinuityChoice
                                ? _ui("请在弹窗中选择本次视频要遵循的人物版本")
                                : isCheckingVideoContinuity
                                  ? _ui("正在比较脸、发型和服饰")
                                  : _ui("正在保存镜头信息并提交视频任务")
                            }
                          >
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span className="text-[7px] font-semibold">
                              {isAwaitingVideoContinuityChoice
                                ? _ui("等待确认")
                                : isCheckingVideoContinuity
                                  ? _ui("检查人物")
                                  : _ui("正在提交")}
                            </span>
                          </div>
                        ) : null}
                        {statusTakes.map(take => {
                          const affordance = videoTakeAffordance(take.status);
                          const progress = videoTakeProgress(take);
                          const isRefreshing =
                            refreshingVideoTakeId === take.id;
                          const failed = progress.stage === "failed";
                          const error = take.errorMessage
                            ? videoTakeErrorMessage(take.errorMessage)
                            : null;
                          const statusLabel =
                            (failed
                              ? videoTakeFailureLabel(take.errorMessage)
                              : null) ?? progress.label;
                          return (
                            <button
                              key={`take-status-${take.id}`}
                              type="button"
                              disabled={
                                !affordance.canRefresh ||
                                !onRefreshShotVideoStatus ||
                                isRefreshing
                              }
                              onClick={() => {
                                if (
                                  !affordance.canRefresh ||
                                  !onRefreshShotVideoStatus
                                ) {
                                  return;
                                }
                                setRefreshingVideoTakeId(take.id);
                                void onRefreshShotVideoStatus(take.id)
                                  .catch(refreshError => {
                                    toast.error(
                                      refreshError instanceof Error
                                        ? refreshError.message
                                        : "视频状态刷新失败"
                                    );
                                  })
                                  .finally(() =>
                                    setRefreshingVideoTakeId(current =>
                                      current === take.id ? null : current
                                    )
                                  );
                              }}
                              className={`flex h-[59px] w-[72px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-sm px-1 text-center ${
                                failed
                                  ? "bg-destructive/10 text-destructive"
                                  : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              } disabled:cursor-default`}
                              data-video-take-stage={progress.stage}
                              aria-label={`${displayShotCode(shot)} Take ${take.id} ${statusLabel}`}
                              title={
                                error ??
                                `${progress.label} · Take ${take.id}${affordance.canRefresh ? _ui(" · 点击刷新") : ""}`
                              }
                            >
                              {isRefreshing ||
                              progress.stage === "rendering" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <X className="h-3.5 w-3.5" />
                              )}
                              <span className="text-[7px] font-semibold">
                                {statusLabel}
                              </span>
                              <span className="max-w-full truncate font-mono text-[6px] opacity-75">
                                #{take.id}
                              </span>
                            </button>
                          );
                        })}
                        {frameImages.map((frame, frameIndex) => {
                          if (
                            candidateSheetIds.has(frame.id) &&
                            onPromoteFrameCrop
                          ) {
                            const promoting =
                              promotingFrameCropShotNo === shot.shotNo;
                            const deleting = updatingFrameImageId === frame.id;
                            const candidateManageInput =
                              creationShot && insertStableShotId
                                ? {
                                    shot,
                                    creationShot,
                                    stableShotId: insertStableShotId,
                                    frameImages,
                                    imageId: frame.id,
                                  }
                                : null;
                            return (
                              <ContextMenu.Root
                                key={`frame-candidates-${frame.id}`}
                              >
                                <ContextMenu.Trigger asChild>
                                  <div
                                    className={`relative order-2 flex h-full shrink-0 items-center gap-1 pr-6 ${
                                      deleting ? "opacity-45" : ""
                                    }`}
                                    role="group"
                                    aria-label={_ui("{0} 四张图片候选", [displayShotCode(shot)])}
                                    title={_ui("右键可删除这组候选")}
                                  >
                                    {FRAME_QUADRANTS.map(
                                      (candidate, candidateIndex) => {
                                        const candidateTarget = {
                                          shotIdentity: mediaShotIdentity,
                                          kind: "candidate",
                                          id: `${frame.id}:${candidate.value}`,
                                        } satisfies StoryboardMediaSelectionTarget;
                                        const candidateSelected =
                                          isStoryboardMediaSelected(
                                            selectedStoryboardMedia,
                                            candidateTarget
                                          );
                                        return (
                                          <button
                                            key={candidate.value}
                                            type="button"
                                            disabled={promoting || deleting}
                                            onClick={() => {
                                              selectStoryboardMedia(
                                                candidateTarget,
                                                shot.shotNo
                                              );
                                              void promoteStoryboardFrameCandidate(
                                                {
                                                  shot,
                                                  shotIdentity:
                                                    mediaShotIdentity,
                                                  imageId: frame.id,
                                                  imageUrl: frame.imageUrl,
                                                  quadrant: candidate.value,
                                                }
                                              );
                                            }}
                                            onMouseEnter={event =>
                                              showImageHoverPreview(
                                                event,
                                                frame.imageUrl,
                                                `${displayShotCode(shot)} 候选 ${candidateIndex + 1}`,
                                                storyboardCandidateImageStyle(
                                                  candidate.value
                                                )
                                              )
                                            }
                                            onMouseLeave={() =>
                                              setHoveredImagePreview(null)
                                            }
                                            onFocus={event =>
                                              showImageHoverPreview(
                                                event,
                                                frame.imageUrl,
                                                `${displayShotCode(shot)} 候选 ${candidateIndex + 1}`,
                                                storyboardCandidateImageStyle(
                                                  candidate.value
                                                )
                                              )
                                            }
                                            onBlur={() =>
                                              setHoveredImagePreview(null)
                                            }
                                            className={`relative shrink-0 overflow-hidden rounded-sm border bg-muted text-left transition-[width,height,border-color,box-shadow] duration-200 hover:border-[var(--nayin-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 disabled:cursor-wait disabled:opacity-55 ${
                                              candidateSelected
                                                ? "h-[148px] w-[148px] border-[var(--nayin-accent)] ring-2 ring-[var(--nayin-accent)] ring-offset-1 ring-offset-background shadow-md"
                                                : "h-[59px] w-[59px] border-[var(--nayin-accent)]/40"
                                            }`}
                                            aria-label={_ui("采用 {0} 候选 {1}", [displayShotCode(shot), candidateIndex + 1])}
                                            aria-pressed={candidateSelected}
                                            data-storyboard-media-selected={
                                              candidateSelected
                                            }
                                            title={_ui("{0}候选 · {1}", [candidate.label, candidateSelected ? _ui("已选中") : _ui("点击设为当前主图")])}
                                          >
                                            <img
                                              src={frame.imageUrl}
                                              alt={_ui("{0} 候选 {1}", [displayShotCode(shot), candidateIndex + 1])}
                                              draggable={false}
                                              className="absolute object-fill"
                                              style={storyboardCandidateImageStyle(
                                                candidate.value
                                              )}
                                            />
                                            <span className="absolute inset-x-0 bottom-0 bg-black/72 px-1 py-0.5 text-center text-[7px] text-white">
                                              {_ui("候选")}{" "}{candidateIndex + 1}
                                            </span>
                                            <StoryboardMediaSelectionIndicator
                                              selected={candidateSelected}
                                            />
                                            {promoting ? (
                                              <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                              </span>
                                            ) : null}
                                          </button>
                                        );
                                      }
                                    )}
                                    {candidateManageInput &&
                                    onDeleteStoryImage ? (
                                      <button
                                        type="button"
                                        disabled={deleting || promoting}
                                        onClick={event => {
                                          event.preventDefault();
                                          event.stopPropagation();
                                          void deleteStoryboardFrame(
                                            candidateManageInput
                                          );
                                        }}
                                        className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-sm bg-black/72 text-white shadow-sm transition-colors hover:bg-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-wait disabled:opacity-45"
                                        aria-label={_ui("删除 {0} 这组候选", [displayShotCode(shot)])}
                                        title={_ui("删除这组候选")}
                                      >
                                        {deleting ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <Trash2 className="h-3 w-3" />
                                        )}
                                      </button>
                                    ) : null}
                                  </div>
                                </ContextMenu.Trigger>
                                <ContextMenu.Portal>
                                  <ContextMenu.Content
                                    className="z-[90] min-w-[178px] rounded-sm border border-border bg-popover p-1 text-popover-foreground shadow-lg"
                                    data-testid={`storyboard-candidate-menu-${frame.id}`}
                                  >
                                    <MediaMenuItems>{() => <>
                                    <ContextMenu.Item
                                      disabled={
                                        !candidateManageInput ||
                                        !onDeleteStoryImage ||
                                        deleting ||
                                        promoting
                                      }
                                      onSelect={() => {
                                        if (!candidateManageInput) return;
                                        void deleteStoryboardFrame(
                                          candidateManageInput
                                        );
                                      }}
                                      className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs text-destructive outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-destructive/10 data-[disabled]:opacity-45"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      {_ui("删除这组候选")}</ContextMenu.Item>
                                    </>}</MediaMenuItems>
                                  </ContextMenu.Content>
                                </ContextMenu.Portal>
                              </ContextMenu.Root>
                            );
                          }
                          const role = creationShot && !bookFrames
                            ? storyboardFrameRoleForImage(
                                creationShot.generationParams,
                                frameImages,
                                frame.id
                              )
                            : frameImages.length === 1 || frameIndex === 0
                              ? "first"
                              : frameIndex === frameImages.length - 1
                                ? "last"
                                : "reference";
                          const frameRole =
                            role === "first"
                              ? "首帧"
                              : role === "last"
                                ? "尾帧"
                                : "中间参考";
                          const canManageFrame = Boolean(
                            creationShot &&
                              insertStableShotId &&
                              onUpdateShotFields
                          );
                          const isUpdating = updatingFrameImageId === frame.id;
                          const manageInput =
                            creationShot && insertStableShotId
                              ? {
                                  shot,
                                  creationShot,
                                  stableShotId: insertStableShotId,
                                  frameImages,
                                  imageId: frame.id,
                                }
                              : null;
                          const imageEditTarget =
                            creationShot && insertStableShotId
                              ? imageClipEditorTargetForShot({
                                  shot: creationShot,
                                  stableShotId: insertStableShotId,
                                  imageId: frame.id,
                                  imageUrl: frame.imageUrl,
                                  label: `${displayShotCode(shot)} · ${_ui(frameRole)}`,
                                })
                              : null;
                          const imageTarget = {
                            shotIdentity: mediaShotIdentity,
                            kind: "image",
                            id: frame.id,
                          } satisfies StoryboardMediaSelectionTarget;
                          const imageSelected = isStoryboardMediaSelected(
                            selectedStoryboardMedia,
                            imageTarget
                          );
                          return (
                            <div
                              key={`frame-${frame.id}`}
                              className={`relative order-3 shrink-0 transition-[width,height] duration-200 ${
                                imageSelected
                                  ? "h-[148px] w-[148px]"
                                  : "h-[59px] w-[59px]"
                              }`}
                            >
                              <ContextMenu.Root>
                                <ContextMenu.Trigger asChild>
                                  <button
                                    type="button"
                                    draggable={Boolean(
                                      insertStableShotId && onMoveStoryImage
                                    )}
                                    data-storyboard-frame-role={_ui(frameRole)}
                                    className={`relative h-full w-full overflow-hidden rounded-sm bg-muted text-left transition-[box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 ${
                                      imageSelected
                                        ? "ring-2 ring-[var(--nayin-accent)] ring-offset-1 ring-offset-background shadow-md"
                                        : ""
                                    } ${
                                      movingImageId === frame.id || isUpdating
                                        ? "opacity-45"
                                        : ""
                                    }`}
                                    onDragStart={event => {
                                      if (
                                        !insertStableShotId ||
                                        !onMoveStoryImage ||
                                        isUpdating
                                      ) {
                                        event.preventDefault();
                                        return;
                                      }
                                      writeStoryboardImageDragPayload(
                                        event.dataTransfer,
                                        {
                                          imageId: frame.id,
                                          sourceStableShotId:
                                            insertStableShotId,
                                          sourceShotNo: shot.shotNo,
                                        }
                                      );
                                    }}
                                    onDragEnd={() => {
                                      stopStoryboardDragScroll();
                                      setImageFrameDropTargetId(null);
                                    }}
                                    onClick={() =>
                                      deferVideoSingleClick(() => {
                                        selectStoryboardMedia(
                                          imageTarget,
                                          shot.shotNo
                                        );
                                        if (imageEditTarget) onSelectImageForChat?.(imageEditTarget);
                                      })
                                    }
                                    onMouseEnter={event =>
                                      showImageHoverPreview(
                                        event,
                                        frame.imageUrl,
                                        `${displayShotCode(shot)} ${_ui(frameRole)}`
                                      )
                                    }
                                    onMouseLeave={() =>
                                      setHoveredImagePreview(null)
                                    }
                                    onFocus={event =>
                                      showImageHoverPreview(
                                        event,
                                        frame.imageUrl,
                                        `${displayShotCode(shot)} ${_ui(frameRole)}`
                                      )
                                    }
                                    onBlur={() => setHoveredImagePreview(null)}
                                    onDoubleClick={event => {
                                      cancelDeferredVideoSingleClick();
                                      if (!onEditImage || !imageEditTarget) {
                                        return;
                                      }
                                      event.preventDefault();
                                      event.stopPropagation();
                                      onEditImage(imageEditTarget);
                                    }}
                                    aria-label={_ui("查看 {0} {1}", [displayShotCode(shot), _ui(frameRole)])}
                                    aria-pressed={imageSelected}
                                    data-playback-space="true"
                                    data-storyboard-media-selected={
                                      imageSelected
                                    }
                                    title={editionSource ? _ui("查看 {0} {1}", [displayShotCode(shot), _ui(frameRole)]) : _ui("{0} · 图片 #{1} · {2} · 双击编辑 · 可右键设置角色，可拖到其他镜头", [_ui(frameRole), frame.id, imageSelected ? _ui("已选中") : _ui("点击选中并放大")])}
                                  >
                                    <img
                                      src={frame.imageUrl}
                                      alt={`${displayShotCode(shot)} ${_ui(frameRole)}`}
                                      draggable={false}
                                      className="h-full w-full object-cover"
                                      style={timelineTransformStyle(
                                        creationShot?.timelineItem?.transform
                                      )}
                                    />
                                    {isUpdating ? (
                                      <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      </span>
                                    ) : null}
                                    <span className="absolute bottom-0 left-0 right-0 truncate bg-black/72 px-1 py-0.5 text-center text-[7px] text-white">
                                      {_ui(frameRole)}
                                    </span>
                                    <StoryboardMediaSelectionIndicator
                                      selected={imageSelected}
                                    />
                                  </button>
                                </ContextMenu.Trigger>
                                <ContextMenu.Portal>
                                  <ContextMenu.Content
                                    className="z-[90] min-w-[178px] rounded-sm border border-border bg-popover p-1 text-popover-foreground shadow-lg"
                                    data-testid={`storyboard-frame-menu-${frame.id}`}
                                  >
                                    <MediaMenuItems>{() => <>
                                    <ContextMenu.Item
                                      disabled={
                                        !canManageFrame ||
                                        isUpdating ||
                                        role === "first"
                                      }
                                      onSelect={() => {
                                        if (!manageInput) return;
                                        void setStoryboardFrameRole({
                                          ...manageInput,
                                          role: "first",
                                        });
                                      }}
                                      className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-45"
                                    >
                                      <SkipBack className="h-3.5 w-3.5" />
                                      {_ui("设为首帧")}{role === "first" ? (
                                        <Check className="ml-auto h-3.5 w-3.5" />
                                      ) : null}
                                    </ContextMenu.Item>
                                    <ContextMenu.Item
                                      disabled={
                                        !canManageFrame ||
                                        isUpdating ||
                                        role === "last"
                                      }
                                      onSelect={() => {
                                        if (!manageInput) return;
                                        void setStoryboardFrameRole({
                                          ...manageInput,
                                          role: "last",
                                        });
                                      }}
                                      className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-45"
                                    >
                                      <SkipForward className="h-3.5 w-3.5" />
                                      {_ui("设为尾帧")}{role === "last" ? (
                                        <Check className="ml-auto h-3.5 w-3.5" />
                                      ) : null}
                                    </ContextMenu.Item>
                                    <ContextMenu.Item
                                      disabled={
                                        !canManageFrame ||
                                        isUpdating ||
                                        role === "reference"
                                      }
                                      onSelect={() => {
                                        if (!manageInput) return;
                                        void setStoryboardFrameRole({
                                          ...manageInput,
                                          role: "reference",
                                        });
                                      }}
                                      className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-45"
                                    >
                                      <Focus className="h-3.5 w-3.5" />
                                      {_ui("设为中间参考")}{role === "reference" ? (
                                        <Check className="ml-auto h-3.5 w-3.5" />
                                      ) : null}
                                    </ContextMenu.Item>
                                    <ContextMenu.Separator className="my-1 h-px bg-border" />
                                    <ContextMenu.Item
                                      disabled={
                                        !canManageFrame ||
                                        !onDeleteStoryImage ||
                                        isUpdating
                                      }
                                      onSelect={() => {
                                        if (!manageInput) return;
                                        void deleteStoryboardFrame(manageInput);
                                      }}
                                      className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs text-destructive outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-destructive/10 data-[disabled]:opacity-45"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      {_ui("从镜头移除（仓库保留）")}</ContextMenu.Item>
                                    </>}</MediaMenuItems>
                                  </ContextMenu.Content>
                                </ContextMenu.Portal>
                              </ContextMenu.Root>
                              {canManageFrame && onDeleteStoryImage ? (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={event => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    if (!manageInput) return;
                                    void deleteStoryboardFrame(manageInput);
                                  }}
                                  className="absolute right-0.5 top-0.5 z-10 flex h-5 w-5 items-center justify-center rounded-sm bg-black/72 text-white shadow-sm transition-colors hover:bg-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-wait disabled:opacity-45"
                                  aria-label={_ui("从镜头移除 {0} 图片 #{1}", [displayShotCode(shot), frame.id])}
                                  title={_ui("从镜头移除（仓库保留） #{0}", [frame.id])}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              ) : null}
                              {imageSelected && onGenerateShotImages ? (
                                <button
                                  type="button"
                                  disabled={
                                    isUpdating ||
                                    imageEditSubmitting ||
                                    !imageProviderStatus?.ready ||
                                    !canStartRenderForShot(shot.shotNo)
                                  }
                                  onClick={event => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    setImageEditInstruction("");
                                    setImageEditDialog({
                                      shotNo: shot.shotNo,
                                      shotIndex: index,
                                      imageId: frame.id,
                                      imageUrl: frame.imageUrl,
                                      label: `${displayShotCode(shot)} · ${_ui(frameRole)}`,
                                    });
                                  }}
                                  className="absolute bottom-0.5 right-0.5 z-10 flex h-6 items-center gap-1 rounded-sm bg-[var(--nayin-accent)] px-1.5 text-[9px] font-semibold text-background shadow-sm transition-colors hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-wait disabled:opacity-45"
                                  aria-label={_ui("基于 {0} 当前图像修改", [displayShotCode(shot)])}
                                  title={_ui("保留当前图像，基于它生成并升级一个新版本")}
                                >
                                  <Sparkles className="h-3 w-3" />
                                  {_ui("修改这张")}</button>
                              ) : null}
                            </div>
                          );
                        })}
                        {timelineVisualClips.map((clip, clipIndex) => {
                          const poster = clipPosterUrl(clip) ?? creationShot?.imageUrl;
                          const removalKey = `clip-${clip.id}`;
                          const isRemoving = removingVideoKey === removalKey;
                          const sourceTake = creationShot?.videoTakes?.find(
                            item => item.id === clip.takeId
                          );
                          const videoEditTarget = insertStableShotId
                            ? videoClipEditorTargetForVisualClip({
                                stableShotId: insertStableShotId,
                                shotNo: shot.shotNo,
                                cueCode: shot.cueCode,
                                label: `${displayShotCode(shot)} · ${clip.label}`,
                                clip,
                                timelineItem: creationShot?.timelineItem,
                                mediaDurationSec: sourceTake?.durationSec,
                                posterUrl: poster,
                              })
                            : null;
                          const clipTarget = {
                            shotIdentity: mediaShotIdentity,
                            kind: "video",
                            id: `clip-${clip.id}`,
                          } satisfies StoryboardMediaSelectionTarget;
                          const clipSelected = isStoryboardMediaSelected(
                            selectedStoryboardMedia,
                            clipTarget
                          );
                          return (
                            <Fragment key={`timeline-clip-${clip.id}`}>
                              <ContextMenu.Root>
                                <ContextMenu.Trigger asChild>
                                  <button
                                    type="button"
                                    className={`relative order-4 shrink-0 overflow-hidden rounded-sm bg-muted text-left transition-[width,height,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 ${
                                      clipSelected
                                        ? "h-[148px] w-[148px] ring-2 ring-[var(--nayin-accent)] ring-offset-1 ring-offset-background shadow-md"
                                        : "h-[59px] w-[59px]"
                                    } ${isRemoving ? "opacity-45" : ""}`}
                                    onClick={() =>
                                      deferVideoSingleClick(() => {
                                        selectStoryboardMedia(
                                          clipTarget,
                                          shot.shotNo
                                        );
                                      })
                                    }
                                    onDoubleClick={event => {
                                      cancelDeferredVideoSingleClick();
                                      if (!onEditVideo || !videoEditTarget) {
                                        return;
                                      }
                                      event.preventDefault();
                                      event.stopPropagation();
                                      onEditVideo(videoEditTarget);
                                    }}
                                    aria-label={_ui("播放 {0} {1}", [displayShotCode(shot), clip.label])}
                                    aria-pressed={clipSelected}
                                    data-playback-space="true"
                                    data-storyboard-media-selected={
                                      clipSelected
                                    }
                                    title={_ui("{0} · {1} · 双击编辑 · 右键可移除", [clip.label, clipSelected ? _ui("已选中") : _ui("点击选中并放大")])}
                                  >
                                    <StoryboardVideoThumbnail
                                      src={clip.videoUrl}
                                      poster={poster}
                                      active={!isBoardPlaying && clipSelected}
                                      label={`${displayShotCode(shot)} ${clip.label}`}
                                      className="h-full w-full object-cover"
                                    />
                                    <StoryboardMediaSelectionIndicator
                                      selected={clipSelected}
                                    />
                                    {isRemoving ? (
                                      <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      </span>
                                    ) : null}
                                    <span className="absolute bottom-0 left-0 right-0 truncate bg-black/72 px-1 py-0.5 text-center text-[7px] text-white">
                                      {_ui("切片")}{" "}{clipIndex + 1}
                                    </span>
                                  </button>
                                </ContextMenu.Trigger>
                                <ContextMenu.Portal>
                                  <ContextMenu.Content
                                    className="z-[90] min-w-[178px] rounded-sm border border-border bg-popover p-1 text-popover-foreground shadow-lg"
                                    data-testid={`storyboard-video-menu-clip-${clip.id}`}
                                  >
                                    <MediaMenuItems>{() => <>
                                    <ContextMenu.Item
                                      disabled={
                                        !onCopyVideo || !insertStableShotId
                                      }
                                      onSelect={() => {
                                        if (
                                          !onCopyVideo ||
                                          !insertStableShotId
                                        ) {
                                          return;
                                        }
                                        const take =
                                          creationShot?.videoTakes?.find(
                                            item => item.id === clip.takeId
                                          );
                                        onCopyVideo(
                                          videoClipEditorTargetForVisualClip({
                                            stableShotId: insertStableShotId,
                                            shotNo: shot.shotNo,
                                            cueCode: shot.cueCode,
                                            label: `${displayShotCode(shot)} · ${clip.label}`,
                                            clip,
                                            timelineItem:
                                              creationShot?.timelineItem,
                                            mediaDurationSec: take?.durationSec,
                                            posterUrl: poster,
                                          })
                                        );
                                      }}
                                      className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-45"
                                    >
                                      <Copy className="h-3.5 w-3.5" />
                                      {_ui("复制视频")}</ContextMenu.Item>
                                    <ContextMenu.Separator className="my-1 h-px bg-border" />
                                    <ContextMenu.Item
                                      disabled={
                                        !insertStableShotId ||
                                        !onRemoveTimelineVideoClip ||
                                        isRemoving
                                      }
                                      onSelect={() => {
                                        if (
                                          !insertStableShotId ||
                                          !onRemoveTimelineVideoClip
                                        ) {
                                          return;
                                        }
                                        setRemovingVideoKey(removalKey);
                                        void onRemoveTimelineVideoClip({
                                          stableShotId: insertStableShotId,
                                          clipId: clip.id,
                                        })
                                          .then(() => {
                                            setSelectedStoryboardMedia(
                                              current =>
                                                isStoryboardMediaSelected(
                                                  current,
                                                  clipTarget
                                                )
                                                  ? null
                                                  : current
                                            );
                                            setPreviewMedia(current =>
                                              current?.kind === "video" &&
                                              current.url === clip.videoUrl
                                                ? null
                                                : current
                                            );
                                            toast.success(
                                              `已从 ${displayShotCode(shot)} 移除视频切片`
                                            );
                                          })
                                          .catch(error => {
                                            toast.error(
                                              error instanceof Error
                                                ? error.message
                                                : "视频切片移除失败"
                                            );
                                          })
                                          .finally(() =>
                                            setRemovingVideoKey(current =>
                                              current === removalKey
                                                ? null
                                                : current
                                            )
                                          );
                                      }}
                                      className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs text-destructive outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-destructive/10 data-[disabled]:opacity-45"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      {_ui("从画面移除")}</ContextMenu.Item>
                                    </>}</MediaMenuItems>
                                  </ContextMenu.Content>
                                </ContextMenu.Portal>
                              </ContextMenu.Root>
                            </Fragment>
                          );
                        })}
                        {unselectedPlayableTakes.length > 0 ? (
                          <button
                            type="button"
                            className="order-2 flex h-[59px] min-w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-sm border border-dashed border-emerald-500/35 bg-emerald-500/5 px-1 text-emerald-700 transition-colors hover:bg-emerald-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 dark:text-emerald-300"
                            aria-expanded={videoCandidatesExpanded}
                            aria-label={_ui("{0} 待选择视频 {1} 个", [displayShotCode(shot), unselectedPlayableTakes.length])}
                            title={_ui("这些视频仍属于当前镜头，点击展开查看")}
                            onClick={() =>
                              setExpandedVideoCandidatesByShot(current => ({
                                ...current,
                                [mediaShotIdentity]: !videoCandidatesExpanded,
                              }))
                            }
                          >
                            <Video className="h-3.5 w-3.5" />
                            <span className="text-[7px] font-semibold">
                              {videoCandidatesExpanded
                                ? _ui("收起候选")
                                : _ui("待选择 {0}", [unselectedPlayableTakes.length])}
                            </span>
                          </button>
                        ) : null}
                        {(timelineVisualClips.length > 0
                          ? videoCandidatesExpanded
                            ? unselectedPlayableTakes
                            : []
                          : videoCandidatesExpanded
                            ? playableTakes
                            : selectedPlayableTakes
                        ).map(take => {
                          if (!take.videoUrl) return null;
                          const variantLabel = mjVideoVariantLabel(take);
                          const previewSelected = Boolean(
                            insertStableShotId &&
                              previewVideoTakeByShot[insertStableShotId] ===
                                take.id
                          );
                          const selectedTake = Boolean(
                            take.isTimelineSelected ||
                              creationShot?.selectedVideoTake?.id === take.id
                          );
                          const poster = videoTakeFrameUrl(take, "start");
                          const progress = videoTakeProgress(take);
                          const removalKey = `take-${take.id}`;
                          const isRemoving = removingVideoKey === removalKey;
                          const videoEditTarget = insertStableShotId
                            ? videoClipEditorTargetForTake({
                                stableShotId: insertStableShotId,
                                shotNo: shot.shotNo,
                                cueCode: shot.cueCode,
                                label: `${displayShotCode(shot)} · Take ${take.id}`,
                                take,
                                timelineItem: creationShot?.timelineItem,
                                posterUrl: poster,
                              })
                            : null;
                          const takeTarget = {
                            shotIdentity: mediaShotIdentity,
                            kind: "video",
                            id: `take-${take.id}`,
                          } satisfies StoryboardMediaSelectionTarget;
                          const takeMediaSelected = isStoryboardMediaSelected(
                            selectedStoryboardMedia,
                            takeTarget
                          );
                          return (
                            <Fragment key={`take-${take.id}`}>
                              <ContextMenu.Root>
                                <ContextMenu.Trigger asChild>
                                  <button
                                    type="button"
                                    draggable={Boolean(
                                      insertStableShotId && onMoveVideoTake
                                    )}
                                    className={`relative order-1 shrink-0 overflow-hidden rounded-sm bg-muted text-left transition-[width,height,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 ${
                                      takeMediaSelected
                                        ? "h-[148px] w-[148px] ring-2 ring-[var(--nayin-accent)] ring-offset-1 ring-offset-background shadow-md"
                                        : "h-[59px] w-[59px]"
                                    } ${
                                      movingVideoTakeId === take.id ||
                                      isRemoving
                                        ? "opacity-45"
                                        : ""
                                    }`}
                                    onDragStart={event => {
                                      if (
                                        !insertStableShotId ||
                                        !onMoveVideoTake ||
                                        isRemoving
                                      ) {
                                        event.preventDefault();
                                        return;
                                      }
                                      writeVideoTakeDragPayload(
                                        event.dataTransfer,
                                        {
                                          takeId: take.id,
                                          sourceStableShotId:
                                            insertStableShotId,
                                          sourceShotNo: shot.shotNo,
                                        }
                                      );
                                    }}
                                    onDragEnd={() => {
                                      stopStoryboardDragScroll();
                                      setVideoTakeDropTargetId(null);
                                    }}
                                    onClick={() =>
                                      deferVideoSingleClick(() => {
                                        selectStoryboardMedia(
                                          takeTarget,
                                          shot.shotNo
                                        );
                                        if (insertStableShotId) {
                                          setPreviewVideoTakeByShot(
                                            current => ({
                                              ...current,
                                              [insertStableShotId]: take.id,
                                            })
                                          );
                                        }
                                      })
                                    }
                                    onDoubleClick={event => {
                                      cancelDeferredVideoSingleClick();
                                      if (!onEditVideo || !videoEditTarget) {
                                        return;
                                      }
                                      event.preventDefault();
                                      event.stopPropagation();
                                      onEditVideo(videoEditTarget);
                                    }}
                                    aria-label={_ui("播放 {0} Take {1}", [displayShotCode(shot), take.id])}
                                    aria-pressed={takeMediaSelected}
                                    data-playback-space="true"
                                    data-storyboard-media-selected={
                                      takeMediaSelected
                                    }
                                    title={_ui("{0} · Take {1} · {2} · 双击编辑 · 可拖动", [progress.label, take.id, takeMediaSelected ? _ui("已选中") : _ui("点击选中并放大")])}
                                    data-video-take-stage={progress.stage}
                                    data-video-take-id={take.id}
                                  >
                                    <StoryboardVideoThumbnail
                                      src={take.videoUrl}
                                      poster={poster}
                                      active={!isBoardPlaying && (takeMediaSelected || (selected && (selectedTake || previewSelected)))}
                                      label={`${displayShotCode(shot)} Take ${take.id}`}
                                      className="h-full w-full object-cover"
                                    />
                                    <StoryboardMediaSelectionIndicator
                                      selected={takeMediaSelected}
                                    />
                                    {isRemoving ? (
                                      <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      </span>
                                    ) : null}
                                    <span className="absolute bottom-0 left-0 right-0 truncate bg-black/72 px-1 py-0.5 text-center text-[7px] text-white">
                                      {variantLabel ?? progress.label}
                                    </span>
                                  </button>
                                </ContextMenu.Trigger>
                                <ContextMenu.Portal>
                                  <ContextMenu.Content
                                    className="z-[90] min-w-[178px] rounded-sm border border-border bg-popover p-1 text-popover-foreground shadow-lg"
                                    data-testid={`storyboard-video-menu-take-${take.id}`}
                                  >
                                    <MediaMenuItems>{() => <>
                                    <ContextMenu.Item
                                      disabled={
                                        !onCopyVideo || !insertStableShotId
                                      }
                                      onSelect={() => {
                                        if (
                                          !onCopyVideo ||
                                          !insertStableShotId
                                        ) {
                                          return;
                                        }
                                        const target =
                                          videoClipEditorTargetForTake({
                                            stableShotId: insertStableShotId,
                                            shotNo: shot.shotNo,
                                            cueCode: shot.cueCode,
                                            label: `${displayShotCode(shot)} · Take ${take.id}`,
                                            take,
                                            timelineItem:
                                              creationShot?.timelineItem,
                                            posterUrl: poster,
                                          });
                                        if (target) onCopyVideo(target);
                                      }}
                                      className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-45"
                                    >
                                      <Copy className="h-3.5 w-3.5" />
                                      {_ui("复制视频")}</ContextMenu.Item>
                                    <ContextMenu.Separator className="my-1 h-px bg-border" />
                                    <ContextMenu.Item
                                      disabled={
                                        !onMarkVideoTakeUnusable || isRemoving
                                      }
                                      onSelect={() => {
                                        if (!onMarkVideoTakeUnusable) return;
                                        setRemovingVideoKey(removalKey);
                                        void onMarkVideoTakeUnusable(take.id)
                                          .then(() => {
                                            setSelectedStoryboardMedia(
                                              current =>
                                                isStoryboardMediaSelected(
                                                  current,
                                                  takeTarget
                                                )
                                                  ? null
                                                  : current
                                            );
                                            setPreviewMedia(current =>
                                              current?.kind === "video" &&
                                              current.url === take.videoUrl
                                                ? null
                                                : current
                                            );
                                            toast.success(
                                              `已从 ${displayShotCode(shot)} 移除 Take ${take.id}，生成记录仍保留`
                                            );
                                          })
                                          .catch(error => {
                                            toast.error(
                                              error instanceof Error
                                                ? error.message
                                                : "视频 Take 移除失败"
                                            );
                                          })
                                          .finally(() =>
                                            setRemovingVideoKey(current =>
                                              current === removalKey
                                                ? null
                                                : current
                                            )
                                          );
                                      }}
                                      className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs text-destructive outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-destructive/10 data-[disabled]:opacity-45"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      {_ui("从画面移除")}</ContextMenu.Item>
                                    </>}</MediaMenuItems>
                                  </ContextMenu.Content>
                                </ContextMenu.Portal>
                              </ContextMenu.Root>
                            </Fragment>
                          );
                        })}
                        {readyCandidate &&
                        insertStableShotId &&
                        onAdoptVideoTake ? (
                          <button
                            type="button"
                            disabled={adoptingVideoTakeId != null}
                            onClick={() => {
                              setAdoptingVideoTakeId(readyCandidate.id);
                              void onAdoptVideoTake({
                                stableShotId: insertStableShotId,
                                takeId: readyCandidate.id,
                                plannedDurationSec: Math.max(
                                  0.1,
                                  readyCandidate.durationSec ??
                                    (creationShot?.durationMs ?? 5_000) / 1_000
                                ),
                              })
                                .then(() => {
                                  toast.success(
                                    `${displayShotCode(shot)} 已采用 Take ${readyCandidate.id}`
                                  );
                                })
                                .catch(error => {
                                  toast.error(
                                    error instanceof Error
                                      ? error.message
                                      : "采用视频版本失败"
                                  );
                                })
                                .finally(() =>
                                  setAdoptingVideoTakeId(current =>
                                    current === readyCandidate.id
                                      ? null
                                      : current
                                  )
                                );
                            }}
                            className="order-2 flex h-[59px] w-9 shrink-0 flex-col items-center justify-center gap-0.5 rounded-sm bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 disabled:cursor-wait disabled:opacity-50 dark:text-emerald-300"
                            aria-label={_ui("采用 {0} Take {1}", [displayShotCode(shot), readyCandidate.id])}
                            title={_ui("采用 {0} 进入时间线", [mjVideoVariantLabel(readyCandidate) ?? `Take ${readyCandidate.id}`])}
                          >
                            {adoptingVideoTakeId === readyCandidate.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                            <span className="text-[7px] font-semibold">
                              {_ui("采用")}</span>
                          </button>
                        ) : null}
                        <ContextMenu.Root>
                          <ContextMenu.Trigger asChild>
                            <button
                              type="button"
                              className={`h-[59px] min-w-8 flex-1 text-left text-[8px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--nayin-accent)]/35 ${
                                frameImages.length === 0 &&
                                timelineVisualClips.length === 0 &&
                                selectedPlayableTakes.length === 0 &&
                                unselectedPlayableTakes.length === 0
                                  ? "flex items-center gap-1.5 px-1"
                                  : ""
                              }`}
                              aria-label={_ui("{0} 媒体空白区", [displayShotCode(shot)])}
                              title={
                                videoClipboardLabel
                                  ? _ui("右键粘贴 {0}", [videoClipboardLabel])
                                  : _ui("右键可粘贴已复制的视频")
                              }
                            >
                              {frameImages.length === 0 &&
                              timelineVisualClips.length === 0 &&
                              selectedPlayableTakes.length === 0 &&
                              unselectedPlayableTakes.length === 0 ? (
                                <>
                                  {isGeneratingScript ? (
                                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                                  ) : (
                                    <ImagePlus className="h-3.5 w-3.5 shrink-0" />
                                  )}
                                  <span className="truncate">
                                    {_ui("拖入图片或视频")}</span>
                                </>
                              ) : null}
                            </button>
                          </ContextMenu.Trigger>
                          <ContextMenu.Portal>
                            <ContextMenu.Content
                              className="z-[90] min-w-[190px] rounded-sm border border-border bg-popover p-1 text-popover-foreground shadow-lg"
                              data-testid={`storyboard-video-paste-${insertStableShotId ?? shot.shotNo}`}
                            >
                              <MediaMenuItems>{() => <>
                              <ContextMenu.Item
                                disabled={
                                  !insertStableShotId ||
                                  !onPasteVideo ||
                                  !videoClipboardLabel ||
                                  pastingVideoShotId != null
                                }
                                onSelect={() => {
                                  if (!insertStableShotId) return;
                                  void pasteVideoIntoShot(
                                    insertStableShotId,
                                    shot.shotNo,
                                    "replace"
                                  );
                                }}
                                className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-45"
                              >
                                {pastingVideoShotId === insertStableShotId ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <ClipboardPaste className="h-3.5 w-3.5" />
                                )}
                                <span className="min-w-0 flex-1 truncate">
                                  {videoClipboardLabel
                                    ? _ui("替换主视频")
                                    : _ui("剪贴板没有视频")}
                                </span>
                              </ContextMenu.Item>
                              <ContextMenu.Item
                                disabled={
                                  !insertStableShotId ||
                                  !onPasteVideo ||
                                  !videoClipboardLabel ||
                                  pastingVideoShotId != null
                                }
                                onSelect={() => {
                                  if (!insertStableShotId) return;
                                  void pasteVideoIntoShot(
                                    insertStableShotId,
                                    shot.shotNo,
                                    "append"
                                  );
                                }}
                                className="flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-xs outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-45"
                              >
                                <ClipboardPaste className="h-3.5 w-3.5" />
                                <span className="min-w-0 flex-1 truncate">
                                  {_ui("追加为新片段")}</span>
                              </ContextMenu.Item>
                              {videoClipboardLabel ? (
                                <ContextMenu.Label className="max-w-[220px] truncate px-2 py-1 text-[10px] text-muted-foreground">
                                  {videoClipboardLabel}
                                </ContextMenu.Label>
                              ) : null}
                              </>}</MediaMenuItems>
                            </ContextMenu.Content>
                          </ContextMenu.Portal>
                        </ContextMenu.Root>
                      </div>
                    </div>
                  );
                })}

                {STORYBOARD_MATRIX_VISIBLE_ROWS.map(row => (
                  <Fragment key={row.field}>
                    <div
                      role="rowheader"
                      className="sticky left-0 z-20 overflow-hidden border-b border-r px-1 py-2 text-[9px] font-semibold text-muted-foreground"
                      style={{
                        borderColor:
                          "color-mix(in srgb, var(--panel-border) 62%, transparent)",
                        background: "var(--background)",
                      }}
                    >
                      <div className="flex flex-col items-start gap-1">
                        <span className="block break-all">{_ui(row.label)}</span>
                        {isStoryboardVersionedField(row.field) ? (
                          <StoryboardFieldVersionSelect
                            label={_ui(row.label)}
                            track={
                              storyboardFieldVersions?.tracks[row.field] ?? {
                                currentRevision: 0,
                                history: [],
                              }
                            }
                            restoring={restoringStoryboardField === row.field}
                            onRestore={revision => {
                              if (!onRestoreStoryboardFieldVersion) return;
                              const field =
                                row.field as StoryboardVersionedField;
                              setRestoringStoryboardField(field);
                              void onRestoreStoryboardFieldVersion(
                                field,
                                revision
                              )
                                .then(() =>
                                  toast.success(
                                    `${_ui(row.label)}已恢复到 V${revision}，并保存为新版本`
                                  )
                                )
                                .catch(error =>
                                  toast.error(
                                    error instanceof Error
                                      ? error.message
                                      : `${_ui(row.label)}版本恢复失败`
                                  )
                                )
                                .finally(() =>
                                  setRestoringStoryboardField(current =>
                                    current === field ? null : current
                                  )
                                );
                            }}
                          />
                        ) : null}
                      </div>
                      {row.description ? (
                        <span className="mt-1 block text-[8px] font-normal leading-tight text-muted-foreground/70">
                          {_ui(row.description)}
                        </span>
                      ) : null}
                    </div>
                    {hasMatrixLeadingGap ? (
                      <div
                        aria-hidden="true"
                        role="cell"
                        className="border-b border-r"
                        style={{
                          borderColor:
                            "color-mix(in srgb, var(--panel-border) 62%, transparent)",
                          background: "var(--background)",
                        }}
                      />
                    ) : null}
                    {matrixShotEntries.entries.map(
                      ({ shot, originalIndex }) => {
                        const index = originalIndex;
                        const selected = selectedShotNo === shot.shotNo;
                        const creationShot = creationShotByNo.get(shot.shotNo);
                        const dropTarget =
                          matrixDropTarget?.targetIndex === index &&
                          matrixDropTarget.field === row.field;
                        const shotLabel = displayShotCode(shot);
                        const stableShotId = storyShotInsertIdentity(
                          shot,
                          index
                        );
                        const usesStartEndVideo = creationShot ? Boolean(storyboardVideoStartEndConfig(creationShot, creationShots)) : false;
                        const matrixVideoBlockReason = creationShot
                          ? videoPreparationBlockReason(
                              storyboardRenderShotWithDraft(
                                creationShot,
                                shot,
                                matrixDraftsRef.current.get(
                                  storyShotInsertIdentity(shot, index) ?? ""
                                )
                              ),
                              {
                                ready: usesStartEndVideo ? Boolean(shotVideoProviderStatus?.ready) : singleVideoReady(creationShot),
                                reason:
                                  shotVideoProviderStatus?.missing
                                    .filter(Boolean)
                                    .join("、") || "视频模型状态尚未就绪",
                              }
                            )
                          : "还没有可渲染的镜头记录";
                        const source = embeddedEditorMode && (!editionSource || editionSource === "working") && sharedVideo?.editSource && bookSourceCell(shot.publishingVideo, row.field);
                        const editSource = source ? (text: string) => sharedVideo?.editSource?.(
                          source.field === "picture" ? { ...source, picture: { text, sourceModuleIds: shot.publishingVideo?.sourceModuleIds ?? [] } } : source
                        ) : undefined;
                        if (row.field === "dialogue") {
                          return (
                            <StoryboardVoiceCell
                              key={`matrix-dialogue-${stableShotId ?? shot.shotNo}-${index}`}
                              shot={shot}
                              shotLabel={shotLabel}
                              selected={selected}
                              editable={Boolean(onUpdateShotField || editSource)}
                              onEditSource={source ? field => sharedVideo?.editSource?.({...source, field: field === "sound" ? "sound" : "voice"}) : undefined}
                              generationError={voiceGenerationErrors[`${storyId}:${stableShotId}`]}
                              generating={Boolean(
                                stableShotId &&
                                  generatingVoiceShotIds.includes(stableShotId)
                              )}
                              onFocus={() => onSelectShot?.(shot.shotNo)}
                              onCommit={(field, value) =>
                                onUpdateShotField?.(index, field, value)
                              }
                              onGenerate={
                                stableShotId && onGenerateShotVoice
                                  ? text =>
                                      onGenerateShotVoice(stableShotId, text)
                                  : undefined
                              }
                            />
                          );
                        }
                        return (
                          <StoryboardMatrixFieldCell
                            onEditSource={editSource}
                            key={
                              "matrix-" +
                              row.field +
                              "-" +
                              (shot.stableShotId ??
                                shot.shotIdentity ??
                                shot.shotNo) +
                              "-" +
                              index
                            }
                            value={shot[row.field]}
                            row={row}
                            shotLabel={shotLabel}
                            selected={selected}
                            dropTarget={dropTarget}
                            editable={Boolean(onUpdateShotField || editSource)}
                            onFocus={() => onSelectShot?.(shot.shotNo)}
                            onInputValue={value => {
                              const key = storyShotInsertIdentity(shot, index);
                              if (!key) return;
                              const current =
                                matrixDraftsRef.current.get(key) ?? {};
                              const next = { ...current, [row.field]: value };
                              matrixDraftsRef.current.set(key, next);
                              refreshMatrixDraftGuards(current => current + 1);
                            }}
                            onCommit={async value => {
                              const key = storyShotInsertIdentity(shot, index);
                              try {
                                await onUpdateShotField?.(
                                  index,
                                  row.field,
                                  value
                                );
                              } finally {
                                if (!key) return;
                                const current =
                                  matrixDraftsRef.current.get(key);
                                if (current?.[row.field] !== value) return;
                                const next = { ...current };
                                delete next[row.field];
                                if (Object.keys(next).length === 0) {
                                  matrixDraftsRef.current.delete(key);
                                } else {
                                  matrixDraftsRef.current.set(key, next);
                                }
                              }
                            }}
                            onDragStart={event => {
                              setDraggedMatrixCell({
                                sourceIndex: index,
                                field: row.field,
                              });
                              event.dataTransfer.effectAllowed = "move";
                              event.dataTransfer.setData(
                                "text/plain",
                                shotLabel + " " + _ui(row.label)
                              );
                            }}
                            onDragEnd={() => {
                              stopStoryboardDragScroll();
                              setDraggedMatrixCell(null);
                              setMatrixDropTarget(null);
                            }}
                            onDragOver={event => {
                              if (
                                !draggedMatrixCell ||
                                draggedMatrixCell.field !== row.field
                              ) {
                                return;
                              }
                              event.preventDefault();
                              event.stopPropagation();
                              event.dataTransfer.dropEffect = "move";
                              startStoryboardDragScroll(event.clientY);
                              autoScrollElementHorizontallyAtPoint(
                                boardScrollRef.current,
                                event.clientX
                              );
                              setMatrixDropTarget({
                                targetIndex: index,
                                field: row.field,
                              });
                            }}
                            onDragLeave={() => {
                              setMatrixDropTarget(current =>
                                current?.targetIndex === index &&
                                current.field === row.field
                                  ? null
                                  : current
                              );
                            }}
                            onDrop={event => dropMatrixCell(index, row, event)}
                            action={
                              row.field === "promptDraft" &&
                              onGenerateShotImages ? (
                                <ShotImageRenderControl
                                  key={`${storyId}:${storyShotInsertIdentity(shot, index)}`}
                                  storyId={storyId ?? 0}
                                  stableShotId={storyShotInsertIdentity(shot, index) ?? String(shot.shotNo)}
                                  label={shotLabel}
                                  material={materialState}
                                  disabled={!creationShot || !canStartRenderForShot(shot.shotNo)}
                                  busy={isShotRenderActive(shot.shotNo)}
                                  onSettingsChange={() => refreshImageSettings(value => value + 1)}
                                  onRender={async settings => { await renderConfiguredShotImages(shot, creationShot, index, settings); }}
                                />
                              ) : row.field === "videoPrompt" &&
                                creationShot &&
                                (onGenerateShotVideo ||
                                  (onEstimateStartEndShotVideo &&
                                    onGenerateStartEndShotVideo)) ? (
                                <div className="flex w-full flex-col gap-1">
                                  <div className="flex flex-col gap-1">
                                    {!usesStartEndVideo && <select
                                      aria-label={_ui("{0} 视频生成方式", [shotLabel])}
                                      value={videoMode(creationShot)}
                                      disabled={!onUpdateShotFields || isShotRenderActive(shot.shotNo)}
                                      onPointerDown={event => event.stopPropagation()}
                                      onClick={event => event.stopPropagation()}
                                      onChange={event => { event.stopPropagation(); void updateStartEndTuning(creationShot, { videoRenderMode: event.target.value as ShotVideoRenderMode }); }}
                                      className="h-7 w-full min-w-0 rounded-sm border border-border bg-background px-1 text-[9px] text-foreground"
                                    >
                                      <option value="economy">{_ui("经济单条 · Vidu 720p")}</option>
                                      <option value="existing">{shotVideoPriceProfile(shotVideoProviderStatus?.submitPath) === "mj-turbo" ? _ui("MJ · 4条候选 × 5秒") : _ui("原视频模型")}</option>
                                    </select>}
                                    <label
                                      className="sr-only"
                                      htmlFor={`shot-${shot.shotNo}-duration`}
                                    >
                                      {_ui("{0} 视频时长（秒）", [shotLabel])}
                                    </label>
                                    <select
                                      id={`shot-${shot.shotNo}-duration`}
                                      value={!usesStartEndVideo && videoPriceProfile(creationShot) === "mj-turbo" && matrixCostEstimate(shot).videoCny > 0 ? 5 : Math.max(usesStartEndVideo || videoMode(creationShot) === "economy" ? 1 : 3,
                                        startEndTuningOverrides[
                                          creationShot.stableShotId ??
                                            creationShot.shotIdentity ??
                                            ""
                                        ]?.durationSec ??
                                        storyboardStartEndDurationSec(
                                          creationShot.generationParams,
                                          creationShot.durationMs
                                        )
                                      )}
                                      disabled={!onUpdateShotFields || (!usesStartEndVideo && videoPriceProfile(creationShot) === "mj-turbo" && matrixCostEstimate(shot).videoCny > 0)}
                                      onPointerDown={event =>
                                        event.stopPropagation()
                                      }
                                      onClick={event => event.stopPropagation()}
                                      onChange={event => {
                                        event.stopPropagation();
                                        void updateStartEndTuning(
                                          creationShot,
                                          {
                                            durationSec: Number(
                                              event.target.value
                                            ),
                                          }
                                        );
                                      }}
                                      className="h-6 w-full min-w-0 rounded-sm border border-border bg-background px-1 text-[9px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 disabled:opacity-55"
                                      title={_ui("经济单条可按秒生成；MJ候选固定5秒；首尾帧保留原设置")}
                                    >
                                      {STORYBOARD_START_END_DURATION_OPTIONS.filter(seconds => usesStartEndVideo || videoMode(creationShot) === "economy" || seconds >= 3).map(
                                        seconds => (
                                          <option key={seconds} value={seconds}>
                                            {_ui("{0} 秒", [seconds])}
                                          </option>
                                        )
                                      )}
                                    </select>
                                    {(usesStartEndVideo || videoMode(creationShot) !== "economy") && <><label
                                      className="sr-only"
                                      htmlFor={`shot-${shot.shotNo}-amplitude`}
                                    >
                                      {_ui("{0} 运动幅度", [shotLabel])}
                                    </label>
                                    <select
                                      id={`shot-${shot.shotNo}-amplitude`}
                                      value={
                                        startEndTuningOverrides[
                                          creationShot.stableShotId ??
                                            creationShot.shotIdentity ??
                                            ""
                                        ]?.movementAmplitude ??
                                        storyboardStartEndAmplitude(
                                          creationShot.generationParams
                                        )
                                      }
                                      disabled={!onUpdateShotFields}
                                      onPointerDown={event =>
                                        event.stopPropagation()
                                      }
                                      onClick={event => event.stopPropagation()}
                                      onChange={event => {
                                        event.stopPropagation();
                                        void updateStartEndTuning(
                                          creationShot,
                                          {
                                            movementAmplitude: event.target
                                              .value as StoryboardStartEndAmplitude,
                                          }
                                        );
                                      }}
                                      className="h-6 w-full min-w-0 rounded-sm border border-border bg-background px-1 text-[9px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 disabled:opacity-55"
                                      title={_ui("画面运动幅度；变形大的镜头选「大」")}
                                    >
                                      {STORYBOARD_START_END_AMPLITUDE_OPTIONS.map(
                                        option => (
                                          <option
                                            key={option.value}
                                            value={option.value}
                                          >
                                            {_ui("幅度 {0}", [_ui(option.label)])}
                                          </option>
                                        )
                                      )}
                                    </select></>}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={
                                      Boolean(matrixVideoBlockReason) || preparingVideoShots.includes(shot.shotNo) ||
                                      !canStartRenderForShot(shot.shotNo)
                                    }
                                    onPointerDown={event =>
                                      event.stopPropagation()
                                    }
                                    onClick={event => {
                                      event.stopPropagation();
                                      void rerenderShotVideo(
                                        shot,
                                        creationShot
                                      );
                                    }}
                                    className={`inline-flex min-h-10 w-full flex-col items-center justify-center gap-0.5 py-1 rounded-sm border border-border bg-background px-1 text-[9px] font-semibold text-foreground transition hover:border-[var(--nayin-accent)] hover:bg-[var(--nayin-glow)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 disabled:opacity-55 ${matrixVideoBlockReason ? "disabled:cursor-not-allowed" : "disabled:cursor-wait"}`}
                                    aria-label={_ui("按视频要求渲染 {0} 视频", [shotLabel])}
                                    title={
                                      (matrixVideoBlockReason ? _ui(matrixVideoBlockReason) : null) ??
                                      _ui("先保存本镜文字并确认算力消耗，再生成候选 Take")
                                    }
                                  >
                                    <StoryboardVideoButtonContent
                                      checking={continuityCheckingByShot[shot.shotNo] === "video"}
                                      busy={preparingVideoShots.includes(shot.shotNo) || rerenderingShotNos.includes(shot.shotNo) || generatingVideoShotNos.includes(shot.shotNo)}
                                      estimatedCny={automaticVideoCost(shot, creationShot)}
                                      candidateCount={!usesStartEndVideo && videoPriceProfile(creationShot) === "mj-turbo" ? 4 : 1}
                                    />
                                  </button>
                                  <StoryboardVideoBlockHint reason={matrixVideoBlockReason} />
                                  {!matrixVideoBlockReason && creationShot && !storyboardVideoSourceFrame(storyboardAutomaticVideoShot(creationShot)) && <span className="text-[9px] text-muted-foreground">{_ui("含自动补图，随后生成视频")}</span>}
                                </div>
                              ) : null
                            }
                          />
                        );
                      }
                    )}
                  </Fragment>
                ))}

                <div
                  role="rowheader"
                  className="sticky left-0 z-20 overflow-hidden border-b border-r px-1 py-2 text-[9px] font-semibold text-muted-foreground"
                  style={{
                    borderColor:
                      "color-mix(in srgb, var(--panel-border) 62%, transparent)",
                    background: "var(--background)",
                  }}
                >
                  <span className="block">{_ui("预计费用")}</span>
                  <span className="mt-1 block text-[8px] font-normal leading-tight text-muted-foreground/70">
                    {_ui("图片与视频预估（不含旁白及提示词整理）· 提交前确认")}</span>
                </div>
                {hasMatrixLeadingGap ? (
                  <div
                    aria-hidden="true"
                    role="cell"
                    className="border-b border-r"
                    style={{
                      borderColor:
                        "color-mix(in srgb, var(--panel-border) 62%, transparent)",
                      background: "var(--background)",
                    }}
                  />
                ) : null}
                {matrixShotEntries.entries.map(({ shot }) => (
                  <StoryboardCostCell
                    key={`matrix-cost-${shot.stableShotId ?? shot.shotIdentity ?? shot.shotNo}`}
                    selected={selectedShotNo === shot.shotNo}
                    estimate={matrixCostEstimate(shot)}
                  />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div
            className="flex h-20 items-center justify-center gap-2 rounded-md border border-dashed text-[10px] text-muted-foreground"
            style={{ borderColor: "var(--panel-border)" }}
          >
            {isGeneratingScript ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Clapperboard className="h-3.5 w-3.5" />
            )}
            {isGeneratingScript
              ? _ui("正在写剧本并准备关键帧草稿")
              : _ui("还没有故事版，点“生成故事版”后会出现在这里")}
          </div>
        )}
      </div>
      {imageRenderDialogs}
      {publishingCoverReferenceDialog
        ? createPortal(
            <div
              className="fixed inset-0 z-[140] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
              role="dialog"
              aria-modal="true"
              aria-labelledby="storyboard-cover-reference-title"
              data-testid="storyboard-cover-reference-dialog"
            >
              <div className="w-full max-w-lg rounded-lg border border-border bg-background p-4 shadow-2xl">
                <h2
                  id="storyboard-cover-reference-title"
                  className="text-sm font-semibold text-foreground"
                >
                  {_ui("选择这组画面的封面风格")}</h2>
                <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                  {_ui("当前镜头还没有底图。选一张属于这个故事的封面候选，只作为本次静态画面的风格参考；不会自动采用正式封面，也不会改动视频。")}</p>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {inheritedPublishingCoverCandidates.map(candidate => {
                    const selected =
                      candidate.id === selectedPublishingCoverCandidateId;
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        className={`overflow-hidden rounded-md border bg-muted/20 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 ${
                          selected
                            ? "border-[var(--nayin-accent)] ring-2 ring-[var(--nayin-accent)]/20"
                            : "border-border hover:border-[var(--nayin-accent)]/55"
                        }`}
                        onClick={() =>
                          setSelectedPublishingCoverCandidateId(candidate.id)
                        }
                        aria-pressed={selected}
                        aria-label={_ui("选择封面候选 {0}", [candidate.id])}
                      >
                        <img
                          src={candidate.imageUrl}
                          alt=""
                          className="aspect-[3/4] w-full object-cover"
                        />
                        <span className="block truncate px-2 py-1.5 text-[10px] text-muted-foreground">
                          {_ui("候选 #")}{candidate.id}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    className="h-8 rounded-md border border-border px-3 text-[11px] text-muted-foreground transition hover:text-foreground"
                    onClick={() => {
                      setPublishingCoverReferenceDialog(null);
                      setSelectedPublishingCoverCandidateId(null);
                    }}
                  >
                    {_ui("取消")}</button>
                  <button
                    type="button"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--nayin-accent)] px-3 text-[11px] font-medium text-background transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                    disabled={selectedPublishingCoverCandidateId == null}
                    onClick={() => void continueWithPublishingCoverCandidate()}
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    {_ui("用作风格参考并继续")}</button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
      {imageEditDialog
        ? createPortal(
            <div
              className="fixed inset-0 z-[140] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
              role="dialog"
              aria-modal="true"
              aria-labelledby="storyboard-image-edit-title"
            >
              <div className="w-full max-w-md rounded-lg border border-border bg-background p-4 shadow-2xl">
                <div className="flex items-start gap-3">
                  <img
                    src={imageEditDialog.imageUrl}
                    alt={imageEditDialog.label}
                    className="h-16 w-16 shrink-0 rounded-md object-cover"
                  />
                  <div className="min-w-0">
                    <h2
                      id="storyboard-image-edit-title"
                      className="text-sm font-semibold text-foreground"
                    >
                      {_ui("基于当前图像修改")}</h2>
                    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                      {imageEditDialog.label} {_ui("· 图片 #")}{imageEditDialog.imageId}{" "}
                      {_ui("· 原图会保留，生成结果会成为新版本")}</p>
                  </div>
                </div>
                <textarea
                  autoFocus
                  value={imageEditInstruction}
                  onChange={event =>
                    setImageEditInstruction(event.target.value)
                  }
                  onKeyDown={event => {
                    if (
                      (event.metaKey || event.ctrlKey) &&
                      event.key === "Enter"
                    ) {
                      event.preventDefault();
                      void submitSelectedImageEdit();
                    }
                  }}
                  placeholder={_ui("例如：保留人物和构图，把红色空间改成更深的暗红，增加压迫感。")}
                  className="mt-4 min-h-24 w-full resize-y rounded-md border border-border bg-muted/20 px-3 py-2 text-xs leading-5 text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35"
                  disabled={imageEditSubmitting}
                />
                <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
                  {_ui("提交前会显示费用确认；不会覆盖当前图像，也不会自动改动视频。")}</p>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    className="h-8 rounded-md border border-border px-3 text-[11px] text-muted-foreground transition hover:text-foreground disabled:opacity-45"
                    onClick={() => {
                      setImageEditDialog(null);
                      setImageEditInstruction("");
                    }}
                    disabled={imageEditSubmitting}
                  >
                    {_ui("取消")}</button>
                  {imageEditSubmitting ? (
                    <button
                      type="button"
                      className="h-8 rounded-md border border-[var(--nayin-accent)]/35 px-3 text-[11px] text-[var(--nayin-accent)] transition hover:bg-[var(--nayin-accent)]/8"
                      onClick={() => {
                        setImageEditDialog(null);
                        setImageEditInstruction("");
                      }}
                    >
                      {_ui("后台运行")}</button>
                  ) : null}
                  <button
                    type="button"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--nayin-accent)] px-3 text-[11px] font-medium text-background transition hover:brightness-105 disabled:cursor-wait disabled:opacity-45"
                    onClick={() => void submitSelectedImageEdit()}
                    disabled={
                      imageEditSubmitting || !imageEditInstruction.trim()
                    }
                  >
                    {imageEditSubmitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {_ui("生成新版本")}</button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
      <StoryboardImageRenderMonitor
        monitor={imageRenderMonitor}
        onDismiss={() => setImageRenderMonitor(null)}
        onOpen={() => {
          if (imageRenderMonitor?.status !== "success") return;
          setPreviewMedia({
            kind: "image",
            url: imageRenderMonitor.imageUrl,
            label: `${imageRenderMonitor.label} · 新版本`,
          });
        }}
      />
      <StoryboardMediaPreviewDialog
        preview={previewMedia}
        onClose={() => setPreviewMedia(null)}
      />
      {hoveredImagePreview
        ? createPortal(
            <div
              role="tooltip"
              data-storyboard-hover-preview="image"
              className="pointer-events-none fixed z-[120] h-[280px] w-[280px] overflow-hidden rounded-md border border-border bg-black shadow-2xl"
              style={{
                left: hoveredImagePreview.left,
                top: hoveredImagePreview.top,
              }}
            >
              <img
                src={hoveredImagePreview.imageUrl}
                alt={hoveredImagePreview.label}
                className={
                  hoveredImagePreview.cropStyle
                    ? "absolute object-fill"
                    : "h-full w-full object-contain"
                }
                style={hoveredImagePreview.cropStyle}
              />
              <span className="absolute inset-x-0 bottom-0 bg-black/75 px-2 py-1 text-center text-[10px] text-white">
                {hoveredImagePreview.label}
              </span>
            </div>,
            document.body
          )
        : null}
      <StoryboardContinuityDialog
        open={continuityDialog != null}
        shotLabel={continuityDialog?.shotLabel ?? ""}
        renderKind={continuityDialog?.renderKind ?? "image"}
        options={continuityDialog?.options ?? []}
        mismatches={continuityDialog?.mismatches ?? []}
        onChoose={settleContinuityChoice}
        onCancel={() => settleContinuityChoice(null)}
      />
    </section>
  );
}
