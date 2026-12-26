import { withMediaChatSession, askMediaChatConfirmation } from "@/features/storyAgent/mediaChatSession";
import { requestNewVersion } from "./newVersionRequest";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { COVER_POLL_MS, GATEWAY_TIMEOUT_MESSAGE, IMAGE_TASK_POLL_LIMIT_MS, isGatewayTimeoutError } from "@/lib/imageTaskPolling";
import { prepareBookForVideo } from "@/features/bookVideo/bookPreparation";
import { useBookVideoSession } from "@/features/bookVideo/bookVideoSession";
import { useBookMediaSession } from "@/features/publishingAlbum/bookMediaSession";
import { DesktopWritingContext } from "@/features/writingCompanion/DesktopWritingContext";
import type { StudioCreateRequest } from "./StudioCreateMenu";
import { formatComputeQuote } from "@shared/computeMoney";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import {
  isPublishingCoverGenerationExpired,
  PUBLISHING_COVER_EXPIRED_MESSAGE,
} from "@shared/publishingDraft";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clipboard,
  Download,
  FilePenLine,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  Loader2,
  MessageCircleMore,
  RefreshCcw,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useStoryAgent,
  useStoryAgentActions,
} from "@/features/storyAgent/StoryAgentContext";
import { useStoryAgentChatSlice } from "@/features/storyAgent/spine/selectors";
import { StoryTitleInput } from "@/features/storyAgent/views/StoryTitleInput";
import { storySpineStore } from "@/features/storyAgent/spine/storySpine";
import { trpc } from "@/lib/trpc";
import {
  StoryContextShareDialog,
  InheritedStorySource,
  ShareBackButton,
} from "@/features/storyAgent/views/StoryContextShare";
import { optimizeImageForUpload } from "@/lib/imageUpload";
import {
  NARRATIVE_SPEC_IDS,
  NARRATIVE_SPEC_LABELS,
  type NarrativeSpecId,
} from "@shared/narrativeRhythm";
import {
  PUBLISHING_PLATFORM_REGISTRY,
  publishingDraftBufferKey,
  computePublishingTextOperationRequestHash,
  getPublishingContentError,
  getXThreadStats,
  type PublishingDraftContent,
  type PublishingCoverArtReference,
  type PublishingCoverRound,
  type PublishingPlatformId,
  type PublishingStoryCoreContent,
  type PublishingTextOperationKind,
  type PublishingTextOperationScope,
} from "@shared/publishingDraft";
import type { TextDraftVersion } from "@shared/textDraftHistory";
import {
  PUBLISHING_TREND_PLATFORM_IDS,
  emptyPublishingPlatformContextState,
  type PublishingPlatformContextSnapshot,
  type PublishingTrendPlatformId,
} from "@shared/publishingPlatformContext";
import {
  estimatePublishingCoverCost,
  estimatePublishingCoverFallbackCost,
} from "@shared/imageRenderCost";
import { usePublishingPlatformSelection } from "./PublishingPlatformPicker";
import { downloadPublishingCover } from "./publishingCoverExport";
import {
  getCoverGenerationPresentation,
  shouldRecoverCoverGeneration,
  claimAutoCoverRecoveryAttempt,
  type CoverGenerationMode,
} from "./publishingCoverGenerationState";
import {
  buildPublishableText,
  existingPublishingTabs,
  getPublishingEditorContent,
  publishingContentEquals,
  publishingConvertTargets,
  publishingErrorMessage,
  publishingStoryScopeMatches,
  publishingTextOperationScope,
  publishingTextOperationScopeMatches,
} from "./publishingDraftViewModel";
import { PublishingVersionControls } from "./PublishingVersionControls";
import { PublishingTrendTagPicker } from "./PublishingTrendTagPicker";
import {
  publishingOperationScope,
  publishingOperationScopeMatches,
  publishingTrendWriteScope,
} from "./publishingOperationScope";
import { PublishingAlbumWorkspace } from "../publishingAlbum/PublishingAlbumWorkspace";
import { PublishingImagePack } from "../publishingAlbum/PublishingImagePack";
import type { IllustrationPlacement } from "@shared/articleIllustrations";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export function textDraftChangeSummary(
  version: Pick<TextDraftVersion, "request" | "conversationDelta">
) {
  if (!version.request.parentId) return "首次根据聊天内容整理";
  if (!version.conversationDelta.length) return "沿用前一版内容重新整理";
  const userCount = version.conversationDelta.filter(
    message => message.role === "user"
  ).length;
  const assistantCount = version.conversationDelta.length - userCount;
  return [
    userCount ? `补充 ${userCount} 条` : "",
    assistantCount ? `助手整理 ${assistantCount} 条` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function openTextDraftHistory(versionId?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("dt:open-text-version-history", {
      detail: versionId ? { versionId } : undefined,
    })
  );
}

function createPublishingTextOperationIdentity(
  kind: PublishingTextOperationKind,
  scope: PublishingTextOperationScope,
  payload: unknown
) {
  const nonce =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return {
    operationToken: `${kind}-${nonce}`,
    requestHash: computePublishingTextOperationRequestHash({
      kind,
      scope,
      payload,
    }),
  };
}

type ScopedPlatformSnapshot = {
  storyId: number;
  versionId: string;
  platform: PublishingTrendPlatformId;
  sourceRevision: number;
  snapshot: PublishingPlatformContextSnapshot;
};

type PublishingCoverAssetView = {
  id: number;
  imageUrl: string;
  imageKey: string | null;
  shotIdentity: string | null;
  createdAt: Date;
};

function updateStoryListCover(storyId: number, imageUrl?: string | null) {
  if (!imageUrl) return;
  storySpineStore.getState().setStoryList(stories =>
    stories.map(story =>
      story.id === storyId ? { ...story, coverImageUrl: imageUrl } : story
    )
  );
}

type StoryScopedPublishingCover = {
  storyId: number;
  asset: PublishingCoverAssetView;
};

type PublishingCoverRoundView = PublishingCoverRound & {
  candidates: PublishingCoverAssetView[];
};

type StoryScopedPublishingCoverRounds = {
  storyId: number;
  rounds: PublishingCoverRoundView[];
};

type CoverArtDnaField = Exclude<
  keyof PublishingCoverArtReference,
  "label" | "imageUrl"
>;

type CoverReferenceAnalysisScope = {
  storyId: number | null;
  versionId: string;
};

export function isCurrentCoverReferenceAnalysis({
  requestId,
  currentRequestId,
  requestedScope,
  currentScope,
  activeStoryId,
}: {
  requestId: number;
  currentRequestId: number;
  requestedScope: CoverReferenceAnalysisScope;
  currentScope: CoverReferenceAnalysisScope;
  activeStoryId: number | null;
}): boolean {
  return (
    requestId === currentRequestId &&
    requestedScope.storyId != null &&
    requestedScope.storyId === currentScope.storyId &&
    requestedScope.versionId === currentScope.versionId &&
    publishingStoryScopeMatches(requestedScope.storyId, activeStoryId)
  );
}

const COVER_ART_DNA_FIELDS: Array<{
  key: CoverArtDnaField;
  label: string;
  placeholder: string;
}> = [
  { key: "style", label: "风格", placeholder: "如：纸本拼贴、表现主义绘画" },
  { key: "palette", label: "色彩", placeholder: "如：矿物色、局部高纯度红" },
  { key: "light", label: "光线", placeholder: "如：光成为实体、无明确光源" },
  { key: "composition", label: "构图", placeholder: "如：极端留白、失衡尺度" },
  { key: "material", label: "材质", placeholder: "如：粗纸纤维、透明树脂" },
  { key: "mood", label: "情绪", placeholder: "如：荒诞、温柔的不安" },
];

function uniqueCoverInstructions(values: string[]): string[] {
  const normalized = values
    .map(value => value.trim().slice(0, 2_000))
    .filter(Boolean);
  return normalized
    .filter((value, index) => normalized.lastIndexOf(value) === index)
    .slice(-20);
}

function instructionsFromRound(
  round: PublishingCoverRoundView | null | undefined
): string[] {
  return uniqueCoverInstructions([
    ...(round?.instructions ?? []),
    round?.feedback ?? "",
  ]);
}

function normalizeArtDnaValues(values: string[]): string[] {
  return Array.from(
    new Set(values.map(item => item.trim().slice(0, 300)).filter(Boolean))
  ).slice(0, 12);
}

function parseArtDnaInput(value: string): string[] {
  return normalizeArtDnaValues(value.split(/[\n,，、;；]+/));
}

function parseTags(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/[\s,，]+/)
        .map(tag => tag.trim().replace(/^#+/, ""))
        .filter(Boolean)
    )
  );
}

function ActionButton({
  children,
  onClick,
  disabled = false,
  primary = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 disabled:cursor-not-allowed disabled:opacity-45"
      style={
        primary
          ? {
              background: "var(--nayin-accent)",
              borderColor: "var(--nayin-accent)",
              color: "var(--background)",
            }
          : { borderColor: "var(--panel-border)" }
      }
    >
      {children}
    </button>
  );
}

export default function PublishingDraftWorkspace({
  onContinueToVideo,
  view = "all",
  storyboardOnly = false,
  onOpenWriting,
  onOpenImages,
  active = true,
  createRequest,
  onCreateRequestHandled,
}: {
  active?: boolean;
  onContinueToVideo?: () => void;
  view?: "all" | "text" | "images";
  storyboardOnly?: boolean;
  onOpenWriting?: () => void;
  onOpenImages?: () => void;
  createRequest?: StudioCreateRequest | null;
  onCreateRequestHandled?: () => void;
}) {
  const _ui = useDesktopUiText();
  const {
    activeStoryId,
    publishing,
    publishingBuffers,
  } = useStoryAgent();
  const { storyTitle } = useStoryAgentChatSlice();
  const {
    setPublishing,
    setPublishingBuffer,
    discardPublishingBuffer,
    ensureActiveStoryPersisted,
    loadStory,
    clearSelection,
    renameStory,
  } = useStoryAgentActions();
  const selection = usePublishingPlatformSelection();
  const chaptersEnabled = trpc.chapters.enabled.useQuery(undefined, { retry: false, refetchOnWindowFocus: false });
  const unifiedChapters = chaptersEnabled.data?.enabled === true;
  // After a gateway timeout the cover request may still finish server-side: follow the draft for ~10 min.
  const coverGatewayPollUntilRef = useRef(0);
  const readQuery = trpc.publishingDraft.read.useQuery(
    { storyId: activeStoryId && activeStoryId > 0 ? activeStoryId : 1 },
    {
      enabled: Boolean(activeStoryId && activeStoryId > 0), retry: false,
      refetchInterval: query => query.state.data?.coverRounds.some(round => round.qualityCheckPendingUntil) ? 1_500
        : Date.now() < coverGatewayPollUntilRef.current ? COVER_POLL_MS : 15_000,
      refetchOnWindowFocus: "always",
    }
  );
  const initBodyMut = trpc.publishingDraft.initBody.useMutation({ retry: false });
  const [startingBody, setStartingBody] = useState(false);
  const startingBodyRef = useRef(false);
  const focusNewBodyRef = useRef(false);
  const generateMut = trpc.publishingDraft.generate.useMutation();
  const convertMut = trpc.publishingDraft.convert.useMutation();
  const rewriteMut = trpc.publishingDraft.rewrite.useMutation();
  const repairFormattingMut =
    trpc.publishingDraft.repairFormatting.useMutation();
  const applyMut = trpc.publishingDraft.applyEdit.useMutation();
  const adoptTextMut = trpc.textDrafts.adopt.useMutation({ retry: false });
  const finishedProductQuery = trpc.publishingDraft.finishedProduct.useQuery(
    { storyId: activeStoryId ?? 0 },
    { enabled: Boolean(activeStoryId && activeStoryId > 0), retry: false }
  );
  const textDraftHistoryQuery = trpc.textDrafts.read.useQuery(
    { storyId: activeStoryId && activeStoryId > 0 ? activeStoryId : 1 },
    {
      enabled: Boolean(activeStoryId && activeStoryId > 0),
      retry: false,
      refetchOnWindowFocus: false,
    }
  );
  const updateFinishedProductMut =
    trpc.publishingDraft.updateFinishedProduct.useMutation();
  const refreshPlatformContextMut =
    trpc.publishingDraft.refreshPlatformContext.useMutation();
  const selectPlatformContextTagsMut =
    trpc.publishingDraft.selectPlatformContextTags.useMutation();
  const generateCoverMut = trpc.publishingDraft.generateCover.useMutation();
  const adoptCoverMut = trpc.publishingDraft.adoptCoverCandidate.useMutation();
  const analyzeReferenceMut = trpc.artAgent.analyzeReference.useMutation();
  const buildVideoStoryboardMut =
    trpc.publishingDraft.buildVideoStoryboard.useMutation();
  const initializeAlbumMut = trpc.publishingDraft.initializeAlbum.useMutation();
  const utils = trpc.useUtils();
  const bodyEditorRef = useRef<HTMLTextAreaElement>(null);
  const articleTopRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const showGenerated = () => requestAnimationFrame(() => articleTopRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
    window.addEventListener("dt:show-generated-text", showGenerated);
    return () => window.removeEventListener("dt:show-generated-text", showGenerated);
  }, []);
  const [rewriteInstruction, setRewriteInstruction] = useState("");
  const [coverStudioOpen, setCoverStudioOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [activeCoverRoundId, setActiveCoverRoundId] = useState<string | null>(
    null
  );
  const [selectedCoverAssetId, setSelectedCoverAssetId] = useState<
    number | null
  >(null);
  const [coverFeedback, setCoverFeedback] = useState("");
  const [coverInstructions, setCoverInstructions] = useState<string[]>([]);
  const [coverArtReference, setCoverArtReference] =
    useState<PublishingCoverArtReference | null>(null);
  const [coverReferencePreview, setCoverReferencePreview] = useState<
    string | null
  >(null);
  const coverReferenceInputRef = useRef<HTMLInputElement | null>(null);
  const coverReferenceAnalysisRequestRef = useRef(0);
  const coverReferenceAnalysisScopeRef = useRef<CoverReferenceAnalysisScope>({
    storyId: activeStoryId,
    versionId: publishing.activeVersionId ?? "v1",
  });
  const [coverGenerationMode, setCoverGenerationMode] =
    useState<CoverGenerationMode | null>(null);
  const coverGenerationInFlightRef = useRef(false);
  const recoveredCoverOperationRef = useRef<string | null>(null);
  const selectedIllustrationsRef = useRef<{ scope: string; placements: IllustrationPlacement[] }>({ scope: "", placements: [] });
  const [generatedCover, setGeneratedCover] =
    useState<StoryScopedPublishingCover | null>(null);
  const [generatedCoverRounds, setGeneratedCoverRounds] =
    useState<StoryScopedPublishingCoverRounds | null>(null);
  const [finishedProductPurpose, setFinishedProductPurpose] = useState("");
  const [videoSetupOpen, setVideoSetupOpen] = useState(false);
  const [albumWorkspaceOpen, setAlbumWorkspaceOpen] = useState(false);
  const [coverStudioReturnToAlbum, setCoverStudioReturnToAlbum] = useState(false);
  const [selectedNarrativeSpec, setSelectedNarrativeSpec] =
    useState<NarrativeSpecId>("video30");
  const [platformSnapshot, setPlatformSnapshot] =
    useState<ScopedPlatformSnapshot | null>(null);
  const [platformContextBusy, setPlatformContextBusy] = useState<{
    kind: "refresh" | "save";
    requestId: number;
  } | null>(null);
  const platformContextRequestRef = useRef(0);
  const publishingStateRef = useRef(publishing);
  publishingStateRef.current = publishing;
  const versionId = publishing.activeVersionId ?? "v1";
  coverReferenceAnalysisScopeRef.current = {
    storyId: activeStoryId,
    versionId,
  };

  useEffect(() => {
    coverReferenceAnalysisRequestRef.current += 1;
    setCoverStudioOpen(false);
    setShareOpen(false);
    setCoverStudioReturnToAlbum(false);
    setRewriteInstruction("");
    setActiveCoverRoundId(null);
    setSelectedCoverAssetId(null);
    setCoverFeedback("");
    setCoverInstructions([]);
    setCoverArtReference(null);
    setCoverReferencePreview(null);
    setCoverGenerationMode(null);
    coverGenerationInFlightRef.current = false;
    recoveredCoverOperationRef.current = null;
    setGeneratedCover(null);
    setGeneratedCoverRounds(null);
    setPlatformSnapshot(null);
    platformContextRequestRef.current += 1;
    setPlatformContextBusy(null);
  }, [activeStoryId, versionId]);

  const platform = publishing.activePlatform;
  const editorBuffer = activeStoryId == null ? undefined : publishingBuffers[
    publishingDraftBufferKey(activeStoryId, platform, versionId)
  ];
  const holdRemote = !unifiedChapters && Boolean(editorBuffer && (
    editorBuffer.textDraftVersionId || !publishing.drafts[platform] ||
    !publishingContentEquals(editorBuffer.content, publishing.drafts[platform]!.content)
  ));
  useEffect(() => {
    const readData = readQuery.data;
    const remote = readData?.publishing;
    if (!readData || !remote || readData.storyId !== activeStoryId) return;
    if (remote.revision >= publishing.revision) {
      setGeneratedCoverRounds({ storyId: readData.storyId, rounds: readData.coverRounds });
    }
    // Never pair unsaved text with the revision of a peer device's save.
    if (holdRemote) return;
    if (
      remote.revision > publishing.revision ||
      (remote.revision === publishing.revision &&
        remote.updatedAt > publishing.updatedAt)
    ) {
      setPublishing(remote);
    }
  }, [
    activeStoryId,
    publishing.revision,
    publishing.updatedAt,
    readQuery.data,
    holdRemote,
    setPublishing,
  ]);

  const activeVersion =
    publishing.versions?.find(version => version.versionId === versionId) ??
    publishing.versions?.[0] ??
    null;
  const finishedProduct = finishedProductQuery.data?.finishedProduct;
  useEffect(() => {
    const editing = finishedProduct?.versions.find(
      version => version.status === "editing"
    );
    setFinishedProductPurpose(editing?.purpose ?? "");
  }, [activeStoryId, finishedProduct?.revision]);
  useEffect(() => setAlbumWorkspaceOpen(false), [activeVersion?.versionId]);
  useEffect(() => setRewriteInstruction(""), [platform]);
  const adapter = PUBLISHING_PLATFORM_REGISTRY[platform];
  const draft = publishing.drafts[platform] ?? null;
  const trendPlatform = (
    PUBLISHING_TREND_PLATFORM_IDS as readonly string[]
  ).includes(platform)
    ? (platform as PublishingTrendPlatformId)
    : null;
  const platformContext = trendPlatform
    ? (activeVersion?.platformContexts?.[trendPlatform] ??
      emptyPublishingPlatformContextState(publishing.updatedAt))
    : null;
  const scopedPlatformSnapshot =
    platformSnapshot &&
    platformSnapshot.storyId === activeStoryId &&
    platformSnapshot.versionId === versionId &&
    platformSnapshot.platform === trendPlatform &&
    platformSnapshot.sourceRevision === (draft?.revision ?? 0)
      ? platformSnapshot.snapshot
      : null;
  const currentPlatformSnapshot =
    scopedPlatformSnapshot ??
    (platformContext?.selectedSnapshotId
      ? platformContext.snapshots.find(
          snapshot => snapshot.snapshotId === platformContext.selectedSnapshotId
        )
      : platformContext?.snapshots.at(-1)) ??
    null;
  const editorContent =
    activeStoryId == null
      ? null
      : getPublishingEditorContent({
          state: publishing,
          buffers: publishingBuffers,
          storyId: activeStoryId,
          platform,
          versionId,
        });
  const textDraftVersions = [...(textDraftHistoryQuery.data?.versions ?? [])]
    .filter(version => version.status === "ready" && version.generated && version.request.platform === platform)
    .reverse();
  // Legacy previews had no source ID: only an exact match can safely identify them.
  const previewVersion = textDraftVersions.find(version =>
    !version.adoption && (editorBuffer?.textDraftVersionId
      ? version.id === editorBuffer.textDraftVersionId
      : editorBuffer && publishingContentEquals(editorBuffer.content, version.generated!))
  );
  // 书稿模式下正文由 ChapterWorkspace 管理（生成的新稿会直接写入章节），
  // 发布稿缓冲区不再代表用户眼前的正文，不能再据此提示“未保存”。
  const dirty = !unifiedChapters && Boolean(
    editorContent && (previewVersion || !draft || !publishingContentEquals(editorContent, draft.content))
  );
  const tabs = existingPublishingTabs(publishing);
  const convertTargets = publishingConvertTargets(publishing);
  const sourcePlatform =
    tabs.find(candidate => candidate !== platform) ?? tabs[0];
  const saving = applyMut.isPending || adoptTextMut.isPending;
  const busy =
    startingBody ||
    generateMut.isPending ||
    convertMut.isPending ||
    rewriteMut.isPending ||
    repairFormattingMut.isPending ||
    saving;
  const finishedProductBusy = busy || updateFinishedProductMut.isPending;
  const coverBusy =
    coverGenerationMode !== null ||
    generateCoverMut.isPending ||
    adoptCoverMut.isPending ||
    analyzeReferenceMut.isPending;
  const importStoryboardMut = trpc.bookVideo.importStoryboard.useMutation({ retry: false });
  const importingStoryboard = useRef(false);
  const videoPreparing = buildVideoStoryboardMut.isPending || initializeAlbumMut.isPending || importStoryboardMut.isPending;
  const videoBusy = videoPreparing;
  const coverGenerationPresentation =
    getCoverGenerationPresentation(coverGenerationMode);
  const coverAsset =
    (generatedCover?.storyId === activeStoryId ? generatedCover.asset : null) ??
    (readQuery.data?.storyId === activeStoryId
      ? readQuery.data.coverAsset
      : null);
  const coverEstimate =
    readQuery.data?.coverEstimate ?? estimatePublishingCoverCost();
  const coverFallbackEstimate =
    readQuery.data?.coverFallbackEstimate ??
    estimatePublishingCoverFallbackCost();
  const coverRounds =
    generatedCoverRounds?.storyId === activeStoryId
      ? generatedCoverRounds.rounds
      : readQuery.data?.storyId === activeStoryId
        ? readQuery.data.coverRounds
        : [];
  const persistedCoverGeneration =
    readQuery.data?.storyId === activeStoryId
      ? readQuery.data.publishing.coverGeneration
      : null;
  const canUseCoverFallback =
    (persistedCoverGeneration?.status === "unknown" &&
      !persistedCoverGeneration.taskId &&
      (persistedCoverGeneration.provider ?? "midjourney") === "midjourney") ||
    (persistedCoverGeneration?.provider === "gpt-image" &&
      (persistedCoverGeneration.status === "failed" ||
        persistedCoverGeneration.status === "unknown"));
  const studioCoverRounds = coverRounds.filter(round => !round.outputKind);
  const activeCoverRound =
    studioCoverRounds.find(round => round.id === activeCoverRoundId) ??
    studioCoverRounds.at(-1) ??
    null;
  const selectedCoverAsset =
    activeCoverRound?.candidates.find(
      candidate => candidate.id === selectedCoverAssetId
    ) ?? null;
  const contentError = editorContent
    ? getPublishingContentError(platform, editorContent)
    : null;
  const xThreadStats =
    platform === "x" && editorContent ? getXThreadStats(editorContent) : null;
  const imageGenerationBlockedReason = saving
    ? "正在保存文案…"
    : coverBusy
      ? "图片任务正在处理，完成后即可继续。"
      : videoBusy
        ? "正在准备视频，完成后即可生成图片。"
        : busy
          ? "正在整理文案，完成后即可继续。"
          : !editorContent?.body.trim()
            ? "先写好并保存文案，即可根据文案生成图片。"
            : contentError
              ? contentError
              : dirty
                ? "当前文案有未保存的修改。保存后，再确认生成图片及费用。"
                : !draft
                  ? "请先在文字区选择并保存一版文案。"
                  : null;
  // 文字生成改由左侧聊天触发。旧的发布管理、平台热点和局部改写仍保留
  // 在数据与服务端中，但不再打断当前的“聊天 → 完整新稿”主流程。
  const legacyPublishingControlsVisible = false;

  const replaceContent = (next: PublishingDraftContent) => {
    if (activeStoryId == null) return;
    if (!draft) {
      setPublishingBuffer(activeStoryId, platform, next, versionId, previewVersion?.id);
      return;
    }
    if (!saving && !previewVersion && publishingContentEquals(next, draft.content)) {
      discardPublishingBuffer(activeStoryId, platform, versionId);
      return;
    }
    setPublishingBuffer(activeStoryId, platform, next, versionId, previewVersion?.id);
  };

  useEffect(() => {
    if (editorContent && focusNewBodyRef.current) {
      focusNewBodyRef.current = false;
      bodyEditorRef.current?.focus();
    }
  }, [editorContent]);

  const startBlankBody = async () => {
    if (busy || startingBodyRef.current) return;
    startingBodyRef.current = true;
    setStartingBody(true);
    const accountId = storySpineStore.getState().accountId;
    try {
      const storyId = await ensureActiveStoryPersisted();
      const scope = storySpineStore.getState();
      if (scope.accountId !== accountId || scope.activeStoryId !== storyId) return;
      await initBodyMut.mutateAsync({ storyId });
      const result = await utils.publishingDraft.read.fetch({ storyId });
      const current = storySpineStore.getState();
      if (current.accountId !== accountId || current.activeStoryId !== storyId || current.storyScopeEpoch !== scope.storyScopeEpoch) return;
      focusNewBodyRef.current = true;
      setPublishing(result.publishing);
    } catch (error) {
      toast.error(publishingErrorMessage(error, "无法开始写正文，请重试"));
    } finally {
      startingBodyRef.current = false;
      setStartingBody(false);
    }
  };

  const generateOrConvert = async () => {
    if (activeStoryId == null || busy) return;
    try {
      const storyId = await ensureActiveStoryPersisted();
      if (publishing.core && sourcePlatform) {
        const scope = publishingTextOperationScope({
          storyId,
          state: publishing,
          platform,
          sourcePlatform,
        });
        const payload = { sourcePlatform, targetPlatform: platform };
        const identity = createPublishingTextOperationIdentity(
          "convert",
          scope,
          payload
        );
        const result = await convertMut.mutateAsync({
          storyId,
          sourcePlatform,
          targetPlatform: platform,
          scope,
          ...identity,
        });
        if (
          !publishingStoryScopeMatches(
            storyId,
            storySpineStore.getState().activeStoryId
          )
        )
          return;
        if (
          !publishingTextOperationScopeMatches(result.operationScope, {
            storyId,
            state: publishingStateRef.current,
            platform: result.operationScope.platform,
            sourcePlatform: result.operationScope.sourcePlatform,
          })
        )
          return;
        setPublishing(result.publishing);
        if (result.status === "candidate") {
          setPublishingBuffer(storyId, platform, result.content, versionId, undefined, "generated");
        }
        toast.success(
          result.status === "candidate"
            ? `${adapter.label}已有稿件，转换结果已放入编辑器等待应用`
            : `已转换为 ${adapter.label}`
        );
      } else {
        const scope = publishingTextOperationScope({
          storyId,
          state: publishing,
          platform,
        });
        const payload = {
          activePlatform: platform,
          selectedPlatforms: publishing.selectedPlatforms,
        };
        const identity = createPublishingTextOperationIdentity(
          "generate",
          scope,
          payload
        );
        const result = await generateMut.mutateAsync({
          storyId,
          activePlatform: platform,
          selectedPlatforms: publishing.selectedPlatforms,
          basePublishingRevision: publishing.revision,
          scope,
          ...identity,
        });
        if (
          !publishingStoryScopeMatches(
            storyId,
            storySpineStore.getState().activeStoryId
          )
        )
          return;
        if (
          !publishingTextOperationScopeMatches(result.operationScope, {
            storyId,
            state: publishingStateRef.current,
            platform: result.operationScope.platform,
            sourcePlatform: result.operationScope.sourcePlatform,
          })
        )
          return;
        setPublishing(result.publishing);
        toast.success(`${adapter.label}文字稿已生成`);
      }
    } catch (error) {
      toast.error(
        publishingErrorMessage(
          error,
          "文字稿生成失败，左侧对话和编辑内容都还在"
        )
      );
    }
  };

  const convertTo = async (targetPlatform: PublishingPlatformId) => {
    if (activeStoryId == null || !draft || busy) return;
    try {
      const storyId = await ensureActiveStoryPersisted();
      const scope = publishingTextOperationScope({
        storyId,
        state: publishing,
        platform: targetPlatform,
        sourcePlatform: platform,
      });
      const payload = { sourcePlatform: platform, targetPlatform };
      const identity = createPublishingTextOperationIdentity(
        "convert",
        scope,
        payload
      );
      const result = await convertMut.mutateAsync({
        storyId,
        sourcePlatform: platform,
        targetPlatform,
        scope,
        ...identity,
      });
      if (
        !publishingStoryScopeMatches(
          storyId,
          storySpineStore.getState().activeStoryId
        )
      )
        return;
      if (
        !publishingTextOperationScopeMatches(result.operationScope, {
          storyId,
          state: publishingStateRef.current,
          platform: result.operationScope.platform,
          sourcePlatform: result.operationScope.sourcePlatform,
        })
      )
        return;
      setPublishing(result.publishing);
      if (result.status === "candidate") {
        setPublishingBuffer(storyId, targetPlatform, result.content, versionId, undefined, "generated");
      } else {
        discardPublishingBuffer(storyId, targetPlatform, versionId);
      }
      toast.success(
        result.status === "candidate"
          ? `${PUBLISHING_PLATFORM_REGISTRY[targetPlatform].label}已有稿件，候选已放入编辑器`
          : `已转为 ${PUBLISHING_PLATFORM_REGISTRY[targetPlatform].label}`
      );
    } catch (error) {
      toast.error(publishingErrorMessage(error, "平台转换失败，原稿没有变化"));
    }
  };

  const rewriteDraft = async () => {
    if (
      !draft ||
      !editorContent ||
      !rewriteInstruction.trim() ||
      activeStoryId == null ||
      busy
    ) {
      return;
    }
    const storyId = activeStoryId;
    try {
      const scope = publishingTextOperationScope({
        storyId,
        state: publishing,
        platform,
      });
      const payload = {
        instruction: rewriteInstruction.trim(),
        content: editorContent,
      };
      const identity = createPublishingTextOperationIdentity(
        "rewrite",
        scope,
        payload
      );
      const result = await rewriteMut.mutateAsync({
        storyId,
        platform,
        instruction: rewriteInstruction.trim(),
        content: editorContent,
        baseDraftRevision: draft.revision,
        scope,
        ...identity,
      });
      if (
        !publishingStoryScopeMatches(
          storyId,
          storySpineStore.getState().activeStoryId
        )
      ) {
        return;
      }
      if (
        !publishingTextOperationScopeMatches(result.operationScope, {
          storyId,
          state: publishingStateRef.current,
          platform: result.operationScope.platform,
          sourcePlatform: result.operationScope.sourcePlatform,
        })
      )
        return;
      setPublishingBuffer(storyId, platform, result.content, versionId, undefined, "generated");
      setRewriteInstruction("");
      toast.success("改写预览已放进编辑器；看完后再决定是否应用");
    } catch (error) {
      toast.error(
        publishingErrorMessage(error, "文案改写失败，当前稿件没有变化")
      );
    }
  };

  const repairFormatting = async () => {
    if (!draft || !editorContent || activeStoryId == null || busy) return;
    const storyId = activeStoryId;
    try {
      const scope = publishingTextOperationScope({
        storyId,
        state: publishing,
        platform,
      });
      const payload = { content: editorContent };
      const identity = createPublishingTextOperationIdentity(
        "format_repair",
        scope,
        payload
      );
      const result = await repairFormattingMut.mutateAsync({
        storyId,
        platform,
        content: editorContent,
        baseDraftRevision: draft.revision,
        scope,
        ...identity,
      });
      if (
        !publishingStoryScopeMatches(
          storyId,
          storySpineStore.getState().activeStoryId
        )
      )
        return;
      if (
        !publishingTextOperationScopeMatches(result.operationScope, {
          storyId,
          state: publishingStateRef.current,
          platform: result.operationScope.platform,
          sourcePlatform: result.operationScope.sourcePlatform,
        })
      )
        return;
      replaceContent(result.content);
      toast.success(
        publishingContentEquals(result.content, editorContent)
          ? "当前格式已经符合平台要求"
          : "格式修复预览已放进编辑器；确认后再应用"
      );
    } catch (error) {
      toast.error(
        publishingErrorMessage(error, "格式修复失败，当前内容没有变化")
      );
    }
  };

  const applyChanges = async () => {
    if (!editorContent || !dirty || activeStoryId == null || busy)
      return;
    try {
      const storyId = await ensureActiveStoryPersisted();
      if (previewVersion && textDraftHistoryQuery.data) {
        const result = await adoptTextMut.mutateAsync({
          storyId,
          versionId: previewVersion.id,
          expectedRevision: textDraftHistoryQuery.data.revision,
          expectedPublishingRevision: publishing.revision,
          content: editorContent,
          feedback: "",
        });
        utils.textDrafts.read.setData({ storyId }, result.history);
        const current = storySpineStore.getState();
        if (current.activeStoryId !== storyId || current.publishing.activePlatform !== platform ||
            (current.publishing.activeVersionId ?? "v1") !== versionId ||
            current.publishing.revision > result.publishing.revision) return;
        const remaining = current.publishingBuffers[publishingDraftBufferKey(storyId, platform, versionId)];
        setPublishing(result.publishing);
        if (remaining === editorBuffer) discardPublishingBuffer(storyId, platform, versionId);
        await utils.publishingDraft.read.invalidate({ storyId });
        toast.success("新版本已保存");
        return;
      }
      if (!draft) {
        toast.error("请从文字历史选择要采用的文稿");
        return;
      }
      const result = await applyMut.mutateAsync({
        storyId,
        platform,
        content: editorContent,
        baseDraftRevision: draft.revision,
      });
      const current = storySpineStore.getState();
      if (
        current.activeStoryId !== storyId ||
        current.publishing.activePlatform !== platform ||
        (current.publishing.activeVersionId ?? "v1") !== versionId ||
        current.publishing.revision > result.publishing.revision
      ) return;
      const remaining = current.publishingBuffers[
        publishingDraftBufferKey(storyId, platform, versionId)
      ];
      setPublishing(result.publishing);
      // A save response must not discard text entered while it was in flight.
      if (remaining === editorBuffer) {
        discardPublishingBuffer(storyId, platform, versionId);
      }
      toast.success("稿件已保存");
    } catch (error) {
      toast.error(
        publishingErrorMessage(error, "修改暂时没有保存，编辑内容仍在")
      );
    }
  };

  const discardChanges = () => {
    if (!dirty || activeStoryId == null || busy) return;
    discardPublishingBuffer(activeStoryId, platform, versionId);
    setRewriteInstruction("");
    toast.success("已放弃这次修改，恢复到已应用版本");
  };

  const copyText = async () => {
    if (!editorContent) return;
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("浏览器不允许访问剪贴板");
      await navigator.clipboard.writeText(
        buildPublishableText(editorContent, platform)
      );
      toast.success(`已复制 ${adapter.label} 文案`);
    } catch (error) {
      toast.error(publishingErrorMessage(error, "复制失败，请手动选择文案"));
    }
  };

  const openCoverStudio = (returnToAlbum = false) => {
    const latestRound = studioCoverRounds.at(-1) ?? null;
    setActiveCoverRoundId(latestRound?.id ?? null);
    setSelectedCoverAssetId(null);
    setCoverFeedback("");
    setCoverInstructions(instructionsFromRound(latestRound));
    setCoverArtReference(latestRound?.artReference ?? null);
    setCoverReferencePreview(latestRound?.artReference?.imageUrl ?? null);
    setCoverStudioReturnToAlbum(returnToAlbum);
    setCoverStudioOpen(true);
  };

  const analyzeCoverArtReference = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      if (!file.type.startsWith("image/")) toast.error("请选择一张图片");
      return;
    }
    const storyId = activeStoryId;
    const capturedVersionId = versionId;
    const requestId = ++coverReferenceAnalysisRequestRef.current;
    const isCurrentRequest = () =>
      isCurrentCoverReferenceAnalysis({
        requestId,
        currentRequestId: coverReferenceAnalysisRequestRef.current,
        requestedScope: { storyId, versionId: capturedVersionId },
        currentScope: coverReferenceAnalysisScopeRef.current,
        activeStoryId: storySpineStore.getState().activeStoryId,
      });
    try {
      const optimized = await optimizeImageForUpload(file, {
        profile: "analysis",
      });
      const result = await analyzeReferenceMut.mutateAsync({
        imageBase64: optimized.base64,
        mimeType: optimized.mimeType,
        fileName: optimized.fileName,
        instruction:
          "只提取可迁移的美术语言，不要把图中的人物、物体、地点或情节当成生成内容。",
      });
      if (!isCurrentRequest()) return;
      const persistentImageUrl =
        !result.originalImageUrl.startsWith("data:") &&
        result.originalImageUrl.length <= 2_000
          ? result.originalImageUrl
          : undefined;
      setCoverArtReference({
        label: (file.name.trim() || "用户参考图").slice(0, 160),
        ...(persistentImageUrl ? { imageUrl: persistentImageUrl } : {}),
        style: normalizeArtDnaValues(result.analysis.visualStyle),
        palette: normalizeArtDnaValues(result.analysis.colorPalette),
        light: normalizeArtDnaValues(
          result.analysis.lighting ? [result.analysis.lighting] : []
        ),
        composition: normalizeArtDnaValues(
          result.analysis.composition ? [result.analysis.composition] : []
        ),
        material: normalizeArtDnaValues(
          result.analysis.materialsAndTextures ?? []
        ),
        mood: normalizeArtDnaValues(result.analysis.mood),
      });
      setCoverReferencePreview(optimized.dataUrl);
      toast.success("参考图已分析；你可以修改下面的美术 DNA");
    } catch (error) {
      if (!isCurrentRequest()) return;
      toast.error(
        publishingErrorMessage(error, "参考图分析失败，现有美术方向没有改变")
      );
    } finally {
      if (coverReferenceInputRef.current) {
        coverReferenceInputRef.current.value = "";
      }
    }
  };

  const updateCoverArtDna = (field: CoverArtDnaField, value: string) => {
    setCoverArtReference(current =>
      current ? { ...current, [field]: parseArtDnaInput(value) } : current
    );
  };

  const removeCoverInstruction = (index: number) => {
    setCoverInstructions(current =>
      current.filter((_, candidateIndex) => candidateIndex !== index)
    );
  };

  const updateCoverInstruction = (index: number, value: string) => {
    setCoverInstructions(current =>
      current.map((instruction, candidateIndex) =>
        candidateIndex === index ? value : instruction
      )
    );
  };

  const generateCover = async (
    mode: "fresh" | "revise",
    existingOperationToken?: string,
    provider: "midjourney" | "gpt-image" | "flux-schnell" = "midjourney",
    materialRequest?: { coverId: number; instruction: string; kind: "illustration" | "body-texture" },
    coverInstruction?: string,
    selectedText?: string
  ) => {
    if (
      !draft ||
      dirty ||
      activeStoryId == null ||
      (!existingOperationToken && coverBusy) ||
      coverGenerationInFlightRef.current
    )
      return;
    if (mode === "revise" && !selectedCoverAsset && !existingOperationToken && !materialRequest)
      return;
    const storyId = activeStoryId;
    const operationToken =
      existingOperationToken ?? `cover-${crypto.randomUUID()}`;
    const submittedInstructions = materialRequest ? uniqueCoverInstructions([materialRequest.instruction]) : uniqueCoverInstructions([
      ...coverInstructions,
      coverInstruction ?? coverFeedback,
    ]);
    coverGenerationInFlightRef.current = true;
    setCoverGenerationMode(mode);
    try {
      const result = await generateCoverMut.mutateAsync({
        storyId,
        platform,
        provider,
        basePublishingRevision: publishing.revision,
        referenceAssetId:
          materialRequest?.coverId ?? (mode === "revise" ? selectedCoverAsset?.id : undefined),
        outputKind: materialRequest?.kind,
        selectedText,
        feedback: materialRequest ? materialRequest.instruction.trim() || undefined : (coverInstruction ?? coverFeedback).trim() || undefined,
        instructions: submittedInstructions,
        artReference: materialRequest ? null : coverArtReference,
        operationToken,
        costConfirmation: {
          accepted: true,
          estimatedCny:
            provider === "midjourney"
              ? coverEstimate.estimatedCny
              : coverFallbackEstimate.estimatedCny,
        },
      });
      if (result.status === "confirmation_required") {
        toast.error(
          `费用预估已变化，请重新确认${formatComputeQuote(result.estimate.estimatedCny).replace(/算力$/, _ui("算力"))}`
        );
        return;
      }
      if (result.status === "error") {
        if (
          publishingStoryScopeMatches(
            storyId,
            storySpineStore.getState().activeStoryId
          )
        ) {
          setPublishing(result.publishing);
          utils.publishingDraft.read.setData({ storyId }, () => ({
            storyId,
            storyRevision: result.storyRevision,
            publishing: result.publishing,
            coverAsset: result.coverAsset,
            coverRounds: result.coverRounds,
            coverEstimate:
              provider === "midjourney"
                ? {
                    currency: result.estimate.currency,
                    estimatedCny: result.estimate.estimatedCny,
                    candidateCount: 4,
                  }
                : coverEstimate,
            coverFallbackEstimate:
              provider === "gpt-image"
                ? {
                    currency: result.estimate.currency,
                    estimatedCny: result.estimate.estimatedCny,
                    candidateCount: 1,
                  }
                : coverFallbackEstimate,
          }));
          setGeneratedCoverRounds({ storyId, rounds: result.coverRounds });
        }
        toast.error(result.error);
        return;
      }
      if (
        !publishingStoryScopeMatches(
          storyId,
          storySpineStore.getState().activeStoryId
        )
      )
        return;
      setPublishing(result.publishing);
      utils.publishingDraft.read.setData({ storyId }, () => {
        return {
          storyId,
          storyRevision: result.storyRevision,
          publishing: result.publishing,
          coverAsset: result.coverAsset,
          coverRounds: result.coverRounds,
          coverEstimate:
            provider === "midjourney"
              ? {
                  currency: result.estimate.currency,
                  estimatedCny: result.estimate.estimatedCny,
                  candidateCount: 4,
                }
              : coverEstimate,
          coverFallbackEstimate:
            provider === "gpt-image"
              ? {
                  currency: result.estimate.currency,
                  estimatedCny: result.estimate.estimatedCny,
                  candidateCount: 1,
                }
              : coverFallbackEstimate,
        };
      });
      setGeneratedCoverRounds({ storyId, rounds: result.coverRounds });
      if (result.coverRound.outputKind) {
        toast.success(`${result.coverRound.outputKind === "body-texture" ? "花纹底图" : "横版插图"}已生成，请在正文下方选择一张使用`);
        return;
      }
      updateStoryListCover(
        storyId,
        result.coverAsset?.imageUrl ?? result.coverRound.candidates[0]?.imageUrl
      );
      setActiveCoverRoundId(result.coverRound.id);
      setSelectedCoverAssetId(null);
      setCoverInstructions(
        result.coverRound.instructions ?? submittedInstructions
      );
      setCoverArtReference(result.coverRound.artReference ?? coverArtReference);
      setCoverFeedback("");
      const flaggedCount =
        result.coverRound.qualityFlaggedAssetIds?.length ?? 0;
      toast.success(
        result.coverRound.qualityCheckUnavailable
          ? `新一轮 ${result.coverRound.candidates.length} 张候选已就绪，但本轮未经过像素质检，请自行确认有无文字`
          : flaggedCount > 0
            ? `新一轮 ${result.coverRound.candidates.length} 张候选已就绪，其中 ${flaggedCount} 张被标记为疑似含文字，正式封面没有改变`
            : `新一轮 ${result.coverRound.candidates.length} 张候选已就绪，正式封面没有改变`
      );
    } catch (error) {
      if (isGatewayTimeoutError(error instanceof Error ? error.message : String(error))) {
        coverGatewayPollUntilRef.current = Date.now() + IMAGE_TASK_POLL_LIMIT_MS;
        toast.info(GATEWAY_TIMEOUT_MESSAGE);
      } else {
        toast.error(
          publishingErrorMessage(error, "封面生成失败，原封面仍然保留")
        );
      }
    } finally {
      coverGenerationInFlightRef.current = false;
      setCoverGenerationMode(current => (current === mode ? null : current));
      void utils.publishingDraft.read.invalidate({ storyId });
      void utils.storyAgent.storyMaterialState.invalidate({ storyId });
      void utils.storyAgent.storyImages.invalidate({ storyId });
    }
  };

  useEffect(() => {
    if (
      !shouldRecoverCoverGeneration(persistedCoverGeneration) ||
      persistedCoverGeneration.versionId !== publishing.activeVersionId ||
      recoveredCoverOperationRef.current ===
        persistedCoverGeneration.operationToken ||
      coverGenerationInFlightRef.current
    ) {
      return;
    }
    recoveredCoverOperationRef.current =
      persistedCoverGeneration.operationToken;
    if (!claimAutoCoverRecoveryAttempt(persistedCoverGeneration.operationToken)) {
      return;
    }
    void generateCover(
      persistedCoverGeneration.referenceAssetId ? "revise" : "fresh",
      persistedCoverGeneration.operationToken,
      persistedCoverGeneration.provider ?? "midjourney"
    );
  }, [
    persistedCoverGeneration?.operationToken,
    persistedCoverGeneration?.error,
    persistedCoverGeneration?.status,
    persistedCoverGeneration?.taskId,
    persistedCoverGeneration?.versionId,
    publishing.activeVersionId,
  ]);

  const openVideoSetup = async (preferredDuration?: string) => {
    if (activeStoryId == null || coverBusy || dirty || videoBusy) return;
    // 书稿模式：视频以章节正文为准，不再要求旧发布稿正文非空。
    if (!activeVersion || (!unifiedChapters && !editorContent?.body.trim())) { toast.info("请先保存书稿，再制作视频"); return; }
    const scope = storySpineStore.getState();
    let videoBody = editorContent?.body ?? "";
    let bookMode = false;
    try {
      if(unifiedChapters) {
        // 先落盘章节里未保存的手动修改（失败则提示并中止），再读取已保存的章节正文。
        await prepareBookForVideo(activeStoryId,scope.accountId);
        const chapters = await utils.chapters.list.fetch({storyId:activeStoryId});
        const chapterBody = chapters.map(chapter => chapter.blocks.body).join("\n\n").trim();
        if (chapterBody) { videoBody = chapterBody; bookMode = true; }
      }
    }
    catch(error){toast.error(error instanceof Error?error.message:"书稿保存失败");return;}
    if (!videoBody.trim()) { toast.info("请先在章节里写入正文并保存，再制作视频"); return; }
    const currentScope=storySpineStore.getState();
    if(currentScope.activeStoryId!==activeStoryId || currentScope.accountId!==scope.accountId || currentScope.storyScopeEpoch!==scope.storyScopeEpoch)return;
    useBookMediaSession.getState().setSession(null);
    useBookVideoSession.getState().setSession({storyId:activeStoryId,accountId:scope.accountId,epoch:scope.storyScopeEpoch,versionId:activeVersion.versionId, preferredDuration,
      layout:{body:videoBody,illustrations:bookMode ? [] : selectedIllustrationsRef.current.scope === `${activeStoryId}:${activeVersion.versionId}:${platform}` ? selectedIllustrationsRef.current.placements : []},
      onAdopt:async()=>{await loadStory(activeStoryId,{silent:true,expectedActiveStoryId:activeStoryId});onContinueToVideo?.()},
      onAlbum:()=>{
        useBookVideoSession.getState().setSession(null);
        const current = publishingStateRef.current;
        const version = current.versions?.find(item => item.versionId === current.activeVersionId);
        if (version?.album) {
          setAlbumWorkspaceOpen(true);
          if (!unifiedChapters) onOpenImages?.();
          return;
        }
        setSelectedNarrativeSpec("album9");
        setVideoSetupOpen(true);
      },
    });
    toast.info("在左侧聊聊视频的用途和想法");
  };

  useEffect(() => {
    if (!createRequest || createRequest.storyId !== activeStoryId || createRequest.kind !== "video") return;
    onCreateRequestHandled?.();
    if (unifiedChapters && createRequest.storyboardChapterId) {
      if (importingStoryboard.current || coverBusy || videoBusy) {
        toast.info(_ui("当前生成还在进行，请完成后再制作视频。"));
        return;
      }
      importingStoryboard.current = true;
      const scope = storySpineStore.getState();
      const isCurrent = () => {
        const now = storySpineStore.getState();
        return now.activeStoryId === scope.activeStoryId && now.accountId === scope.accountId && now.storyScopeEpoch === scope.storyScopeEpoch;
      };
      void (async () => {
        let progress: ReturnType<typeof toast.loading> | undefined;
        try {
          await prepareBookForVideo(createRequest.storyId, scope.accountId);
          if (!isCurrent()) return;
          const source = await utils.bookVideo.importReview.fetch({ storyId: createRequest.storyId, chapterId: createRequest.storyboardChapterId }, { staleTime: 0 });
          if (!isCurrent()) return;
          const accepted = createRequest.approvedManuscriptFingerprint === source.fingerprint || await withMediaChatSession(createRequest.storyId, () =>
            askMediaChatConfirmation({ storyId: createRequest.storyId, kind: "placement", bookReview: source,
              text: "用这版分镜建立新的视频版本吗？书内图片会放到对应镜头作参考，台词会生成字幕。已有视频版本会保留。" }) ?? Promise.resolve(false));
          if (!accepted) return;
          if (!isCurrent()) return;
          progress = toast.loading(_ui("正在把已确认的分镜和素材放入剪辑台…"));
          await importStoryboardMut.mutateAsync({ storyId: createRequest.storyId, id: createRequest.id,
            chapterId: createRequest.storyboardChapterId!, expectedFingerprint: source.fingerprint });
          if (!isCurrent()) return;
          await utils.bookVideo.list.invalidate({ storyId: createRequest.storyId });
          await utils.bookWorkflow.get.invalidate({ storyId: createRequest.storyId });
          await utils.storyAgent.storyMaterialState.invalidate({ storyId: createRequest.storyId });
          if (!isCurrent()) return;
          const refreshLoadEpoch = storySpineStore.getState().storyLoadEpoch + 1;
          await loadStory(createRequest.storyId, { silent: true, expectedActiveStoryId: createRequest.storyId });
          const refreshed = storySpineStore.getState();
          // Our reload advances the scope once. Another load or account/story switch cancels navigation.
          if (refreshed.accountId !== scope.accountId || refreshed.activeStoryId !== createRequest.storyId ||
              refreshed.storyLoadEpoch !== refreshLoadEpoch || refreshed.storyScopeEpoch !== scope.storyScopeEpoch + 1) return;
          useBookVideoSession.getState().setSession(null);
          onContinueToVideo?.();
          toast.success(_ui("当前分镜已放入视频表格"));
        } catch (cause) {
          if (isCurrent()) toast.error(cause instanceof Error ? cause.message : _ui("分镜未导入，请重试"));
        } finally {
          if (progress !== undefined) toast.dismiss(progress);
          importingStoryboard.current = false;
        }
      })();
      return;
    }
    if (unifiedChapters) {
      requestNewVersion({ storyId: createRequest.storyId, presentation: "film", instruction: createRequest.instruction });
      return;
    }
    if (!draft || dirty || !editorContent?.body.trim()) {
      toast.info("请先在文字区保存当前文案，再制作视频。");
      onOpenWriting?.();
      return;
    }
    if (coverBusy || videoBusy) {
      toast.info("当前生成还在进行，请完成后再制作视频。");
      return;
    }
    void openVideoSetup();
  }, [createRequest, activeStoryId, draft, dirty, unifiedChapters, editorContent?.body, coverBusy, videoBusy, activeVersion?.narrativeSpec, onCreateRequestHandled, onOpenWriting]);

  const confirmVideoSetup = async () => {
    if (
      activeStoryId == null ||
      !activeVersion
    ) {
      toast.info("书稿尚未载入，请先打开并保存书稿后再试");
      return;
    }
    const storyId = activeStoryId;
    try {
      if (selectedNarrativeSpec === "album9") {
        if (unifiedChapters) await prepareBookForVideo(storyId, storySpineStore.getState().accountId);
        const initialized = await initializeAlbumMut.mutateAsync({
          storyId,
          versionId: activeVersion.versionId,
          platform,
          bookSource: unifiedChapters,
          baseContainerRevision:
            publishing.containerRevision ?? publishing.revision,
          baseVersionRevision: activeVersion.versionRevision,
          operationToken: `album-initialize-${crypto.randomUUID()}`,
        });
        if (
          !publishingStoryScopeMatches(
            storyId,
            storySpineStore.getState().activeStoryId
          )
        ) {
          return;
        }
        setPublishing(initialized.publishing);
        await refreshPublishingRead(storyId);
        setVideoSetupOpen(false);
        setAlbumWorkspaceOpen(true);
        if (!unifiedChapters) onOpenImages?.();
        toast.success("画册页面已建立；文字稿和视频故事板没有改变");
        return;
      }
      await openVideoSetup(NARRATIVE_SPEC_LABELS[selectedNarrativeSpec]);
      setVideoSetupOpen(false);
    } catch (error) {
      toast.error(
        publishingErrorMessage(
          error,
          selectedNarrativeSpec === "album9"
            ? "画册建立失败，当前文字稿仍然保留"
            : "视频故事版生成失败，当前文字稿仍然保留"
        )
      );
    }
  };

  const adoptCoverCandidate = async (shouldContinueToVideo = false) => {
    if (!selectedCoverAsset || activeStoryId == null || coverBusy || dirty) {
      return;
    }
    const storyId = activeStoryId;
    try {
      const result = await adoptCoverMut.mutateAsync({
        storyId,
        assetId: selectedCoverAsset.id,
        basePublishingRevision: publishing.revision,
      });
      if (
        !publishingStoryScopeMatches(
          storyId,
          storySpineStore.getState().activeStoryId
        )
      ) {
        return;
      }
      setPublishing(result.publishing);
      utils.publishingDraft.read.setData({ storyId }, current => ({
        storyId,
        storyRevision: result.storyRevision,
        publishing: result.publishing,
        coverAsset: result.coverAsset,
        coverRounds: current?.coverRounds ?? coverRounds,
        coverEstimate: current?.coverEstimate ?? coverEstimate,
        coverFallbackEstimate:
          current?.coverFallbackEstimate ?? coverFallbackEstimate,
      }));
      setGeneratedCover({ storyId, asset: result.coverAsset });
      updateStoryListCover(storyId, result.coverAsset.imageUrl);
      setCoverStudioOpen(false);
      setSelectedCoverAssetId(null);
      setCoverFeedback("");
      toast.success("已采用这张正式封面，其他工作区会继承它");
      if (coverStudioReturnToAlbum) {
        setAlbumWorkspaceOpen(true);
      } else if (shouldContinueToVideo) {
        openVideoSetup();
      }
    } catch (error) {
      toast.error(
        publishingErrorMessage(error, "封面采用失败，原封面仍然保留")
      );
    }
  };

  const downloadCover = async () => {
    if (!coverAsset || !editorContent) return;
    try {
      await downloadPublishingCover({
        imageUrl: coverAsset.imageUrl,
        platform,
        title: editorContent.title,
        storyTitle: storyTitle?.trim() || "文字稿",
      });
      toast.success(`已下载 ${adapter.label} 封面`);
    } catch (error) {
      toast.error(publishingErrorMessage(error, "封面下载失败，请稍后重试"));
    }
  };

  const refreshPublishingRead = async (storyId: number) => {
    const latest = await utils.publishingDraft.read.fetch({ storyId });
    if (
      publishingStoryScopeMatches(
        storyId,
        storySpineStore.getState().activeStoryId
      )
    ) {
      setPublishing(latest.publishing);
      utils.publishingDraft.read.setData({ storyId }, latest);
    }
    return latest;
  };

  const refreshPlatformContext = async () => {
    if (
      activeStoryId == null ||
      !trendPlatform ||
      !draft ||
      platformContextBusy
    )
      return;
    const scope = publishingOperationScope({
      storyId: activeStoryId,
      publishing,
      platform: trendPlatform,
    });
    const requestId = ++platformContextRequestRef.current;
    setPlatformContextBusy({ kind: "refresh", requestId });
    try {
      const result = await refreshPlatformContextMut.mutateAsync({
        storyId: activeStoryId,
        ...publishingTrendWriteScope(scope),
      });
      if (
        !publishingOperationScopeMatches(scope, {
          storyId: storySpineStore.getState().activeStoryId,
          publishing: publishingStateRef.current,
        })
      )
        return;
      if (result.persisted) setPublishing(result.publishing);
      setPlatformSnapshot({
        storyId: activeStoryId,
        versionId: scope.versionId,
        platform: trendPlatform,
        sourceRevision: scope.draftRevision,
        snapshot: result.snapshot,
      });
      if (!result.persisted) {
        toast.info("没有可验证的实时热点；上次已选标签仍保留");
      }
    } catch (error) {
      if (
        publishingOperationScopeMatches(scope, {
          storyId: storySpineStore.getState().activeStoryId,
          publishing: publishingStateRef.current,
        })
      ) {
        toast.error(
          publishingErrorMessage(error, "平台热点刷新失败，已选标签仍保留")
        );
      }
    } finally {
      setPlatformContextBusy(current =>
        current?.requestId === requestId ? null : current
      );
    }
  };

  const savePlatformContextTags = async (input: {
    snapshotId: string | null;
    candidateIds: string[];
    contentTags: string[];
  }) => {
    if (
      activeStoryId == null ||
      !trendPlatform ||
      !draft ||
      platformContextBusy
    )
      return;
    const scope = publishingOperationScope({
      storyId: activeStoryId,
      publishing,
      platform: trendPlatform,
    });
    const requestId = ++platformContextRequestRef.current;
    setPlatformContextBusy({ kind: "save", requestId });
    try {
      const result = await selectPlatformContextTagsMut.mutateAsync({
        storyId: activeStoryId,
        ...publishingTrendWriteScope(scope),
        ...input,
      });
      if (
        !publishingOperationScopeMatches(scope, {
          storyId: storySpineStore.getState().activeStoryId,
          publishing: publishingStateRef.current,
        })
      )
        return;
      setPublishing(result.publishing);
      toast.success("标签已保存到当前版本和平台");
    } catch (error) {
      if (
        publishingOperationScopeMatches(scope, {
          storyId: storySpineStore.getState().activeStoryId,
          publishing: publishingStateRef.current,
        })
      ) {
        toast.error(
          publishingErrorMessage(error, "标签没有保存，当前选择仍在")
        );
      }
    } finally {
      setPlatformContextBusy(current =>
        current?.requestId === requestId ? null : current
      );
    }
  };

  const targetOptions = useMemo(
    () =>
      convertTargets.map(target => ({
        id: target,
        label: PUBLISHING_PLATFORM_REGISTRY[target].label,
      })),
    [convertTargets]
  );

  if (activeStoryId == null) {
    return (
      <section
        className="flex h-full items-center justify-center px-8"
        aria-label={_ui("文字稿空状态")}
      >
        <div className="max-w-sm text-center">
          <MessageCircleMore className="mx-auto h-8 w-8 text-[var(--nayin-accent)]" />
          <h2 className="font-chat-brand mt-4 text-xl text-foreground">
            {_ui("先从左侧打开一个故事")}</h2>
        </div>
      </section>
    );
  }

  const updateFinishedProduct = async (
    command:
      | {
          type: "save_layer";
          layer: "text" | "image" | "video";
          purpose: string;
          textVersion?: {
            platform: PublishingPlatformId;
            core: PublishingStoryCoreContent;
            content: PublishingDraftContent;
            baseCoreRevision: number;
            baseDraftRevision: number;
            baseVersionRevision?: number;
            baseContainerRevision: number;
          };
        }
      | { type: "complete" }
      | { type: "abandon" }
  ) => {
    if (activeStoryId == null || !finishedProduct) return;
    const token = crypto.randomUUID();
    try {
      const result = await updateFinishedProductMut.mutateAsync({
        storyId: activeStoryId,
        operationToken: token,
        requestHash: token,
        expectedRevision: finishedProduct.revision,
        command,
      });
      if (
        !publishingStoryScopeMatches(
          activeStoryId,
          storySpineStore.getState().activeStoryId
        )
      ) {
        return;
      }
      setPublishing(result.publishing);
      await finishedProductQuery.refetch();
      toast.success(
        command.type === "complete"
          ? "成品版本已完成"
          : command.type === "abandon"
            ? "已放弃进行中的成品版本，素材仍然保留"
            : `${command.layer === "text" ? "文字" : command.layer === "image" ? "图像" : "视频"}已保存到成品版本`
      );
    } catch (error) {
      toast.error(publishingErrorMessage(error, "成品版本保存失败，请刷新后重试"));
    }
  };

  const saveFinishedProductText = () => {
    if (
      !finishedProductPurpose.trim() ||
      !publishing.core ||
      !draft ||
      !editorContent ||
      !activeVersion
    ) {
      return;
    }
    const hasFinishedProductRow = (finishedProduct?.versions.length ?? 0) > 0;
    void updateFinishedProduct({
      type: "save_layer",
      layer: "text",
      purpose: finishedProductPurpose.trim(),
      ...(hasFinishedProductRow
        ? {
            textVersion: {
              platform,
              core: {
                facts: [...publishing.core.facts],
                thesis: publishing.core.thesis,
                emotion: publishing.core.emotion,
                voiceTraits: [...publishing.core.voiceTraits],
                visualConcept: publishing.core.visualConcept,
              },
              content: editorContent,
              baseCoreRevision: publishing.core.revision,
              baseDraftRevision: draft.revision,
              baseVersionRevision: activeVersion.versionRevision,
              baseContainerRevision:
                publishing.containerRevision ?? publishing.revision,
            },
          }
        : {}),
    });
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="h-full overflow-y-auto bg-[var(--nayin-surface-dim)]/45 p-3 sm:p-5"
      aria-label={view === "images" ? _ui("图像工作区") : _ui("书工作区")}
      data-story-panel="publishing-draft"
    >
      <div className={`mx-auto flex min-h-full flex-col ${view === "images" ? "w-full" : "max-w-5xl"}`}>
        {((!editorContent && !unifiedChapters) || legacyPublishingControlsVisible) && <header className="mb-3 flex flex-wrap items-end justify-between gap-3 px-1">
          <div>
            {!editorContent && !unifiedChapters ? <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new Event("dt:open-text-version-history"))
              }
              className="mt-2 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]"
            >
              {_ui("文字历史")}</button> : null}
            {legacyPublishingControlsVisible ? <PublishingVersionControls
              versions={finishedProduct?.versions ?? []}
              purpose={finishedProductPurpose}
              busy={finishedProductBusy}
              canSaveText={Boolean(draft && publishing.core && editorContent)}
              canSaveImage={activeStoryId != null}
              canSaveVideo={activeStoryId != null}
              onPurposeChange={setFinishedProductPurpose}
              onSaveText={saveFinishedProductText}
              onSaveImage={() =>
                void updateFinishedProduct({
                  type: "save_layer",
                  layer: "image",
                  purpose: finishedProductPurpose.trim(),
                })
              }
              onSaveVideo={() =>
                void updateFinishedProduct({
                  type: "save_layer",
                  layer: "video",
                  purpose: finishedProductPurpose.trim(),
                })
              }
              onComplete={() => void updateFinishedProduct({ type: "complete" })}
              onAbandon={() => void updateFinishedProduct({ type: "abandon" })}
            /> : null}
          </div>
        </header>}

        {activeStoryId != null && activeStoryId > 0 ? (
          <>
            <StoryContextShareDialog
              key={activeStoryId}
              storyId={activeStoryId}
              article={editorContent ? { platform, ...editorContent } : undefined}
              open={shareOpen}
              onOpenChange={setShareOpen}
            />
            <InheritedStorySource key={`source-${activeStoryId}`} storyId={activeStoryId} />
          </>
        ) : null}

        <article
          className={view === "images" ? "relative flex min-h-0 flex-1 flex-col" : "relative flex min-h-[560px] flex-1 flex-col overflow-hidden rounded-xl border bg-background shadow-[0_20px_60px_-48px_rgba(55,42,25,0.55)]"}
          style={{ borderColor: "var(--nayin-border)" }}
        >
          {legacyPublishingControlsVisible ? <div
            className="border-b px-4 pt-3"
            style={{ borderColor: "var(--panel-border)" }}
          >
            {tabs.length > 0 ? (
              <Tabs
                value={platform}
                onValueChange={value =>
                  selection.setActivePlatform(value as PublishingPlatformId)
                }
              >
                <TabsList className="max-w-full justify-start overflow-x-auto bg-transparent p-0 custom-scrollbar">
                  {tabs.map(tab => (
                    <TabsTrigger
                      key={tab}
                      value={tab}
                      className="shrink-0 rounded-none border-b-2 border-x-0 border-t-0 bg-transparent px-3 pb-2 text-xs shadow-none data-[state=active]:border-[var(--nayin-accent)] data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                    >
                      {_ui(PUBLISHING_PLATFORM_REGISTRY[tab].label)}
                      {publishing.drafts[tab]?.needsReview ? (
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-rose-500"
                          aria-label={_ui("建议复核")}
                        />
                      ) : null}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            ) : (
              <div className="pb-3 text-[11px] text-muted-foreground">
                {_ui("尚未生成任何平台版本")}</div>
            )}
          </div> : null}

          {!editorContent && (view === "images" || (unifiedChapters && activeStoryId > 0)) ? (
            <div className="p-4">
              <p hidden={unifiedChapters} className="mb-4 text-xs text-muted-foreground">
                {_ui("先整理图片，也可以直接加入排版，再添加文字。")}<button type="button" className="ml-2 underline" onClick={onOpenWriting}>{_ui("去写文案")}</button>
              </p>
              <PublishingImagePack
                workspaceMode={view === "text" ? "text" : "images"}
                storyboardOnly={storyboardOnly}
                titleEditor={<StoryTitleInput key={`${storySpineStore.getState().accountId}:${activeStoryId}`} title={storyTitle ?? ""} save={title => renameStory(activeStoryId, title)} />}
                key={`${activeStoryId}:${versionId}:${platform}`}
                scope={`${activeStoryId}:${versionId}:${platform}`}
                storyId={activeStoryId!} accountId={storySpineStore.getState().accountId}
                versionId={versionId} hasAlbum={false}
                title={storyTitle || ""} body="" assets={[]} adoptedCoverId={null}
                coverBusy active={active}
                createRequest={createRequest?.kind === "image" || createRequest?.kind === "layout" ? createRequest : null}
                onCreateRequestHandled={onCreateRequestHandled}
              />
            </div>
          ) : !editorContent ? (
            <div className="relative flex flex-1 items-center justify-center px-6 py-16 text-center">
              {!publishing.core && (
                <button
                  type="button"
                  aria-label={_ui("开始手写文稿")}
                  aria-busy={startingBody}
                  disabled={busy}
                  onClick={() => void startBlankBody()}
                  className="absolute inset-0 rounded-[inherit] cursor-text transition-colors hover:bg-[var(--nayin-glow)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--nayin-accent)] disabled:cursor-wait"
                />
              )}
              <div className={publishing.core ? "max-w-md" : "pointer-events-none relative max-w-md"}>
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--nayin-glow)] text-[var(--nayin-accent)]">
                  <FilePenLine className="h-5 w-5" />
                </div>
                <h2 className="font-chat-brand mt-5 text-2xl text-foreground">
                  {publishing.core
                    ? _ui("把现有内容转为 {0}", [adapter.label])
                    : startingBody ? _ui("正在准备…") : _ui("点击这里，开始写文稿")}
                </h2>
                {!publishing.core && <p className="mt-3 text-sm text-muted-foreground">{_ui("写下的内容会成为左侧聊天的上下文")}</p>}
                {publishing.core ? <div className="mt-4">
                <ActionButton
                  onClick={() => void generateOrConvert()}
                  disabled={busy}
                  primary
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {publishing.core
                    ? _ui("转为 {0}", [adapter.label])
                    : _ui("生成 {0} 文字稿", [adapter.label])}
                </ActionButton>
                </div> : null}
              </div>
            </div>
          ) : (
            <div ref={articleTopRef} className="flex min-h-0 flex-1 flex-col">
              {holdRemote && readQuery.data?.storyId === activeStoryId &&
                (readQuery.data?.publishing.revision ?? 0) > publishing.revision && (
                <p role="alert">{_ui("另一端已有新版，请先保留本机修改，再核对新版。")}</p>
              )}
              <header
                aria-label={_ui("文稿操作")}
                className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3"
                style={{ borderColor: "var(--panel-border)", display: unifiedChapters || view === "images" ? "none" : undefined }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  {dirty || saving ? (
                    <ActionButton
                      onClick={() => void applyChanges()}
                      disabled={!dirty || (!draft && !previewVersion) || busy || Boolean(contentError)}
                      primary
                    >
                      {saving ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Check className="h-4 w-4" aria-hidden="true" />
                      )}
                      {saving ? _ui("正在保存…") : _ui("保存")}
                    </ActionButton>
                  ) : draft ? (
                    <span
                      className="inline-flex h-9 items-center gap-1.5 px-2 text-xs text-[var(--nayin-accent)]"
                      role="status"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      {_ui("已保存")}</span>
                  ) : null}
                  <ActionButton
                    onClick={() => void copyText()}
                    disabled={busy || Boolean(contentError)}
                  >
                    <Clipboard className="h-4 w-4" />
                    {_ui("复制文案")}</ActionButton>
                  {dirty ? (
                    <ActionButton onClick={discardChanges} disabled={busy}>
                      <Undo2 className="h-4 w-4" />
                      {_ui("放弃修改")}</ActionButton>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label={_ui("打开文字版本历史")}
                        className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]"
                      >
                        {previewVersion ? _ui("文字历史 · 新版本 · 待保存") : draft
                          ? _ui("文字历史")
                          : _ui("文字历史 · 待采用")}
                        <ChevronDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      className="w-[min(24rem,calc(100vw-2rem))] p-2"
                    >
                      <div className="px-2 pb-2 pt-1">
                        <p className="text-xs font-medium">{_ui("文字版本")}</p>
                      </div>
                      {textDraftVersions.length ? (
                        <div className="max-h-72 space-y-1 overflow-y-auto">
                          {textDraftVersions.map(version => (
                            <button
                              key={version.id}
                              type="button"
                              onClick={() => openTextDraftHistory(version.id)}
                              className="w-full rounded-md px-2 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]"
                            >
                              <span className="flex items-center justify-between gap-2 text-xs font-medium">
                                <span>{_ui("文字")}{" "}{version.sequence}</span>
                                <span className="font-normal text-muted-foreground">
                                  {version.adoption ? _ui("已采用") : _ui("未采用")}
                                </span>
                              </span>
                              <span className="mt-0.5 block text-[10px] text-muted-foreground">
                                {textDraftChangeSummary(version)}
                              </span>
                              {version.conversationDelta.slice(0, 2).map(message => (
                                <span
                                  key={message.id}
                                  className="mt-1 block truncate text-[10px] leading-4 text-muted-foreground"
                                >
                                  {message.role === "assistant" ? _ui("助手整理：") : _ui("你的补充：")}
                                  {message.content}
                                </span>
                              ))}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="px-2 py-3 text-[11px] text-muted-foreground">
                          {_ui("还没有可查看的文字历史。")}</p>
                      )}
                      <button
                        type="button"
                        onClick={() => openTextDraftHistory()}
                        className="mt-1 w-full rounded-md px-2 py-2 text-left text-[11px] font-medium text-[var(--nayin-accent)] transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]"
                      >
                        {_ui("查看全部文字历史")}</button>
                    </PopoverContent>
                  </Popover>
                  {draft?.needsReview ? (
                    <span className="inline-flex items-center gap-1 text-[10px] text-rose-700">
                      <RefreshCcw className="h-3 w-3" />
                      {_ui("内核已变化，建议复核")}</span>
                  ) : null}
                </div>
              </header>



              {legacyPublishingControlsVisible && trendPlatform && platformContext ? (
                <PublishingTrendTagPicker
                  platform={trendPlatform}
                  context={platformContext}
                  snapshot={currentPlatformSnapshot}
                  busy={platformContextBusy?.kind ?? null}
                  onRefresh={() => void refreshPlatformContext()}
                  onSave={input => void savePlatformContextTags(input)}
                />
              ) : null}

              <div className={view === "images" ? "flex w-full flex-1 flex-col" : "mx-auto flex w-full max-w-3xl flex-1 flex-col px-5 py-6 sm:px-10 sm:py-8"}>
                <div className={unifiedChapters || view === "images" ? "hidden" : "flex flex-1 flex-col"} data-publishing-surface="text">
                {legacyPublishingControlsVisible ? <section
                  className="mb-7 border-b border-[var(--panel-border)] pb-5"
                  aria-label={_ui("按要求重写文案")}
                >
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <p className="font-chat-brand text-base text-foreground">
                        {_ui("这版不对？直接告诉我")}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {_ui("先生成改写预览，不会直接保存，也不会自动改变你的核心观点。")}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setRewriteInstruction(
                            "太矫情了。改得克制、直接，删掉空泛比喻和重复反问，保留我的判断。"
                          )
                        }
                        disabled={busy}
                        className="rounded-full border border-[var(--panel-border)] px-2.5 py-1 text-[10px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                      >
                        {_ui("少点矫情")}</button>
                      <button
                        type="button"
                        onClick={() =>
                          setRewriteInstruction(
                            "压缩篇幅，先说结论，句子更短、更直接，不要营销口吻。"
                          )
                        }
                        disabled={busy}
                        className="rounded-full border border-[var(--panel-border)] px-2.5 py-1 text-[10px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                      >
                        {_ui("更短更直接")}</button>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                    <textarea
                      value={rewriteInstruction}
                      onChange={event =>
                        setRewriteInstruction(event.target.value)
                      }
                      disabled={busy}
                      maxLength={2_000}
                      rows={2}
                      aria-label={_ui("告诉我怎么重写这篇文案")}
                      placeholder={_ui("例如：太矫情了，改得克制直接一点，少用比喻，保留我的判断。")}
                      className="min-h-[68px] flex-1 resize-y rounded-lg border border-[var(--panel-border)] bg-[var(--nayin-surface)]/45 px-3 py-2 text-xs leading-5 text-foreground outline-none focus:ring-2 focus:ring-[var(--nayin-accent)]/20 disabled:opacity-60"
                    />
                    <ActionButton
                      onClick={() => void repairFormatting()}
                      disabled={busy}
                    >
                      {repairFormattingMut.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <RefreshCcw className="h-4 w-4" />
                      )}
                      {_ui("只修格式")}</ActionButton>
                    <ActionButton
                      onClick={() => void rewriteDraft()}
                      disabled={
                        busy ||
                        !rewriteInstruction.trim() ||
                        Boolean(contentError)
                      }
                      primary
                    >
                      {rewriteMut.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <MessageCircleMore className="h-4 w-4" />
                      )}
                      {_ui("按要求重写")}</ActionButton>
                  </div>
                </section> : null}

                {platform === "x" ? (
                  <div className="rounded-md bg-[var(--nayin-surface)] px-3 py-2 text-[11px] leading-5 text-muted-foreground">
                    {_ui("X 不使用独立标题。长内容请用空行拆成 thread，复制时会自动逐条编号。")}</div>
                ) : (
                  <>
                    <label
                      className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground"
                      htmlFor="publishing-title"
                    >
                      {_ui("标题")}</label>
                    <input
                      id="publishing-title"
                      disabled={adoptTextMut.isPending}
                      value={editorContent.title}
                      onChange={event =>
                        replaceContent({
                          ...editorContent,
                          title: event.target.value,
                        })
                      }
                      className="font-chat-brand mt-2 border-0 border-b bg-transparent px-0 pb-3 text-2xl text-foreground outline-none transition-colors focus:border-[var(--nayin-accent)]"
                      style={{ borderColor: "var(--panel-border)" }}
                      placeholder={_ui("标题（可留空）")}
                    />
                  </>
                )}

                <div className="mt-6 flex items-center justify-between gap-3">
                  <label
                    className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground"
                    htmlFor="publishing-body"
                  >
                    {_ui("正文")}</label>
                  {!unifiedChapters && active && view !== "images" && <DesktopWritingContext
                    key={`${activeStoryId}:${versionId}:${platform}:${previewVersion?.id ?? "current"}`}
                    storyId={activeStoryId!}
                    getSnapshot={() => {
                      const editor = bodyEditorRef.current;
                      const start = editor?.selectionStart ?? editorContent.body.length;
                      const end = editor?.selectionEnd ?? start;
                      return {
                        draft: editorContent.body,
                        cursor: start,
                        ...(end > start ? { selection: { start, end } } : {}),
                        scope: `${activeStoryId}:${versionId}:${platform}:${previewVersion?.id ?? "current"}:${draft?.bodyRevision ?? draft?.revision ?? 0}`,
                      };
                    }}
                  />}
                  {xThreadStats ? (
                    <span
                      className={`text-[10px] ${contentError ? "text-rose-700" : "text-muted-foreground"}`}
                      role="status"
                    >
                      {xThreadStats.postCount} {_ui("条 thread · 最长")}{" "}
                      {xThreadStats.maxWeightedLength}/280
                    </span>
                  ) : null}
                </div>
                <textarea
                  ref={bodyEditorRef}
                  id="publishing-body"
                  onSelect={() => {
                    clearSelection();
                    window.dispatchEvent(new Event("dt:writing-selection-change"));
                  }}
                  disabled={adoptTextMut.isPending}
                  value={editorContent.body}
                  aria-invalid={Boolean(contentError)}
                  onChange={event =>
                    replaceContent({
                      ...editorContent,
                      body: event.target.value,
                    })
                  }
                  className="mt-2 min-h-[280px] flex-1 resize-y border-0 bg-transparent p-0 text-[15px] leading-8 text-foreground outline-none"
                  placeholder={_ui("你的正文会出现在这里…")}
                />
                {contentError ? (
                  <p className="mt-2 text-[11px] text-rose-700">
                    {contentError}
                  </p>
                ) : null}

                <label
                  className="mt-5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground"
                  htmlFor="publishing-tags"
                >
                  {_ui("话题标签")}</label>
                <input
                  id="publishing-tags"
                  disabled={adoptTextMut.isPending}
                  value={editorContent.tags
                    .map(tag => `#${tag.replace(/^#+/, "")}`)
                    .join(" ")}
                  onChange={event =>
                    replaceContent({
                      ...editorContent,
                      tags: parseTags(event.target.value),
                    })
                  }
                  className="mt-2 rounded-md border bg-transparent px-3 py-2 text-xs text-muted-foreground outline-none focus:ring-2 focus:ring-[var(--nayin-accent)]/20"
                  style={{ borderColor: "var(--panel-border)" }}
                  placeholder={_ui("#话题（可选）")}
                />

                {view !== "images" ? (
                  <div className="mt-6 flex justify-end gap-2">
                    {onOpenImages && editorContent.body.trim() ? <ActionButton onClick={onOpenImages} primary>
                      <ImagePlus className="h-4 w-4" aria-hidden="true" />
                      {_ui("配图")}</ActionButton> : null}
                  </div>
                ) : null}

                </div>
                <div hidden={!unifiedChapters && view === "text"} data-publishing-surface="images">
                {dirty && <p className="mt-5 text-xs text-muted-foreground" role="status">
                  {_ui("正文有未保存的修改，保存后即可生成图片。")}<button type="button" className="ml-2 underline underline-offset-4 text-[var(--nayin-accent)]" disabled={busy || Boolean(contentError)} onClick={() => void applyChanges()}>{_ui("保存正文")}</button>
                </p>}
                <PublishingImagePack
                  workspaceMode={view === "text" ? "text" : "images"}
                  storyboardOnly={storyboardOnly}
                  titleEditor={<StoryTitleInput key={`${storySpineStore.getState().accountId}:${activeStoryId}`} title={storyTitle ?? ""} save={title => renameStory(activeStoryId, title)} />}
                  createRequest={createRequest?.kind === "image" || createRequest?.kind === "layout" ? createRequest : null}
                  onCreateRequestHandled={onCreateRequestHandled}
                  key={`${activeStoryId}:${versionId}:${platform}`}
                  scope={`${activeStoryId}:${versionId}:${platform}`}
                  active={active && (unifiedChapters || view !== "text")}
                  accountId={storySpineStore.getState().accountId}
                  storyId={activeStoryId}
                  versionId={versionId ?? "v1"}
                  hasAlbum={Boolean(activeVersion?.album)}
                  title={editorContent.title || storyTitle || ""}
                  body={editorContent.body}
                  assets={[
                    ...(coverAsset ? [{ id: coverAsset.id, imageUrl: coverAsset.imageUrl, label: _ui("正式封面") }] : []),
                    ...coverRounds.flatMap((round, index) => round.candidates.map((asset, ordinal) => ({
                      id: asset.id, imageUrl: asset.imageUrl, label: `${round.outputKind === "body-texture" ? "花纹底图" : round.outputKind === "illustration" ? "横版插图" : "第"} ${index + 1} 轮 · ${ordinal + 1}`,
                      kind: round.outputKind, parentAssetId: round.parentAssetId,
                      warning: round.qualityFlaggedAssetIds?.includes(asset.id) ? "疑似含字" : round.qualityCheckPendingUntil ? "质检中" : round.qualityCheckUnavailable ? "质检未完成" : undefined,
                    }))),
                  ]}
                  adoptedCoverId={coverAsset?.id ?? null}
                  onIllustrationsChange={placements => {
                    selectedIllustrationsRef.current = { scope: `${activeStoryId}:${versionId}:${platform}`, placements };
                  }}
                  onOpenCoverStudio={() => openCoverStudio(false)}
                  coverBusy={Boolean(imageGenerationBlockedReason)}
                  generationBlockedReason={imageGenerationBlockedReason}
                  savingDraft={saving}
                  onSaveDraft={dirty && (draft || previewVersion) && editorContent.body.trim() && !contentError && !busy && !coverBusy && !videoBusy
                    ? applyChanges : undefined}
                  generationStartedAt={generateCoverMut.isPending ? generateCoverMut.submittedAt : undefined}
                  generationError={
                    isPublishingCoverGenerationExpired(persistedCoverGeneration)
                      ? PUBLISHING_COVER_EXPIRED_MESSAGE
                      : persistedCoverGeneration?.error
                  }
                  illustrationCost={coverEstimate.estimatedCny}
                  onGenerateCover={(instruction, selectedText) => generateCover("fresh", undefined, "midjourney", undefined, instruction, selectedText)}
                  onGenerateIllustration={(coverId, instruction, selectedText) => generateCover("revise", undefined, "midjourney", { coverId, instruction, kind: "illustration" }, undefined, selectedText)}
                  onGenerateTexture={(coverId, instruction) => generateCover("revise", undefined, "midjourney", { coverId, instruction, kind: "body-texture" })}
                  advancedOpen={albumWorkspaceOpen}
                  onAdvancedOpenChange={setAlbumWorkspaceOpen}
                  advancedEditor={activeVersion?.album ? (
                    <PublishingAlbumWorkspace
                      key={`${activeStoryId}:${activeVersion.versionId}`}
                      storyId={activeStoryId}
                      version={activeVersion}
                      coverAvailable={Boolean(activeVersion.cover?.assetId)}
                      onPublishingChange={setPublishing}
                      onBackToDraft={() => setAlbumWorkspaceOpen(false)}
                      onOpenCoverStudio={() => openCoverStudio(true)}
                    />
                  ) : undefined}
                />
                </div>
              </div>

              <footer
                className={view === "text" && targetOptions.length === 0 ? "hidden" : "flex flex-wrap items-center gap-2 border-t bg-[var(--nayin-surface)]/45 px-4 py-3"}
                style={{ borderColor: "var(--panel-border)" }}
              >
                {view !== "text" && coverAsset ? (
                  <ActionButton
                    onClick={() => void downloadCover()}
                    disabled={busy || coverBusy}
                  >
                    <Download className="h-4 w-4" />
                    {_ui("下载原封面")}</ActionButton>
                ) : null}
                {view !== "images" && targetOptions.map(target => (
                  <ActionButton
                    key={target.id}
                    onClick={() => void convertTo(target.id)}
                    disabled={busy || dirty}
                  >
                    {_ui("一键转为")}{" "}{_ui(target.label)}
                  </ActionButton>
                ))}
                <div className={view === "text" ? "hidden" : "ml-auto flex flex-wrap items-center justify-end gap-2"} aria-live="polite">
                  <ActionButton
                    onClick={() => void openVideoSetup()}
                    disabled={busy || videoBusy || dirty}
                    primary={Boolean(coverAsset)}
                  >
                    {videoPreparing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {_ui("正在生成故事版…")}</>
                    ) : (
                      <>
                        {_ui("进入视频制作")}<ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </ActionButton>
                </div>
              </footer>
            </div>
          )}
        </article>
          <div className="mt-3 flex justify-end gap-2">
            {activeStoryId != null && activeStoryId > 0 ? (
              <div className="flex items-center gap-2">
                <ShareBackButton
                  storyId={activeStoryId}
                  unsaved={dirty}
                  className="inline-flex h-9 items-center justify-center rounded-lg border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 disabled:opacity-45"
                />
                {!unifiedChapters && <ActionButton onClick={() => setShareOpen(true)}>
                  <Link2 className="h-4 w-4" />
                  {_ui("分享链接")}</ActionButton>}
              </div>
            ) : null}
          </div>

      </div>

      <Dialog open={unifiedChapters && albumWorkspaceOpen && Boolean(activeVersion?.album)} onOpenChange={setAlbumWorkspaceOpen}>
        <DialogContent className="max-w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{_ui("画册编辑")}</DialogTitle><DialogDescription>{_ui("已根据当前书稿建立画册，可在这里调整文字与排版。")}</DialogDescription></DialogHeader>
          {activeStoryId != null && activeVersion?.album && <PublishingAlbumWorkspace
            key={`${activeStoryId}:${activeVersion.versionId}`}
            storyId={activeStoryId} version={activeVersion}
            coverAvailable={Boolean(activeVersion.cover?.assetId)} onPublishingChange={setPublishing}
            onBackToDraft={() => setAlbumWorkspaceOpen(false)}
            onOpenCoverStudio={() => { setAlbumWorkspaceOpen(false); openCoverStudio(true); }}
          />}
        </DialogContent>
      </Dialog>
      <Dialog open={videoSetupOpen} onOpenChange={setVideoSetupOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {selectedNarrativeSpec === "album9" ? _ui("制作画册") : _ui("制作视频")}
            </DialogTitle>
            <DialogDescription>
              {selectedNarrativeSpec === "album9"
                ? _ui("新建画册，文字可编辑。")
                : _ui("先描述想法，再在聊天里确认时长、氛围与用途。")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-1">
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-foreground">
                {_ui("成片形态")}</legend>
              <div
                className="grid grid-cols-2 gap-2"
                role="radiogroup"
                aria-label={_ui("成片形态")}
              >
                {NARRATIVE_SPEC_IDS.map(spec => {
                  const selected = selectedNarrativeSpec === spec;
                  return (
                    <button
                      key={spec}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedNarrativeSpec(spec)}
                      className={`rounded-lg border px-3 py-3 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35 ${
                        selected
                          ? "border-[var(--nayin-accent)] bg-[var(--nayin-glow)] text-foreground"
                          : "text-muted-foreground hover:bg-muted/40"
                      }`}
                      style={
                        selected
                          ? undefined
                          : { borderColor: "var(--panel-border)" }
                      }
                    >
                      <span className="block font-medium">
                        {NARRATIVE_SPEC_LABELS[spec]}
                      </span>
                      <span className="mt-1 block text-[10px] text-muted-foreground">
                        {spec === "album9"
                          ? _ui("适合只看画面的故事")
                          : _ui("按整片预算分配镜头")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>
          <DialogFooter>
            <ActionButton
              onClick={() => setVideoSetupOpen(false)}
              disabled={busy || videoPreparing}
            >
              {_ui("取消")}</ActionButton>
            <ActionButton
              onClick={confirmVideoSetup}
              disabled={busy || videoPreparing}
              primary
            >
              {videoPreparing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
              {selectedNarrativeSpec === "album9" ? _ui("生成画册") : _ui("继续描述视频想法")}
            </ActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={coverStudioOpen}
        onOpenChange={open => !coverBusy && setCoverStudioOpen(open)}
      >
        <DialogContent
          showCloseButton={!coverBusy}
          className="max-h-[92vh] overflow-y-auto border-[var(--panel-border)] bg-[var(--background)] p-0 sm:max-w-4xl"
        >
          <DialogHeader>
            <div className="border-b border-[var(--panel-border)] px-5 pb-4 pt-5 sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-3 pr-7">
                <div>
                  <DialogTitle className="font-chat-brand text-xl">
                    {_ui("编辑封面")}</DialogTitle>
                  <DialogDescription className="mt-1 max-w-2xl text-xs leading-5">
                    {_ui("选图后可修改或设为封面。")}</DialogDescription>
                </div>
                <div className="rounded-full border border-[var(--panel-border)] bg-[var(--nayin-surface)] px-3 py-1.5 text-[10px] text-muted-foreground">
                  {_ui("每轮 4 张 ·")}{" "}{formatComputeQuote(coverEstimate.estimatedCny).replace(/算力$/, _ui("算力"))}
                </div>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-5 px-5 pb-2 sm:px-6">
            {coverAsset ? (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-600/15 bg-emerald-500/[0.06] p-3">
                <img
                  src={coverAsset.imageUrl}
                  alt={_ui("目前使用中的正式封面")}
                  className="h-14 w-11 rounded-md object-cover"
                />
                <div>
                  <p className="text-xs font-medium text-foreground">
                    {_ui("当前封面")}</p>
                </div>
              </div>
            ) : null}

            {studioCoverRounds.length > 0 ? (
              <div
                className="flex gap-2 overflow-x-auto pb-1"
                aria-label={_ui("封面候选轮次")}
              >
                {studioCoverRounds.map((round, index) => {
                  const active = round.id === activeCoverRound?.id;
                  return (
                    <button
                      type="button"
                      key={round.id}
                      onClick={() => {
                        setActiveCoverRoundId(round.id);
                        setSelectedCoverAssetId(null);
                        setCoverFeedback("");
                      }}
                      disabled={coverBusy}
                      aria-pressed={active}
                      className={`shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-medium transition-colors disabled:opacity-50 ${
                        active
                          ? "border-[var(--nayin-accent)] bg-[var(--nayin-accent)]/10 text-foreground"
                          : "border-[var(--panel-border)] text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {_ui("第")}{" "}{index + 1} {_ui("轮")}</button>
                  );
                })}
              </div>
            ) : null}

            {activeCoverRound ? (
              <div>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                    {_ui("候选封面")}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {activeCoverRound.parentAssetId
                      ? _ui("修改版")
                      : _ui("新一轮")}
                  </p>
                </div>
                <div
                  role="radiogroup"
                  aria-label={_ui("本轮封面候选")}
                  className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4"
                >
                  {activeCoverRound.candidates.map((candidate, index) => {
                    const selected = candidate.id === selectedCoverAsset?.id;
                    const flagged = (
                      activeCoverRound.qualityFlaggedAssetIds ?? []
                    ).includes(candidate.id);
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={_ui("选择第 {0} 张封面候选", [index + 1])}
                        disabled={coverBusy}
                        onClick={() =>
                          setSelectedCoverAssetId(
                            selected ? null : candidate.id
                          )
                        }
                        className={`group relative overflow-hidden rounded-xl border-2 bg-[var(--nayin-surface)] text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/40 disabled:opacity-60 ${
                          selected
                            ? "border-[var(--nayin-accent)] shadow-[0_12px_32px_rgba(132,99,38,0.16)]"
                            : "border-transparent hover:border-[var(--panel-border)]"
                        }`}
                      >
                        <img
                          src={candidate.imageUrl}
                          alt={_ui("第 {0} 张封面候选", [index + 1])}
                          className="aspect-[3/4] w-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
                        />
                        <span className="absolute left-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-black/55 px-1.5 text-[10px] font-medium text-white backdrop-blur-sm">
                          {selected ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            index + 1
                          )}
                        </span>
                        {flagged ? (
                          <span
                            title={_ui("像素质检怀疑这张有文字、Logo 或水印，仅作提示，你仍然可以采用")}
                            className="absolute right-2 top-2 rounded-full bg-amber-500/90 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm"
                          >
                            {_ui("疑似文字")}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                {activeCoverRound.qualityCheckPendingUntil ? (
                  <p role="status" className="mt-2 text-[11px] leading-5 text-amber-700">{_ui("质检中 · 可选图")}</p>
                ) : activeCoverRound.qualityCheckUnavailable ? (
                  <p className="mt-2 text-[11px] leading-5 text-amber-700">
                    {_ui("质检未完成，请检查文字与水印。")}</p>
                ) : (activeCoverRound.qualityFlaggedAssetIds?.length ?? 0) >
                  0 ? (
                  <p className="mt-2 text-[11px] leading-5 text-amber-700">
                    {_ui("{0} 张疑似含字或水印，仍可采用。", [activeCoverRound.qualityFlaggedAssetIds!.length])}
                  </p>
                ) : (activeCoverRound.qualityRejectedCount ?? 0) > 0 ? (
                  <p className="mt-2 text-[11px] leading-5 text-amber-700">
                    {_ui("旧轮次有 {0} 张含字图片未保留。", [activeCoverRound.qualityRejectedCount])}
                  </p>
                ) : activeCoverRound.candidates.length !==
                  activeCoverRound.assetIds.length ? (
                  <p className="mt-2 text-[11px] text-rose-700">
                    {_ui("部分图片暂不可用。")}</p>
                ) : null}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--panel-border)] bg-[var(--nayin-surface)]/55 px-6 py-10 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--nayin-accent)]/10 text-[var(--nayin-accent)]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <p className="font-chat-brand mt-3 text-base text-foreground">
                  {_ui("暂无候选封面")}</p>
              </div>
            )}

            <div className="rounded-xl border border-[var(--panel-border)] bg-[var(--nayin-surface)]/55 p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                    {_ui("风格参考图（可选）")}</p>
                  <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
                    {_ui("仅参考画风，不复制人物和内容。")}</p>
                </div>
                <button
                  type="button"
                  onClick={() => coverReferenceInputRef.current?.click()}
                  disabled={coverBusy}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--panel-border)] px-2.5 text-[10px] font-medium text-muted-foreground transition hover:text-foreground disabled:opacity-50"
                >
                  {analyzeReferenceMut.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="h-3.5 w-3.5" />
                  )}
                  {coverArtReference ? _ui("更换参考图") : _ui("上传参考图")}
                </button>
                <input
                  ref={coverReferenceInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    if (file) void analyzeCoverArtReference(file);
                  }}
                />
              </div>

              {coverArtReference ? (
                <div className="mt-3 space-y-2.5">
                  <div className="flex items-center gap-2 rounded-lg border border-[var(--panel-border)] bg-[var(--background)] p-2">
                    {coverReferencePreview || coverArtReference.imageUrl ? (
                      <img
                        src={
                          coverReferencePreview || coverArtReference.imageUrl
                        }
                        alt={coverArtReference.label}
                        className="h-12 w-12 rounded-md object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-md bg-[var(--nayin-surface)] text-muted-foreground">
                        <ImageIcon className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium text-foreground">
                        {coverArtReference.label}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCoverArtReference(null);
                        setCoverReferencePreview(null);
                      }}
                      disabled={coverBusy}
                      aria-label={_ui("移除封面美术参考图")}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-rose-500/10 hover:text-rose-700 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {COVER_ART_DNA_FIELDS.map(field => (
                      <label
                        key={field.key}
                        className="grid grid-cols-[40px_1fr] items-center gap-2 text-[9px] font-medium text-muted-foreground"
                      >
                        <span>{_ui(field.label)}</span>
                        <input
                          value={coverArtReference[field.key].join("、")}
                          onChange={event =>
                            updateCoverArtDna(field.key, event.target.value)
                          }
                          disabled={coverBusy}
                          placeholder={_ui(field.placeholder)}
                          className="h-8 min-w-0 rounded-md border border-[var(--panel-border)] bg-[var(--background)] px-2 text-[10px] text-foreground outline-none placeholder:text-muted-foreground/55 focus:ring-2 focus:ring-[var(--nayin-accent)]/20 disabled:opacity-60"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="rounded-xl border border-[var(--panel-border)] bg-[var(--nayin-surface)]/55 p-3.5">
              <label
                htmlFor="publishing-cover-feedback"
                className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground"
              >
                {_ui("本轮要求")}</label>
              <textarea
                id="publishing-cover-feedback"
                value={coverFeedback}
                onChange={event => setCoverFeedback(event.target.value)}
                disabled={coverBusy}
                maxLength={2_000}
                rows={3}
                className="mt-2 w-full resize-none rounded-lg border border-[var(--panel-border)] bg-[var(--background)] px-3 py-2.5 text-xs leading-5 text-foreground outline-none transition-shadow placeholder:text-muted-foreground/65 focus:ring-2 focus:ring-[var(--nayin-accent)]/20 disabled:opacity-60"
                placeholder={
                  selectedCoverAsset
                    ? _ui("例如：去掉画面里的字体，让人物更小、机器更压迫……")
                    : _ui("例如：不要海报感，不要任何文字；让空间更陌生，材质更有想象力。")
                }
              />
              {coverInstructions.length > 0 ? (
                <div className="mt-2.5">
                  <p className="text-[9px] font-medium text-muted-foreground">
                    {_ui("持续要求")}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {coverInstructions.map((instruction, index) => (
                      <span
                        key={index}
                        className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--panel-border)] bg-[var(--background)] py-1 pl-2.5 pr-1 text-[10px] text-foreground"
                      >
                        <input
                          value={instruction}
                          onChange={event =>
                            updateCoverInstruction(index, event.target.value)
                          }
                          onBlur={() =>
                            setCoverInstructions(current =>
                              uniqueCoverInstructions(current)
                            )
                          }
                          disabled={coverBusy}
                          aria-label={_ui("持续要求 {0}", [index + 1])}
                          className="min-w-[72px] max-w-[260px] bg-transparent outline-none disabled:opacity-60"
                          style={{
                            width: `${Math.min(30, Math.max(8, instruction.length + 1))}ch`,
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => removeCoverInstruction(index)}
                          disabled={coverBusy}
                          aria-label={_ui("不再参考：{0}", [instruction])}
                          className="flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-rose-500/10 hover:text-rose-700 disabled:opacity-50"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <DialogFooter className="sticky bottom-0 border-t border-[var(--panel-border)] bg-[var(--background)]/95 px-5 py-4 backdrop-blur sm:px-6">
            {coverGenerationPresentation.message ? (
              <p
                role="status"
                className="mr-auto max-w-xs text-[11px] leading-4 text-muted-foreground"
              >
                {coverGenerationPresentation.message}
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => setCoverStudioOpen(false)}
              disabled={coverBusy}
              className="h-9 rounded-md px-3 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              {_ui("关闭")}</button>
            <ActionButton
              onClick={() => void generateCover("fresh")}
              disabled={coverBusy}
              primary={!selectedCoverAsset && !coverAsset}
            >
              {coverGenerationPresentation.freshLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCcw className="h-4 w-4" />
              )}
              {studioCoverRounds.length > 0 ? _ui("重新生成") : _ui("生成")} {_ui("4 张 ·")}{formatComputeQuote(coverEstimate.estimatedCny).replace(/算力$/, _ui("算力"))}
            </ActionButton>
            {canUseCoverFallback ? (
              <ActionButton
                onClick={() =>
                  void generateCover("fresh", undefined, "flux-schnell")
                }
                disabled={coverBusy}
              >
                <Sparkles className="h-4 w-4" />
                {_ui("快速生成 1 张 ·")}{formatComputeQuote(coverFallbackEstimate.estimatedCny).replace(/算力$/, _ui("算力"))}
              </ActionButton>
            ) : null}
            {selectedCoverAsset ? (
              <ActionButton
                onClick={() => void generateCover("revise")}
                disabled={coverBusy}
              >
                {coverGenerationPresentation.reviseLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {_ui("修改选中图 · 4 张 ·")}{formatComputeQuote(coverEstimate.estimatedCny).replace(/算力$/, _ui("算力"))}
              </ActionButton>
            ) : null}
            {selectedCoverAsset ? (
              <ActionButton
                onClick={() => void adoptCoverCandidate(false)}
                disabled={coverBusy}
              >
                {adoptCoverMut.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                {_ui("设为封面")}</ActionButton>
            ) : null}
            {selectedCoverAsset ? (
              <ActionButton
                onClick={() => void adoptCoverCandidate(true)}
                disabled={coverBusy}
                primary
              >
                {adoptCoverMut.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowRight className="h-4 w-4" />
                )}
                {coverStudioReturnToAlbum ? _ui("采用并返回画册") : _ui("采用并进入视频")}
              </ActionButton>
            ) : coverAsset ? (
              <ActionButton
                onClick={() => {
                  setCoverStudioOpen(false);
                  if (coverStudioReturnToAlbum) setAlbumWorkspaceOpen(true);
                  else openVideoSetup();
                }}
                disabled={coverBusy}
                primary
              >
                {coverStudioReturnToAlbum ? _ui("使用当前封面返回画册") : _ui("使用当前封面进入视频")}
                <ArrowRight className="h-4 w-4" />
              </ActionButton>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.section>
  );
}
