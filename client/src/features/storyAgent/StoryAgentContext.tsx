import { archiveMessagesFrom } from "./archiveChatMessages";
export { archiveMessagesFrom } from "./archiveChatMessages";
import { hasInlineChatImages, inlineChatInstruction } from "@shared/inlineChatImages";
import { appendCommandConversation, completeTurnReply, insertTurnReply, interruptedChatReply, resolveChatReply } from "./commandConversation";
import { isFeedbackQuote } from "./timelineFeedbackLocation";
import { type StudioUiContext } from "@shared/studioAssistant";
import type { StudioCommandOutcome } from "./useStudioAssistant";
import type { GenerationProfileArg, StoryboardImageRerenderResult, StoryboardImageRerenderRunner } from "./types";
export type { GenerationProfileArg, StoryboardImageRerenderResult, StoryboardImageRerenderRunner } from "./types";
import { parseVisualUnderstandingChat } from "@shared/visualEditUnderstanding";
import { warehouseFileChatIds } from "@shared/warehouseFiles";
import { isFrameReferenceChat } from "@shared/chatFrameReference";
import { isPurposeReply, requestsCreativeWork, initialPurposeQuestion } from "@shared/creativeConversation";
import { parseCreationEmotionChat } from "@shared/creationEmotionChat";
import { resolveConversationShot, shotConversationSelection, hasConversationShotReference } from "./shotConversation";
import { parseArtSystemChat } from "@shared/artSystemChat";
import { parseArtPreviewChat } from "@shared/artPreview";
import { useArtSystemChat } from "./useArtSystemChat";
import { useStoryRename } from "./useStoryRename";
import { parseVisualProductionChat, usesSelectedImageRevision } from "@shared/visualProductionChat";
import { withMediaChatSession } from "./mediaChatSession";
import { useStoryTrashEvents } from "./useStoryTrashEvents";
/**
 * StoryAgentContext — shared store for chat messages, cards, and generated scripts
 *
 * State is keyed by projectId and persisted to localStorage so reloads keep
 * the conversation in place.
 */
import {
  createContext,
  useContext,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { prepareBookTurn, bookChatReplyMetadata, isBookWritingMaterialTurn } from "@/features/publishingAlbum/bookDocumentChat";
import type { WritingCompanionSnapshot } from "@/features/writingCompanion/writingCompanionText";

type ChatSendOptions = { clientMessageId?: string; writingContext?: WritingCompanionSnapshot; workspaceContext?: "book" | "video"; selection?: SelectionState | null; onMessageAdded?: () => void };
import { LegacyStoryRecovery } from "./views/LegacyStoryRecovery";
import { restoreLegacyDraftToCurrentAccount } from "./restoreLegacyDraftToCurrentAccount";
import { artTargetFrom } from "./storyAgentUtils";
import { useSelectionImageRerender, renderSelectionRevision } from "./useSelectionImageRerender";
import { selectionBelongsToStory } from "./selectionStoryScope";
import { consumeSubmittedSelection } from "./selectionLifecycle";
import {
  commitSelectionReply as persistSelectionReply,
  selectionUserMessage, selectionQuoteFrom, imageRevisionReply, commitImageRevisionReply,
} from "./selectionReplyCommit";
import {
  handoffConfirmedImageRegion,
  useImageRegionEditHandoffRunner,
  type ImageRegionEditHandoffRunner,
} from "./imageRegionEditHandoff";
// normalizeImageProvider / ImageProvider 的使用已随出图渠道助手搬到 ./storyAgentImageProvider。
import { trpc } from "@/lib/trpc";
import {
  // OPENING_MESSAGE 现仅被 ./storyAgentPersistence 的 emptyState 使用，本文件不再直接引用。
  buildReturningGreeting,
  normalizeChatMessages,
  shouldShowReturningGreeting,
  type ChatMessage,
  type StoryCard,
  type StoryAgentChatResult,
  type GeneratedScript,
  type EditingTransitionCandidateReference,
  type StoryShot,
  type SelectionState,
  type VisualCanvasItem,
} from "./types";
import { buildStoryChatSummary } from "./chatStoryContext";
import type { GeneratedImageItem } from "@/features/storyAgent/storyTypes";
// 拆「大脑」：以下逻辑已搬到独立文件，这里改为引入（逻辑完全不变）。
import { getSimilarCards } from "./storyCardSimilarity";
import { removeStoryCardFromSnapshot } from "./storyCardDeletion";
import {
  newId,
  cardTitle,
  normalizeVisualCanvasItem,
  fileToBase64,
} from "./storyAgentUtils";
import { generateStoryboardDraftFrames } from "./storyboardDrafts";
import {
  buildCardPhotoMap,
  buildInheritedPhotoReference,
  reconcileInheritedPhotos,
} from "./inheritedPhoto";
import {
  type ImageProviderSelection,
  normalizeImageProviderSelection,
  imageProviderForRequest,
} from "./storyAgentImageProvider";
import {
  type PersistedState,
  type PublishingDraftBuffer,
  storageKey,
  emptyState,
  loadState,
  findOrphanStory,
  hasStoryWork,
  activeStoryIdFrom,
  hasLiveStoryWork,
  shouldSaveArchiveStory,
  remapPublishingBuffers,
  reconcilePublishingBuffersFromState,
  setPublishingBuffer as putPublishingBuffer, getPublishingBuffer, resolvePublishingBufferOrigin,
  removePublishingBuffer,
} from "./storyAgentPersistence";
import {
  defaultArtRecipe,
  emptyStoryArtDirection,
  normalizeStoryArtDirection,
  type StoryArtDirection,
} from "@shared/artDirection";
import {
  emptyPublishingDraftState,
  hasPersistedPublishingVersion,
  normalizePublishingDraftState,
  resolvePublishingActiveVersion,
  type PublishingDraftContent,
  type PublishingDraftState,
  type PublishingPlatformId,
} from "@shared/publishingDraft";
import { buildStoryArtReferences } from "./storyArtReferences";
import { normalizeStoryIntent, type StoryIntent } from "./intentTypes";
import { storyIntentScopeRevision } from "@shared/storyIntentProfile";
import {
  storySpineStore,
  useStorySpine,
  type StoryListItem,
  type StorySaveStatus,
} from "./spine/storySpine";
import { createActionFacade } from "./spine/actionFacade";
import { upsertCreatedStoryListItem } from "./storyListUpsert";
import { selectPromptPool } from "./spine/selectors";
import {
  resolveSelectionEditText,
  resolveSelectionPromptTarget,
} from "./selectionPromptCandidate";
import { resolveUtteranceCandidatePlans } from "./utterancePromptCandidate";
import { mergeStoryConversationMessages } from "./storyConversationStore";
import {
  canApplyAutomaticStoryTitle,
  suggestAutomaticStoryTitleFromState,
} from "./storyTitle";
import {
  refreshRecentStoryListWithRetry,
  requestedStoryId,
  resolveRecentStoryEntry,
} from "./recentStoryEntry";
import { coldEntryStoryListFetchOptions } from "./recentStoryListCache";
import {
  buildPromptAttribution,
  encodeAttributionReason,
} from "@shared/promptRevisionAttribution";
import {
  applyTransitionStoryResult,
  canPersistStorySnapshot,
  canPersistStoryToActiveScope,
  editingTransitionAppliedToast,
  patchEditingTransitionMessages,
  storyScopeMatches,
  storySessionTokenMatches,
  type StorySessionToken,
} from "./editingTransitionSession";

// PersistedState、ImageProviderSelection 的定义与一众持久化/出图渠道助手已搬到上面两个模块。
// 对外仍从本文件导出 ImageProviderSelection（StoryCardsBoard 等组件在用，保持引用不变）。
export type { ImageProviderSelection };

export type { StoryListItem };

/** 意图确认关传给 generateScript 的确认意图（影响剧本取向）。 */
export type ScriptIntentArg = StoryIntent;

export type StoryChatIntentArg = Pick<
  StoryIntent,
  | "purpose"
  | "audience"
  | "platform"
  | "tone"
  | "desiredEffect"
  | "targetRole"
  | "channel"
>;

export function buildChatIntentPayload(
  confirmedIntent: StoryIntent | null | undefined
): StoryChatIntentArg | undefined {
  if (!confirmedIntent) return undefined;
  return {
    purpose: confirmedIntent.purpose,
    audience: confirmedIntent.audience,
    platform: confirmedIntent.platform,
    tone: confirmedIntent.tone,
    desiredEffect: confirmedIntent.desiredEffect,
    targetRole: confirmedIntent.targetRole,
    channel: confirmedIntent.channel,
  };
}

export function resolveScriptIntent(
  overrideIntent: ScriptIntentArg | null | undefined,
  confirmedIntent: StoryIntent | null
): StoryIntent | undefined {
  return overrideIntent ?? confirmedIntent ?? undefined;
}

export function storyboardSourcesFromConversation(
  cards: readonly StoryCard[],
  messages: readonly ChatMessage[],
  directToStoryboard = false
): StoryCard[] {
  const conversationSources = messages
    .filter(message => message.role === "user" && message.content.trim())
    .slice(-12)
    .map((message, index) => ({
      id: `conversation-source-${index + 1}`,
      title: `对话素材 ${index + 1}`,
      content: message.content.trim(),
      rawText: message.content.trim(),
      sourceQuote: message.content.trim().slice(0, 80),
      emotion: "",
      sensoryDetails: [],
      createdAt: message.timestamp,
    }));
  if (directToStoryboard && conversationSources.length > 0) {
    return conversationSources;
  }
  return cards.length > 0 ? [...cards] : conversationSources;
}

export function shouldStoreStoryCard(
  confirmedIntent: StoryIntent | null | undefined
): boolean {
  return !confirmedIntent;
}

type StoryCardConfirmationInput = Pick<StoryCard, "id" | "content">;

export function fictionStoryCardSignature(
  cards: ReadonlyArray<StoryCardConfirmationInput>
): string {
  return cards
    .map(card => `${card.id}:${card.content.trim().replace(/\s+/g, " ")}`)
    .join("|");
}

export function isFictionStoryCardConfirmed(
  intent: StoryIntent | null | undefined,
  cards: ReadonlyArray<StoryCardConfirmationInput>
): boolean {
  if (!intent || intent.purpose !== "fiction" || cards.length === 0)
    return false;
  return (
    intent.fictionStoryCardConfirmed === true &&
    intent.fictionStoryCardSignature === fictionStoryCardSignature(cards)
  );
}

export function confirmFictionStoryCardsForIntent(
  intent: StoryIntent,
  cards: ReadonlyArray<StoryCardConfirmationInput>
): StoryIntent {
  if (intent.purpose !== "fiction") return intent;
  return {
    ...intent,
    fictionStoryCardConfirmed: true,
    fictionStoryCardSignature: fictionStoryCardSignature(cards),
  };
}

export function clearFictionStoryCardConfirmation(
  intent: StoryIntent | null
): StoryIntent | null {
  if (!intent || intent.purpose !== "fiction") return intent;
  if (!intent.fictionStoryCardConfirmed && !intent.fictionStoryCardSignature)
    return intent;
  const { fictionStoryCardConfirmed, fictionStoryCardSignature, ...rest } =
    intent;
  void fictionStoryCardConfirmed;
  void fictionStoryCardSignature;
  return rest;
}

export const SOFT_CONFIRM_INTENT_CONFIDENCE_THRESHOLD = 0.6;
const SOFT_CONFIRM_INTENT_PURPOSES = new Set([
  "personal_memory",
  "social_post",
  "linkedin_job_search",
  "portfolio",
  "gift",
  "fiction",
]);

export function shouldTriggerIntentRecognition({
  messages,
  confirmedIntent,
  pendingIntentDraft,
  latestUserMessage = "",
}: {
  messages: ChatMessage[];
  confirmedIntent: StoryIntent | null;
  pendingIntentDraft: StoryIntent | null;
  latestUserMessage?: string;
}): boolean {
  if (pendingIntentDraft) return false;
  if (confirmedIntent?.status === "confirmed") {
    const hasChangeAction =
      /(?:想|要|准备|请|帮我).{0,8}(?:公开|发布|发给|发到|改成|换成|转成|给.+看)|改成|换成|转成|公开发布|发给|发到/i.test(
        latestUserMessage
      );
    const hasIntentTarget =
      /给自己|自己看|公开|陌生人|亲友|家人|朋友|招聘|客户|投资人|团队|发布|小红书|领英|linkedin|twitter|\bx\b|instagram|朋友圈|抖音|tiktok|视频号/i.test(
        latestUserMessage
      );
    return hasChangeAction && hasIntentTarget;
  }
  if (isPurposeReply(latestUserMessage, messages)) return true;
  // A bare medium names the requested form, without supplying a purpose.
  return requestsCreativeWork(latestUserMessage) && !initialPurposeQuestion(latestUserMessage);
}

export function recognitionToPendingIntent(
  intent: StoryIntent
): StoryIntent | null {
  if (!SOFT_CONFIRM_INTENT_PURPOSES.has(intent.purpose)) return null;
  if ((intent.confidence ?? 0) < SOFT_CONFIRM_INTENT_CONFIDENCE_THRESHOLD)
    return null;
  return intent;
}

export function recognitionToPendingJobIntent(
  intent: StoryIntent
): StoryIntent | null {
  const pending = recognitionToPendingIntent(intent);
  return pending?.purpose === "linkedin_job_search" ? pending : null;
}

export function recognitionResultToIntentState({
  recognized,
  confirmedIntent,
  pendingIntentDraft,
  scopeMatches,
  rejectedProposalIds,
}: {
  recognized: StoryIntent;
  confirmedIntent: StoryIntent | null;
  pendingIntentDraft: StoryIntent | null;
  scopeMatches: boolean;
  rejectedProposalIds?: ReadonlySet<string>;
}): {
  confirmedIntent: StoryIntent | null;
  pendingIntentDraft: StoryIntent | null;
} {
  if (
    !scopeMatches ||
    pendingIntentDraft ||
    (recognized.proposal?.id &&
      rejectedProposalIds?.has(recognized.proposal.id))
  ) {
    return { confirmedIntent, pendingIntentDraft };
  }
  const proposal = recognitionToPendingIntent(recognized);
  return {
    confirmedIntent,
    pendingIntentDraft: proposal,
  };
}

type RecognitionScope = {
  storyId: number;
  versionId: string | null;
  intentRevision: number;
};

export function recognitionProposalScopeMatches(
  expected: RecognitionScope | null | undefined,
  current: RecognitionScope | null | undefined
): boolean {
  return Boolean(
    expected &&
      current &&
      expected.storyId === current.storyId &&
      expected.versionId === current.versionId &&
      expected.intentRevision === current.intentRevision
  );
}

export function publishingRecognitionScope(
  storyId: number,
  publishing: PublishingDraftState,
  intent: StoryIntent | null
): RecognitionScope {
  const version = resolvePublishingActiveVersion(publishing);
  const hasVersion = hasPersistedPublishingVersion(publishing);
  return {
    storyId,
    versionId: hasVersion
      ? (publishing.activeVersionId ?? version.versionId)
      : null,
    intentRevision: storyIntentScopeRevision(
      version.intentSnapshot ??
        (hasVersion
          ? version.narrativeIntent
          : (intent ?? version.narrativeIntent))
    ),
  };
}

export function confirmIntentProposalDraft(intent: StoryIntent): StoryIntent {
  const { proposal, ...profile } = intent;
  void proposal;
  return { ...profile, status: "confirmed" };
}

export function warnIntentRecognitionError(error: unknown) {
  console.warn(
    "[storyAgent.intent] recognizeIntent failed:",
    error instanceof Error ? error.message : error
  );
}

export function resolvePersistedStoryId(
  ...storyIds: Array<number | null | undefined>
): number | null {
  return storyIds.find(storyId => storyId != null && storyId > 0) ?? null;
}

interface StoryAgentContextValue {
  messages: ChatMessage[];
  cards: StoryCard[];
  scripts: GeneratedScript[];
  storyShots: StoryShot[];
  characters: Array<{ name: string; role: string; oneLiner: string }>;
  /** Latest script (last item in `scripts`), null if none yet. */
  latestScript: GeneratedScript | null;
  isReplying: boolean;
  isGeneratingScript: boolean;
  publishing: PublishingDraftState;
  publishingBuffers: Record<string, PublishingDraftBuffer>;
  setPublishing: (state: PublishingDraftState) => void;
  setPublishingBuffer: (
    storyId: number,
    platform: PublishingPlatformId,
    content: PublishingDraftContent,
    versionId?: string,
    textDraftVersionId?: string,
    origin?: "generated" | "user"
  ) => void;
  discardPublishingBuffer: (
    storyId: number,
    platform: PublishingPlatformId,
    versionId?: string
  ) => void;
  ensureActiveStoryPersisted: (forceSave?: boolean) => Promise<number>;
  confirmedIntent: StoryIntent | null;
  setConfirmedIntent: (intent: StoryIntent | null) => void;
  clearIntent: () => void;
  pendingIntentDraft: StoryIntent | null;
  pendingIntentCommitProposalId: string | null;
  confirmPendingIntent: () => void;
  dismissPendingIntent: () => void;
  beginPendingIntentCommit: (proposalId: string) => boolean;
  finishPendingIntentCommit: (proposalId: string, committed: boolean) => void;
  confirmFictionStoryCards: () => void;
  sendMessage: (
    text: string,
    photoBase64?: string,
    photoMimeType?: string,
    options?: ChatSendOptions
  ) => Promise<boolean>;
  reorderCards: (newOrder: StoryCard[]) => void;
  removeCard: (id: string) => void;
  /** Inline-edit a single card's content; persists locally + to the server. */
  updateCardContent: (id: string, content: string) => void;
  generateScript: (
    intent?: ScriptIntentArg,
    profile?: GenerationProfileArg
  ) => Promise<void>;
  resetConversation: () => void;
  /** Story list management */
  activeStoryId: number | null;
  remoteStoryId?: number;
  saveStatus: StorySaveStatus;
  lastSavedAt?: number;
  storyList: StoryListItem[];
  isLoadingStories: boolean;
  loadStory: (
    id: number,
    options?: { silent?: boolean; expectedActiveStoryId?: number | null }
  ) => Promise<void>;
  createNewStory: () => void;
  backToList: () => void;
  deleteStory: (id: number) => Promise<void>;
  renameStory: (storyId: number | null, title: string) => Promise<void>;
  refreshStoryList: (options?: {
    /** 只给冷启动自动打开最近故事这一条路径用，见 recentStoryListCache.ts。 */
    allowRecentColdEntryCache?: boolean;
  }) => Promise<boolean>;
  /**
   * 老用户点回旧故事时，聊聊的「我还记得上次……」再问候（第二步：召回 + 记忆承诺）。
   * 仅活在内存里：永不进 messages、永不落库，所以反复点回不会堆叠、也不会污染历史。
   * 用户一旦再开口 / 返回列表 / 开新故事就清空。
   */
  returningGreeting: string | null;
  /** Visual anchor canvas / Art Agent */
  visualCanvasItems: VisualCanvasItem[];
  visualPreference: string;
  /** 「把这一刻画出来」收下的故事画面（故事版 / Story Cards 读这个）。 */
  storyImages: GeneratedImageItem[];
  /** 删除一张已选择故事画面：先从本地故事版移除，后端信号由调用方记录。 */
  removeStoryImage: (imageId: number) => void;
  imageProvider: ImageProviderSelection;
  artDirection: StoryArtDirection;
  setImageProvider: (provider: ImageProviderSelection) => void;
  isArtWorking: boolean;
  addVisualReference: (
    file: File,
    instruction?: string,
    cardId?: string
  ) => Promise<void>;
  refineVisualItem: (id: string, instruction: string) => Promise<void>;
  updateVisualCanvasItem: (
    id: string,
    patch: Partial<
      Pick<VisualCanvasItem, "x" | "y" | "width" | "height" | "title">
    >
  ) => void;
  removeVisualCanvasItem: (id: string) => void;
  setCharacterReferenceByUrl: (imageUrl: string, label?: string) => void;
  /** Inline selection edit */
  activeSelection: SelectionState | null;
  setActiveSelection: (state: SelectionState | null) => void;
  clearSelection: () => void;
  sendSelectionEdit: (instruction: string, options?: { regenerateImage?: boolean; imageProvider?: "midjourney" | "gpt-image"; selection?: SelectionState; clientMessageId?: string }) => Promise<void>;
  confirmSelectionCandidate: (messageId: string) => Promise<void>;
  rejectSelectionCandidate: (messageId: string) => Promise<void>;
  rerenderSelectionImage: (
    request: NonNullable<ChatMessage["imageRerenderAction"]>
  ) => Promise<StoryboardImageRerenderResult>;
  registerImageRerenderRunner: (
    runner: StoryboardImageRerenderRunner
  ) => () => void;
  registerImageRegionEditRunner: (
    runner: ImageRegionEditHandoffRunner
  ) => () => void;
  confirmEditingTransitionCandidate: (
    messageId: string,
    options?: {
      modelEngine?: "vidu-q2-v2" | "wan-2.7" | "seedance-2.0" | "wan-2.2" | "vidu-q2";
    }
  ) => Promise<void>;
  rejectEditingTransitionCandidate: (messageId: string) => Promise<void>;
  /**
   * 时间轴空档右键「自动创建镜头」：跳过打字，直接给两个相邻镜头身份，
   * 生成和聊天里说「衔接」完全同一张待确认卡片，注入到聊天消息里。
   * 只创建提案，真正调用模型仍然要等用户点卡片上的确认按钮。
   */
  proposeGapTransitionCard: (input: {
    storyId: number;
    beforeStableShotId: string;
    afterStableShotId: string;
  }) => Promise<{ applied: boolean; reason?: string }>;
  proposeExtractedFrameTransitionCard: (input: {
    storyId: number;
    leftImageId: number;
    rightImageId: number;
    leftClipId: string;
    rightClipId: string;
    instruction?: string;
    movementAmplitude?: "auto" | "small" | "medium" | "large";
    stableShotId?: string;
  }) => Promise<{ applied: boolean; reason?: string; replyMessageId?: string }>;
  /** 提示词片段池（从 visualCanvasItems 派生，去重后） */
  promptPool: import("./promptPool").PromptFragment[];
  /** 更新某镜引用的片段 ID 列表 */
  updateShotFragmentRefs: (shotIndex: number, fragmentIds: string[]) => void;
}

const StoryAgentContext = createContext<StoryAgentContextValue | null>(null);

type StoryAgentActionKey =
  | "setPublishing"
  | "setPublishingBuffer"
  | "discardPublishingBuffer"
  | "ensureActiveStoryPersisted"
  | "setConfirmedIntent"
  | "clearIntent"
  | "confirmPendingIntent"
  | "dismissPendingIntent"
  | "beginPendingIntentCommit"
  | "finishPendingIntentCommit"
  | "confirmFictionStoryCards"
  | "sendMessage"
  | "reorderCards"
  | "removeCard"
  | "updateCardContent"
  | "generateScript"
  | "resetConversation"
  | "loadStory"
  | "createNewStory"
  | "backToList"
  | "deleteStory"
  | "renameStory"
  | "refreshStoryList"
  | "setImageProvider"
  | "addVisualReference"
  | "refineVisualItem"
  | "updateVisualCanvasItem"
  | "removeVisualCanvasItem"
  | "setCharacterReferenceByUrl"
  | "setActiveSelection"
  | "clearSelection"
  | "sendSelectionEdit"
  | "confirmSelectionCandidate"
  | "rejectSelectionCandidate"
  | "rerenderSelectionImage"
  | "registerImageRerenderRunner"
  | "registerImageRegionEditRunner"
  | "confirmEditingTransitionCandidate"
  | "rejectEditingTransitionCandidate"
  | "proposeGapTransitionCard"
  | "proposeExtractedFrameTransitionCard"
  | "removeStoryImage"
  | "updateShotFragmentRefs";

export type StoryAgentActions = Pick<
  StoryAgentContextValue,
  StoryAgentActionKey
>;

const storyAgentActionKeys = [
  "setPublishing",
  "setPublishingBuffer",
  "discardPublishingBuffer",
  "ensureActiveStoryPersisted",
  "setConfirmedIntent",
  "clearIntent",
  "confirmPendingIntent",
  "dismissPendingIntent",
  "beginPendingIntentCommit",
  "finishPendingIntentCommit",
  "confirmFictionStoryCards",
  "sendMessage",
  "reorderCards",
  "removeCard",
  "updateCardContent",
  "generateScript",
  "resetConversation",
  "loadStory",
  "createNewStory",
  "backToList",
  "deleteStory",
  "renameStory",
  "refreshStoryList",
  "setImageProvider",
  "addVisualReference",
  "refineVisualItem",
  "updateVisualCanvasItem",
  "removeVisualCanvasItem",
  "setCharacterReferenceByUrl",
  "setActiveSelection",
  "clearSelection",
  "sendSelectionEdit",
  "confirmSelectionCandidate",
  "rejectSelectionCandidate",
  "rerenderSelectionImage",
  "registerImageRerenderRunner",
  "registerImageRegionEditRunner",
  "confirmEditingTransitionCandidate",
  "rejectEditingTransitionCandidate",
  "proposeGapTransitionCard",
  "proposeExtractedFrameTransitionCard",
  "removeStoryImage",
  "updateShotFragmentRefs",
] as const satisfies readonly StoryAgentActionKey[];

const StoryAgentActionsContext = createContext<StoryAgentActions | null>(null);

type StoryAgentClassifyResult =
  | {
      characters?: Array<{ name: string; role: string; oneLiner: string }>;
      arc?: string;
      logline?: string;
      theme?: string;
      variants?: GeneratedScript["variants"];
      boringCheck?: GeneratedScript["boringCheck"];
      shots?: unknown[];
      configured?: boolean;
      modelLabel?: string;
    }
  | {
      error: string;
      configured?: boolean;
      modelLabel?: string;
    };

// 持久化层（PersistedState + storageKey / loadState / findOrphanStory / normalizePersisted /
//   storyWorkScore / hasStoryWork / activeStoryIdFrom / hasLiveStoryWork / emptyState）
//   已搬到 ./storyAgentPersistence。
// 出图渠道助手（normalizeImageProviderSelection / imageProviderForRequest）已搬到 ./storyAgentImageProvider。
// newId / cardTitle / stringList / normalizeVisualCanvasItem / fileToBase64 已搬到 ./storyAgentUtils。
// 以上均见顶部 import，逻辑完全不变。

function normalizeCard(raw: unknown): StoryCard | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const content =
    typeof obj.content === "string"
      ? obj.content.trim()
      : typeof obj.title === "string"
        ? obj.title.trim()
        : "";
  if (!content) return null;
  const card: StoryCard = {
    id: typeof obj.id === "string" ? obj.id : newId("card"),
    title: typeof obj.title === "string" ? obj.title : "",
    content,
    rawText: typeof obj.rawText === "string" ? obj.rawText : undefined,
    sourceQuote:
      typeof obj.sourceQuote === "string" ? obj.sourceQuote : undefined,
    emotion: typeof obj.emotion === "string" ? obj.emotion : "未标",
    emotionOptions: Array.isArray(obj.emotionOptions)
      ? obj.emotionOptions.filter((v): v is string => typeof v === "string")
      : undefined,
    emotionBlend: Array.isArray(obj.emotionBlend)
      ? obj.emotionBlend.filter((v): v is string => typeof v === "string")
      : undefined,
    sensoryDetails: Array.isArray(obj.sensoryDetails)
      ? obj.sensoryDetails.filter((v): v is string => typeof v === "string")
      : [],
    intensity: typeof obj.intensity === "number" ? obj.intensity : undefined,
    direction: typeof obj.direction === "string" ? obj.direction : undefined,
    complexity: typeof obj.complexity === "string" ? obj.complexity : undefined,
    trigger: typeof obj.trigger === "string" ? obj.trigger : undefined,
    dramaticFunction:
      typeof obj.dramaticFunction === "string"
        ? obj.dramaticFunction
        : undefined,
    personalTrace:
      typeof obj.personalTrace === "string" ? obj.personalTrace : undefined,
    retrievalQuery:
      typeof obj.retrievalQuery === "string" ? obj.retrievalQuery : undefined,
    themeHints: Array.isArray(obj.themeHints)
      ? obj.themeHints.filter((v): v is string => typeof v === "string")
      : undefined,
    outlierSignal:
      typeof obj.outlierSignal === "string" ? obj.outlierSignal : undefined,
    softMembership: Array.isArray(obj.softMembership)
      ? obj.softMembership.filter((v): v is string => typeof v === "string")
      : undefined,
    createdAt: typeof obj.createdAt === "number" ? obj.createdAt : Date.now(),
  };
  return { ...card, title: cardTitle(card) };
}

function normalizeShot(raw: unknown, index: number): StoryShot | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const nullableStr = (v: unknown) => (typeof v === "string" ? v : null);
  const promptRun =
    obj.promptRun &&
    typeof obj.promptRun === "object" &&
    !Array.isArray(obj.promptRun)
      ? (obj.promptRun as StoryShot["promptRun"])
      : undefined;
  const narrativeJob =
    obj.narrativeJob &&
    typeof obj.narrativeJob === "object" &&
    !Array.isArray(obj.narrativeJob)
      ? (obj.narrativeJob as StoryShot["narrativeJob"])
      : undefined;
  const action = str(obj.action);
  const identity =
    typeof obj.stableShotId === "string" && obj.stableShotId
      ? obj.stableShotId
      : typeof obj.shotIdentity === "string" && obj.shotIdentity
        ? obj.shotIdentity
        : undefined;
  // 手动插入的空镜头 action 为空但有身份，必须保留——曾因这里直接丢弃，
  // 水合后 spine 缺了这颗镜头，下一次整包保存就把它从服务端抹掉了。
  if (!action && !identity && !str(obj.subject) && !str(obj.dialogue)) {
    return null;
  }
  return {
    // 身份字段必须透传：剥掉的话，保存时服务端会按镜头号重新生成身份，
    // 客户端手里的旧身份全部作废，添加/移动/编辑镜头随机报「镜头不存在」。
    stableShotId: identity,
    shotIdentity: identity,
    shotNo: typeof obj.shotNo === "number" ? obj.shotNo : index + 1,
    cueCode: str(obj.cueCode),
    actNo: str(obj.actNo),
    subject: str(obj.subject),
    action,
    scriptText: str(obj.scriptText) || undefined,
    publishingVideo:
      obj.publishingVideo &&
      typeof obj.publishingVideo === "object" &&
      !Array.isArray(obj.publishingVideo)
        ? (obj.publishingVideo as StoryShot["publishingVideo"])
        : undefined,
    performance: str(obj.performance),
    environmentMotion: str(obj.environmentMotion),
    dialogue: str(obj.dialogue),
    voiceAudioUrl: str(obj.voiceAudioUrl) || undefined,
    voiceAudioText: str(obj.voiceAudioText) || undefined,
    voiceAudioProvider: str(obj.voiceAudioProvider) || undefined,
    voiceAudioVoice: str(obj.voiceAudioVoice) || undefined,
    voiceAudioGeneratedAt:
      typeof obj.voiceAudioGeneratedAt === "number" &&
      Number.isFinite(obj.voiceAudioGeneratedAt)
        ? obj.voiceAudioGeneratedAt
        : undefined,
    voiceAudioRequestStartedAt:
      typeof obj.voiceAudioRequestStartedAt === "number" &&
      Number.isFinite(obj.voiceAudioRequestStartedAt)
        ? obj.voiceAudioRequestStartedAt
        : undefined,
    shotType: str(obj.shotType) || "中",
    beat: str(obj.beat) || (index === 0 ? "开场" : "起势"),
    cameraAngle: str(obj.cameraAngle),
    cameraMove: str(obj.cameraMove),
    cameraHeight: str(obj.cameraHeight),
    lens: str(obj.lens),
    cameraPath: str(obj.cameraPath),
    subjectPath: str(obj.subjectPath),
    location: str(obj.location),
    timeLight: str(obj.timeLight),
    lighting: str(obj.lighting),
    colorPalette: str(obj.colorPalette),
    materialTexture: str(obj.materialTexture),
    mood: str(obj.mood),
    sound: str(obj.sound),
    soundBridge: str(obj.soundBridge),
    styleRef: str(obj.styleRef),
    note: str(obj.note),
    emotion: str(obj.emotion) || "未标",
    sourceCardContent: str(obj.sourceCardContent),
    intent: nullableStr(obj.intent),
    rationale: nullableStr(obj.rationale),
    videoStart: str(obj.videoStart),
    videoEnd: str(obj.videoEnd),
    transitionIn: str(obj.transitionIn),
    transitionOut: str(obj.transitionOut),
    transitionIntent: str(obj.transitionIntent),
    videoPrompt: str(obj.videoPrompt),
    emotionCharge: str(obj.emotionCharge),
    emotionDelta: str(obj.emotionDelta),
    visualAnchorText: str(obj.visualAnchorText),
    promptDraft: str(obj.promptDraft),
    negativePrompt: str(obj.negativePrompt),
    characterReference: str(obj.characterReference),
    wardrobeReference: str(obj.wardrobeReference),
    hairReference: str(obj.hairReference),
    sceneReference: str(obj.sceneReference),
    textureReference: str(obj.textureReference),
    generationModel: str(obj.generationModel),
    generationParams: str(obj.generationParams),
    chatCutMapping:
      obj.chatCutMapping &&
      typeof obj.chatCutMapping === "object" &&
      !Array.isArray(obj.chatCutMapping)
        ? (obj.chatCutMapping as StoryShot["chatCutMapping"])
        : undefined,
    narrativeJob,
    promptRun,
    fragmentRefs: Array.isArray(obj.fragmentRefs)
      ? obj.fragmentRefs.filter((v): v is string => typeof v === "string")
      : undefined,
  };
}

function normalizeMessages(rawMessages: unknown): ChatMessage[] {
  return normalizeChatMessages(rawMessages, emptyState().messages);
}

function scriptFromStory(params: {
  title?: string;
  logline?: string;
  theme?: string;
  arc?: string;
  shots: StoryShot[];
  cards: StoryCard[];
  variants?: GeneratedScript["variants"];
  boringCheck?: GeneratedScript["boringCheck"];
  createdAt?: number;
}): GeneratedScript | null {
  if (!params.shots.length && !params.logline && !params.arc) return null;
  return {
    id: newId("script"),
    title: params.title || "故事镜头草案",
    logline: params.logline || params.shots[0]?.action || "这一组素材还在成形",
    theme: params.theme,
    scenes: params.shots.map(shot => ({
      sceneNo: shot.sceneNo || `S${String(shot.shotNo).padStart(2, "0")}`,
      fromCardId:
        params.cards.find(card => card.content === shot.sourceCardContent)
          ?.id || "",
      visual: [
        shot.sceneTitle,
        shot.subject,
        shot.action,
        shot.dialogue ? `「${shot.dialogue}」` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      emotion: shot.emotion || shot.beat || "未标",
    })),
    arcSummary: params.arc || "",
    variants: params.variants,
    boringCheck: params.boringCheck,
    cardOrder: params.cards.map(c => c.id),
    createdAt: params.createdAt ?? Date.now(),
  };
}

// tokenizeForSimilarity / storyCardSearchText / getSimilarCards
// \u5df2\u642c\u5230 ./storyCardSimilarity\uff08\u89c1\u9876\u90e8 import\uff09\uff0c\u6b64\u5904\u4e0d\u518d\u91cd\u590d\u5b9a\u4e49\u3002

/**
 * 把「从外部恢复的故事状态」统一过一遍继承图补挂(收口点)。
 *
 * 故事状态有不止一条恢复路径:① 刷新时从 localStorage hydrate;② 从云端故事库点开某篇(loadStory)。
 * 老卡(功能上线前生成 / 云端早存)名下没有「对话照片」reference 视觉锚,必须在每条恢复路径上都补一次,
 * 否则就出现「这条路补了、那条路没补」的漂移——#18 那张云端老卡看不到继承图,正是 loadStory 漏调所致。
 *
 * 收口到这一个函数:今后新增任何「加载已有故事」的入口,只要调它,就不会再漏。
 * 纯逻辑仍在 inheritedPhoto.ts(可单测);这里只把 newId/Date.now 这类非确定输入兜进来。
 */
function reconcileRestoredVisualItems(
  visualCanvasItems: VisualCanvasItem[],
  cards: ReadonlyArray<Pick<StoryCard, "id">>,
  messages: ReadonlyArray<
    Pick<ChatMessage, "role" | "photoUrl" | "spawnedCardId">
  >
): VisualCanvasItem[] {
  return reconcileInheritedPhotos({
    visualCanvasItems,
    cards,
    cardPhotoMap: buildCardPhotoMap(messages),
    makeId: () => newId("visual"),
    now: Date.now(),
  });
}

export function StoryAgentProvider({
  userId,
  projectId,
  onActiveStoryChange,
  editingCommandRunner,
  interfaceCommandRunner,
  getInterfaceContext,
  interactionMode = "story",
  children,
}: {
  userId: number | null;
  projectId: number | null;
  // 把"当前打开的故事"向上同步给共享真相源（U4）——故事是唯一单位，
  // Creation 侧（Shot Table / creation 聊天）跟随这个值。
  onActiveStoryChange?: (storyId: number | null) => void;
  /**
   * 对话驱动剪辑的指令通道（剪辑工作室注入）：sendMessage 先把这句话交给它，
   * handled=true 时直接用它的 reply 作为助手消息，不再进故事聊天流程。
   * 返回 null / handled=false / 抛错 → 一律回落普通聊聊聊天。
   */
  interfaceCommandRunner?: (instruction: string, context?: StudioUiContext) => Promise<StudioCommandOutcome | null>;
  getInterfaceContext?: () => StudioUiContext;
  editingCommandRunner?: (
    instruction: string,
    selectionContext?: Pick<
      SelectionState,
      | "sourceType"
      | "sourceId"
      | "stableShotId"
      | "shotNo"
      | "imageId"
      | "videoTakeId"
      | "rangeId"
      | "selection"
    >,
    storyId?: number | null,
    workspaceContext?: "book" | "video"
  ) => Promise<{
    handled: boolean;
    reply: string;
    frameReferences?: ChatMessage["frameReferences"];
    frameReview?: ChatMessage["frameReview"];
    imageEditPlan?: ChatMessage["imageEditPlan"];
    transitionCandidate?: Omit<
      EditingTransitionCandidateReference,
      "status" | "error"
    >;
  } | null>;
  interactionMode?: "story" | "publishing";
  children: ReactNode;
}) {
  const utils = trpc.useUtils();
  const chatMut = trpc.storyAgent.chat.useMutation();
  const uploadPhotoMut = trpc.storyAgent.uploadPhoto.useMutation(); // 上传图片用
  const artRiffMut = trpc.artAgent.riff.useMutation();
  const sendArtSystemChat = useArtSystemChat();
  const analyzeReferenceMut = trpc.artAgent.analyzeReference.useMutation();
  const classifyMut = trpc.storyAgent.classify.useMutation();
  const storyboardImageMut = trpc.storyAgent.generateForMobile.useMutation();
  const recognizeIntentMut = trpc.storyAgent.recognizeIntent.useMutation();
  const rejectedIntentProposalIdsRef = useRef(new Set<string>());
  const storyUpsertMut = trpc.storyAgent.storyUpsert.useMutation();
  const storyAutoRenameMut = trpc.storyAgent.storyAutoRename.useMutation();
  const storyDeleteMut = trpc.memorySpace.trash.useMutation();
  const confirmEditingTransitionMut =
    trpc.creationAgent.confirmTimelineTransition.useMutation();
  const proposeGapTransitionMut =
    trpc.creationAgent.proposeGapTransition.useMutation();
  const proposeExtractedFrameTransitionMut =
    trpc.creationAgent.proposeExtractedFrameTransition.useMutation();
  const saveSnapshotMut = trpc.editContext.saveSnapshot.useMutation();
  const appendConversationTurnMut =
    trpc.storyConversation.appendTurn.useMutation();

  const messages = useStorySpine(state => state.messages);
  const cards = useStorySpine(state => state.cards);
  const scripts = useStorySpine(state => state.scripts);
  const storyShots = useStorySpine(state => state.storyShots);
  const characters = useStorySpine(state => state.characters);
  const remoteStoryId = useStorySpine(state => state.remoteStoryId);
  const storyTitle = useStorySpine(state => state.storyTitle);
  const storyLogline = useStorySpine(state => state.storyLogline);
  const storyTheme = useStorySpine(state => state.storyTheme);
  const storyArc = useStorySpine(state => state.storyArc);
  const visualCanvasItems = useStorySpine(state => state.visualCanvasItems);
  const visualPreference = useStorySpine(state => state.visualPreference);
  const storyImages = useStorySpine(state => state.storyImages);
  const imageProvider = useStorySpine(state => state.imageProvider);
  const artDirection = useStorySpine(state => state.artDirection);
  const publishing = useStorySpine(state => state.publishing);
  const publishingBuffers = useStorySpine(state => state.publishingBuffers);
  const isArtWorking = useStorySpine(state => state.isArtWorking);
  const isReplying = useStorySpine(state => state.isReplying);
  const isGeneratingScript = useStorySpine(state => state.isGeneratingScript);
  const confirmedIntent = useStorySpine(state => state.confirmedIntent);
  const pendingIntentDraft = useStorySpine(state => state.pendingIntentDraft);
  const pendingIntentCommitProposalId = useStorySpine(
    state => state.pendingIntentCommitProposalId
  );
  const activeStoryId = useStorySpine(state => state.activeStoryId);
  const saveStatus = useStorySpine(state => state.saveStatus);
  const lastSavedAt = useStorySpine(state => state.lastSavedAt);
  const serverRevision = useStorySpine(state => state.serverRevision);
  const isLoadingStories = useStorySpine(state => state.isLoadingStories);
  const storyList = useStorySpine(state => state.storyList);
  const returningGreeting = useStorySpine(state => state.returningGreeting);
  const activeSelection = useStorySpine(state => state.activeSelection);
  const hydratedFor = useStorySpine(state => state.hydratedFor);
  const accountId = useStorySpine(state => state.accountId);
  const ownsScope = userId !== null && accountId === userId;

  const setMessages = useStorySpine(state => state.setMessages);
  const setCards = useStorySpine(state => state.setCards);
  const setScripts = useStorySpine(state => state.setScripts);
  const setStoryShots = useStorySpine(state => state.setStoryShots);
  const setCharacters = useStorySpine(state => state.setCharacters);
  const setRemoteStoryId = useStorySpine(state => state.setRemoteStoryId);
  const setStoryTitle = useStorySpine(state => state.setStoryTitle);
  const setStoryLogline = useStorySpine(state => state.setStoryLogline);
  const setStoryTheme = useStorySpine(state => state.setStoryTheme);
  const setStoryArc = useStorySpine(state => state.setStoryArc);
  const setVisualCanvasItems = useStorySpine(
    state => state.setVisualCanvasItems
  );
  const setVisualPreference = useStorySpine(state => state.setVisualPreference);
  const setStoryImages = useStorySpine(state => state.setStoryImages);
  const setImageProvider = useStorySpine(state => state.setImageProvider);
  const setArtDirection = useStorySpine(state => state.setArtDirection);
  const setPublishing = useStorySpine(state => state.setPublishing);
  const setPublishingBuffers = useStorySpine(
    state => state.setPublishingBuffers
  );
  const setIsArtWorking = useStorySpine(state => state.setIsArtWorking);
  const setIsReplying = useStorySpine(state => state.setIsReplying);
  const setIsGeneratingScript = useStorySpine(
    state => state.setIsGeneratingScript
  );
  const setConfirmedIntent = useStorySpine(state => state.setConfirmedIntent);
  const setPendingIntentDraft = useStorySpine(
    state => state.setPendingIntentDraft
  );
  const setActiveStoryId = useStorySpine(state => state.setActiveStoryId);
  const setSaveStatus = useStorySpine(state => state.setSaveStatus);
  const setLastSavedAt = useStorySpine(state => state.setLastSavedAt);
  const setServerRevision = useStorySpine(state => state.setServerRevision);
  const setIsLoadingStories = useStorySpine(state => state.setIsLoadingStories);
  const setStoryList = useStorySpine(state => state.setStoryList);
  const setReturningGreeting = useStorySpine(
    state => state.setReturningGreeting
  );
  const setActiveSelection = useStorySpine(state => state.setActiveSelection);
  const setHydratedFor = useStorySpine(state => state.setHydratedFor);
  const setLastSnapshotHash = useStorySpine(state => state.setLastSnapshotHash);
  const setLastArchiveSaveHash = useStorySpine(
    state => state.setLastArchiveSaveHash
  );
  const setLastStateChangeTime = useStorySpine(
    state => state.setLastStateChangeTime
  );
  const setLastSnapshotId = useStorySpine(state => state.setLastSnapshotId);
  const storyConversationQuery = trpc.storyConversation.list.useQuery(
    { storyId: activeStoryId && activeStoryId > 0 ? activeStoryId : 1 },
    {
      enabled: ownsScope && Boolean(activeStoryId && activeStoryId > 0),
      refetchOnWindowFocus: false,
    }
  );

  // 向上同步当前故事到共享真相源（U4）。仅同步"真实故事 id"（>0）；新故事草稿(-1)/无故事(null)
  // 对 Creation 侧无意义，归一为 null，让 Shot Table 落空状态而非查无效 id。
  useEffect(() => {
    if (!onActiveStoryChange) return;
    onActiveStoryChange(
      ownsScope && activeStoryId && activeStoryId > 0 ? activeStoryId : null
    );
  }, [ownsScope, activeStoryId, onActiveStoryChange]);
  const storySaveQueue = useRef<Promise<void>>(Promise.resolve());
  const recentStoryOpenedForProjectRef = useRef<number | null>(null);
  useEffect(() => {
    storySpineStore.getState().bindAccountScope(userId);
    recentStoryOpenedForProjectRef.current = null;
  }, [userId]);

  // Hydrate from localStorage when projectId becomes available / changes
  useEffect(() => {
    if (!ownsScope || projectId === null) return;
    if (hydratedFor === projectId) return;
    let persisted = loadState(projectId, userId);
    // This project's slot is empty — likely the projectId drifted after a server
    // reset. Pull back the story stranded under the old projectId instead of
    // showing a blank workspace.
    const slotEmpty = !hasStoryWork(persisted);
    if (slotEmpty) {
      const orphan = findOrphanStory(projectId, userId);
      if (orphan) {
        persisted = orphan;
        toast.success("已从本地备份恢复上次的故事");
      }
    }
    setMessages(persisted.messages);
    setCards(persisted.cards);
    setScripts(persisted.scripts);
    setStoryShots(persisted.storyShots);
    setCharacters(persisted.characters);
    setRemoteStoryId(persisted.remoteStoryId);
    setStoryTitle(persisted.title);
    setStoryLogline(persisted.logline);
    setStoryTheme(persisted.theme);
    setStoryArc(persisted.arc);
    // 老卡兜底(本地 hydrate 路):走统一收口的 reconcileRestoredVisualItems,
    // 与 loadStory 共用同一条补挂逻辑,避免两条恢复路漂移。补挂后的数组会经由
    // 下面 PersistedState 的 persist-on-change effect 落回 localStorage。
    setVisualCanvasItems(
      reconcileRestoredVisualItems(
        persisted.visualCanvasItems ?? [],
        persisted.cards,
        persisted.messages
      )
    );
    setVisualPreference(persisted.visualPreference ?? "");
    setStoryImages(persisted.mobileImages ?? []);
    setImageProvider(persisted.imageProvider ?? "default");
    setArtDirection(normalizeStoryArtDirection(persisted.artDirection));
    const restoredPublishing = normalizePublishingDraftState(
      persisted.publishing
    );
    setPublishing(restoredPublishing);
    setPublishingBuffers(
      reconcilePublishingBuffersFromState(
        persisted.publishingBuffers ?? {},
        restoredPublishing
      )
    );
    setConfirmedIntent(persisted.confirmedIntent ?? null);
    setPendingIntentDraft(null);
    // Option A：进门先看「继续 vs 开新」选择屏，不再把老用户自动塞回上次那篇。
    // 已保存过的故事（有 remoteStoryId）一律回到选择屏——它仍在云端列表里，随时可点回；
    // 只有「未存过的新草稿」(有内容但还没 remoteStoryId) 才直接恢复，否则它不在列表里、
    // 进了选择屏就再也找不回来、会丢草稿。
    const restored = activeStoryIdFrom(persisted);
    const isUnsavedNewDraft =
      persisted.remoteStoryId == null && hasStoryWork(persisted);
    setActiveStoryId(isUnsavedNewDraft ? restored : null);
    setSaveStatus(persisted.remoteStoryId ? "saved" : "idle");
    setLastSavedAt(persisted.savedAt);
    const restoredRevision = persisted.serverRevision ?? 0;
    setServerRevision(restoredRevision);
    setHydratedFor(projectId);
  }, [
    ownsScope,
    userId,
    hydratedFor,
    projectId,
    setActiveStoryId,
    setArtDirection,
    setCards,
    setCharacters,
    setConfirmedIntent,
    setHydratedFor,
    setImageProvider,
    setLastSavedAt,
    setMessages,
    setPendingIntentDraft,
    setPublishing,
    setPublishingBuffers,
    setRemoteStoryId,
    setSaveStatus,
    setScripts,
    setServerRevision,
    setStoryArc,
    setStoryImages,
    setStoryLogline,
    setStoryShots,
    setStoryTheme,
    setStoryTitle,
    setVisualCanvasItems,
    setVisualPreference,
  ]);

  // Story loading is now handled explicitly via loadStory() from the story list.

  useEffect(() => {
    if (!ownsScope || !activeStoryId || activeStoryId <= 0 || !storyConversationQuery.data) {
      return;
    }
    const projection = storyConversationQuery.data;
    setMessages(current =>
      mergeStoryConversationMessages({
        current,
        messages: projection.messages,
        references: projection.references,
        candidates: projection.candidates,
      })
    );
  }, [ownsScope, activeStoryId, setMessages, storyConversationQuery.data]);

  // Persist on change
  useEffect(() => {
    const key = storageKey(projectId, userId);
    if (!ownsScope || !key || hydratedFor !== projectId) return;
    const data: PersistedState = {
      messages,
      cards,
      scripts,
      storyShots,
      characters,
      remoteStoryId,
      title: storyTitle,
      logline: storyLogline,
      theme: storyTheme,
      arc: storyArc,
      visualCanvasItems,
      visualPreference,
      mobileImages: storyImages,
      imageProvider,
      artDirection,
      confirmedIntent,
      publishing,
      publishingBuffers,
      savedAt: Date.now(),
      activeStoryId: activeStoryId ?? undefined,
      serverRevision,
    };
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch {
      // ignore quota errors
    }
  }, [
    ownsScope,
    userId,
    projectId,
    messages,
    cards,
    scripts,
    storyShots,
    characters,
    remoteStoryId,
    storyTitle,
    storyLogline,
    storyTheme,
    storyArc,
    visualCanvasItems,
    visualPreference,
    storyImages,
    imageProvider,
    artDirection,
    confirmedIntent,
    publishing,
    publishingBuffers,
    activeStoryId,
    hydratedFor,
    serverRevision,
  ]);

  // Track the last time the editable state changed (for the 2-second inactivity guard)
  useEffect(() => {
    setLastStateChangeTime(Date.now());
  }, [
    artDirection,
    cards,
    scripts,
    setLastStateChangeTime,
    storyShots,
    visualCanvasItems,
    visualPreference,
  ]);

  // ── Auto-save: 5-minute timer ───────────────────────────────────────
  useEffect(() => {
    if (!ownsScope || projectId === null || hydratedFor !== projectId) return;

    const AUTO_SAVE_INTERVAL_MS = 5 * 60 * 1000;
    const INACTIVITY_THRESHOLD_MS = 2_000;

    const timerId = setInterval(() => {
      const current = storySpineStore.getState();
      if (current.accountId !== userId || current.hydratedFor !== projectId) return;
      // Skip while Agent is actively generating
      if (current.isReplying || current.isGeneratingScript) return;

      // Lightweight hash: card/script/shot IDs + card count
      const currentHash = JSON.stringify({
        cardIds: current.cards.map(c => c.id),
        scriptIds: current.scripts.map(s => s.id),
        shotNos: current.storyShots.map(s => s.shotNo),
        cardContents: current.cards.map(c => c.content),
        visualIds: current.visualCanvasItems.map(item => item.id),
        visualPreference: current.visualPreference,
        artDirection: current.artDirection,
      });

      // Skip if nothing changed since last snapshot
      if (currentHash === current.lastSnapshotHash) return;

      // Skip if the user has been active within the last 2 seconds
      if (Date.now() - current.lastStateChangeTime < INACTIVITY_THRESHOLD_MS)
        return;

      current.setLastSnapshotHash(currentHash);

      saveSnapshotMut.mutate(
        {
          projectId,
          sessionId: current.sessionId,
          state: {
            cards: current.cards as unknown as Record<string, unknown>[],
            script: current.scripts as unknown as Record<string, unknown>[],
            shots: current.storyShots as unknown as Record<string, unknown>[],
            visualCanvasItems: current.visualCanvasItems as unknown as Record<
              string,
              unknown
            >[],
            visualPreference: current.visualPreference,
            artDirection: current.artDirection as unknown as Record<
              string,
              unknown
            >,
          },
          autoSave: true,
        },
        {
          onError: err => {
            console.warn(
              "[autoSave] snapshot failed, will retry next interval:",
              err
            );
            // Revert hash so the next timer tick retries
            storySpineStore.getState().setLastSnapshotHash("");
          },
        }
      );
    }, AUTO_SAVE_INTERVAL_MS);

    return () => clearInterval(timerId);
  }, [ownsScope, userId, hydratedFor, projectId, saveSnapshotMut]);

  const saveArchiveStory = useCallback(
    (snapshot: {
      messages: ChatMessage[];
      cards: StoryCard[];
      scripts: GeneratedScript[];
      storyShots: StoryShot[];
      characters: Array<{ name: string; role: string; oneLiner: string }>;
      remoteStoryId?: number;
      title?: string;
      logline?: string;
      theme?: string;
      arc?: string;
      summary?: string;
      visualCanvasItems?: VisualCanvasItem[];
      visualPreference?: string;
      imageProvider?: ImageProviderSelection;
      artDirection?: StoryArtDirection;
      publishing?: PublishingDraftState;
      publishingBuffers?: Record<string, PublishingDraftBuffer>;
      baseRevision?: number;
    }, saveReason: "automatic" | "explicit" | "creation" = "automatic"): Promise<number | undefined> => {
      if (!shouldSaveArchiveStory(snapshot, saveReason === "creation" ? "explicit" : saveReason)) return Promise.resolve(undefined);
      const current = storySpineStore.getState();
      const snapshotScopeEpoch = current.storyScopeEpoch;
      const creationLoadEpoch = saveReason === "creation" ? current.storyLoadEpoch : null;
      const latest =
        snapshot.scripts.length > 0
          ? snapshot.scripts[snapshot.scripts.length - 1]
          : null;
      const title =
        snapshot.title ||
        current.storyTitle ||
        latest?.title ||
        snapshot.cards[0]?.title ||
        "未命名故事";
      const logline =
        snapshot.logline ?? current.storyLogline ?? latest?.logline ?? "";
      const theme = snapshot.theme ?? current.storyTheme ?? latest?.theme ?? "";
      const arc = snapshot.arc ?? current.storyArc ?? latest?.arcSummary ?? "";
      const canvasItems =
        snapshot.visualCanvasItems ?? current.visualCanvasItems;
      const preference = snapshot.visualPreference ?? current.visualPreference;
      const selectedProvider = snapshot.imageProvider ?? current.imageProvider;
      const selectedArtDirection =
        snapshot.artDirection ?? current.artDirection;

      const save = async () => {
        try {
          const latestState = storySpineStore.getState();
          if (userId === null || latestState.accountId !== userId) return undefined;
          if (creationLoadEpoch !== null && creationLoadEpoch !== latestState.storyLoadEpoch) return undefined;
          const storyId = snapshot.remoteStoryId ?? latestState.remoteStoryId;
          if (
            !canPersistStorySnapshot({
              snapshotScopeEpoch,
              currentScopeEpoch: latestState.storyScopeEpoch,
              persistedStoryId: storyId,
              activeStoryId: latestState.activeStoryId,
            })
          ) {
            return undefined;
          }
          setSaveStatus("saving");
          const saved = await storyUpsertMut.mutateAsync({
            id: storyId,
            preserveTitle: storyId != null && storyId > 0,
            // The body and revision must come from the same snapshot. Reading the
            // latest revision here can make an older queued body look current and
            // overwrite atomic shot-director edits that landed in the meantime.
            baseRevision: storyId ? snapshot.baseRevision : undefined,
            projectId: projectId ?? undefined,
            title,
            logline,
            theme,
            arc,
            summary: snapshot.summary ?? "",
            body: {
              cards: snapshot.cards,
              characters: snapshot.characters,
              shots: snapshot.storyShots,
              visualCanvasItems: canvasItems,
              visualPreference: preference,
              mobileImages: latestState.storyImages.filter(
                image => storyId == null || image.storyId === storyId
              ),
              imageProvider: selectedProvider,
              artDirection: selectedArtDirection,
              confirmedIntent: latestState.confirmedIntent,
              variants: latest?.variants ?? [],
              boringCheck: latest?.boringCheck ?? null,
              messages: archiveMessagesFrom(snapshot.messages, snapshot.cards),
            },
          });
          if (saved && typeof saved.id === "number") {
            const currentScope = storySpineStore.getState();
            if (
              (creationLoadEpoch !== null && creationLoadEpoch !== currentScope.storyLoadEpoch) ||
              !canPersistStorySnapshot({
                snapshotScopeEpoch,
                currentScopeEpoch: currentScope.storyScopeEpoch,
                persistedStoryId: storyId,
                activeStoryId: currentScope.activeStoryId,
              })
            ) {
              return saved.id;
            }
            if (storyId == null || storyId < 0) {
              setPublishingBuffers(currentBuffers =>
                remapPublishingBuffers(currentBuffers, -1, saved.id)
              );
              setStoryList(current => upsertCreatedStoryListItem(current, { id: saved.id, title, logline, summary: snapshot.summary ?? "" }));
            }
            setRemoteStoryId(saved.id);
            // 只在「正处于某篇故事」时把 activeStoryId 对齐到 saved.id（新故事 -1 → 真 id）。
            // 若用户正停在选择屏 (activeStoryId === null)，后台自动保存绝不能把人弹进故事——
            // 否则进门时 hydrate 灌入内容触发的一次后台保存，会让选择屏「闪一下」就跳进上次那篇
            // （Option A 实测 bug：#1 闪一下就结束）。
            setActiveStoryId(current => (current === null ? null : saved.id));
            setSaveStatus("saved");
            setLastSavedAt(Date.now());
            if (!saved.syncConflict && typeof saved.revision === "number") {
              setServerRevision(saved.revision);
            }
            // 美术工作台等调用方需要拿到保存后的故事 id（新故事 -1 → 真 id）
            return saved.id;
          }
        } catch (error) {
          if (storySpineStore.getState().accountId !== userId || storySpineStore.getState().storyScopeEpoch !== snapshotScopeEpoch) return undefined;
          console.warn("save archive story failed", error);
          // 保留远端 ID 原样重试。失败就清 id 会让下一次保存把整篇故事另存成
          // 新副本（服务端对查不到的 id 会降级新建）——服务器重启抖动时曾一小时
          // 复制出十几篇。故事真不存在时服务端新建后返回新 id，上面会正常认领。
          setSaveStatus("error");
          toast.error("云端保存失败，本机仍有临时备份，会继续重试");
        }
        return undefined;
      };
      const queued = storySaveQueue.current.then(save, save);
      storySaveQueue.current = queued.then(
        () => undefined,
        () => undefined
      );
      return queued;
    },
    [
      userId,
      projectId,
      setActiveStoryId,
      setLastSavedAt,
      setRemoteStoryId,
      setSaveStatus,
      setServerRevision,
      setPublishingBuffers,
      storyUpsertMut,
    ]
  );

  const renameStory = useStoryRename();

  useEffect(() => {
    if (!ownsScope || projectId === null) return;
    if (projectId !== null && hydratedFor !== projectId) return;
    if (isReplying || isGeneratingScript) return;
    if (!canPersistStoryToActiveScope(remoteStoryId, activeStoryId)) return;
    const snapshot = {
      messages,
      cards,
      scripts,
      storyShots,
      characters,
      remoteStoryId,
      title: storyTitle,
      logline: storyLogline,
      theme: storyTheme,
      arc: storyArc,
      visualCanvasItems,
      visualPreference,
      imageProvider,
      artDirection,
      publishing,
      publishingBuffers,
      baseRevision: serverRevision,
    };
    if (!hasLiveStoryWork(snapshot)) return;

    const currentHash = JSON.stringify({
      messages: messages.map(message => ({
        id: message.id,
        role: message.role,
        content: message.content,
        photoUrl: message.photoUrl,
        spawnedCardId: message.spawnedCardId,
        imageRerenderAction: message.imageRerenderAction,
        imageRevision: message.imageRevision,
        imageEditPlan: message.imageEditPlan,
        frameReferences: message.frameReferences,
      frameReview: message.frameReview,
      })),
      cards,
      scripts,
      storyShots,
      characters,
      title: storyTitle,
      logline: storyLogline,
      theme: storyTheme,
      arc: storyArc,
      visualCanvasItems,
      visualPreference,
      mobileImageIds: storyImages.map(image => image.id),
      imageProvider,
      artDirection,
    });
    if (currentHash === storySpineStore.getState().lastArchiveSaveHash) return;

    const timerId = window.setTimeout(() => {
      if (storySpineStore.getState().accountId !== userId) return;
      setLastArchiveSaveHash(currentHash);
      void saveArchiveStory(snapshot);
    }, 1_500);

    return () => window.clearTimeout(timerId);
  }, [
    ownsScope,
    userId,
    messages,
    cards,
    scripts,
    storyShots,
    characters,
    activeStoryId,
    remoteStoryId,
    storyTitle,
    storyLogline,
    storyTheme,
    storyArc,
    visualCanvasItems,
    visualPreference,
    storyImages,
    imageProvider,
    artDirection,
    publishing,
    publishingBuffers,
    isReplying,
    isGeneratingScript,
    projectId,
    saveArchiveStory,
    hydratedFor,
    setLastArchiveSaveHash,
  ]);

  const ensureActiveStoryPersisted = useCallback(async (forceSave = false): Promise<number> => {
    const current = storySpineStore.getState();
    if (!forceSave && current.activeStoryId && current.activeStoryId > 0) {
      return current.activeStoryId;
    }
    if (current.activeStoryId !== -1 && !(forceSave && current.activeStoryId && current.activeStoryId > 0)) {
      throw new Error("请先开始或打开一个故事");
    }
    const savedId = await saveArchiveStory({
      messages: current.messages,
      cards: current.cards,
      scripts: current.scripts,
      storyShots: current.storyShots,
      characters: current.characters,
      remoteStoryId: current.remoteStoryId,
      title: current.storyTitle,
      logline: current.storyLogline,
      theme: current.storyTheme,
      arc: current.storyArc,
      visualCanvasItems: current.visualCanvasItems,
      visualPreference: current.visualPreference,
      imageProvider: current.imageProvider,
      artDirection: current.artDirection,
      publishing: current.publishing,
      publishingBuffers: current.publishingBuffers,
      baseRevision: current.serverRevision,
    }, "explicit");
    if (!savedId) throw new Error("故事保存失败，请稍后重试");
    return savedId;
  }, [saveArchiveStory]);

  const setLocalPublishingBuffer = useCallback<StoryAgentContextValue["setPublishingBuffer"]>(
    (storyId, platform, content, versionId = "v1", textDraftVersionId, origin) => {
      setPublishingBuffers(current => putPublishingBuffer(current, {
        storyId, platform, versionId, textDraftVersionId, content, updatedAt: Date.now(),
        origin: resolvePublishingBufferOrigin(getPublishingBuffer(current, storyId, platform, versionId), content, origin),
      }));
    },
    [setPublishingBuffers]
  );

  const discardLocalPublishingBuffer = useCallback(
    (storyId: number, platform: PublishingPlatformId, versionId = "v1") => {
      setPublishingBuffers(current =>
        removePublishingBuffer(current, storyId, platform, versionId)
      );
    },
    [setPublishingBuffers]
  );

  const recognizeIntentFromHistory = useCallback(
    async (history: ChatMessage[], requestStoryId: number | null) => {
      try {
        const existingIntent = storySpineStore.getState().confirmedIntent;
        const requestPublishing = storySpineStore.getState().publishing;
        const sourceScope =
          requestStoryId != null
            ? publishingRecognitionScope(
                requestStoryId,
                requestPublishing,
                existingIntent
              )
            : undefined;
        const result = await recognizeIntentMut.mutateAsync({
          history: history
            .filter(message => message.content.trim())
            .map(message => ({
              role: message.role as "user" | "assistant",
              content: message.content,
            })),
          existingIntent: existingIntent ? { ...existingIntent } : null,
          sourceScope,
        });
        const { confirmedIntent, pendingIntentDraft } =
          storySpineStore.getState();
        const currentPublishing = storySpineStore.getState().publishing;
        const returnedScope = (result as StoryIntent).proposal?.source;
        const currentScope = publishingRecognitionScope(
          storySpineStore.getState().activeStoryId ?? 0,
          currentPublishing,
          confirmedIntent
        );
        const scopeMatches = Boolean(
          recognitionProposalScopeMatches(sourceScope, returnedScope) &&
            recognitionProposalScopeMatches(sourceScope, currentScope) &&
            storyScopeMatches(
              requestStoryId,
              storySpineStore.getState().activeStoryId
            ) &&
            sourceScope
        );
        const next = recognitionResultToIntentState({
          recognized: result as StoryIntent,
          confirmedIntent,
          pendingIntentDraft,
          scopeMatches,
          rejectedProposalIds: rejectedIntentProposalIdsRef.current,
        });
        if (next.pendingIntentDraft !== pendingIntentDraft) {
          setPendingIntentDraft(next.pendingIntentDraft);
        }
      } catch (error) {
        warnIntentRecognitionError(error);
      }
    },
    [recognizeIntentMut, setPendingIntentDraft]
  );

  const sendMessage = useCallback(
    async (
      text: string,
      photoBase64?: string,
      photoMimeType = "image/jpeg",
      options?: ChatSendOptions
    ) => {
      // A queued turn must see the preceding reply, not a captured React render.
      const current = storySpineStore.getState();
      const { messages, cards, scripts, storyShots, characters, remoteStoryId,
        storyTitle, storyLogline, storyTheme, storyArc, visualCanvasItems,
        visualPreference, artDirection, publishing, confirmedIntent,
        pendingIntentDraft, activeSelection: currentSelection, activeStoryId, isReplying } = current;
      const inlineImages = hasInlineChatImages(text);
      const submittedSelection = options?.selection !== undefined ? options.selection : currentSelection;
      const timeFeedback = options?.workspaceContext === "video" && isFeedbackQuote(options.selection) && options.selection?.storyId === activeStoryId;
      const namedShot = !timeFeedback && !inlineImages && options?.workspaceContext === "video" ? resolveConversationShot(text, storyShots) : undefined;
      const activeSelection = timeFeedback ? submittedSelection : namedShot && activeStoryId ? shotConversationSelection(activeStoryId, namedShot)
        : options?.workspaceContext === "video" && hasConversationShotReference(text) ? null : submittedSelection;
      const isCurrent = () => {
        const latest = storySpineStore.getState();
        return latest.accountId === current.accountId && latest.storyScopeEpoch === current.storyScopeEpoch &&
          latest.storyLoadEpoch === current.storyLoadEpoch &&
          (latest.activeStoryId === activeStoryId || (activeStoryId === -1 && (latest.activeStoryId ?? 0) > 0));
      };
      const submittedUi = getInterfaceContext?.();
      const trimmed = text.trim();
      if ((!trimmed && !photoBase64) || isReplying) return false;
      const messageId = options?.clientMessageId ?? newId("msg");
      // A restored queue item may already have reached the server.
      if (messages.some(message => message.id === messageId && message.role === "user")) {
        return messages.some(message => message.id === `reply:${messageId}`);
      }
      let submitted: ChatMessage | undefined;
      let answered = false;
      const emotionCommand = !inlineImages && !warehouseFileChatIds(trimmed).length && !photoBase64 && parseCreationEmotionChat(trimmed);
      let requestStoryId = activeStoryId;
      const shouldRecognizeIntent = !inlineImages && !parseVisualUnderstandingChat(trimmed) && !warehouseFileChatIds(trimmed).length &&
        !emotionCommand &&
        !options?.writingContext &&
        interactionMode === "story" &&
        shouldTriggerIntentRecognition({
          messages,
          confirmedIntent,
          pendingIntentDraft,
          latestUserMessage: trimmed,
        });
      if (
        confirmedIntent?.purpose === "linkedin_job_search" &&
        !confirmedIntent.jobMaterialsPrompted &&
        confirmedIntent.targetRole !== undefined &&
        confirmedIntent.channel !== undefined
      ) {
        setConfirmedIntent({ ...confirmedIntent, jobMaterialsPrompted: true });
      }

      setIsReplying(true);
      // 用户重新开口，「我还记得上次」再问候已完成使命——收起，免得卡在新对话中间。
      setReturningGreeting(null);

      try {
        // 如果有照片，先上传——这里要拆成「两个 URL」，用途完全不同：
        //  • photoUrlForLLM ：喂给大模型做多模态识别，必须是 data URL（内联 base64）最稳，
        //    走 storage 托管 URL 反而会有 302 代理抖动导致模型读不到图。
        //  • photoUrlForStore：落库 / 渲染用，优先用 storage 托管 URL，避免把几百 KB 的 base64
        //    塞进 localStorage / 远端故事体里，越攒越大最终撑爆（这就是之前潜伏的隐患）。
        let photoUrlForLLM: string | undefined;
        let photoUrlForStore: string | undefined;
        if (photoBase64) {
          try {
            const uploadResult = await uploadPhotoMut.mutateAsync({
              base64: photoBase64,
              mimeType: photoMimeType,
            });
            if (uploadResult.status === "ok") {
              photoUrlForLLM = uploadResult.url; // data URL，喂给 LLM
              // storedUrl 只在「storage 上传成功」那条分支里才有；fallback 分支没有，
              // 拿不到托管 URL 时就退回 data URL，保证至少能显示出来。
              const stored =
                "storedUrl" in uploadResult
                  ? uploadResult.storedUrl
                  : undefined;
              photoUrlForStore = stored ?? uploadResult.url;
            }
          } catch (err) {
            console.error("[sendMessage] 照片上传失败:", err);
          }
        }
        if (
          !isCurrent()
        ) {
          return false;
        }

        const userContent = trimmed || "帮我看看这张照片";
        const userMsg: ChatMessage = {
          id: messageId,
          role: "user",
          content: userContent,
          timestamp: Date.now(),
          photoUrl: photoUrlForStore, // 聊天气泡 / 落库都用托管 URL，不存 base64
          ...(options?.workspaceContext === "video" && activeSelection && selectionBelongsToStory(activeSelection, activeStoryId)
            ? { selectionQuote: selectionQuoteFrom(activeSelection) } : {}),
        };
        submitted = userMsg;
        let nextMessages = [...storySpineStore.getState().messages, userMsg];
        setMessages(nextMessages);
        options?.onMessageAdded?.();
        const preparedBook = options?.workspaceContext === "book" && !photoBase64 ? await prepareBookTurn(userMsg, activeStoryId, options.writingContext, messages, utils.client.chapters.create.mutate) : undefined;
        const bookReview = preparedBook?.reply, writingContext = preparedBook?.writingContext ?? options?.writingContext;
        if (bookReview) {
          if (!isCurrent()) return false;
          const latest = storySpineStore.getState();
          const finalMessages = insertTurnReply(latest.messages, userMsg, bookReview);
          answered = true;
          setMessages(finalMessages);
          await saveArchiveStory({ ...latest, messages: finalMessages, baseRevision: latest.serverRevision });
          await appendCommandConversation(appendConversationTurnMut.mutateAsync, resolvePersistedStoryId(activeStoryId, remoteStoryId), userMsg, bookReview, null);
          return true;
        }
        const interfaceOutcome: (StudioCommandOutcome & { frameReferences?: ChatMessage["frameReferences"]; frameReview?: ChatMessage["frameReview"]; imageEditPlan?: ChatMessage["imageEditPlan"]; transitionCandidate?: Omit<EditingTransitionCandidateReference, "status" | "error"> }) | null = !timeFeedback && !inlineImages && !photoBase64 && interfaceCommandRunner && !(options?.workspaceContext === "book" && writingContext && isBookWritingMaterialTurn(trimmed)) ? await interfaceCommandRunner(trimmed, submittedUi) : null;
        if (interfaceOutcome?.handled) {
          nextMessages = nextMessages.map(m => m.id === userMsg.id ? { ...m, interfaceAction: true } : m);
          setMessages(nextMessages);
        }
        const artCommand = !timeFeedback && !inlineImages && !interfaceOutcome?.handled && !parseVisualUnderstandingChat(trimmed) && !warehouseFileChatIds(trimmed).length && !isFrameReferenceChat(trimmed) && !emotionCommand && !photoBase64 && !parseArtPreviewChat(trimmed) && parseArtSystemChat(trimmed, Boolean(artDirection.recipe?.system) && !activeSelection);
        if (artCommand) {
          return sendArtSystemChat({ command: artCommand, instruction: trimmed,
            storyId: resolvePersistedStoryId(activeStoryId, remoteStoryId),
            expectedVersion: artDirection.recipe?.version ?? 0,
            selection: activeSelection, userMessage: userMsg, nextMessages, isCurrent });
        }

        // 剪辑工作室的指令通道：先问剪辑代理，接住就不进故事聊天。
        const selectedVideoForEditing =
          activeSelection?.sourceType === "animatic-video" ||
          activeSelection?.sourceType === "timeline-range";
        const selectedVisualForProduction = (options?.workspaceContext === "video" || Boolean(parseVisualUnderstandingChat(trimmed))) &&
          activeSelection &&
          selectionBelongsToStory(activeSelection, requestStoryId) &&
          !activeSelection.selection && ["shot", "storyboard-image", "animatic-video"].includes(activeSelection.sourceType);
        if (interfaceOutcome?.handled || (
          editingCommandRunner &&
          !inlineImages &&
          (timeFeedback || !emotionCommand) &&
          !options?.writingContext &&
          trimmed &&
          !photoBase64 &&
          (interactionMode === "story" || selectedVideoForEditing || options?.workspaceContext)
        )) {
          // Only an explicit unhandled result may continue to ordinary chat.
          const outcome = interfaceOutcome?.handled ? interfaceOutcome : await editingCommandRunner!(
            trimmed,
            (selectedVideoForEditing || selectedVisualForProduction) && activeSelection
              ? {
                  sourceType: activeSelection.sourceType,
                  sourceId: activeSelection.sourceId,
                  stableShotId: activeSelection.stableShotId,
                  shotNo: activeSelection.shotNo,
                  imageId: activeSelection.imageId,
                  videoTakeId: activeSelection.videoTakeId,
                  rangeId: activeSelection.rangeId,
                  selection: activeSelection.selection,
                }
              : undefined,
            requestStoryId,
            options?.workspaceContext
          );
          if (outcome?.handled) {
            if (
              isCurrent()
            ) {
              const replyMsg: ChatMessage = {
                id: `reply:${messageId}`,
                role: "assistant",
                content: outcome.reply,
                ...(interfaceOutcome?.handled ? { interfaceAction: true as const } : {}),
                frameReferences: outcome.frameReferences,
                frameReview: outcome.imageEditPlan ? undefined : outcome.frameReview,
                imageEditPlan: outcome.imageEditPlan,
                ...(outcome.imageEditPlan ? { selectionQuote: userMsg.selectionQuote } : {}),
                timestamp: Date.now(),
                editingTransitionCandidate: outcome.transitionCandidate
                  ? { ...outcome.transitionCandidate, status: "pending" }
                  : undefined,
              };
              const finalMessages = insertTurnReply(storySpineStore.getState().messages, userMsg, replyMsg);
              answered = true;
              setMessages(finalMessages);
              const conversationStoryId = resolvePersistedStoryId(
                activeStoryId,
                remoteStoryId
              );
              const savedTurn = await appendCommandConversation(appendConversationTurnMut.mutateAsync,
                conversationStoryId, userMsg, replyMsg, activeSelection);
              if (timeFeedback && !savedTurn && isCurrent()) {
                setMessages(rows => rows.map(row => row.id === replyMsg.id
                  ? { ...row, content: row.content + " 这条定位暂时只保存在当前窗口。" } : row));
              } else if (!timeFeedback && isCurrent()) {
                const latest = storySpineStore.getState();
                await saveArchiveStory({ ...latest, baseRevision: latest.serverRevision });
              }
            }
            if (isCurrent() && "afterReply" in outcome && typeof outcome.afterReply === "function") outcome.afterReply();
            return true;
          }
        }

        // Capture snapshot of current state before Agent generation.
        // Errors are silent — snapshot failure must never block message send.
        if (!options?.writingContext && interactionMode === "story" && projectId !== null) {
          try {
            const snapshotResult = await saveSnapshotMut.mutateAsync({
              projectId,
              sessionId: storySpineStore.getState().sessionId,
              state: {
                cards: cards as unknown as Record<string, unknown>[],
                script: scripts as unknown as Record<string, unknown>[],
                shots: storyShots as unknown as Record<string, unknown>[],
                visualCanvasItems: visualCanvasItems as unknown as Record<
                  string,
                  unknown
                >[],
                visualPreference,
                artDirection: artDirection as unknown as Record<
                  string,
                  unknown
                >,
              },
            });
            setLastSnapshotId(snapshotResult.snapshotId);
            // Sync hash so the auto-save timer doesn't duplicate this snapshot
            setLastSnapshotHash(
              JSON.stringify({
                cardIds: cards.map(c => c.id),
                scriptIds: scripts.map(s => s.id),
                shotNos: storyShots.map(s => s.shotNo),
                cardContents: cards.map(c => c.content),
                visualIds: visualCanvasItems.map(item => item.id),
                visualPreference,
                artDirection,
              })
            );
          } catch (err) {
            console.warn(
              "[snapshot] captureSnapshot failed, proceeding without context:",
              err
            );
          }
        }

        if (!isCurrent()) return false;
        if (emotionCommand && !(requestStoryId && requestStoryId > 0)) {
          requestStoryId = await ensureActiveStoryPersisted();
          if (!isCurrent()) return false;
        }
        const first = (await chatMut.mutateAsync({
          streamExtraction: true,
          writingContext,
          uiContext: submittedUi ? { ...submittedUi, storyId: requestStoryId && requestStoryId > 0 ? requestStoryId : null } : undefined,
          storyId: requestStoryId && requestStoryId > 0 ? requestStoryId : undefined,
          message: userContent,
          interactionMode,
          history: messages.map(m => ({
            role: m.role as "user" | "assistant",
            content: m.content,
          })),
          existingCardCount: cards.length,
          summary: buildStoryChatSummary({
            title: storyTitle,
            logline: storyLogline,
            theme: storyTheme,
            arc: storyArc,
            shots: storyShots,
            publishing,
          }) + (options?.workspaceContext === "video" && activeSelection && selectionBelongsToStory(activeSelection, requestStoryId)
            ? `\n当前对话选中的镜头：${activeSelection.shotNo ?? ""}（稳定身份 ${activeSelection.stableShotId ?? ""}）。用户说“这个镜头”指这个目标。选中内容：${activeSelection.fullText}。只有工具明确保存后才能报告已修改；范围不明确时直接在对话中询问。` : ""),
          currentShots: storyShots.map(shot => ({
            shotNo: shot.shotNo,
            stableShotId: shot.stableShotId ?? shot.shotIdentity,
            cueCode: shot.cueCode,
            actNo: shot.actNo,
            subject: shot.subject,
            action: shot.action,
            dialogue: shot.dialogue,
            shotType: shot.shotType,
            cameraAngle: shot.cameraAngle,
            cameraMove: shot.cameraMove,
            location: shot.location,
            timeLight: shot.timeLight,
            mood: shot.mood,
            sound: shot.sound,
            styleRef: shot.styleRef,
            intent: shot.intent ?? undefined,
            videoStart: shot.videoStart,
            videoEnd: shot.videoEnd,
            transitionIn: shot.transitionIn,
            transitionOut: shot.transitionOut,
            videoPrompt: shot.videoPrompt,
          })),
          storyCards: cards.map(card => ({
            title: card.title,
            content: card.content,
            sourceQuote: card.sourceQuote,
            emotion: card.emotion,
            emotionOptions: card.emotionOptions,
            emotionBlend: card.emotionBlend,
            intensity: card.intensity,
            direction: card.direction,
            complexity: card.complexity,
            trigger: card.trigger,
            dramaticFunction: card.dramaticFunction,
            personalTrace: card.personalTrace,
            retrievalQuery: card.retrievalQuery,
            themeHints: card.themeHints,
            outlierSignal: card.outlierSignal,
            softMembership: card.softMembership,
          })),
          similarCards: getSimilarCards(inlineImages ? inlineChatInstruction(userContent) : userContent, cards),
          projectId: projectId ?? undefined,
          photoUrl: photoUrlForLLM, // 传给 LLM 做多模态理解（data URL 最稳）
          confirmedIntent: buildChatIntentPayload(confirmedIntent),
        })) as StoryAgentChatResult & { whenExtracted?: Promise<StoryAgentChatResult> };
        const result = await resolveChatReply(first, userMsg, preview => {
          if (isCurrent()) setMessages(rows => insertTurnReply(rows, userMsg, preview));
        });
        if (!isCurrent()) return false;
        let nextCards = cards;
        let spawnedCardId: string | undefined;
        if (result.card && shouldStoreStoryCard(confirmedIntent)) {
          const normalized = normalizeCard({
            ...result.card,
            id: newId("card"),
            title: result.card.title || cardTitle(result.card),
            createdAt: Date.now(),
          });
          if (normalized) {
            spawnedCardId = normalized.id;
            nextCards = [...cards, normalized];
            setCards(nextCards);
            toast.success(`新卡片：${normalized.title}`);
          }
        }

        if (result.configured === false) {
          toast.error("旧 Agent 接口还没配置模型 API");
        }

        // ── 阶段 C：把小酌在这轮聊天里提议的 proposePromptRevision 落成候选 ──
        // 非致命：整段包在 try/catch 里，任何一步失败都不影响这一轮对话本身，
        // 跟下面 appendConversationTurnMut / detectVisualCorrection 是同一套原则。
        // 只创建候选、不改正文（R8/R9）：用户需要在故事板确认后才会真正生效。
        if (result.toolCalls?.length && activeStoryId != null) {
          try {
            const loadedForCandidate =
              await utils.promptLineage.getStoryProjection.fetch({
                storyId: activeStoryId,
              });
            if (loadedForCandidate.mode === "lineage") {
              const plans = resolveUtteranceCandidatePlans({
                toolCalls: result.toolCalls,
                shots: storyShots,
                aggregate: loadedForCandidate.projection,
                messageId: userMsg.id,
                excerpt: userMsg.content,
              });
              let expectedVersion = loadedForCandidate.projection.state.version;
              for (const plan of plans) {
                if (plan.supersedesRevisionId != null) {
                  const rejected = await rejectPromptCandidateMut.mutateAsync({
                    storyId: activeStoryId,
                    candidateRevisionId: plan.supersedesRevisionId,
                    expectedVersion,
                  });
                  expectedVersion = rejected.version;
                }
                const created = await promptCandidateMut.mutateAsync({
                  storyId: activeStoryId,
                  nodeId: plan.nodeId,
                  targetStableShotId: plan.stableShotId,
                  content: plan.content,
                  reason: plan.reason,
                  authorType: "agent",
                  expectedVersion,
                });
                expectedVersion = created.version;
              }
            }
          } catch (error) {
            console.warn(
              "[storyAgent] 阶段C 候选提议落库失败（不影响本轮对话）：",
              error
            );
          }
        }

        // ── 让卡片「继承」对话里发来的照片 ──
        // 只有「这一轮带了照片」且「真的生成了卡片」时，才把原图作为视觉锚挂到该卡片上。
        // 具体构造逻辑抽到了 ./inheritedPhoto（纯函数，便于单测）；返回 null 表示这一轮不挂图。
        // 持久化避开 TDZ：用稳定的 setVisualCanvasItems + 把新数组显式传进 saveArchiveStory，
        // 不碰后面才声明的 persistVisualCanvas（它在 sendMessage 之后定义，放进依赖数组会触发 TDZ）。
        if (!isCurrent()) return false;
        const inheritedRef = buildInheritedPhotoReference({
          photoUrlForStore,
          spawnedCardId,
          existingCount: visualCanvasItems.length,
          id: newId("visual"),
          createdAt: Date.now(),
        });
        let nextVisualItems = visualCanvasItems;
        if (inheritedRef) {
          nextVisualItems = [...visualCanvasItems, inheritedRef];
          setVisualCanvasItems(nextVisualItems);
        }

        const replyMsg: ChatMessage = {
          id: `reply:${messageId}`,
          role: "assistant",
          content: result.reply || "我在。你可以再多说一点那个感觉。",
          timestamp: Date.now(),
          spawnedCardId,
          ...bookChatReplyMetadata(result, writingContext, activeStoryId),
        };
        const liveMessages = storySpineStore.getState().messages;
        const finalMessages = completeTurnReply(liveMessages, userMsg, replyMsg);
        answered = true;
        setMessages(finalMessages);
        const currentStoryTitle = storySpineStore.getState().storyTitle;
        const suggestedTitle = suggestAutomaticStoryTitleFromState({
          currentTitle: currentStoryTitle,
          agentSuggestedTitle: result.suggestedTitle,
          publishing,
          scripts,
          cards: nextCards,
          messages: finalMessages,
        });
        const nextStoryTitle = currentStoryTitle;
        if (shouldRecognizeIntent) {
          void recognizeIntentFromHistory(nextMessages, requestStoryId);
        }

        const savedStoryId = await saveArchiveStory({
          messages: finalMessages,
          cards: nextCards,
          visualCanvasItems: nextVisualItems, // 把刚挂上的对话照片一起落库，否则会回退到本轮已过期的闭包值
          scripts,
          storyShots,
          characters,
          remoteStoryId,
          title: nextStoryTitle,
          logline: storyLogline,
          theme: storyTheme,
          arc: storyArc,
        });
        const conversationStoryId = resolvePersistedStoryId(
          activeStoryId,
          remoteStoryId,
          savedStoryId
        );
        if (savedStoryId != null && suggestedTitle) {
          try {
            const titleStateBeforeRename = storySpineStore.getState();
            const manualTitleBeforeRename =
              titleStateBeforeRename.storyTitle?.trim();
            if (
              storyScopeMatches(
                savedStoryId,
                titleStateBeforeRename.activeStoryId
              ) &&
              manualTitleBeforeRename &&
              !canApplyAutomaticStoryTitle(
                manualTitleBeforeRename,
                suggestedTitle
              )
            ) {
              await renameStory(savedStoryId, manualTitleBeforeRename);
            } else {
              const renamed = await storyAutoRenameMut.mutateAsync({
                id: savedStoryId,
                suggestedTitle,
              });
              if (renamed.status === "ok" || renamed.status === "skipped") {
                const latestTitleState = storySpineStore.getState();
                const latestManualTitle = latestTitleState.storyTitle?.trim();
                if (
                  storyScopeMatches(
                    savedStoryId,
                    latestTitleState.activeStoryId
                  )
                ) {
                  if (
                    canApplyAutomaticStoryTitle(
                      latestManualTitle,
                      suggestedTitle
                    )
                  ) {
                    setStoryTitle(renamed.title);
                  } else if (latestManualTitle) {
                    await renameStory(savedStoryId, latestManualTitle);
                  }
                }
              } else {
                console.warn(
                  "[storyTitle] automatic rename skipped:",
                  renamed.error
                );
              }
            }
          } catch (error) {
            console.warn("[storyTitle] automatic rename failed:", error);
          }
        }
        if (conversationStoryId != null) {
          try {
            await appendConversationTurnMut.mutateAsync({
              storyId: conversationStoryId,
              userMessage: {
                clientMessageId: userMsg.id,
                content: userMsg.content,
                selection: userMsg.selectionQuote ? activeSelection : null,
              },
              assistantMessage: {
                clientMessageId: replyMsg.id,
                content: replyMsg.content,
              },
            });
          } catch (error) {
            console.warn(
              "[storyConversation] persist chat turn failed:",
              error
            );
          }
        }
        return result.configured !== false;
      } catch (err) {
        console.error("storyAgent.chat failed", err);
        if (!isCurrent() || !submitted) return false;
        if (answered) return true;
        const reply: ChatMessage = {
          id: `interrupted:${messageId}`,
          role: "assistant",
          content: interruptedChatReply(err),
          selectionQuote: submitted.selectionQuote,
          timestamp: Date.now(),
        };
        const latest = storySpineStore.getState();
        const updated = insertTurnReply(latest.messages, submitted, reply);
        if (updated !== latest.messages) {
          setMessages(updated);
          await saveArchiveStory({ ...latest, messages: updated, baseRevision: latest.serverRevision });
        }
        return false;
      } finally {
        if (isCurrent()) setIsReplying(false);
      }
    },
    [
      projectId,
      ensureActiveStoryPersisted,
      appendConversationTurnMut,
      sendArtSystemChat,
      storyAutoRenameMut,
      renameStory,
      saveArchiveStory,
      uploadPhotoMut,
      recognizeIntentFromHistory,
      editingCommandRunner,
      interfaceCommandRunner,
      getInterfaceContext,
      interactionMode,
      setStoryTitle,
      utils.promptLineage.getStoryProjection, utils.client,
      // promptCandidateMut / rejectPromptCandidateMut 故意不放进依赖数组：
      // 它们在组件里比 sendMessage 声明得晚，放进去会在渲染时触发 TDZ
      // （同一处理法见上面「持久化避开 TDZ」的注释）。两者都来自
      // useMutation()，跨渲染引用稳定，body 内直接引用即可，不影响正确性。
    ]
  );

  const clearFictionConfirmationIfNeeded = useCallback(() => {
    const currentIntent = storySpineStore.getState().confirmedIntent;
    const nextIntent = clearFictionStoryCardConfirmation(currentIntent);
    if (nextIntent !== currentIntent) setConfirmedIntent(nextIntent);
  }, [setConfirmedIntent]);

  const reorderCards = useCallback(
    (newOrder: StoryCard[]) => {
      clearFictionConfirmationIfNeeded();
      setCards(newOrder);
      void saveArchiveStory({
        messages,
        cards: newOrder,
        scripts,
        storyShots,
        characters,
        remoteStoryId,
        title: storyTitle,
        logline: storyLogline,
        theme: storyTheme,
        arc: storyArc,
      });
    },
    [
      messages,
      scripts,
      storyShots,
      characters,
      remoteStoryId,
      storyTitle,
      storyLogline,
      storyTheme,
      storyArc,
      clearFictionConfirmationIfNeeded,
      saveArchiveStory,
    ]
  );

  const removeCard = useCallback(
    (id: string) => {
      const {
        cards: nextCards,
        storyShots: nextStoryShots,
        visualCanvasItems: nextVisualCanvasItems,
        removedCard,
      } = removeStoryCardFromSnapshot(
        { cards, storyShots, visualCanvasItems },
        id
      );
      if (!removedCard) return;
      clearFictionConfirmationIfNeeded();
      setCards(nextCards);
      setStoryShots(nextStoryShots);
      setVisualCanvasItems(nextVisualCanvasItems);
      void saveArchiveStory({
        messages,
        cards: nextCards,
        scripts,
        storyShots: nextStoryShots,
        characters,
        remoteStoryId,
        visualCanvasItems: nextVisualCanvasItems,
        title: storyTitle,
        logline: storyLogline,
        theme: storyTheme,
        arc: storyArc,
      });
    },
    [
      cards,
      storyShots,
      visualCanvasItems,
      messages,
      scripts,
      characters,
      remoteStoryId,
      storyTitle,
      storyLogline,
      storyTheme,
      storyArc,
      setVisualCanvasItems,
      clearFictionConfirmationIfNeeded,
      saveArchiveStory,
    ]
  );

  // Inline edit of a single card's content. Mirrors removeCard's persistence:
  // setCards triggers the persist-on-change effect (localStorage), and
  // saveArchiveStory pushes the durable server copy.
  const updateCardContent = useCallback(
    (id: string, content: string) => {
      const nextCards = cards.map(card =>
        card.id === id ? { ...card, content } : card
      );
      clearFictionConfirmationIfNeeded();
      setCards(nextCards);
      void saveArchiveStory({
        messages,
        cards: nextCards,
        scripts,
        storyShots,
        characters,
        remoteStoryId,
        title: storyTitle,
        logline: storyLogline,
        theme: storyTheme,
        arc: storyArc,
      });
    },
    [
      cards,
      messages,
      scripts,
      storyShots,
      characters,
      remoteStoryId,
      storyTitle,
      storyLogline,
      storyTheme,
      storyArc,
      clearFictionConfirmationIfNeeded,
      saveArchiveStory,
    ]
  );

  const generateScript = useCallback(
    async (intent?: ScriptIntentArg, profile?: GenerationProfileArg) => {
      const effectiveIntent = resolveScriptIntent(intent, confirmedIntent);
      const storyboardSources = storyboardSourcesFromConversation(
        cards,
        messages,
        Boolean(effectiveIntent)
      );
      if (storyboardSources.length === 0) {
        toast.error("先在对话里说出要讲的内容，再生成故事版");
        return;
      }
      if (
        effectiveIntent?.purpose === "fiction" &&
        cards.length > 0 &&
        !isFictionStoryCardConfirmed(effectiveIntent, cards)
      ) {
        toast.error("先确认虚构故事卡，再生成 3-5 镜短片");
        return;
      }
      if (isGeneratingScript) return;
      setIsGeneratingScript(true);

      try {
        const result = (await classifyMut.mutateAsync({
          cards: storyboardSources.map(card => ({
            title: card.title,
            content: card.content,
            rawText: card.rawText,
            sourceQuote: card.sourceQuote,
            emotion: card.emotion,
            emotionOptions: card.emotionOptions,
            emotionBlend: card.emotionBlend,
            intensity: card.intensity,
            direction: card.direction,
            complexity: card.complexity,
            trigger: card.trigger,
            dramaticFunction: card.dramaticFunction,
            personalTrace: card.personalTrace,
            retrievalQuery: card.retrievalQuery,
            themeHints: card.themeHints,
            outlierSignal: card.outlierSignal,
            softMembership: card.softMembership,
          })),
          characterHint: characters[0]?.name ?? "",
          // 合成出的镜头按 storyId 归属（U3）：写到当前打开的故事名下。
          // 只传真实 id(>0)——新故事草稿是 -1，`-1 ?? undefined` 不归一会让服务端
          // getStoryById(-1) 返 null 静默不写镜头（评审 P1）。草稿先不带 storyId。
          storyId:
            activeStoryId && activeStoryId > 0 ? activeStoryId : undefined,
          visualAnchors: visualCanvasItems.map(item => ({
            title: item.title,
            imageUrl: item.imageUrl,
            objective: item.analysis.objective,
            aesthetic: item.analysis.aesthetic,
            prompt: item.prompt,
            visualStyle: item.analysis.visualStyle,
            mood: item.analysis.mood,
            colorPalette: item.analysis.colorPalette,
          })),
          projectId: projectId ?? undefined,
          // 意图确认关确认过的意图（缺省时与接入前完全一致）。
          confirmedIntent: effectiveIntent
            ? {
                purpose: effectiveIntent.purpose,
                audience: effectiveIntent.audience,
                platform: effectiveIntent.platform,
                tone: effectiveIntent.tone ?? "",
                desiredEffect: effectiveIntent.desiredEffect ?? "",
                targetRole: effectiveIntent.targetRole,
                channel: effectiveIntent.channel,
              }
            : undefined,
          generationProfile: profile ?? undefined,
        })) as StoryAgentClassifyResult;
        if ("error" in result) {
          toast.error(result.error);
          return;
        }

        const generatedShots = Array.isArray(result.shots)
          ? result.shots
              .map(normalizeShot)
              .filter((s): s is StoryShot => Boolean(s))
          : [];
        const nextShots = generatedShots;
        if (!nextShots.length) {
          toast.error("模型没有返回有效镜头");
          return;
        }

        const nextCharacters = Array.isArray(result.characters)
          ? result.characters
              .filter(c => c && typeof c.name === "string")
              .map(c => ({
                name: c.name,
                role: typeof c.role === "string" ? c.role : "",
                oneLiner: typeof c.oneLiner === "string" ? c.oneLiner : "",
              }))
          : [];
        const nextTitle = storyTitle || result.logline || "故事镜头草案";
        const script = scriptFromStory({
          title: nextTitle,
          logline: result.logline,
          theme: result.theme,
          arc: result.arc,
          shots: nextShots,
          cards,
          variants: result.variants,
          boringCheck: result.boringCheck,
        });
        if (!script) {
          toast.error("剧本生成失败：结果为空");
          return;
        }

        const nextScripts = [...scripts, script];
        setStoryTitle(nextTitle);
        setStoryLogline(result.logline);
        setStoryTheme(result.theme);
        setStoryArc(result.arc);
        setStoryShots(nextShots);
        setCharacters(nextCharacters);
        setScripts(nextScripts);

        const savedStoryId = await saveArchiveStory({
          messages,
          cards,
          scripts: nextScripts,
          storyShots: nextShots,
          characters: nextCharacters,
          remoteStoryId,
          title: nextTitle,
          logline: result.logline,
          theme: result.theme,
          arc: result.arc,
        });
        const storyboardStoryId =
          activeStoryId && activeStoryId > 0 ? activeStoryId : savedStoryId;
        if (storyboardStoryId) {
          void (async () => {
            const draftResult = await generateStoryboardDraftFrames({
              storyId: storyboardStoryId,
              shots: nextShots,
              generate: input => storyboardImageMut.mutateAsync(input),
            });
            const generatedDrafts = draftResult.images;
            if (generatedDrafts.length > 0) {
              setStoryImages(prev => {
                const byId = new Map(prev.map(image => [image.id, image]));
                for (const image of generatedDrafts) byId.set(image.id, image);
                return Array.from(byId.values());
              });
              await utils.storyAgent.storyImages.invalidate({
                storyId: storyboardStoryId,
              });
              toast.success(
                `关键帧草稿已补齐：${draftResult.generatedCount} 张`
              );
            }
            if (draftResult.failedCount > 0) {
              toast.error(
                `${draftResult.failedCount} 张关键帧草稿没画成，剧本和提示词已保留`
              );
            }
          })().catch(error => {
            console.warn("storyboard draft generation failed", error);
            toast.error("关键帧草稿生成失败，剧本和提示词已保留");
          });
        }
        // 只失效这个 Story 的镜头缓存。不带参数的 invalidate() 会把每个
        // Story 的 shot.list 缓存一起清掉——正是"改一个地方，别处跟着变"。
        if (storyboardStoryId) {
          await utils.shot.list.invalidate({ storyId: storyboardStoryId });
        }
        toast.success(
          storyboardStoryId
            ? `故事版已生成：${script.title} · 关键帧草稿后台生成中`
            : `故事版已生成：${script.title}`
        );
        // Auto-open animatic & storyboard panels so the user sees the result.
        const currentPanels = storySpineStore.getState().visibleStoryPanels;
        const panelsToAdd: Array<
          "materialWarehouse" | "animatic" | "storyboard"
        > = [];
        if (!currentPanels.includes("materialWarehouse"))
          panelsToAdd.push("materialWarehouse");
        if (!currentPanels.includes("animatic")) panelsToAdd.push("animatic");
        if (!currentPanels.includes("storyboard"))
          panelsToAdd.push("storyboard");
        if (panelsToAdd.length > 0) {
          storySpineStore
            .getState()
            .setVisibleStoryPanels([...currentPanels, ...panelsToAdd]);
        }
      } catch (err) {
        console.error("storyAgent.generateScript failed", err);
        toast.error("剧本生成失败");
      } finally {
        setIsGeneratingScript(false);
      }
    },
    [
      cards,
      characters,
      classifyMut,
      confirmedIntent,
      isGeneratingScript,
      messages,
      projectId,
      scripts,
      activeStoryId,
      remoteStoryId,
      storyTitle,
      storyboardImageMut,
      setStoryImages,
      utils.storyAgent.storyImages,
      utils.shot.list,
      visualCanvasItems,
      saveArchiveStory,
    ]
  );

  const resetConversation = useCallback(() => {
    storySpineStore.getState().beginStoryLoad();
    const fresh = emptyState();
    setMessages(fresh.messages);
    setCards([]);
    setScripts([]);
    setStoryShots([]);
    setCharacters([]);
    setRemoteStoryId(undefined);
    setStoryTitle(undefined);
    setStoryLogline(undefined);
    setStoryTheme(undefined);
    setStoryArc(undefined);
    setVisualCanvasItems([]);
    setVisualPreference("");
    setStoryImages([]);
    setArtDirection(emptyStoryArtDirection());
    setPublishing(emptyPublishingDraftState());
    setActiveStoryId(-1);
    setSaveStatus("idle");
    setLastSavedAt(undefined);
    setServerRevision(0);
    setReturningGreeting(null);
    setConfirmedIntent(null);
    setPendingIntentDraft(null);
    toast.success("已开始新故事，旧故事仍保留在云端故事库");
  }, [setPublishing]);

  const refreshStoryList = useCallback(
    async (options?: { allowRecentColdEntryCache?: boolean }) => {
      if (userId === null || storySpineStore.getState().accountId !== userId) return false;
      setIsLoadingStories(true);
      try {
        const data = await utils.storyAgent.storyList.fetch(
          undefined,
          options?.allowRecentColdEntryCache
            ? coldEntryStoryListFetchOptions()
            : undefined
        );
        if (storySpineStore.getState().accountId !== userId) return false;
        const items: StoryListItem[] = (data.stories ?? []).map(s => ({
          id: s.id,
          title: s.title,
          logline: s.logline,
          summary: s.summary,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          cardCount: s.cardCount,
          shotCount: s.shotCount,
          activityDates: s.activityDates ?? [],
          coverImageUrl: s.coverImageUrl,
        }));
        setStoryList(items);
        // Clear stale remoteStoryId if it no longer exists on the server
        // (e.g. after server restart wiped in-memory state). This ensures the
        // next save attempt creates a new story rather than failing silently.
        setRemoteStoryId(prev => {
          if (prev !== undefined && !items.some(s => s.id === prev)) {
            setActiveStoryId(current => (current === prev ? -1 : current));
            setServerRevision(0);
            return undefined;
          }
          return prev;
        });
      } catch (error) {
        console.warn("refreshStoryList failed", error);
        return false;
      } finally {
        if (storySpineStore.getState().accountId === userId) setIsLoadingStories(false);
      }
      return true;
    },
    [userId, utils.storyAgent.storyList]
  );

  const clearCurrentStory = useCallback(() => {
    const fresh = emptyState();
    setMessages(fresh.messages);
    setCards([]);
    setScripts([]);
    setStoryShots([]);
    setCharacters([]);
    setRemoteStoryId(undefined);
    setStoryTitle(undefined);
    setStoryLogline(undefined);
    setStoryTheme(undefined);
    setStoryArc(undefined);
    setVisualCanvasItems([]);
    setVisualPreference("");
    setStoryImages([]);
    setImageProvider("default");
    setArtDirection(emptyStoryArtDirection());
    setPublishing(emptyPublishingDraftState());
    setSaveStatus("idle");
    setLastSavedAt(undefined);
    setServerRevision(0);
    setReturningGreeting(null);
    setConfirmedIntent(null);
    setPendingIntentDraft(null);
    // 选区也属于「上一个故事」。漏掉它会让别的故事的镜头挂在输入框上，
    // 而下面还写着「下一条消息会带着这个选区交给聊聊」。
    setActiveSelection(null);
  }, [setPublishing]);

  useStoryTrashEvents(clearCurrentStory, setActiveStoryId, refreshStoryList);

  const loadStory = useCallback(
    async (
      id: number,
      options?: { silent?: boolean; expectedActiveStoryId?: number | null }
    ) => {
      if (userId === null || storySpineStore.getState().accountId !== userId) return;
      const hasExpectedStory =
        options !== undefined && "expectedActiveStoryId" in options;
      if (
        hasExpectedStory &&
        storySpineStore.getState().activeStoryId !==
          options.expectedActiveStoryId
      ) {
        return;
      }
      const loadEpoch = storySpineStore.getState().beginStoryLoad();
      try {
        // staleTime:0 强制从服务器重拉最新 —— 否则命中缓存会显示旧快照，
        // 看不到另一端（手机）刚加的消息/卡片/图（跨端同步的关键）。
        const row = await utils.storyAgent.storyGet.fetch(
          { id },
          { staleTime: 0 }
        );
        if (!row) {
          toast.error("故事不存在");
          return;
        }
        if (storySpineStore.getState().storyLoadEpoch !== loadEpoch) {
          return;
        }
        if (
          hasExpectedStory &&
          storySpineStore.getState().activeStoryId !==
            options.expectedActiveStoryId
        ) {
          return;
        }
        const body =
          row.body && typeof row.body === "object"
            ? (row.body as Record<string, unknown>)
            : {};
        const restoredCards = Array.isArray(body.cards)
          ? body.cards
              .map(normalizeCard)
              .filter((c): c is StoryCard => Boolean(c))
          : [];
        const restoredShots = Array.isArray(body.shots)
          ? body.shots
              .map(normalizeShot)
              .filter((s): s is StoryShot => Boolean(s))
          : [];
        const restoredMessages = normalizeMessages(body.messages);
        const restoredCharacters = Array.isArray(body.characters)
          ? body.characters
              .filter(
                (c): c is { name: string; role: string; oneLiner: string } =>
                  Boolean(
                    c &&
                      typeof c === "object" &&
                      typeof (c as { name?: unknown }).name === "string"
                  )
              )
              .map(c => ({
                name: c.name,
                role: typeof c.role === "string" ? c.role : "",
                oneLiner: typeof c.oneLiner === "string" ? c.oneLiner : "",
              }))
          : [];
        const restoredVisualCanvasItems = Array.isArray(body.visualCanvasItems)
          ? body.visualCanvasItems
              .map(normalizeVisualCanvasItem)
              .filter((item): item is VisualCanvasItem => Boolean(item))
          : [];
        const restoredVisualPreference =
          typeof body.visualPreference === "string"
            ? body.visualPreference
            : "";
        const restoredMobileImages = Array.isArray(body.mobileImages)
          ? (body.mobileImages as GeneratedImageItem[]).filter(
              image => image?.storyId === id && Boolean(image.imageUrl)
            )
          : [];
        const restoredImageProvider = normalizeImageProviderSelection(
          body.imageProvider
        );
        const restoredArtDirection = normalizeStoryArtDirection(
          body.artDirection
        );
        const restoredConfirmedIntent = normalizeStoryIntent(
          body.confirmedIntent
        );
        const restoredPublishing = normalizePublishingDraftState(
          body.publishing
        );
        const suggestedTitle = suggestAutomaticStoryTitleFromState({
          currentTitle: row.title,
          publishing: restoredPublishing,
          scripts: [],
          cards: restoredCards,
          messages: restoredMessages,
        });
        const resolvedTitle = suggestedTitle ?? row.title ?? undefined;

        const remoteScript = scriptFromStory({
          title: resolvedTitle,
          logline: row.logline || undefined,
          theme: row.theme || undefined,
          arc: row.arc || undefined,
          shots: restoredShots,
          cards: restoredCards,
          variants: Array.isArray(body.variants)
            ? (body.variants as GeneratedScript["variants"])
            : undefined,
          boringCheck:
            body.boringCheck && typeof body.boringCheck === "object"
              ? (body.boringCheck as GeneratedScript["boringCheck"])
              : undefined,
        });
        const loadedRevision =
          typeof row.revision === "number" ? row.revision : 0;
        const lastCard = restoredCards[restoredCards.length - 1];
        const returningGreeting = options?.silent
          ? storySpineStore.getState().returningGreeting
          : buildReturningGreeting({
              hasPriorUserMessages:
                shouldShowReturningGreeting(restoredMessages),
              logline: row.logline,
              lastCardQuote: lastCard?.sourceQuote || lastCard?.content,
              title: resolvedTitle,
            });
        const replaced = storySpineStore
          .getState()
          .replaceStoryScopeIfCurrent(loadEpoch, {
            messages: restoredMessages,
            cards: restoredCards,
            scripts: remoteScript ? [remoteScript] : [],
            storyShots: restoredShots,
            characters: restoredCharacters,
            remoteStoryId: id,
            storyTitle: resolvedTitle,
            storyLogline: row.logline || undefined,
            storyTheme: row.theme || undefined,
            storyArc: row.arc || undefined,
            // 老卡兜底(云端 loadStory 路):云端早存 / 功能上线前生成的卡名下没有继承图视觉锚。
            visualCanvasItems: reconcileRestoredVisualItems(
              restoredVisualCanvasItems,
              restoredCards,
              restoredMessages
            ),
            visualPreference: restoredVisualPreference,
            storyImages: restoredMobileImages,
            imageProvider: restoredImageProvider,
            artDirection: restoredArtDirection,
            publishing: restoredPublishing,
            publishingBuffers: reconcilePublishingBuffersFromState(
              storySpineStore.getState().publishingBuffers,
              restoredPublishing
            ),
            confirmedIntent: restoredConfirmedIntent,
            pendingIntentDraft: null,
            activeStoryId: id,
            saveStatus: "saved",
            lastSavedAt: row.updatedAt
              ? new Date(row.updatedAt).getTime()
              : Date.now(),
            serverRevision: loadedRevision,
            returningGreeting,
          });
        if (!replaced) {
          return;
        }

        if (suggestedTitle) {
          try {
            const renamed = await storyAutoRenameMut.mutateAsync({
              id,
              suggestedTitle,
            });
            if (storySpineStore.getState().storyLoadEpoch !== loadEpoch) return;
            if (renamed.status === "ok" || renamed.status === "skipped") {
              if (
                storyScopeMatches(id, storySpineStore.getState().activeStoryId)
              ) {
                setStoryTitle(renamed.title);
              }
              setStoryList(items =>
                items.map(item =>
                  item.id === id ? { ...item, title: renamed.title } : item
                )
              );
            }
          } catch (error) {
            console.warn("automatic story rename on load failed", error);
          }
        }

        // Auto-open panels if the loaded story has shots (previously generated storyboard).
        if (storySpineStore.getState().storyLoadEpoch !== loadEpoch) return;
        if (restoredShots.length > 0) {
          const currentPanels = storySpineStore.getState().visibleStoryPanels;
          const panelsToAdd: Array<
            "materialWarehouse" | "animatic" | "storyboard"
          > = [];
          if (!currentPanels.includes("materialWarehouse"))
            panelsToAdd.push("materialWarehouse");
          if (!currentPanels.includes("storyboard"))
            panelsToAdd.push("storyboard");
          if (!currentPanels.includes("animatic")) panelsToAdd.push("animatic");
          if (panelsToAdd.length > 0) {
            storySpineStore
              .getState()
              .setVisibleStoryPanels([...currentPanels, ...panelsToAdd]);
          }
        }
      } catch (error) {
        if (storySpineStore.getState().storyLoadEpoch !== loadEpoch) return;
        console.error("loadStory failed", error);
        toast.error("加载故事失败");
      }
    },
    [userId, setStoryList, storyAutoRenameMut, utils.storyAgent.storyGet]
  );
  const refreshRecentStoryListRef = useRef(refreshStoryList);
  const loadStoryRef = useRef(loadStory);
  refreshRecentStoryListRef.current = refreshStoryList;
  loadStoryRef.current = loadStory;

  useEffect(() => {
    if (
      !ownsScope ||
      projectId === null ||
      hydratedFor !== projectId ||
      recentStoryOpenedForProjectRef.current === projectId
    ) {
      return;
    }

    let cancelled = false;
    const entryState = storySpineStore.getState();

    void (async () => {
      const refreshed = await refreshRecentStoryListWithRetry(
        () =>
          refreshRecentStoryListRef.current({
            allowRecentColdEntryCache: true,
          }),
        () => cancelled
      );
      if (!refreshed || cancelled) return;

      const requestedId = requestedStoryId(window.location.search);
      if (requestedId) {
        // A deliberate story selection while the list loads takes precedence.
        if (storySpineStore.getState().storyLoadEpoch !== entryState.storyLoadEpoch)
          return;
        recentStoryOpenedForProjectRef.current = projectId;
        await loadStoryRef.current(requestedId, {
          silent: true,
          expectedActiveStoryId: entryState.activeStoryId,
        });
        if (!cancelled && storySpineStore.getState().activeStoryId === requestedId && !new URLSearchParams(window.location.search).has("chapterId")) {
          window.history.replaceState(null, "", "/editing");
        }
        return;
      }

      const state = storySpineStore.getState();
      const entry = resolveRecentStoryEntry(
        state.storyList,
        state.activeStoryId
      );
      if (!entry) return;

      recentStoryOpenedForProjectRef.current = projectId;
      await loadStoryRef.current(entry.storyId, {
        silent: true,
        expectedActiveStoryId: null,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [ownsScope, hydratedFor, projectId]);

  // Keep a book deep link reloadable until its story is actually left.
  const previousBookStory = useRef(activeStoryId);
  useEffect(() => {
    const previous = previousBookStory.current;
    previousBookStory.current = activeStoryId;
    if (!ownsScope || !previous || previous === activeStoryId) return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("chapterId") && requestedStoryId(url.search) === previous) {
      url.searchParams.delete("chapterId");
      url.searchParams.delete("storyId");
      window.history.replaceState(window.history.state, "", url);
    }
  }, [activeStoryId, ownsScope]);

  useEffect(() => {
    if (!activeStoryId || activeStoryId < 1) return;

    const syncActiveStory = () => {
      if (
        document.visibilityState !== "visible" ||
        isReplying ||
        isGeneratingScript ||
        saveStatus === "saving"
      ) {
        return;
      }
      void storySaveQueue.current.then(() =>
        loadStory(activeStoryId, { silent: true })
      );
    };

    window.addEventListener("focus", syncActiveStory);
    document.addEventListener("visibilitychange", syncActiveStory);
    return () => {
      window.removeEventListener("focus", syncActiveStory);
      document.removeEventListener("visibilitychange", syncActiveStory);
    };
  }, [activeStoryId, isGeneratingScript, isReplying, loadStory, saveStatus]);

  const createNewStory = useCallback(() => {
    storySpineStore.getState().beginStoryLoad();
    clearCurrentStory();
    setActiveStoryId(-1);
    void saveArchiveStory({
      messages: [], cards: [], scripts: [], storyShots: [], characters: [],
    }, "creation");
  }, [clearCurrentStory, saveArchiveStory]);

  const backToList = useCallback(() => {
    storySpineStore.getState().beginStoryLoad();
    setActiveStoryId(null);
    setReturningGreeting(null);
    setConfirmedIntent(null);
    setPendingIntentDraft(null);
    refreshStoryList();
  }, [refreshStoryList]);

  const handleDeleteStory = useCallback(
    async (id: number) => {
      try {
        await storyDeleteMut.mutateAsync({ storyId: id });
        if (activeStoryId === id) {
          storySpineStore.getState().beginStoryLoad();
          clearCurrentStory();
          setActiveStoryId(null);
        }
        await Promise.allSettled([
          refreshStoryList(),
          utils.memorySpace.list.invalidate(),
          utils.storyAgent.accountImages.invalidate(),
        ]);
        toast.success("故事已移入回收站");
      } catch (error) {
        console.error("deleteStory failed", error);
        toast.error("删除失败");
      }
    },
    [storyDeleteMut, activeStoryId, clearCurrentStory, refreshStoryList, utils]
  );

  const persistVisualCanvas = useCallback(
    (nextItems: VisualCanvasItem[], nextPreference = visualPreference) => {
      setVisualCanvasItems(nextItems);
      setVisualPreference(nextPreference);
      void saveArchiveStory({
        messages,
        cards,
        scripts,
        storyShots,
        characters,
        remoteStoryId,
        title: storyTitle,
        logline: storyLogline,
        theme: storyTheme,
        arc: storyArc,
        visualCanvasItems: nextItems,
        visualPreference: nextPreference,
        imageProvider,
      });
    },
    [
      visualPreference,
      messages,
      cards,
      scripts,
      storyShots,
      characters,
      remoteStoryId,
      storyTitle,
      storyLogline,
      storyTheme,
      storyArc,
      imageProvider,
      saveArchiveStory,
    ]
  );

  const addVisualReference = useCallback(
    async (file: File, instruction?: string, cardId?: string) => {
      if (isArtWorking) return;
      if (!file.type.startsWith("image/")) {
        toast.error("美术 Agent 现在只接图片。");
        return;
      }
      setIsArtWorking(true);
      try {
        const imageBase64 = await fileToBase64(file);
        const result = await analyzeReferenceMut.mutateAsync({
          imageBase64,
          mimeType: file.type || "image/jpeg",
          fileName: file.name,
          instruction,
        });
        const offset = visualCanvasItems.length * 18;
        const item: VisualCanvasItem = {
          id: newId("visual"),
          title:
            file.name.replace(/\.[^.]+$/, "") ||
            `视觉锚 ${visualCanvasItems.length + 1}`,
          imageUrl: result.originalImageUrl,
          originalImageUrl: result.originalImageUrl,
          source: "reference",
          cardId,
          x: 18 + offset,
          y: 18 + offset,
          width: 170,
          height: 218,
          prompt: result.analysis.promptDraft,
          userInstruction: instruction,
          analysis: result.analysis,
          createdAt: Date.now(),
        };
        const nextItems = [...visualCanvasItems, item];
        persistVisualCanvas(nextItems);
        if (artDirection.phase !== "empty") {
          const targetContent =
            artDirection.targetContent || artTargetFrom(cards, storyShots);
          const existing = new Map(
            artDirection.references.map(reference => [reference.id, reference])
          );
          const references = buildStoryArtReferences({
            messages,
            cards,
            visualCanvasItems: nextItems,
            targetContent,
          }).map(reference => {
            const prior = existing.get(reference.id);
            return prior
              ? {
                  ...reference,
                  selected: prior.selected,
                  purpose: prior.purpose,
                }
              : reference;
          });
          setArtDirection(current => ({
            ...current,
            phase: current.phase === "locked" ? "locked" : "references",
            targetContent,
            references,
            updatedAt: Date.now(),
          }));
        }
        toast.success(
          cardId ? "参考图已分析并加入这张卡" : "参考图已分析并加入材料"
        );
      } catch (error) {
        console.error("artAgent.analyzeReference failed", error);
        toast.error(
          error instanceof Error ? error.message : "美术 Agent 暂时没接上"
        );
      } finally {
        setIsArtWorking(false);
      }
    },
    [
      isArtWorking,
      analyzeReferenceMut,
      visualCanvasItems,
      persistVisualCanvas,
      artDirection,
      cards,
      storyShots,
      messages,
    ]
  );

  const refineVisualItem = useCallback(
    async (id: string, instruction: string) => {
      const trimmed = instruction.trim();
      if (!trimmed) {
        toast.error("先说一句你想怎么改");
        return;
      }
      const item = visualCanvasItems.find(entry => entry.id === id);
      if (!item || isArtWorking) return;
      setIsArtWorking(true);
      try {
        const result = await artRiffMut.mutateAsync({
          imageUrl: item.imageUrl,
          instruction: trimmed,
          projectPreference: visualPreference,
          previousPrompt: item.prompt,
          previousAnalysis: item.analysis as unknown as Record<string, unknown>,
          imageProvider: imageProviderForRequest(imageProvider),
        });
        const nextItem: VisualCanvasItem = {
          ...item,
          id: newId("visual"),
          title: `${item.title} · riff`,
          imageUrl: result.imageUrl,
          originalImageUrl: item.originalImageUrl ?? item.imageUrl,
          source: "riff",
          parentId: item.id,
          x: item.x + 24,
          y: item.y + 24,
          prompt: result.prompt,
          userInstruction: trimmed,
          analysis: result.analysis,
          createdAt: Date.now(),
        };
        persistVisualCanvas(
          [...visualCanvasItems, nextItem],
          result.preferenceUpdate || visualPreference
        );
        toast.success("已按你的口味再 riff 一版");
      } catch (error) {
        console.error("artAgent.refine failed", error);
        toast.error(
          error instanceof Error ? error.message : "改图失败，再试一次"
        );
      } finally {
        setIsArtWorking(false);
      }
    },
    [
      visualCanvasItems,
      isArtWorking,
      artRiffMut,
      visualPreference,
      imageProvider,
      persistVisualCanvas,
    ]
  );

  const updateVisualCanvasItem = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<VisualCanvasItem, "x" | "y" | "width" | "height" | "title">
      >
    ) => {
      const nextItems = visualCanvasItems.map(item =>
        item.id === id ? { ...item, ...patch } : item
      );
      persistVisualCanvas(nextItems);
    },
    [visualCanvasItems, persistVisualCanvas]
  );

  const removeVisualCanvasItem = useCallback(
    (id: string) => {
      persistVisualCanvas(visualCanvasItems.filter(item => item.id !== id));
    },
    [visualCanvasItems, persistVisualCanvas]
  );

  // 把某张参考图设为「主角参照」（单选）—— 跨镜头锁人物长相的依据。
  // 桥接：镜头照片(visualCanvasItems)的 imageUrl 若已在 references 则升级它、否则新建一条，
  // 并清掉其他主角标记。后端 characterReferenceOf 读取 role:'character' 注入 MJ --cref。
  const setCharacterReferenceByUrl = useCallback(
    (imageUrl: string, label?: string) => {
      setArtDirection(current => {
        const cleared = current.references.map(reference =>
          reference.role === "character" && reference.imageUrl !== imageUrl
            ? { ...reference, role: undefined }
            : reference
        );
        const existingIdx = cleared.findIndex(
          reference => reference.imageUrl === imageUrl
        );
        const references =
          existingIdx >= 0
            ? cleared.map((reference, i) =>
                i === existingIdx
                  ? {
                      ...reference,
                      role: "character" as const,
                      selected: true,
                      purpose:
                        reference.purpose === "aesthetic"
                          ? ("both" as const)
                          : reference.purpose,
                    }
                  : reference
              )
            : [
                {
                  id: newId("charref"),
                  label: label || "主角参照",
                  source: "visual-anchor" as const,
                  purpose: "fact" as const,
                  selected: true,
                  role: "character" as const,
                  imageUrl,
                },
                ...cleared,
              ];
        // 首次设主角时先锁定无固定色板的艺术底线；用户之后仍可编辑并确认具体配方。
        const needsLock = current.phase !== "locked";
        const recipe = needsLock
          ? {
              ...defaultArtRecipe(),
              version: 1,
              sourceCandidateIds: [],
              updatedAt: Date.now(),
            }
          : current.recipe;
        return {
          ...current,
          phase: needsLock ? "locked" : current.phase,
          references,
          recipe,
          recipeVersions: needsLock
            ? [...current.recipeVersions, recipe!]
            : current.recipeVersions,
          updatedAt: Date.now(),
        };
      });
    },
    []
  );

  const clearSelection = useCallback(() => setActiveSelection(null), []);
  const selectionEditMut = trpc.storyAgent.selectionEdit.useMutation();
  const promptCandidateMut = trpc.promptLineage.createCandidate.useMutation();
  const confirmPromptCandidateMut =
    trpc.promptLineage.confirmCandidate.useMutation();
  const rejectPromptCandidateMut =
    trpc.promptLineage.rejectCandidate.useMutation();
  const { registerImageRerenderRunner, rerenderSelectionImage } = useSelectionImageRerender(activeStoryId);
  const imageRegionEditHandoff = useImageRegionEditHandoffRunner();
  const registerImageRegionEditRunner = imageRegionEditHandoff.register;

  const sendSelectionEdit = useCallback(
    async (instruction: string, options?: { regenerateImage?: boolean; imageProvider?: "midjourney" | "gpt-image"; selection?: SelectionState; clientMessageId?: string }) => {
      const selectedSelection = options?.selection ?? activeSelection;
      if (!selectedSelection || isReplying) return;
      const submittedSelection = selectedSelection;
      if (!selectionBelongsToStory(selectedSelection, activeStoryId)) {
        // 兜底：读取侧已经把跨故事选区读成空，能走到这里说明还有别的入口漏了清除。
        setActiveSelection(null);
        toast.error("刚才那个选区属于另一个故事，已经取消；请重新选一次");
        return;
      }
      const requestStoryId = activeStoryId;
      const requestScope = storySpineStore.getState();
      const selectionRequestIsCurrent = () => {
        const current = storySpineStore.getState();
        return current.accountId === requestScope.accountId && current.activeStoryId === requestStoryId &&
          current.storyScopeEpoch === requestScope.storyScopeEpoch && current.storyLoadEpoch === requestScope.storyLoadEpoch;
      };
      const storyId = resolvePersistedStoryId(selectedSelection.storyId, activeStoryId, remoteStoryId);

      const { sourceType, sourceId, selectedText, fullText } = selectedSelection;
      const userMsg = selectionUserMessage(options?.clientMessageId ?? newId("msg"), instruction, selectedSelection);
      const nextMessages = [...messages, userMsg]; setMessages(nextMessages);
      setIsReplying(true);
      setReturningGreeting(null);

      const commitSelectionReply = async (replyMsg: ChatMessage, persistWarning: string, retainSelection = false) =>
        persistSelectionReply({
        nextMessages, currentMessages: () => storySpineStore.getState().messages, reply: replyMsg, selection: submittedSelection, retainSelection,
        userMessage: userMsg, persistWarning, setMessages, setActiveSelection,
        storyId: resolvePersistedStoryId(submittedSelection.storyId, activeStoryId, remoteStoryId),
        appendTurn: appendConversationTurnMut.mutateAsync,
        archive: messages => saveArchiveStory({
          messages, cards, scripts, storyShots, characters, remoteStoryId,
          title: storyTitle, logline: storyLogline, theme: storyTheme, arc: storyArc,
        }),
      });

      const commitImageRevision = (revision: StoryboardImageRerenderResult) => commitImageRevisionReply({
        isCurrent: selectionRequestIsCurrent(),
        reply: imageRevisionReply(newId("msg"), storyId, submittedSelection, revision), revision, commit: commitSelectionReply,
      });
      const renderInConversation: StoryboardImageRerenderRunner = request =>
        withMediaChatSession(request.storyId!, () => rerenderSelectionImage(request));

      try {
        const imageRegionHandoff = await handoffConfirmedImageRegion({
          instruction,
          selection: submittedSelection,
          run: imageRegionEditHandoff.run,
          scopeIsCurrent: () => storyScopeMatches(
            requestStoryId, storySpineStore.getState().activeStoryId
          ),
          consumeStaleSelection: () => setActiveSelection(current =>
            consumeSubmittedSelection(current, submittedSelection)
          ),
        });
        if (imageRegionHandoff) {
          if (imageRegionHandoff.status === "abandoned") return;
          const replyMsg: ChatMessage = { id: newId("msg"), role: "assistant",
            content: imageRegionHandoff.message, timestamp: Date.now() };
          await commitSelectionReply(
            replyMsg,
            "[storyConversation] persist image-region handoff failed:"
          );
          return;
        }

        if (options?.regenerateImage || usesSelectedImageRevision(parseVisualProductionChat(instruction), submittedSelection)) {
          const revision = await renderSelectionRevision({
            selection: submittedSelection, storyId, instruction,
            render: renderInConversation,
            regenerateImage: true,
            imageProvider: options?.imageProvider,
          });
          if (!revision) throw new Error("请重新选中一张完整图片后再生成");
          await commitImageRevision(revision);
          return;
        }

        // 在剪辑工作室里，镜头/图片选区先交给时间轴代理。它只在明确的
        // 剪辑意图下接管；普通文字润色仍继续走下面原有 selectionEdit。
        if (editingCommandRunner) {
          const outcome = await editingCommandRunner(
            instruction,
            {
              sourceType: selectedSelection.sourceType,
              sourceId: selectedSelection.sourceId,
              stableShotId: selectedSelection.stableShotId,
              shotNo: selectedSelection.shotNo,
              imageId: selectedSelection.imageId,
              videoTakeId: selectedSelection.videoTakeId,
              rangeId: selectedSelection.rangeId,
              selection: selectedSelection.selection,
            },
            requestStoryId ?? selectedSelection.storyId
          );
          if (outcome?.handled) {
            if (
              !storyScopeMatches(
                requestStoryId,
                storySpineStore.getState().activeStoryId
              )
            ) {
              return;
            }
            const replyMsg: ChatMessage = {
              id: newId("msg"),
              role: "assistant",
              content: outcome.reply,
              frameReferences: outcome.frameReferences,
              frameReview: outcome.imageEditPlan ? undefined : outcome.frameReview,
              imageEditPlan: outcome.imageEditPlan,
              ...(outcome.imageEditPlan ? { selectionQuote: selectionQuoteFrom(submittedSelection) } : {}),
              timestamp: Date.now(),
              editingTransitionCandidate: outcome.transitionCandidate
                ? { ...outcome.transitionCandidate, status: "pending" }
                : undefined,
            };
            await commitSelectionReply(
              replyMsg,
              "[storyConversation] persist editing selection turn failed:"
            );
            return;
          }
        }

        let editText = { fullText, selectedText };
        const promptRewrite = sourceType === "storyboard-image";
        if (sourceType === "storyboard-image" && storyId != null) {
          const loadedForEdit =
            await utils.promptLineage.getStoryProjection.fetch({
              storyId,
            });
          if (loadedForEdit.mode === "lineage") {
            const target = resolveSelectionPromptTarget({
              selection: selectedSelection,
              shots: storyShots,
              aggregate: loadedForEdit.projection,
            });
            editText = resolveSelectionEditText({
              selection: selectedSelection,
              target,
            });
          }
        }

        const result = await selectionEditMut.mutateAsync({
          fullText: editText.fullText,
          selectedText: editText.selectedText,
          instruction,
          promptRewrite,
          selectionContext: selectedSelection,
          projectId: projectId ?? undefined,
          history: nextMessages.slice(-8).map(m => ({
            role: m.role as "user" | "assistant",
            content: m.content,
          })),
        });
        if (
          !storyScopeMatches(
            requestStoryId,
            storySpineStore.getState().activeStoryId
          )
        ) {
          return;
        }
        if (result.applied && storyId != null) {
          await loadStory(storyId, { silent: true });
        }

        const revision = await renderSelectionRevision({
          selection: submittedSelection, storyId, instruction, result,
          originalText: editText.fullText, render: renderInConversation,
          imageProvider: options?.imageProvider,
        });
        if (revision) {
          await commitImageRevision(revision);
          return;
        }

        let promptCandidate: ChatMessage["promptCandidate"];
        let reply = result.reply || "我看过了。";
        if (
          !result.isApprovalOnly &&
          result.modifiedFullText !== editText.fullText &&
          storyId != null
        ) {
          const loaded = await utils.promptLineage.getStoryProjection.fetch({
            storyId,
          });
          if (loaded.mode === "lineage") {
            const target = resolveSelectionPromptTarget({
              selection: selectedSelection,
              shots: storyShots,
              aggregate: loaded.projection,
            });
            if (target) {
              const created = await promptCandidateMut.mutateAsync({
                storyId,
                nodeId: target.nodeId,
                targetStableShotId: target.stableShotId,
                content: result.modifiedFullText,
                reason: encodeAttributionReason(
                  buildPromptAttribution({
                    dimension: target.dimension,
                    kind: "selection",
                    messageId: userMsg.id,
                    sourceType,
                    sourceId,
                    excerpt: instruction,
                  })
                ),
                authorType: "agent",
                expectedVersion: loaded.projection.state.version,
              });
              promptCandidate = {
                revisionId: created.candidate.id,
                nodeId: created.candidate.nodeId,
                expectedVersion: created.version,
                label: target.label,
                status: "pending",
              };
              reply = `${reply}\n\n我把修改放成了候选版本。你确认后才会更新正式提示词，也不会自动触发出图。`;
            } else {
              reply = `${reply}\n\n这个选区目前还没有对应的提示词节点，所以我只给出建议，没有改动正文。`;
            }
          }
        }

        const replyMsg: ChatMessage = {
          id: newId("msg"),
          role: "assistant",
          content: reply,
          timestamp: Date.now(),
          promptCandidate,
          imageRerenderAction:
            sourceType === "storyboard-image" && selectedSelection.shotNo != null
              ? {
                  storyId,
                  stableShotId: selectedSelection.stableShotId ?? null,
                  shotNo: selectedSelection.shotNo,
                  cueCode: selectedSelection.cueCode ?? null,
                  imageId: selectedSelection.imageId ?? null,
                  instruction,
                  imageProvider: options?.imageProvider,
                }
              : undefined,
        };
        await commitSelectionReply(
          replyMsg,
          "[storyConversation] persist selection turn failed:"
        );
      } catch (err) {
        console.error("selectionEdit failed", err);
        if (selectionRequestIsCurrent()) {
          await commitSelectionReply({ id: newId("msg"), role: "assistant", timestamp: Date.now(),
            content: `这条消息未完成：${err instanceof Error ? err.message : "服务暂时不可用"}。原话和当前选图已保留，没有自动重试。`,
          }, "[storyConversation] persist selection failure:", true).catch(error => console.warn("[storyConversation] failure retained locally:", error));
        }
        toast.error(
          err instanceof Error ? err.message : "修改失败，再试一次？"
        );
        // Don't clear selection on failure so user can retry
      } finally {
        if (selectionRequestIsCurrent()) setIsReplying(false);
      }
    },
    [
      activeSelection,
      isReplying,
      messages,
      projectId,
      cards,
      scripts,
      storyShots,
      characters,
      remoteStoryId,
      storyTitle,
      storyLogline,
      storyTheme,
      storyArc,
      saveArchiveStory,
      selectionEditMut,
      activeStoryId,
      utils.promptLineage.getStoryProjection,
      promptCandidateMut,
      appendConversationTurnMut,
      editingCommandRunner,
      loadStory,
      imageRegionEditHandoff,
      rerenderSelectionImage,
    ]
  );

  const updateSelectionCandidateStatus = useCallback(
    (
      messageId: string,
      status: NonNullable<ChatMessage["promptCandidate"]>["status"]
    ) => {
      setMessages(previous =>
        previous.map(message =>
          message.id === messageId && message.promptCandidate
            ? {
                ...message,
                promptCandidate: { ...message.promptCandidate, status },
              }
            : message
        )
      );
    },
    []
  );

  const confirmSelectionCandidate = useCallback(
    async (messageId: string) => {
      const message = messages.find(item => item.id === messageId);
      const candidate = message?.promptCandidate;
      const storyId = resolvePersistedStoryId(activeStoryId, remoteStoryId);
      if (!candidate || candidate.status !== "pending" || storyId == null)
        return;
      try {
        const result = await confirmPromptCandidateMut.mutateAsync({
          storyId,
          candidateRevisionId: candidate.revisionId,
          expectedVersion: candidate.expectedVersion,
        });
        updateSelectionCandidateStatus(messageId, "confirmed");
        await Promise.all([
          utils.promptLineage.getStoryProjection.invalidate({ storyId }),
          utils.storyAgent.storyMaterialState.invalidate({ storyId }),
        ]);
        // 服务端确认时已把确认值写回镜头字段，这里必须把镜头表重新拉一遍：
        // spine 里的 storyShots 在渲染时优先级高于服务端 body，不重载的话
        // 故事版会继续显示旧值。
        if (result.writeback?.status === "applied") {
          await loadStory(storyId, { silent: true });
        }
        if (result.writeback?.status === "failed") {
          toast.error(
            `候选已确认，但写回镜头表失败：${result.writeback.error}`
          );
        } else {
          toast.success("候选提示词已确认，重渲仍由你决定。");
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "确认失败，请刷新后重新预览。"
        );
      }
    },
    [
      activeStoryId,
      confirmPromptCandidateMut,
      loadStory,
      messages,
      remoteStoryId,
      updateSelectionCandidateStatus,
      utils,
    ]
  );

  const rejectSelectionCandidate = useCallback(
    async (messageId: string) => {
      const message = messages.find(item => item.id === messageId);
      const candidate = message?.promptCandidate;
      const storyId = resolvePersistedStoryId(activeStoryId, remoteStoryId);
      if (!candidate || candidate.status !== "pending" || storyId == null)
        return;
      try {
        await rejectPromptCandidateMut.mutateAsync({
          storyId,
          candidateRevisionId: candidate.revisionId,
          expectedVersion: candidate.expectedVersion,
        });
        updateSelectionCandidateStatus(messageId, "rejected");
        await utils.promptLineage.getStoryProjection.invalidate({ storyId });
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "拒绝候选失败，请刷新后重试。"
        );
      }
    },
    [
      activeStoryId,
      messages,
      rejectPromptCandidateMut,
      remoteStoryId,
      updateSelectionCandidateStatus,
      utils.promptLineage.getStoryProjection,
    ]
  );

  const patchEditingTransitionCandidate = useCallback(
    (
      messageId: string,
      patch: Partial<EditingTransitionCandidateReference>,
      replySuffix?: string
    ) => {
      setMessages(previous =>
        patchEditingTransitionMessages(previous, messageId, patch, replySuffix)
      );
    },
    [setMessages]
  );

  const persistCurrentEditingState = useCallback(async () => {
    const current = storySpineStore.getState();
    await saveArchiveStory({
      messages: current.messages,
      cards: current.cards,
      scripts: current.scripts,
      storyShots: current.storyShots,
      characters: current.characters,
      remoteStoryId: current.remoteStoryId,
      title: current.storyTitle,
      logline: current.storyLogline,
      theme: current.storyTheme,
      arc: current.storyArc,
      visualCanvasItems: current.visualCanvasItems,
      visualPreference: current.visualPreference,
      imageProvider: current.imageProvider,
      artDirection: current.artDirection,
    });
  }, [saveArchiveStory]);

  const proposeGapTransitionCard = useCallback(
    async (input: {
      storyId: number;
      beforeStableShotId: string;
      afterStableShotId: string;
    }): Promise<{ applied: boolean; reason?: string }> => {
      if (
        !storyScopeMatches(
          input.storyId,
          storySpineStore.getState().activeStoryId
        )
      ) {
        return {
          applied: false,
          reason: "故事已切换，请重新打开这条时间轴再试",
        };
      }
      const current = storySpineStore.getState();
      const userMsg: ChatMessage = {
        id: newId("msg"),
        role: "user",
        content: "在时间轴空档处自动创建过渡镜头",
        timestamp: Date.now(),
      };
      const nextMessages = [...current.messages, userMsg];
      setMessages(nextMessages);
      try {
        const result = await proposeGapTransitionMut.mutateAsync({
          storyId: input.storyId,
          beforeStableShotId: input.beforeStableShotId,
          afterStableShotId: input.afterStableShotId,
        });
        const replyMsg: ChatMessage = {
          id: newId("msg"),
          role: "assistant",
          content: result.reply,
          timestamp: Date.now(),
          editingTransitionCandidate:
            result.status === "ok"
              ? { ...result.proposal, status: "pending" }
              : undefined,
        };
        const finalMessages = [...nextMessages, replyMsg];
        setMessages(finalMessages);
        const conversationStoryId = resolvePersistedStoryId(
          current.activeStoryId,
          current.remoteStoryId
        );
        if (conversationStoryId != null) {
          try {
            await appendConversationTurnMut.mutateAsync({
              storyId: conversationStoryId,
              userMessage: {
                clientMessageId: userMsg.id,
                content: userMsg.content,
                selection: null,
              },
              assistantMessage: {
                clientMessageId: replyMsg.id,
                content: replyMsg.content,
              },
            });
          } catch (error) {
            console.warn(
              "[storyConversation] persist gap-transition turn failed:",
              error
            );
          }
        }
        await saveArchiveStory({
          messages: finalMessages,
          cards: current.cards,
          scripts: current.scripts,
          storyShots: current.storyShots,
          characters: current.characters,
          remoteStoryId: current.remoteStoryId,
          title: current.storyTitle,
          logline: current.storyLogline,
          theme: current.storyTheme,
          arc: current.storyArc,
        });
        return result.status === "ok"
          ? { applied: true }
          : { applied: false, reason: result.reply };
      } catch (error) {
        return {
          applied: false,
          reason:
            error instanceof Error ? error.message : "创建过渡镜头提案失败",
        };
      }
    },
    [
      appendConversationTurnMut,
      proposeGapTransitionMut,
      saveArchiveStory,
      setMessages,
    ]
  );

  const proposeExtractedFrameTransitionCard = useCallback(
    async (input: {
      storyId: number;
      leftImageId: number;
      rightImageId: number;
      leftClipId: string;
      rightClipId: string;
      instruction?: string;
      movementAmplitude?: "auto" | "small" | "medium" | "large";
      stableShotId?: string;
    }): Promise<{ applied: boolean; reason?: string; replyMessageId?: string }> => {
      if (
        !storyScopeMatches(
          input.storyId,
          storySpineStore.getState().activeStoryId
        )
      ) {
        return {
          applied: false,
          reason: "故事已切换，请重新打开这条时间轴再试",
        };
      }
      const { stableShotId: inputShotId, ...serverInput } = input;
      const current = storySpineStore.getState();
      const requestSession: StorySessionToken = {
        storyId: current.activeStoryId,
        scopeEpoch: current.storyScopeEpoch,
      };
      const boundShotId =
        inputShotId ??
        (current.activeSelection?.storyId === input.storyId
          ? current.activeSelection.stableShotId ?? undefined
          : undefined);
      const baseSelectionQuote: ChatMessage["selectionQuote"] = boundShotId
        ? {
            sourceType: "shot",
            sourceId: boundShotId,
            storyId: input.storyId,
            stableShotId: boundShotId,
            selectedText: "首尾帧衔接视频",
          }
        : undefined;
      const userMsg: ChatMessage = {
        id: newId("msg"),
        role: "user",
        content:
          input.instruction?.trim() || "用这两张时间线抽帧生成普通镜头视频",
        timestamp: Date.now(),
        ...(baseSelectionQuote ? { selectionQuote: baseSelectionQuote } : {}),
      };
      const nextMessages = [...current.messages, userMsg];
      setMessages(nextMessages);
      try {
        const result =
          await proposeExtractedFrameTransitionMut.mutateAsync(serverInput);
        const responseSession = storySpineStore.getState();
        if (
          !storySessionTokenMatches(requestSession, {
            storyId: responseSession.activeStoryId,
            scopeEpoch: responseSession.storyScopeEpoch,
          })
        ) {
          return {
            applied: false,
            reason: "故事会话已切换，已忽略旧会话返回的提案",
          };
        }
        const replyShotId =
          boundShotId ??
          (result.status === "ok" ? result.proposal.source.stableShotId : undefined);
        const replySelectionQuote: ChatMessage["selectionQuote"] = replyShotId
          ? {
              sourceType: "shot",
              sourceId: replyShotId,
              storyId: input.storyId,
              stableShotId: replyShotId,
              selectedText: "首尾帧衔接视频",
            }
          : undefined;
        const replyMsg: ChatMessage = {
          id: newId("msg"),
          role: "assistant",
          content: result.reply,
          timestamp: Date.now(),
          ...(replySelectionQuote ? { selectionQuote: replySelectionQuote } : {}),
          editingTransitionCandidate:
            result.status === "ok"
              ? { ...result.proposal, status: "pending" }
              : undefined,
        };
        const finalMessages = [...nextMessages, replyMsg];
        setMessages(finalMessages);
        await saveArchiveStory({
          messages: finalMessages,
          cards: current.cards,
          scripts: current.scripts,
          storyShots: current.storyShots,
          characters: current.characters,
          remoteStoryId: current.remoteStoryId,
          title: current.storyTitle,
          logline: current.storyLogline,
          theme: current.storyTheme,
          arc: current.storyArc,
        });
        return result.status === "ok"
          ? { applied: true, replyMessageId: replyMsg.id }
          : { applied: false, reason: result.reply, replyMessageId: replyMsg.id };
      } catch (error) {
        return {
          applied: false,
          reason:
            error instanceof Error ? error.message : "创建普通镜头视频提案失败",
        };
      }
    },
    [proposeExtractedFrameTransitionMut, saveArchiveStory, setMessages]
  );

  const confirmEditingTransitionCandidate = useCallback(
    async (
      messageId: string,
      options?: {
        modelEngine?: "vidu-q2-v2" | "wan-2.7" | "seedance-2.0" | "wan-2.2" | "vidu-q2";
      }
    ) => {
      const message = storySpineStore
        .getState()
        .messages.find(item => item.id === messageId);
      const candidate = message?.editingTransitionCandidate;
      if (
        !candidate ||
        (candidate.status !== "pending" && candidate.status !== "failed") ||
        candidate.retryable === false ||
        !storyScopeMatches(
          candidate.storyId,
          storySpineStore.getState().activeStoryId
        )
      ) {
        return;
      }
      const stillOnCandidateStory = () =>
        storyScopeMatches(
          candidate.storyId,
          storySpineStore.getState().activeStoryId
        );
      const {
        status: _status,
        error: _error,
        retryable: _retryable,
        ...payload
      } = candidate;
      const { imageUrl: _sourceImageUrl, ...source } = payload.source;
      const { imageUrl: _targetImageUrl, ...target } = payload.target;
      const selectedEngine =
        options?.modelEngine ?? candidate.modelEngine ?? "wan-2.7";
      void _status;
      void _error;
      void _retryable;
      void _sourceImageUrl;
      void _targetImageUrl;
      patchEditingTransitionCandidate(messageId, {
        status: "generating",
        error: undefined,
        modelEngine: selectedEngine,
      });
      try {
        const result = await confirmEditingTransitionMut.mutateAsync({
          candidate: {
            ...payload,
            modelEngine: selectedEngine,
            source,
            target,
          },
        });
        if (!stillOnCandidateStory()) return;
        if (result.status === "applied") {
          const nextShots = result.storyShots as unknown as StoryShot[];
          applyTransitionStoryResult(result, {
            setServerRevision,
            setStoryShots,
          });
          const inserted = nextShots.find(
            shot =>
              (shot.stableShotId ?? shot.shotIdentity) ===
              result.insertedStableShotId
          );
          patchEditingTransitionCandidate(
            messageId,
            { status: "applied", error: undefined, retryable: false },
            result.reply
          );
          if (inserted) {
            setActiveSelection({
              sourceType: "animatic-video",
              sourceId: String(result.takeId),
              selectedText: inserted.action || "生成的衔接镜头",
              fullText: inserted.action || "生成的衔接镜头",
              storyId: candidate.storyId,
              stableShotId: result.insertedStableShotId,
              shotNo: inserted.shotNo,
              imageId: null,
              videoTakeId: result.takeId,
              rangeId: null,
              objectVersion: `video-take:${result.takeId}`,
              materialStatus: "current-video",
            });
          }
          await Promise.all([
            utils.storyAgent.storyMaterialState.invalidate({
              storyId: candidate.storyId,
            }),
            utils.storyAgent.storyVideoAssets.invalidate({
              storyId: candidate.storyId,
            }),
          ]);
          toast.success(editingTransitionAppliedToast(candidate.placement));
        } else if (result.status === "processing") {
          patchEditingTransitionCandidate(
            messageId,
            {
              status: "failed",
              error: result.reply,
              retryable: true,
            },
            result.reply
          );
        } else {
          patchEditingTransitionCandidate(messageId, {
            status: "failed",
            error: result.error,
            retryable: result.retryable,
          });
          toast.error(result.error);
        }
      } catch (error) {
        if (!stillOnCandidateStory()) return;
        const message =
          error instanceof Error ? error.message : "衔接视频生成失败";
        // 服务端以 candidateId + take 幂等；网络中断后点继续只会续查同一任务。
        patchEditingTransitionCandidate(messageId, {
          status: "failed",
          error: message,
          retryable: true,
        });
        toast.error(message);
      } finally {
        if (stillOnCandidateStory()) {
          await persistCurrentEditingState();
        }
      }
    },
    [
      confirmEditingTransitionMut,
      patchEditingTransitionCandidate,
      persistCurrentEditingState,
      setActiveSelection,
      setServerRevision,
      setStoryShots,
      utils.storyAgent.storyMaterialState,
      utils.storyAgent.storyVideoAssets,
    ]
  );

  const rejectEditingTransitionCandidate = useCallback(
    async (messageId: string) => {
      const candidate = storySpineStore
        .getState()
        .messages.find(
          item => item.id === messageId
        )?.editingTransitionCandidate;
      if (!candidate || candidate.status === "generating") return;
      patchEditingTransitionCandidate(messageId, {
        status: "rejected",
        error: undefined,
        retryable: false,
      });
      await persistCurrentEditingState();
    },
    [patchEditingTransitionCandidate, persistCurrentEditingState]
  );

  // ── 提示词片段池（从 visualCanvasItems 派生） ──
  const promptPool = selectPromptPool(storySpineStore.getState());

  const updateShotFragmentRefs = useCallback(
    (shotIndex: number, fragmentIds: string[]) => {
      setStoryShots(prev => {
        if (shotIndex < 0 || shotIndex >= prev.length) return prev;
        const next = [...prev];
        next[shotIndex] = { ...next[shotIndex], fragmentRefs: fragmentIds };
        return next;
      });
    },
    []
  );

  const removeStoryImage = useCallback((imageId: number) => {
    setStoryImages(prev => prev.filter(item => item.id !== imageId));
  }, []);

  const confirmFictionStoryCards = useCallback(() => {
    const currentIntent = storySpineStore.getState().confirmedIntent;
    if (!currentIntent || currentIntent.purpose !== "fiction") return;
    if (cards.length === 0) {
      toast.error("先生成虚构故事卡，再确认方向");
      return;
    }
    const nextIntent = confirmFictionStoryCardsForIntent(currentIntent, cards);
    setConfirmedIntent(nextIntent);
    void saveArchiveStory({
      messages,
      cards,
      scripts,
      storyShots,
      characters,
      remoteStoryId,
      title: storyTitle,
      logline: storyLogline,
      theme: storyTheme,
      arc: storyArc,
    });
    toast.success("故事卡已确认，可以生成 3-5 镜短片");
  }, [
    cards,
    characters,
    messages,
    remoteStoryId,
    saveArchiveStory,
    scripts,
    setConfirmedIntent,
    storyArc,
    storyLogline,
    storyShots,
    storyTheme,
    storyTitle,
  ]);

  const clearIntent = useCallback(() => {
    setConfirmedIntent(null);
  }, []);

  const confirmPendingIntent = useCallback(() => {
    if (pendingIntentCommitProposalId) return;
    if (pendingIntentDraft) {
      setConfirmedIntent(confirmIntentProposalDraft(pendingIntentDraft));
    }
    setPendingIntentDraft(null);
  }, [pendingIntentCommitProposalId, pendingIntentDraft]);

  const dismissPendingIntent = useCallback(() => {
    if (pendingIntentCommitProposalId) return;
    if (pendingIntentDraft?.proposal?.id) {
      rejectedIntentProposalIdsRef.current.add(pendingIntentDraft.proposal.id);
    }
    setPendingIntentDraft(null);
  }, [
    pendingIntentCommitProposalId,
    pendingIntentDraft,
    setPendingIntentDraft,
  ]);

  const beginPendingIntentCommit = useCallback((proposalId: string) => {
    const current = storySpineStore.getState();
    if (
      current.pendingIntentCommitProposalId ||
      current.pendingIntentDraft?.proposal?.id !== proposalId
    ) {
      return false;
    }
    current.setPendingIntentCommitProposalId(proposalId);
    return true;
  }, []);

  const finishPendingIntentCommit = useCallback(
    (proposalId: string, committed: boolean) => {
      const current = storySpineStore.getState();
      if (current.pendingIntentCommitProposalId !== proposalId) return;
      if (
        committed &&
        current.pendingIntentDraft?.proposal?.id === proposalId
      ) {
        current.setConfirmedIntent(
          confirmIntentProposalDraft(current.pendingIntentDraft)
        );
        current.setPendingIntentDraft(null);
      }
      current.setPendingIntentCommitProposalId(null);
    },
    []
  );

  const value = useMemo<StoryAgentContextValue>(
    () => ({
      messages,
      cards,
      scripts,
      storyShots,
      characters,
      latestScript: scripts.length > 0 ? scripts[scripts.length - 1] : null,
      isReplying,
      isGeneratingScript,
      publishing,
      publishingBuffers,
      setPublishing,
      setPublishingBuffer: setLocalPublishingBuffer,
      discardPublishingBuffer: discardLocalPublishingBuffer,
      ensureActiveStoryPersisted,
      confirmedIntent,
      setConfirmedIntent,
      clearIntent,
      pendingIntentDraft,
      pendingIntentCommitProposalId,
      confirmPendingIntent,
      dismissPendingIntent,
      beginPendingIntentCommit,
      finishPendingIntentCommit,
      confirmFictionStoryCards,
      sendMessage,
      reorderCards,
      removeCard,
      updateCardContent,
      generateScript,
      resetConversation,
      activeStoryId,
      remoteStoryId,
      saveStatus,
      lastSavedAt,
      storyList,
      isLoadingStories,
      loadStory,
      createNewStory,
      backToList,
      deleteStory: handleDeleteStory,
      renameStory,
      refreshStoryList,
      returningGreeting,
      visualCanvasItems,
      visualPreference,
      storyImages,
      removeStoryImage,
      imageProvider,
      artDirection,
      setImageProvider,
      isArtWorking,
      addVisualReference,
      refineVisualItem,
      updateVisualCanvasItem,
      removeVisualCanvasItem,
      setCharacterReferenceByUrl,
      activeSelection,
      setActiveSelection,
      clearSelection,
      sendSelectionEdit,
      confirmSelectionCandidate,
      rejectSelectionCandidate,
      rerenderSelectionImage,
      registerImageRerenderRunner,
      registerImageRegionEditRunner,
      confirmEditingTransitionCandidate,
      rejectEditingTransitionCandidate,
      proposeGapTransitionCard,
      proposeExtractedFrameTransitionCard,
      promptPool,
      updateShotFragmentRefs,
    }),
    [
      messages,
      cards,
      scripts,
      storyShots,
      characters,
      isReplying,
      isGeneratingScript,
      publishing,
      publishingBuffers,
      setPublishing,
      setLocalPublishingBuffer,
      discardLocalPublishingBuffer,
      ensureActiveStoryPersisted,
      confirmedIntent,
      clearIntent,
      pendingIntentDraft,
      pendingIntentCommitProposalId,
      confirmPendingIntent,
      dismissPendingIntent,
      beginPendingIntentCommit,
      finishPendingIntentCommit,
      confirmFictionStoryCards,
      sendMessage,
      reorderCards,
      removeCard,
      updateCardContent,
      generateScript,
      resetConversation,
      activeStoryId,
      remoteStoryId,
      saveStatus,
      lastSavedAt,
      storyList,
      isLoadingStories,
      loadStory,
      createNewStory,
      backToList,
      handleDeleteStory,
      renameStory,
      refreshStoryList,
      returningGreeting,
      visualCanvasItems,
      visualPreference,
      storyImages,
      removeStoryImage,
      imageProvider,
      artDirection,
      isArtWorking,
      addVisualReference,
      refineVisualItem,
      updateVisualCanvasItem,
      removeVisualCanvasItem,
      setCharacterReferenceByUrl,
      activeSelection,
      setActiveSelection,
      clearSelection,
      sendSelectionEdit,
      confirmSelectionCandidate,
      rejectSelectionCandidate,
      rerenderSelectionImage,
      registerImageRerenderRunner,
      registerImageRegionEditRunner,
      confirmEditingTransitionCandidate,
      rejectEditingTransitionCandidate,
      proposeGapTransitionCard,
      proposeExtractedFrameTransitionCard,
      promptPool,
      updateShotFragmentRefs,
    ]
  );

  const currentActions: StoryAgentActions = {
    setPublishing,
    setPublishingBuffer: setLocalPublishingBuffer,
    discardPublishingBuffer: discardLocalPublishingBuffer,
    ensureActiveStoryPersisted,
    setConfirmedIntent,
    clearIntent,
    confirmPendingIntent,
    dismissPendingIntent,
    beginPendingIntentCommit,
    finishPendingIntentCommit,
    confirmFictionStoryCards,
    sendMessage,
    reorderCards,
    removeCard,
    updateCardContent,
    generateScript,
    resetConversation,
    loadStory,
    createNewStory,
    backToList,
    deleteStory: handleDeleteStory,
    renameStory,
    refreshStoryList,
    setImageProvider,
    addVisualReference,
    refineVisualItem,
    updateVisualCanvasItem,
    removeVisualCanvasItem,
    setCharacterReferenceByUrl,
    setActiveSelection,
    clearSelection,
    sendSelectionEdit,
    confirmSelectionCandidate,
    rejectSelectionCandidate,
    rerenderSelectionImage,
    registerImageRerenderRunner,
    registerImageRegionEditRunner,
    confirmEditingTransitionCandidate,
    rejectEditingTransitionCandidate,
    proposeGapTransitionCard,
    proposeExtractedFrameTransitionCard,
    removeStoryImage,
    updateShotFragmentRefs,
  };
  const actionsRef = useRef<StoryAgentActions | null>(currentActions);
  actionsRef.current = currentActions;
  const stableActions = useMemo(
    () =>
      createActionFacade<StoryAgentActions>(actionsRef, storyAgentActionKeys),
    []
  );

  if (!ownsScope) return null;

  return (
    <StoryAgentActionsContext.Provider value={stableActions}>
      <StoryAgentContext.Provider value={value}>
        <div className="flex h-full min-h-0 flex-col">
          <LegacyStoryRecovery key={userId} userId={userId!}
            onImport={key => restoreLegacyDraftToCurrentAccount(key, userId!, projectId)} />
          <div className="min-h-0 flex-1">{children}</div>
        </div>
      </StoryAgentContext.Provider>
    </StoryAgentActionsContext.Provider>
  );
}

export function useStoryAgent() {
  const ctx = useContext(StoryAgentContext);
  if (!ctx)
    throw new Error("useStoryAgent must be used within StoryAgentProvider");
  return ctx;
}

export function useStoryAgentActions() {
  const ctx = useContext(StoryAgentActionsContext);
  if (!ctx)
    throw new Error(
      "useStoryAgentActions must be used within StoryAgentProvider"
    );
  return ctx;
}
