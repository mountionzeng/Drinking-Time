import { focusFeedbackQuote, isFeedbackQuote } from "@/features/storyAgent/timelineFeedbackLocation";
import { videoAcknowledgement, wordTimingCommand } from "@/features/storyAgent/commandConversation";
import { parseDialogueVisualSync } from "@shared/dialogueVisualSync";
import { ExportButton } from "@/features/creationEditor/ExportTimelineButton";
import type { WechatMailboxReceiptValue } from "@/features/storyMailbox/WechatMailboxReceipt";
import { hasPendingStudioDraft } from "@/features/storyAgent/studioDraftState";
import { useDesktopWritingSession } from "@/features/writingCompanion/desktopWritingSession";
import { startsCreativeConversation } from "@shared/creativeConversation";
import type { WorkFormat } from "@shared/workFormatIntent";
import { resolveBookSourceFocus, type BookSourceCell, type BookSourceFocus } from "@/features/bookVideo/bookSourceField";
import { defaultManuscriptChapter } from "@/features/publishingAlbum/workingManuscripts";
import { prepareMountedBook } from "@/features/bookVideo/bookPreparation";
import { openReading, selectedBookVersion, selectedReading, selectedVideoVersion } from "@/features/publishingDraft/readingTrialSelection";
import { useStudioAssistant } from "@/features/storyAgent/useStudioAssistant";
import type { StudioUiContext, StudioUiAction } from "@shared/studioAssistant";
import { useUiLanguage } from "@/features/uiLanguage/UiLanguage";
import { StoryMailbox } from "@/features/storyMailbox/StoryMailbox";
import { OPEN_STORY_MAILBOX } from "@shared/storyMailbox";
import { Mail } from "lucide-react";
import { useWarehouseFileChat } from "@/features/storyAgent/useWarehouseFileChat";
import { useVisualUnderstandingChat } from "@/features/storyAgent/useVisualUnderstandingChat";
import { useFrameRegionReviewChat } from "@/features/storyAgent/useFrameRegionReviewChat";
import { ReviewedVideoDialog } from "@/features/storyAgent/views/ReviewedVideoDialog";
import { OPEN_SHOT_WAREHOUSE } from "@/features/creationEditor/warehouseShotMedia";
import { useWarehouseRenderActivity } from "@/features/creationEditor/useWarehouseRenderActivity";
import type { WarehouseRenderJob } from "@/features/creationEditor/warehouseRenderActivity";
import { SHOT_CHAT_FOCUS_EVENT } from "@/features/storyAgent/shotChatFocus";
import { browserStoryViewStorage, readStoryView, saveStoryView } from "./storyWorkspacePreference";
import { useImageRevisionChat } from "@/features/storyAgent/useImageRevisionChat";
import { useColorTransferChat } from "@/features/storyAgent/useColorTransferChat";
import { parseSoundChat } from "@shared/soundChat";
import {
  parseGapFillIntent,
  parseShotPaceEdit,
  parseTimestampBridgeEdit,
} from "@shared/timelineChatIntents";
import {
  clearPendingSfxGenQuote,
  getPendingSfxGenQuote,
  handleSfxGenChat,
  isSfxGenCancel,
  isSfxGenConfirm,
} from "@/features/creationEditor/timelineMedia/sfxRegenChatStore";
import {
  clearPendingMusicRegenQuote,
  clearPendingNarrationRegenQuote,
  getPendingMusicRegenQuote,
  getPendingNarrationRegenQuote,
  handleMusicRegenChat,
  handleWholeFilmNarrationChat,
  isMusicRegenCancel,
  isMusicRegenConfirm,
  isNarrationRegenConfirm,
  setPendingNarrationRegenQuote,
} from "@/features/creationEditor/timelineMedia/musicRegenChatStore";
import { awaitMediaTask } from "@/lib/mediaTaskPolling";
import { runVisualProductionChat } from "@/features/storyAgent/visualProductionChatBridge";
import { useArtPreviewChat } from "@/features/storyAgent/useArtPreviewChat";
import { runSoundChat } from "@/features/creationEditor/timelineMedia/soundChatBridge";
import { BOOK_NARRATION_OPEN } from "@/features/publishingAlbum/BookSoundMenu";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { BOOK_MUSIC_OPEN } from "@/features/publishingAlbum/BookMusicInsert";
import { useBookModuleActions } from '@/features/publishingAlbum/bookModuleActions';
import { StoryActivityTracker } from "@/features/memorySpace/StoryActivityTracker";
import { DesktopMemorySpace } from "@/features/memorySpace/DesktopMemorySpace";
import { DesktopStoryMenuContext } from "@/app/shell/DesktopStoryMenuContext";
/**
 * EditingStudioPage — 剪辑工作室（聊天驱动剪辑，ChatCut 式交互）。
 * 左：聊聊创作对话（StoryAgentChat；未打开故事时显示故事列表）
 * 右：故事版镜头 + 动态预览 + 多轨时间轴（共享同一套镜头数据）
 * 复用工作区同一套 Provider 栈与面板组件，只是一个专注剪辑的组合视图。
 */
import {
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { toast } from "sonner";
import TopBar from "@/app/shell/TopBar";
import MemoryWarehouse from "@/features/memoryWarehouse/MemoryWarehouse";
import { OPEN_MEMORY_WAREHOUSE } from "@/features/memoryWarehouse/memoryWarehouseEvents";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useProjectData } from "@/features/analysis/hooks/useProjectData";
import type { StoryPanel } from "@/features/analysis/storyPanels";
import { CreationEditorProvider } from "@/features/creationEditor/CreationEditorContext";
import AnimaticPanel from "@/features/creationEditor/views/AnimaticPanel";
import { VideoVersionHistory } from "@/features/creationEditor/VideoVersionHistory";
import { BookVideoWorkspace, BookVideoWorkspaceProvider, openVideoEditingEvent, openVideoStoryboardEvent, useBookVideoWorkspace } from "@/features/bookVideo/BookVideoWorkspace";
import EditingNleWorkspace from "@/features/creationEditor/views/EditingNleWorkspace";
import MaterialWarehousePanel from "@/features/creationEditor/views/MaterialWarehousePanel";
import { PaneSeamResizer, clampPaneWidth } from "@/components/ui/pane-seam-resizer";
import { ThumbnailPreviewScope } from "@/components/ui/thumbnail-preview";
import {filmShotFocusEvent,visibleFilmShot,type FilmShotFocus} from "@/features/publishingAlbum/bookFilmFocus";
import { useBookWarehouse } from "@/features/creationEditor/bookWarehouse";
import PromptTablePanel from "@/features/creationEditor/views/PromptTablePanel";
import {
  parseLocalEditingChatCommand,
  shouldDeferStoryboardImageCommand,
} from "@/features/creationEditor/editingChatCommands";
import {
  executeTimelineUndo,
  recordTimelineUndoSnapshot,
} from "@/features/creationEditor/timelineUndoStore";
import BeverageAmbience from "@/features/nayin/views/BeverageAmbience";
import WatercolorClickBloom from "@/features/nayin/views/WatercolorClickBloom";
import WatercolorScrollInk from "@/features/nayin/views/WatercolorScrollInk";
import {
  StoryAgentProvider,
  useStoryAgent,
  useStoryAgentActions,
} from "@/features/storyAgent/StoryAgentContext";
import {
  storySpineStore,
  useStorySpine,
} from "@/features/storyAgent/spine/storySpine";
import {
  useActiveStoryId,
  useConfirmedIntent,
} from "@/features/storyAgent/spine/selectors";
import StoryAgentChat from "@/features/storyAgent/views/StoryAgentChat";
import { filterUnsavedPublishingBuffers } from "@/features/storyAgent/storyAgentPersistence";
import { buildCapabilityIntent } from "@/features/storyAgent/views/StoryCapabilityMenu";
import StoryCardsBoard from "@/features/storyAgent/views/StoryCardsBoard";
import StoryListView from "@/features/storyAgent/views/StoryListView";
import StoryboardPanel from "@/features/storyAgent/views/StoryboardPanel";
import {
  shouldRouteWorkspaceForStoryTransition,
  workspaceForStoryStage,
} from "@/features/storyAgent/recentStoryEntry";
import type { VideoClipEditorTarget } from "@/features/creationEditor/videoClipEditorModel";
import { trpc } from "@/lib/trpc";
import { useShareBackNotices } from "@/features/sharing/useShareBackNotices";
import type { SelectionContext } from "@shared/selectionContext";
import { editingCapabilityReply } from "@shared/editingActionCapabilities";
import DailyLetterWelcome from "@/features/analysis/views/DailyLetterWelcome";
import { useAuth } from "@/_core/hooks/useAuth";
import { useNayin } from "@/features/nayin/NayinContext";
import PublishingDraftWorkspace from "@/features/publishingDraft/PublishingDraftWorkspace";
import { STUDIO_CREATE_EVENT, type StudioCreateRequest } from "@/features/publishingDraft/StudioCreateMenu";
import { readStudioCreateHandoff, clearStudioCreateHandoff } from "@/features/publishingDraft/studioCreateHandoff";
import StudioTour from "@/features/studioTour/StudioTour";
import { STUDIO_TOUR_REPLAY_EVENT } from "@/features/studioTour/studioTourStorage";
import {
  STUDIO_WORKSPACE_OPTIONS,
  isStoryPanelWorkspace,
  resolveStudioInteractionMode,
  resolveTimelineCommandStoryId,
  shouldSettleStoryOpenRequest,
  type StudioInteractionMode,
  type StudioWorkspace,
} from "./editingStudioWorkspace";

function StoryPanelWorkspace({
  workspace,
  onEditVideo,
}: {
  workspace: StoryPanel;
  onEditVideo: (target: VideoClipEditorTarget) => void;
}) {
  switch (workspace) {
    case "materialWarehouse":
      return <MaterialWarehousePanel />;
    case "storyboard":
      return <StoryboardPanel onEditVideo={onEditVideo} />;
    case "animatic":
      return <AnimaticPanel />;
    case "promptTable":
      return <PromptTablePanel />;
    case "storyCards":
      return <StoryCardsBoard />;
  }
}

function useSharedVideoStoryboard(hasBookStoryboard: boolean) {
  const video = useBookVideoWorkspace();
  if (!hasBookStoryboard || !video) return false;
  return video.view === "plan" ? !video.reviewRequested : video.viewingVideoSnapshot;
}

function StudioStoryboardChat({ hasBookStoryboard, ...props }: ComponentProps<typeof StoryAgentChat> & { hasBookStoryboard: boolean }) {
  const inBookStoryboard = useSharedVideoStoryboard(hasBookStoryboard);
  return <StoryAgentChat {...props} workspaceContext={inBookStoryboard ? "book" : props.workspaceContext} />;
}

function StudioWarehouse({ storyId, accountId, workspace, hasBookStoryboard, ...props }: ComponentProps<typeof MaterialWarehousePanel> & {
  storyId: number;
  accountId?: number;
  workspace: StudioWorkspace;
  hasBookStoryboard: boolean;
}) {
  const videoStoryboard = useSharedVideoStoryboard(hasBookStoryboard);
  const filmBook=Boolean(props.focus?.bookShot);
  const bookWarehouse = useBookWarehouse(storyId, workspace === "publishing" || videoStoryboard || filmBook ? accountId : undefined, videoStoryboard || filmBook);
  return <MaterialWarehousePanel {...props}
    key={`${storyId}:${bookWarehouse?.edition ?? (workspace === "editing" ? "video" : "default")}`}
    bookWarehouse={bookWarehouse}
    videoActions={workspace === "editing" && !videoStoryboard}
    insertIntoLayout={workspace === "images"}
  />;
}

function EditingStudioBody({
  onEditBookSource,
  onSelectWorkFormat,
  accountMemoriesOpen,
  onAccountMemoriesOpenChange,
  workspace,
  interactionMode,
  onWorkspaceChange,
  materialVisible,
  onMaterialVisibleChange,
  pendingStoryRequestId,
}: {
  onSelectWorkFormat: (format: WorkFormat, storyId: number) => Promise<boolean>;
  onEditBookSource: (cell: BookSourceCell) => Promise<BookSourceFocus | undefined>;
  accountMemoriesOpen: boolean;
  onAccountMemoriesOpenChange: (open: boolean) => void;
  workspace: StudioWorkspace;
  interactionMode: StudioInteractionMode;
  onWorkspaceChange: (workspace: StudioWorkspace) => void;
  materialVisible: boolean;
  onMaterialVisibleChange: (visible: boolean) => void;
  pendingStoryRequestId: number | null;
}) {
  const _ui = useDesktopUiText();
  const activeStoryId = useActiveStoryId();
  const storyShotCount = useStorySpine(state => state.storyShots.length);
  const { publishingBuffers } = useStoryAgent();
  const {
    backToList,
    createNewStory,
    discardPublishingBuffer,
    loadStory,
    setConfirmedIntent,
  } = useStoryAgentActions();
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const [chatWidth, setChatWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem("dt:editing-chat-column-width-v1"));
      return Number.isFinite(saved) && saved > 0 ? clampPaneWidth(saved, 260, 560) : 340;
    } catch {
      return 340;
    }
  });
  const [chatResizing, setChatResizing] = useState(false);
  const chatColumnRef = useRef<HTMLDivElement | null>(null);
  const chatWidthStartRef = useRef(340);
  type WarehouseFocus = { storyId: number; bookShot?:FilmShotFocus; groupId: string | null; takeId?: number; tab?: "images" | "videos" | "music"; bookPicture?:WarehouseRenderJob["bookPicture"] };
  const [previewFocus, setPreviewFocus] = useState<WarehouseFocus>();
  const [requestedFocus, setRequestedFocus] = useState<WarehouseFocus>();
  const [filmFocus,setFilmFocus]=useState<WarehouseFocus>();
  useEffect(()=>{
    setFilmFocus(undefined);
    const focus=(event:Event)=>{
      const target=(event as CustomEvent<FilmShotFocus>).detail;
      if(target?.storyId!==activeStoryId) return;
      setFilmFocus(current=>!target.open && current?.bookShot?.chapterId===target.chapterId && current.bookShot.moduleId===target.moduleId ? current :
        {storyId:target.storyId,groupId:null,bookShot:target});
      setRequestedFocus(undefined);
      if(target.open) onMaterialVisibleChange(true);
    };
    window.addEventListener(filmShotFocusEvent,focus);
    return ()=>window.removeEventListener(filmShotFocusEvent,focus);
  },[activeStoryId,workspace]);
  const followPreview = useCallback((storyId: number, groupId: string | null) => {
    if(groupId) setFilmFocus(undefined);
    setPreviewFocus({ storyId, groupId });
    setRequestedFocus(current => current?.storyId === storyId && current.takeId ? current : undefined);
  }, []);
  useEffect(() => {
    if (!materialVisible) setRequestedFocus(undefined);
  }, [materialVisible]);
  useEffect(()=>{
    if(!materialVisible || !activeStoryId || requestedFocus || previewFocus?.groupId || filmFocus?.storyId===activeStoryId) return;
    const target=visibleFilmShot(activeStoryId);
    if(target) setFilmFocus({storyId:activeStoryId,groupId:null,bookShot:target});
  },[materialVisible,activeStoryId]);
  const warehouseFocus = requestedFocus?.storyId === activeStoryId ? requestedFocus : filmFocus?.storyId===activeStoryId ? filmFocus : previewFocus;
  const openTimelineTake = (storyId: number, takeId: number) => {
    if (activeStoryId !== storyId) return;
    setRequestedFocus({storyId,groupId:null,tab:"videos",takeId});
    onWorkspaceChange("editing");
    onMaterialVisibleChange(true);
  };
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ storyId: number; stableShotId?: string; groupId?: string }>).detail;
      if (workspace !== "editing" || detail?.storyId !== activeStoryId) return;
      const id = detail.groupId ?? detail.stableShotId;
      if (!id) return;
      setRequestedFocus({ storyId: detail.storyId, groupId: id });
      onMaterialVisibleChange(true);
    };
    window.addEventListener(SHOT_CHAT_FOCUS_EVENT, open);
    window.addEventListener(OPEN_SHOT_WAREHOUSE, open);
    return () => { window.removeEventListener(SHOT_CHAT_FOCUS_EVENT, open); window.removeEventListener(OPEN_SHOT_WAREHOUSE, open); };
  }, [activeStoryId, workspace, onMaterialVisibleChange]);

  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ storyId: number }>).detail;
      if (detail?.storyId === activeStoryId) setChatCollapsed(false);
    };
    window.addEventListener(SHOT_CHAT_FOCUS_EVENT, open);
    return () => window.removeEventListener(SHOT_CHAT_FOCUS_EVENT, open);
  }, [activeStoryId]);
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ storyId?: number; focusComposer?: boolean }>).detail;
      if (detail?.storyId === activeStoryId && detail.focusComposer) setChatCollapsed(false);
    };
    window.addEventListener("dt:open-creation-chat", open);
    return () => window.removeEventListener("dt:open-creation-chat", open);
  }, [activeStoryId]);
  const [videoStartHost, setVideoStartHost] = useState<HTMLDivElement | null>(null);
  const [createRequest, setCreateRequest] = useState<StudioCreateRequest | null>(null);
  const { user: creationUser } = useAuth();
  const chaptersEnabled = trpc.chapters.enabled.useQuery(undefined, { retry: false, refetchOnWindowFocus: false });
  const checkBookStoryboard = Boolean(activeStoryId && activeStoryId > 0 && chaptersEnabled.data?.enabled);
  const bookStoryboard = trpc.chapters.list.useQuery({ storyId: activeStoryId ?? 0, kind: "storyboard" }, {
    enabled: checkBookStoryboard,
  });
  const manuscriptVersions = trpc.bookWorkflow.get.useQuery({ storyId: activeStoryId ?? 0 }, {
    enabled: checkBookStoryboard && workspace === "editing" && !bookStoryboard.data?.length,
  });
  const entryParams = new URLSearchParams(window.location.search);
  const emptyStoryboard = !storyShotCount && entryParams.get("storyId") === String(activeStoryId) && entryParams.get("view") === "video";
  const hasBookStoryboard = checkBookStoryboard && Boolean(emptyStoryboard || bookStoryboard.data?.length ||
    manuscriptVersions.data?.state.versions.some(version => version.kind === "storyboard") ||
    manuscriptVersions.data?.state.conversions.some(draft => draft.target === "storyboard" && draft.status === "review" && draft.chapters?.length));
  const renderJobs = useWarehouseRenderActivity(creationUser?.id, activeStoryId, job => {
    if (job.storyId !== activeStoryId || job.bookPicture && workspace !== "publishing" || requestedFocus?.takeId) return;
    setRequestedFocus({ storyId: job.storyId, groupId: job.shotId ?? null, bookPicture:job.bookPicture,
      tab: job.shotId ? undefined : job.kind === "audio" ? "music" : job.kind === "video" ? "videos" : "images" });
    onMaterialVisibleChange(true);
  });
  const handoffId = useRef(new URLSearchParams(window.location.search).get("createRequest"));
  const handoffStarted = useRef(false);
  const [incomingCreate, setIncomingCreate] = useState<StudioCreateRequest | null>(null);
  useEffect(() => {
    const id = handoffId.current;
    if (!id || !creationUser || handoffStarted.current) return;
    handoffStarted.current = true;
    const request = readStudioCreateHandoff(sessionStorage, id, creationUser.id);
    if (!request) {
      toast.error("制作请求已过期，请返回手机聊天重新选择。");
      return;
    }
    // StoryAgentProvider owns cold-entry story loading via the storyId URL.
    // Do not race its account hydration with an early loadStory() call.
    setIncomingCreate(request);
  }, [creationUser]);
  useEffect(() => { setCreateRequest(null); }, [activeStoryId]);
  useEffect(() => {
    if (!incomingCreate || incomingCreate.storyId !== activeStoryId) return;
    setCreateRequest(incomingCreate);
    onWorkspaceChange(incomingCreate.kind === "video" ? "publishing" : "editing");
    clearStudioCreateHandoff(sessionStorage, incomingCreate.id);
    setIncomingCreate(null);
  }, [incomingCreate, activeStoryId, onWorkspaceChange]);
  useEffect(() => {
    const create = (event: Event) => {
      const request = (event as CustomEvent<StudioCreateRequest>).detail;
      if (!request || request.storyId !== activeStoryId) return;
      setChatCollapsed(false);
      const modules = useBookModuleActions.getState().session;
      if (request.kind === 'image' && !request.warehouseImage && workspace === 'publishing' && modules?.storyId === activeStoryId && modules.composeImage) {
        void modules.composeImage(request.instruction).catch(e => toast.error(e instanceof Error ? e.message : '未能整理素材'));
        return;
      }
      if (request.kind === "music" && workspace === "publishing") {
        window.dispatchEvent(new CustomEvent(BOOK_MUSIC_OPEN, {detail:request})); return;
      }
      setCreateRequest(request);
      if (request.kind !== "video" && !(request.warehouseImage && workspace === "publishing")) {
        onWorkspaceChange(request.kind === "image" || request.kind === "layout" ? "images" : "editing");
      }
    };
    window.addEventListener(STUDIO_CREATE_EVENT, create);
    return () => window.removeEventListener(STUDIO_CREATE_EVENT, create);
  }, [activeStoryId, onWorkspaceChange, workspace]);
  const [pendingStoryAction, setPendingStoryAction] = useState<
    "back" | "new" | null
  >(null);
  const [videoEditorHandoffTarget, setVideoEditorHandoffTarget] =
    useState<VideoClipEditorTarget | null>(null);
  const previousStoryIdRef = useRef<number | null>(null);
  const restoredWorkspaceScope = useRef<string | null>(null);
  const hasEnteredStoryRef = useRef(false);
  const creationFlowOrigin = useRef<StudioWorkspace | null>(null);
  const savedPublishing = useStorySpine(state => state.publishing);
  const dirtyBuffers = filterUnsavedPublishingBuffers(
    publishingBuffers,
    activeStoryId,
    savedPublishing
  );

  useEffect(() => {
    creationFlowOrigin.current = null;
  }, [activeStoryId]);
  useEffect(() => {
    const navigate = (event: Event) => {
      const detail = (event as CustomEvent<{ storyId: number; target: string }>)
        .detail;
      if (detail?.storyId !== activeStoryId) return;
      if (detail.target === "origin") {
        if (creationFlowOrigin.current)
          onWorkspaceChange(creationFlowOrigin.current);
        creationFlowOrigin.current = null;
        return;
      }
      if (
        !["memory", "publishing", "images", "storyboard", "editing"].includes(
          detail.target
        )
      )
        return;
      creationFlowOrigin.current ??= workspace;
      setChatCollapsed(false);
      onWorkspaceChange(
        detail.target === "memory"
          ? "publishing"
          : (detail.target as StudioWorkspace)
      );
      if (detail.target === "memory")
        window.dispatchEvent(new Event(OPEN_MEMORY_WAREHOUSE));
    };
    window.addEventListener("dt:creation-flow-focus", navigate);
    return () => window.removeEventListener("dt:creation-flow-focus", navigate);
  }, [activeStoryId, workspace, onWorkspaceChange]);

  useEffect(() => {
    const previousStoryId = previousStoryIdRef.current;
    previousStoryIdRef.current = activeStoryId;
    const initialEntry = !hasEnteredStoryRef.current && activeStoryId !== null;
    if (activeStoryId !== null) hasEnteredStoryRef.current = true;
    const scope = creationUser?.id && activeStoryId && activeStoryId > 0
      ? `${creationUser.id}:${activeStoryId}` : null;
    const needsRestore = scope !== null && scope !== restoredWorkspaceScope.current;
    if (scope) restoredWorkspaceScope.current = scope;
    else if (activeStoryId === null) restoredWorkspaceScope.current = null;
    const entry = new URLSearchParams(window.location.search);
    if (previousStoryId && activeStoryId !== previousStoryId && entry.has("chapterId") &&
      Number(entry.get("storyId")) === previousStoryId) {
      window.history.replaceState(null, "", "/editing");
    }
    const explicitChapterInbox = (initialEntry || (previousStoryId === activeStoryId && needsRestore)) &&
      entry.get("chapterInbox") === "1";
    if (initialEntry && !explicitChapterInbox && Number(entry.get("storyId")) === activeStoryId &&
      (/^[1-9]\d*$/u.test(entry.get("chapterId") ?? "") || entry.get("view") === "video")) {
      onWorkspaceChange(entry.get("view") === "video" ? "editing" : "publishing");
      return;
    }
    const savedView = activeStoryId !== null && !explicitChapterInbox
      ? readStoryView(browserStoryViewStorage(), creationUser?.id, activeStoryId, "workspace") : null;
    if (savedView && needsRestore && previousStoryId !== -1) {
      onWorkspaceChange(savedView);
      return;
    }
    if (
      !shouldRouteWorkspaceForStoryTransition(previousStoryId, activeStoryId, {
        initialEntry,
      })
    )
      return;
    onWorkspaceChange(workspaceForStoryStage(storyShotCount));
  }, [activeStoryId, creationUser?.id, onWorkspaceChange, storyShotCount]);

  useEffect(() => {
    const startDailyThoughtConversation = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          message?: string;
          mode?: "visual" | "letter";
        }>
      ).detail;
      const message = detail?.message?.trim();
      if (!message || (detail.mode !== "visual" && detail.mode !== "letter")) {
        return;
      }

      createNewStory();
      setConfirmedIntent(buildCapabilityIntent("personal_memory"));
      setChatCollapsed(false);
      onWorkspaceChange("storyboard");

      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent("dt:open-creation-chat", {
            detail: {
              draftMessage: message,
              autoSubmit: true,
            },
          })
        );
      }, 0);
    };

    window.addEventListener(
      "dt:start-daily-thought-conversation",
      startDailyThoughtConversation
    );
    return () =>
      window.removeEventListener(
        "dt:start-daily-thought-conversation",
        startDailyThoughtConversation
      );
  }, [createNewStory, onWorkspaceChange, setConfirmedIntent]);

  useEffect(() => {
    const openDailyLetterStory = (event: Event) => {
      const detail = (
        event as CustomEvent<{ storyId?: number; requestId?: number }>
      ).detail;
      const storyId = detail?.storyId;
      if (!storyId) return;
      setChatCollapsed(false);
      void loadStory(storyId).finally(() => {
        window.dispatchEvent(
          new CustomEvent("dt:story-open-settled", {
            detail: { storyId, requestId: detail?.requestId },
          })
        );
      });
    };
    // 日签和顶栏 Logo 菜单都从这里进某篇故事。TopBar 渲染在 StoryAgentProvider
    // 外面（拿不到 loadStory），所以走 window 事件跨过这层边界。
    window.addEventListener("dt:open-daily-letter-story", openDailyLetterStory);
    window.addEventListener("dt:open-story", openDailyLetterStory);
    const onRefreshStorySilent = (event: Event) => {
      const targetId = (event as CustomEvent<{ storyId?: number }>).detail?.storyId;
      if (typeof targetId === "number" && targetId > 0) {
        void loadStory(targetId, { silent: true, expectedActiveStoryId: targetId }).catch(() => undefined);
      }
    };
    window.addEventListener("dt:refresh-story-silent", onRefreshStorySilent);
    return () => {
      window.removeEventListener(
        "dt:open-daily-letter-story",
        openDailyLetterStory
      );
      window.removeEventListener("dt:open-story", openDailyLetterStory);
      window.removeEventListener("dt:refresh-story-silent", onRefreshStorySilent);
    };
  }, [loadStory]);

  const runStoryAction = (action: "back" | "new") => {
    if (action === "back") backToList();
    else createNewStory();
  };

  const requestStoryAction = (action: "back" | "new") => {
    if (dirtyBuffers.length > 0) {
      setPendingStoryAction(action);
      return;
    }
    runStoryAction(action);
  };

  useEffect(() => {
    const onStoryMenuAction = (event: Event) => {
      const action = (event as CustomEvent<{ action?: "back" | "new" }>).detail
        ?.action;
      if (action !== "back" && action !== "new") return;
      requestStoryAction(action);
    };
    window.addEventListener("dt:story-menu-action", onStoryMenuAction);
    return () =>
      window.removeEventListener("dt:story-menu-action", onStoryMenuAction);
  });

  const leaveWithDrafts = () => {
    if (!pendingStoryAction) return;
    const action = pendingStoryAction;
    setPendingStoryAction(null);
    runStoryAction(action);
  };

  const discardAndLeave = () => {
    if (!pendingStoryAction || activeStoryId == null) return;
    for (const buffer of dirtyBuffers) {
      discardPublishingBuffer(activeStoryId, buffer.platform);
    }
    leaveWithDrafts();
  };

  useEffect(() => {
    setVideoEditorHandoffTarget(null);
  }, [activeStoryId]);

  const openStoryboardVideoEditor = useCallback(
    (target: VideoClipEditorTarget) => {
      setVideoEditorHandoffTarget(target);
      onWorkspaceChange("editing");
    },
    [onWorkspaceChange]
  );

  return (
    <BookVideoWorkspaceProvider key={`${creationUser?.id}:${activeStoryId}`} storyId={activeStoryId} userId={creationUser?.id}
      onEditSource={onEditBookSource}
      onOpen={() => onWorkspaceChange("editing")} onDiscuss={() => setChatCollapsed(false)}>
    <CreationEditorProvider activeStoryId={activeStoryId}>
      <StoryActivityTracker storyId={activeStoryId} userId={creationUser?.id ?? null} enabled={!accountMemoriesOpen} />
      <DesktopMemorySpace open={accountMemoriesOpen} onOpenChange={onAccountMemoriesOpenChange} onOpenWriting={() => onWorkspaceChange("publishing")} />
      <MemoryWarehouse onOpenWriting={() => onWorkspaceChange("publishing")} />
      <ThumbnailPreviewScope key={activeStoryId} data-story-activity={activeStoryId} className="flex h-full min-h-0">
        {/* 左：聊聊创作对话（与工作区同一折叠交互） */}
        <div
          ref={chatColumnRef}
          data-tour="chat-column"
          className={`workspace-chat-column relative h-full shrink-0 overflow-hidden ${chatResizing ? "" : "transition-[width] duration-200"}`}
          style={{
            width: chatCollapsed ? 48 : `min(${chatWidth}px, 48vw)`,
          }}
        >
          <div className="absolute right-2 top-2 z-20 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setChatCollapsed(value => !value)}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background/90 text-muted-foreground shadow-sm backdrop-blur transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35"
              aria-label={chatCollapsed ? _ui("展开聊聊") : _ui("折叠聊聊")}
              title={chatCollapsed ? _ui("展开聊聊") : _ui("折叠聊聊")}
            >
              {chatCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>
          <div
            className={`h-full ${
              chatCollapsed ? "invisible pointer-events-none" : ""
            }`}
            aria-hidden={chatCollapsed}
          >
            {activeStoryId !== null ? (
              <StudioStoryboardChat
                onSelectWorkFormat={onSelectWorkFormat}
                hasBookStoryboard={workspace === "editing" && hasBookStoryboard}
                videoStartHost={workspace === "editing" ? setVideoStartHost : undefined}
                showCreationActions
                showHeader={false}
                workspaceContext={workspace === "publishing" || workspace === "images" ? "book" : "video"}
                interactionMode={interactionMode}
                onPlaceTimelineTake={openTimelineTake}
                onOpenPublishingWorkspace={() =>
                  onWorkspaceChange("publishing")
                }
              />
            ) : (
              <StoryListView />
            )}
          </div>
        </div>
        <PaneSeamResizer
          leftPaneRef={chatColumnRef}
          className="workspace-chat-paper-seam"
          ariaLabel={_ui("调整聊聊与工作区宽度，或上下拖动滚动聊天")}
          title={_ui("左右拖动调整宽度，上下拖动滑块滚动")}
          disabled={chatCollapsed}
          onResizeStart={() => {
            chatWidthStartRef.current = chatColumnRef.current?.getBoundingClientRect().width ?? chatWidth;
            setChatResizing(true);
          }}
          onResizeDelta={deltaX => {
            const maxW = Math.max(260, Math.min(560, Math.floor(window.innerWidth * 0.48)));
            setChatWidth(clampPaneWidth(chatWidthStartRef.current + deltaX, 260, maxW));
          }}
          onResizeEnd={() => {
            setChatResizing(false);
            try {
              const next = chatColumnRef.current ? Math.round(chatColumnRef.current.getBoundingClientRect().width) : chatWidth;
              localStorage.setItem("dt:editing-chat-column-width-v1", String(clampPaneWidth(next, 260, 560)));
            } catch {}
          }}
          onResizeStep={dir => {
            const maxW = Math.max(260, Math.min(560, Math.floor(window.innerWidth * 0.48)));
            setChatWidth(prev => {
              const next = clampPaneWidth(prev + dir * 20, 260, maxW);
              try { localStorage.setItem("dt:editing-chat-column-width-v1", String(next)); } catch {}
              return next;
            });
          }}
        />

        {/* 右：文字稿、五个故事面板与剪辑台共享同一 Story。 */}
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <BookVideoWorkspace
            active={workspace === "editing" && activeStoryId !== null}
            editionScope={activeStoryId && creationUser ? { storyId: activeStoryId, accountId: creationUser.id } : undefined}
            hasBookStoryboard={hasBookStoryboard}
            book={showingStoryboard => {
              const active = showingStoryboard || workspace === "publishing" || workspace === "images";
              return <div
                id={workspace === "images" ? "studio-images-workspace" : "publishing-draft-workspace"}
                className="min-h-0 flex-1"
                hidden={!active}
              >
                <PublishingDraftWorkspace
                  createRequest={createRequest?.kind !== "music" ? createRequest : null}
                  onCreateRequestHandled={() => setCreateRequest(null)}
                  active={active}
                  view={workspace === "images" ? "images" : "text"}
                  storyboardOnly={showingStoryboard}
                  onOpenWriting={() => onWorkspaceChange("publishing")}
                  onOpenImages={() => onWorkspaceChange("images")}
                  onContinueToVideo={() => {
                    window.dispatchEvent(new CustomEvent("dt:creation-flow-focus", { detail: { storyId: activeStoryId, target: "editing" } }));
                    onWorkspaceChange("editing");
                  }}
                />
              </div>;
            }}
            preferEditing={Boolean(videoEditorHandoffTarget || createRequest?.kind === "music" || warehouseFocus?.takeId)}
            toolbar={activeStoryId !== null && <>
              <VideoVersionHistory key={activeStoryId} storyId={activeStoryId} disabled={pendingStoryRequestId !== null} />
              <ExportButton storyId={activeStoryId} pendingStoryRequestId={pendingStoryRequestId} />
            </>}
            editor={(presentation, suspended) => <EditingNleWorkspace
              presentation={presentation}
              suspended={suspended}
              onPreviewShotChange={followPreview}
              videoStartHost={workspace === "editing" ? videoStartHost : null}
              onOpenBook={() => onWorkspaceChange("publishing")}
              musicRequest={createRequest?.kind === "music" ? createRequest : null}
              onMusicRequestHandled={() => setCreateRequest(null)}
              videoEditorHandoffTarget={videoEditorHandoffTarget}
              onVideoEditorHandoffHandled={() => setVideoEditorHandoffTarget(null)}
            />}
          />
          {workspace === "publishing" ||
          workspace === "images" || (workspace === "editing" && activeStoryId !== null) ? null : activeStoryId !== null ? (
            <div
              id={`studio-${workspace}-workspace`}
              className="flex h-full min-h-0 flex-col overflow-hidden"
              data-story-panel={workspace}
              aria-label={
                _ui(STUDIO_WORKSPACE_OPTIONS.find(option => option.id === workspace)
                  ?.label ?? "")
              }
            >
              <div className="relative min-h-0 flex-1 overflow-hidden">
                {isStoryPanelWorkspace(workspace) ? (
                  <StoryPanelWorkspace
                    workspace={workspace}
                    onEditVideo={openStoryboardVideoEditor}
                  />
                ) : null}
              </div>

            </div>
          ) : (
            <div
              className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground"
              aria-label={_ui("未选择故事")}
            >
              {_ui("从左侧打开一个故事，预览播放器和时间轴会显示在这里； 直接在对话里说想怎么剪，聊聊会帮你动手。")}</div>
          )}
          </div>
          {materialVisible && pendingStoryRequestId === null && (
            activeStoryId !== null ? <StudioWarehouse
              storyId={activeStoryId} accountId={creationUser?.id} workspace={workspace}
              hasBookStoryboard={workspace === "editing" && hasBookStoryboard}
              variant="drawer"
              focus={(workspace === "editing" || workspace === "publishing" && (warehouseFocus?.bookPicture || warehouseFocus?.bookShot)) && warehouseFocus?.storyId === activeStoryId ? warehouseFocus : undefined}
              renderJobs={renderJobs}
              onClose={() => onMaterialVisibleChange(false)} />
            : <section id="editing-material-warehouse" aria-label={_ui("素材仓库抽屉")} className="flex min-h-32 items-center justify-between gap-3 border-t p-4 text-sm text-muted-foreground">
                <span>{_ui("先打开一个故事，就能使用它的图片、视频和资产。")}</span>
                <button type="button" onClick={() => onMaterialVisibleChange(false)}>{_ui("收起仓库")}</button>
              </section>
          )}
        </div>
      </ThumbnailPreviewScope>
      <Dialog
        open={pendingStoryAction !== null}
        onOpenChange={open => !open && setPendingStoryAction(null)}
      >
        <DialogContent showCloseButton>
          <DialogHeader>
            <DialogTitle>{_ui("这篇文字稿还有未应用修改")}</DialogTitle>
            <DialogDescription>
              {_ui("你的文字仍安全保存在当前故事的本地缓冲区，不会带到下一个故事。")}</DialogDescription>
          </DialogHeader>
          <p className="text-xs leading-5 text-muted-foreground">
            {_ui("回到文字稿可以先点“应用修改”；也可以保留草稿稍后处理，或明确丢弃这些修改后离开。")}</p>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setPendingStoryAction(null)}
              className="h-9 rounded-md px-3 text-xs text-muted-foreground hover:text-foreground"
            >
              {_ui("留在这里")}</button>
            <button
              type="button"
              onClick={discardAndLeave}
              className="h-9 rounded-md border px-3 text-xs text-rose-700"
            >
              {_ui("丢弃修改并离开")}</button>
            <button
              type="button"
              onClick={leaveWithDrafts}
              className="h-9 rounded-md px-3 text-xs font-medium text-background"
              style={{ background: "var(--nayin-accent)" }}
            >
              {_ui("保留修改，稍后应用")}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </CreationEditorProvider>
    </BookVideoWorkspaceProvider>
  );
}

export default function EditingStudioPage() {
  const { language } = useUiLanguage();
  const _ui = useDesktopUiText();
  const { visualTheme } = useNayin();
  const { user } = useAuth();
  const { currentProjectId } = useProjectData();
  const activeStoryId = useActiveStoryId();
  const confirmedIntent = useConfirmedIntent();
  const storyList = useStorySpine(state => state.storyList);
  const nextStoryRequestIdRef = useRef(0);
  const [pendingStoryRequestId, setPendingStoryRequestId] = useState<
    number | null
  >(null);
  // 顶栏 Logo 菜单只露最近三条，这里先按最后修改时间排一次。
  const recentStories = useMemo(
    () =>
      [...storyList].sort(
        (a, b) =>
          new Date(b.updatedAt ?? b.createdAt ?? 0).getTime() -
          new Date(a.updatedAt ?? a.createdAt ?? 0).getTime()
      ),
    [storyList]
  );
  const openStory = useCallback((storyId: number) => {
    const requestId = ++nextStoryRequestIdRef.current;
    setPendingStoryRequestId(requestId);
    window.dispatchEvent(
      new CustomEvent("dt:open-story", { detail: { storyId, requestId } })
    );
  }, []);
  const shareBackNotices = useShareBackNotices(user?.id);
  const storyMenu = useMemo(
    () => ({
      stories: recentStories,
      onNewStory: () =>
        window.dispatchEvent(
          new CustomEvent("dt:story-menu-action", { detail: { action: "new" } })
        ),
      onBrowseAll: () =>
        window.dispatchEvent(
          new CustomEvent("dt:story-menu-action", {
            detail: { action: "back" },
          })
        ),
      onOpenStory: openStory,
      shareBacks: shareBackNotices.notices,
      unreadShareBacks: shareBackNotices.unread.length,
      onShareBacksSeen: shareBackNotices.markSeen,
    }),
    [
      openStory,
      recentStories,
      shareBackNotices.notices,
      shareBackNotices.unread.length,
      shareBackNotices.markSeen,
    ]
  );
  useEffect(() => {
    const settleStoryOpen = (event: Event) => {
      const requestId = (event as CustomEvent<{ requestId?: number }>).detail
        ?.requestId;
      setPendingStoryRequestId(current =>
        shouldSettleStoryOpenRequest(current, requestId) ? null : current
      );
    };
    window.addEventListener("dt:story-open-settled", settleStoryOpen);
    return () =>
      window.removeEventListener("dt:story-open-settled", settleStoryOpen);
  }, []);
  const utils = trpc.useUtils();
  const wordCut = trpc.warehouseVideoSequence.cutWordTiming.useMutation({ retry: false });
  const timelineEditMut = trpc.creationAgent.timelineEditCommand.useMutation();
  const quoteSceneAudioMut = trpc.timelineMedia.quoteSceneAudio.useMutation();
  const generateSceneAudioMut = trpc.timelineMedia.generateSceneAudio.useMutation();
  const generateNarrationMut = trpc.timelineMedia.generateNarrationCandidate.useMutation();
  const quoteWholeFilmNarrationMut = trpc.timelineMedia.quoteWholeFilmNarration.useMutation();
  const generateWholeFilmNarrationMut = trpc.timelineMedia.generateWholeFilmNarration.useMutation();
  const runArtPreviewChat = useArtPreviewChat();
  const runImageRevisionChat = useImageRevisionChat();
  const runColorTransferChat = useColorTransferChat();
  const runFrameRegionReviewChat = useFrameRegionReviewChat();
  const runVisualUnderstandingChat = useVisualUnderstandingChat();
  const runWarehouseFileChat = useWarehouseFileChat();
  const [accountMemoriesOpen, setAccountMemoriesOpen] = useState(false);
  const [mailboxDraft,setMailboxDraft]=useState<StudioUiContext["mailboxDraft"]>(null);
  const [mailboxNativeReceipt,setMailboxNativeReceipt]=useState<(WechatMailboxReceiptValue & {ownerId:number})|null>(null);
  const [mailboxOpen, setMailboxOpen] = useState(false);
  useEffect(()=>{setMailboxNativeReceipt(null);setMailboxDraft(null);setMailboxOpen(false);},[user?.id]);
  const [mailboxSection,setMailboxSection]=useState<string|null>(null);
  const [mailboxContactId, setMailboxContactId] = useState<string | null>(null);
  const [mailboxMemoryEntryId, setMailboxMemoryEntryId] = useState<string | null>(null);
  const setMailboxContactIdAndClearMemory = useCallback((id: string | null) => {
    setMailboxContactId(id);
    setMailboxMemoryEntryId(null);
  }, []);
  const setMailboxMemoryPreview = useCallback((id: string, open: boolean) => {
    setMailboxMemoryEntryId(current => open ? id : current === id ? null : current);
  }, []);
  const pendingMailboxVersion=useRef<string|null>(null);
  useEffect(() => {
    if (!activeStoryId) return;
    const url = new URL(window.location.href);
    const channel = url.searchParams.get("invite");
    if (Number(url.searchParams.get("storyId")) !== activeStoryId || (channel !== "wechat" && channel !== "web")) return;
    setMailboxSection("invite-" + channel);
    setMailboxOpen(true);
    url.searchParams.delete("invite");
    window.history.replaceState(window.history.state, "", url);
  }, [activeStoryId]);
  useEffect(()=>{
    const open=(event:Event)=>{
      const detail=(event as CustomEvent).detail;
      if(detail?.storyId && detail.storyId!==activeStoryId)return;
      event.preventDefault();setMailboxSection(detail?.section??null);setMailboxOpen(true);
    };
    window.addEventListener(OPEN_STORY_MAILBOX,open);
    return ()=>window.removeEventListener(OPEN_STORY_MAILBOX,open);
  },[activeStoryId]);
  useEffect(()=>{
    if(pendingStoryRequestId===null&&pendingMailboxVersion.current){
      const versionId=pendingMailboxVersion.current;pendingMailboxVersion.current=null;
      window.dispatchEvent(new CustomEvent("dt:open-text-version-history",{detail:{versionId}}));
    }
  },[pendingStoryRequestId]);
  const [materialVisible, setMaterialVisible] = useState(false);
  const [dailyLetterOpen, setDailyLetterOpen] = useState(() =>
    /^\d{4}-\d{2}-\d{2}$/.test(
      new URLSearchParams(window.location.search).get("letterDate") ?? ""
    )
  );
  const [workspace, setWorkspace] = useState<StudioWorkspace>(() => new URLSearchParams(window.location.search).get("chapterInbox") === "1" ? "images" : "publishing");
  const navigation = useRef(0);
  const changeWorkspace = useCallback((next: StudioWorkspace) => {
    navigation.current++;
    const url = new URL(location.href);
    if (next !== "editing" && url.searchParams.get("storyId") === String(activeStoryId) && url.searchParams.get("view") === "video") {
      url.searchParams.delete("view");
      window.history.replaceState(window.history.state, "", url);
    }
    saveStoryView(browserStoryViewStorage(), user?.id, activeStoryId, "workspace", next);
    setWorkspace(next);
  }, [user?.id, activeStoryId]);
  async function selectWorkFormat(format: WorkFormat, storyId: number, cell?: BookSourceCell, resumeVideo = false) {
    const scope = storySpineStore.getState();
    if (scope.activeStoryId !== storyId || !scope.accountId) return false;
    const request = ++navigation.current;
    const accountId = scope.accountId;
    const sourceEdition = () => [selectedBookVersion(accountId, storyId), selectedReading(accountId, storyId), selectedVideoVersion(accountId, storyId)];
    const startingEdition = cell && sourceEdition();
    const current = () => {
      const now = storySpineStore.getState();
      return request === navigation.current && now.storyScopeEpoch === scope.storyScopeEpoch &&
        now.accountId === accountId && now.activeStoryId === storyId &&
        (!startingEdition || sourceEdition().every((id, i) => id === startingEdition[i]));
    };
    const kind = format === "video" ? "storyboard" : "text";
    let focus: BookSourceFocus | undefined;
    const enabled = await utils.chapters.enabled.fetch();
    if (!current()) return false;
    if (enabled.enabled) {
      await prepareMountedBook(storyId, scope.accountId);
      if (!current()) return false;
      const version = selectedBookVersion(scope.accountId, storyId);
      const [chapters, history] = await Promise.all([
        utils.chapters.list.fetch({ storyId, kind }, cell ? { staleTime: 0 } : undefined),
        version ? utils.bookWorkflow.get.fetch({ storyId }) : undefined,
      ]);
      if (!current()) return false;
      const url = new URL(location.href);
      const openId = url.searchParams.get("storyId") === String(storyId) ? Number(url.searchParams.get("chapterId")) : 0;
      const chapter = cell ? chapters.find(row => row.id === cell.chapterId) :
        chapters.find(row => row.id === openId) ?? defaultManuscriptChapter(chapters);
      if (cell) {
        focus = chapter && resolveBookSourceFocus(chapter, cell);
        if (!focus) throw new Error(_ui("该镜头的来源已变化，请重新打开分镜稿。"));
      }
      const keepVersion = !cell && history?.state.versions.some(row => row.id === version && row.kind === kind);
      const reading = !cell && kind === "storyboard" ? selectedReading(scope.accountId, storyId) : "";
      url.searchParams.set("storyId", String(storyId));
      if (chapter) url.searchParams.set("chapterId", String(chapter.id));
      else url.searchParams.delete("chapterId");
      if (format === "video") url.searchParams.set("view", "video");
      else url.searchParams.delete("view");
      window.history.replaceState(window.history.state, "", url);
      try { sessionStorage.setItem(`book-manuscript:${scope.accountId}:${storyId}`, kind); } catch { /* URL still identifies the chapter. */ }
      const keepVideo = format === "video" && !cell && (keepVersion || !version);
      openReading(scope.accountId, storyId, reading, keepVersion ? version : "", keepVideo ? selectedVideoVersion(scope.accountId, storyId) : "");
      window.dispatchEvent(new CustomEvent("dt:select-manuscript", {detail: {
        storyId, accountId: scope.accountId, kind, openChapterId: chapter?.id ?? null,
      }}));
    }
    if (format === "video") {
      window.dispatchEvent(
        new CustomEvent(
          resumeVideo ? openVideoEditingEvent : openVideoStoryboardEvent,
          { detail: storyId }
        )
      );
    }
    const next = format === "video" ? "editing" : "publishing";
    saveStoryView(browserStoryViewStorage(), scope.accountId, storyId, "workspace", next);
    setWorkspace(next);
    return focus ?? true;
  }
  const interactionMode = resolveStudioInteractionMode(
    workspace,
    confirmedIntent
  );
  const getInterfaceContext = useCallback((): StudioUiContext => {
    const state = storySpineStore.getState();
    const selection = state.activeSelection;
    const writing = useDesktopWritingSession.getState().session;
    const writingSnapshot = (workspace === "publishing" || workspace === "images") && writing?.storyId === state.activeStoryId && writing.accountId === state.accountId && writing.epoch === state.storyScopeEpoch ? writing.getSnapshot() : null;
    const selectedText = writingSnapshot?.selection ? writingSnapshot.draft.slice(writingSnapshot.selection.start, writingSnapshot.selection.end) : writingSnapshot?.module?.text;
    const selectedModule = writingSnapshot?.module;
    const moduleLabel = selectedModule ? (language === "zh" ? `第${selectedModule.page}页的${selectedModule.kind === "text" ? "文字" : "图片"}模块` : `${selectedModule.kind === "text" ? "Text" : "Image"} on page ${selectedModule.page}`) : null;
    return { storyId: state.activeStoryId && state.activeStoryId > 0 ? state.activeStoryId : null,
      workspace, warehouseOpen: materialVisible, mailboxOpen,
      contactId: mailboxOpen ? mailboxContactId : null,
      mailboxMemoryEntryId: mailboxOpen && mailboxContactId ? mailboxMemoryEntryId : null,
      mailboxDraft: mailboxOpen ? mailboxDraft : null,
      saveStatus: hasPendingStudioDraft(state.accountId, state.activeStoryId, state.storyScopeEpoch) ? "pending" : state.saveStatus === "saved" ? "saved" : state.saveStatus === "idle" ? "unknown" : "pending",
      selection: selectedText ? { kind: "writing", label: selectedText.slice(0, 600) } : selectedModule && moduleLabel ? { kind: selectedModule.kind, label: moduleLabel } : selection && selection.storyId === state.activeStoryId ? { kind: selection.sourceType, label: (selection.fullText || selection.sourceId).slice(0, 600) } : null,
      language };
  }, [workspace, materialVisible, mailboxOpen, mailboxContactId, mailboxDraft, mailboxMemoryEntryId, language]);
  const applyInterfaceAction = useCallback((action: StudioUiAction) => {
    if (action.type === "wechatHandoff") { setMailboxNativeReceipt(user?.id ? {...action.receipt,ownerId:user.id} : null);setMailboxSection(null);setMailboxOpen(true); }
    else if (action.type === "mailbox") { setMailboxSection(action.contactId ?? null); setMailboxOpen(true); }
    else if (action.type === "story") { setMailboxOpen(false); openStory(action.storyId); }
    else { setMailboxOpen(false); if (action.workspace === "materialWarehouse") setMaterialVisible(true); else { setMaterialVisible(false); changeWorkspace(action.workspace); } }
  }, [changeWorkspace, openStory, user?.id]);
  const runInterfaceCommand = useStudioAssistant(getInterfaceContext, applyInterfaceAction);


  // 对话驱动剪辑：这句话先交给剪辑代理；接住就执行时间轴操作并刷新剪辑台，
  // 没接住（不是剪辑意图）返回 null，聊聊照常聊故事。
  const runEditingCommand = useCallback(
    async (
      instruction: string,
      selectionContext?: Pick<
        SelectionContext,
        | "sourceType"
        | "sourceId"
        | "stableShotId"
        | "shotNo"
        | "imageId"
        | "videoTakeId"
        | "rangeId"
        | "selection"
      >,
      requestedStoryId?: number | null,
      requestedWorkspace?: "book" | "video"
    ) => {
      const storyId = resolveTimelineCommandStoryId(
        requestedStoryId,
        activeStoryId,
        storySpineStore.getState().activeStoryId
      );
      if (storyId == null) return null;
      const editor = storySpineStore.getState();
      if (!selectionContext && startsCreativeConversation(instruction, Boolean(editor.confirmedIntent ||
        editor.storyShots.length || editor.cards.length || editor.messages.slice(0, -1).some(turn => turn.role === "user")))) return null;
      const surface = requestedWorkspace ?? (workspace === "publishing" || workspace === "images" ? "book" : "video");
      if (surface === "video") {
        if (
          selectionContext?.sourceId &&
          isFeedbackQuote(selectionContext) &&
          !parseTimestampBridgeEdit(instruction) &&
          !parseShotPaceEdit(instruction) &&
          !parseGapFillIntent(instruction)
        ) {
          return { handled: true as const, reply: focusFeedbackQuote(storyId, { sourceId: selectionContext.sourceId, selection: selectionContext.selection }) };
        }
        const messages = storySpineStore.getState().messages;
        const command = wordTimingCommand(instruction, messages, storyId, selectionContext);
        if (command?.reply) return { handled: true as const, reply: command.reply };
        if (command?.word) {
          const material = utils.storyAgent.storyMaterialState.getData({ storyId }) ?? await utils.storyAgent.storyMaterialState.fetch({ storyId });
          const shot = material?.shots.find(s => command.shotNo ? s.shotNo === command.shotNo : s.stableShotId === selectionContext?.stableShotId);
          const primary = material?.timeline.items.find(i => i.stableShotId === shot?.stableShotId)?.primaryVideoEdit;
          const message = messages.at(-1);
          if (!material || !shot || !primary || message?.role !== "user" || message.content.trim() !== instruction.trim())
            return { handled: true as const, reply: "请选中要剪的视频镜头后再发送。" };
          const result = await wordCut.mutateAsync({ storyId, stableShotId: shot.stableShotId, expectedVersion: material.timeline.version,
            shotNo: shot.shotNo, sentAt: message.timestamp, instruction, expectedTakeId: primary.takeId, sourceTakeId: command.sourceTakeId ?? primary.takeId, messageId: message.id, word: command.word, hold: command.hold });
          await Promise.all([utils.storyAgent.storyMaterialState.invalidate({storyId}), utils.storyAgent.storyVideoAssets.invalidate({storyId})]);
          return { handled: true as const, reply: result.reply };
        }
      }
      const sync = surface === "video" && parseDialogueVisualSync(instruction);
      const isBridgeOrPaceEdit =
        workspace === "editing" &&
        Boolean(
          parseTimestampBridgeEdit(instruction) ||
            parseShotPaceEdit(instruction) ||
            parseGapFillIntent(instruction)
        );
      const editTimeline = async () => {
        const result = await timelineEditMut.mutateAsync({
          storyId,
          instruction,
          selectionContext,
          // 「把这里改一下」里的「这里」：没有显式选中素材时，就是播放头
          // 停在的那一刻。服务端会把它解析成那一帧真正可见的镜头。
          playheadMs: storySpineStore.getState().playheadMs,
        });
        if (!result.handled) return null;
        if (!sync && !isBridgeOrPaceEdit &&
          shouldDeferStoryboardImageCommand({
            sourceType: selectionContext?.sourceType,
            appliedCount: result.appliedCount,
            hasProposal: Boolean(result.proposal),
          })
        ) {
          return null;
        }
        if ("narrationQuote" in result && result.narrationQuote) {
          setPendingNarrationRegenQuote({
            storyId,
            subtitleCueId: result.narrationQuote.subtitleCueId,
            quoteToken: result.narrationQuote.quoteToken,
            operationId: crypto.randomUUID(),
            provider: result.narrationQuote.provider,
            voice: result.narrationQuote.voice,
            estimatedCny: result.narrationQuote.estimatedCny,
            expiresAt: result.narrationQuote.expiresAt,
            text: result.narrationQuote.text,
          });
        }
        if (result.appliedCount > 0) {
          if ("undoSnapshot" in result && result.undoSnapshot) {
            recordTimelineUndoSnapshot(storyId, result.undoSnapshot);
          }
          await Promise.all([
            utils.storyAgent.storyMaterialState.invalidate({ storyId }),
            utils.storyAgent.storyVideoAssets.invalidate({ storyId }),
          ]);
          if ("storyUpdated" in result && result.storyUpdated) {
            window.dispatchEvent(
              new CustomEvent("dt:refresh-story-silent", { detail: { storyId } })
            );
          }
        }
        return {
          handled: true as const,
          reply: result.reply,
          transitionCandidate: result.proposal,
        };
      };
      // 待确认的音乐重做/旁白重录/音效补全报价：确认才调用付费接口，取消直接清空不扣费
      const pendingMusic = getPendingMusicRegenQuote(storyId);
      const pendingNarration = getPendingNarrationRegenQuote(storyId);
      const pendingSfx = getPendingSfxGenQuote(storyId);
      if (pendingSfx && isSfxGenConfirm(instruction)) {
        const fetchTask = (id: string) =>
          utils.timelineMedia.mediaTaskStatus.fetch({ mediaTaskId: id }, { staleTime: 0 });
        const outcome = await handleSfxGenChat({
          storyId,
          instruction,
          scope: "story",
          missingOnly: true,
          confirm: true,
          quoteSceneAudio: quoteSceneAudioMut.mutateAsync,
          generateSceneAudio: async input => {
            const first = await generateSceneAudioMut.mutateAsync(input);
            return awaitMediaTask(first, fetchTask);
          },
        });
        if (outcome.changed) {
          await Promise.allSettled([
            utils.storyAgent.storyMaterialState.invalidate({ storyId }),
            utils.timelineMedia.audioAssetLibrary.invalidate({ storyId }),
          ]);
        }
        return { handled: true as const, reply: outcome.reply };
      }
      if (pendingMusic && isMusicRegenConfirm(instruction)) {
        const fetchTask = (id: string) =>
          utils.timelineMedia.mediaTaskStatus.fetch({ mediaTaskId: id }, { staleTime: 0 });
        const outcome = await handleMusicRegenChat({
          storyId,
          instruction,
          scope: pendingMusic.scope,
          shotNo: pendingMusic.shotNo,
          targetFrame: 0,
          musicClipsCount: 0,
          confirm: true,
          quoteSceneAudio: quoteSceneAudioMut.mutateAsync,
          generateSceneAudio: async input => {
            const first = await generateSceneAudioMut.mutateAsync(input);
            return awaitMediaTask(first, fetchTask);
          },
        });
        if (outcome.changed) {
          await Promise.allSettled([
            utils.storyAgent.storyMaterialState.invalidate({ storyId }),
            utils.timelineMedia.audioAssetLibrary.invalidate({ storyId }),
          ]);
        }
        return { handled: true as const, reply: outcome.reply };
      }
      if (pendingNarration && isNarrationRegenConfirm(instruction)) {
        if (pendingNarration.mode === "whole-film") {
          const settled = await generateWholeFilmNarrationMut.mutateAsync({
            storyId,
            quoteToken: pendingNarration.quoteToken,
            operation: {
              editorSessionEpoch: `narration-chat-${storyId}`,
              operationId: pendingNarration.operationId,
            },
          });
          if (settled.status === "ready") {
            clearPendingNarrationRegenQuote(storyId);
            await Promise.allSettled([
              utils.storyAgent.storyMaterialState.invalidate({ storyId }),
              utils.timelineMedia.audioAssetLibrary.invalidate({ storyId }),
            ]);
            return {
              handled: true as const,
              reply: `已完成全片连贯旁白与字幕挂轨（素材 #${settled.assetId}，${settled.phraseCount} 段气口 / ${settled.cueCount} 条字幕，已执行 -16 LUFS 母带响度处理，旧素材保留在素材库，支持一键撤销）。`,
            };
          }
          if (settled.status === "submission-unknown") {
            clearPendingNarrationRegenQuote(storyId);
          }
          return {
            handled: true as const,
            reply: `全片旁白重录未完成：${settled.message}。`,
          };
        }
        const fetchTask = (id: string) =>
          utils.timelineMedia.mediaTaskStatus.fetch({ mediaTaskId: id }, { staleTime: 0 });
        const first = await generateNarrationMut.mutateAsync({
          storyId,
          subtitleCueId: pendingNarration.subtitleCueId,
          quoteToken: pendingNarration.quoteToken,
          operation: {
            editorSessionEpoch: `narration-chat-${storyId}`,
            operationId: pendingNarration.operationId,
          },
        });
        const settled = await awaitMediaTask(first, fetchTask);
        if (settled.status === "candidate-ready") {
          clearPendingNarrationRegenQuote(storyId);
          await Promise.allSettled([
            utils.storyAgent.storyMaterialState.invalidate({ storyId }),
            utils.timelineMedia.narrationCandidates.invalidate({ storyId }),
          ]);
          return {
            handled: true as const,
            reply: `已按新词生成旁白候选（素材 #${settled.candidate.assetId}），可在旁白轨试听并采用。`,
          };
        }
        return {
          handled: true as const,
          reply: `旁白重录未完成：${"message" in settled ? settled.message : "请稍后重试"}。`,
        };
      }
      if ((pendingMusic || pendingNarration || pendingSfx) && (isMusicRegenCancel(instruction) || isSfxGenCancel(instruction))) {
        clearPendingMusicRegenQuote(storyId);
        clearPendingNarrationRegenQuote(storyId);
        clearPendingSfxGenQuote(storyId);
        return {
          handled: true as const,
          reply: "已取消待确认的声音生成方案，未扣费，原音轨未改动。",
        };
      }
      if (sync || isBridgeOrPaceEdit) return editTimeline();
      const files = await runWarehouseFileChat(storyId, instruction);
      if (files) return files;
      if (surface === "video") {
        const review = await runFrameRegionReviewChat(storyId, instruction, selectionContext);
        if (review) return review;
      }
      const understanding = await runVisualUnderstandingChat(storyId, instruction, selectionContext);
      if (understanding) return understanding;
      // 「只调亮度」「按图一的颜色改图二」：本地免费调色（书页、视频页都可以），不进付费改图。
      const colorGrade = await runColorTransferChat(storyId, instruction, selectionContext);
      if (colorGrade) return colorGrade;
      const soundIntent = parseSoundChat(instruction);

      // A visual brief may mention subtitles or music as constraints. Route its
      // explicit operation before the broad sound-help fallback.
      if (surface === "video") {
        const revision = await runImageRevisionChat(storyId, instruction);
        if (revision) return revision;
        const preview = await runArtPreviewChat(storyId, instruction);
        if (preview) return preview;
        const production = await runVisualProductionChat(storyId, instruction, selectionContext);
        if (production) return production;
      }
      if (soundIntent) {
        if (soundIntent.type === "add-music-track" && workspace === "editing") {
          return runSoundChat(storyId, instruction, soundIntent);
        }
        if (soundIntent.type === "regenerate-narration" && workspace === "editing") {
          return handleWholeFilmNarrationChat({
            storyId,
            voiceGender: soundIntent.voiceGender,
            quoteWholeFilmNarration: quoteWholeFilmNarrationMut.mutateAsync,
          });
        }
        if (soundIntent.type === "generate-sfx" && workspace === "editing") {
          const [material, storyRow] = await Promise.all([
            Promise.resolve(
              utils.storyAgent.storyMaterialState.getData({ storyId }) ??
                utils.storyAgent.storyMaterialState.fetch({ storyId }).catch(() => null)
            ),
            Promise.resolve(
              utils.storyAgent.storyGet.getData({ id: storyId }) ??
                utils.storyAgent.storyGet.fetch({ id: storyId }).catch(() => null)
            ),
          ]);
          const bodyShots = Array.isArray((storyRow?.body as { shots?: unknown[] } | undefined)?.shots)
            ? ((storyRow!.body as { shots: Array<Record<string, unknown>> }).shots)
            : [];
          const bodyById = new Map(
            bodyShots
              .filter(s => typeof s?.stableShotId === "string")
              .map(s => [String(s.stableShotId), s])
          );
          const mergedShots = (material?.shots ?? []).map(ms => {
            const bs = bodyById.get(ms.stableShotId);
            return {
              stableShotId: ms.stableShotId,
              shotNo: ms.shotNo,
              sound: typeof bs?.sound === "string" ? bs.sound : null,
              dialogue: typeof bs?.dialogue === "string" ? bs.dialogue : null,
              promptDraft: typeof bs?.promptDraft === "string" ? bs.promptDraft : null,
              videoPrompt: typeof bs?.videoPrompt === "string" ? bs.videoPrompt : null,
              scriptText: typeof bs?.scriptText === "string" ? bs.scriptText : null,
              hasCurrentVideo: Boolean(ms.currentVideo),
            };
          });
          const outcome = await handleSfxGenChat({
            storyId,
            instruction,
            scope: soundIntent.scope,
            shotNo: soundIntent.shotNo,
            missingOnly: soundIntent.missingOnly,
            timelineItems: material?.timeline.items,
            shots: mergedShots,
            audioTracks: material?.timeline.extensions?.audioTracks,
            quoteSceneAudio: quoteSceneAudioMut.mutateAsync,
            generateSceneAudio: async input => {
              const fetchTask = (id: string) =>
                utils.timelineMedia.mediaTaskStatus.fetch({ mediaTaskId: id }, { staleTime: 0 });
              const first = await generateSceneAudioMut.mutateAsync(input);
              return awaitMediaTask(first, fetchTask);
            },
          });
          return { handled: true as const, reply: outcome.reply };
        }
        if (soundIntent.type === "regenerate-music" && workspace === "editing") {
          const material =
            utils.storyAgent.storyMaterialState.getData({ storyId }) ??
            (await utils.storyAgent.storyMaterialState.fetch({ storyId }).catch(() => null));
          const tracks =
            (material?.timeline.extensions?.audioTracks as
              | { tracks?: Array<{ kind?: string; clips?: Array<{ timelineStartFrame?: number; durationFrames?: number }> }> }
              | undefined)?.tracks ?? [];
          const musicClips = tracks.find(t => t.kind === "music")?.clips ?? [];
          let coverageSummary: string | undefined;
          if (musicClips.length > 0) {
            const minStart = Math.min(...musicClips.map(c => c.timelineStartFrame ?? 0));
            const maxEnd = Math.max(
              ...musicClips.map(c => (c.timelineStartFrame ?? 0) + (c.durationFrames ?? 0))
            );
            coverageSummary = `${(minStart / 30).toFixed(0)}–${(maxEnd / 30).toFixed(0)}s`;
          }
          let targetFrame = 0;
          if (soundIntent.scope === "shot" && soundIntent.shotNo != null && material) {
            const shot = material.shots.find(s => s.shotNo === soundIntent.shotNo);
            const tlItem = material.timeline.items.find(
              i => i.stableShotId === shot?.stableShotId
            );
            targetFrame = tlItem?.timelineStartFrame ?? 0;
          }
          const outcome = await handleMusicRegenChat({
            storyId,
            instruction,
            scope: soundIntent.scope,
            shotNo: soundIntent.shotNo,
            targetFrame,
            musicClipsCount: musicClips.length,
            musicCoverageSummary: coverageSummary,
            quoteSceneAudio: quoteSceneAudioMut.mutateAsync,
            generateSceneAudio: async input => {
              const fetchTask = (id: string) =>
                utils.timelineMedia.mediaTaskStatus.fetch({ mediaTaskId: id }, { staleTime: 0 });
              const first = await generateSceneAudioMut.mutateAsync(input);
              return awaitMediaTask(first, fetchTask);
            },
          });
          return { handled: true as const, reply: outcome.reply };
        }
        if (surface === "video") {
          if (selectionContext?.stableShotId && !/全片|整个视频|整部|全部音乐|whole (?:film|video)|entire (?:film|video)/i.test(instruction))
            return { handled: true as const, reply: `这条声音要求已记录在第 ${String(selectionContext.shotNo ?? "").padStart(2, "0")} 镜的对话里。当前声音编辑针对全片音轨，单镜音量尚未调整，全片声音也没有改动。` };
          return runSoundChat(storyId, instruction, soundIntent);
        }
        if (workspace !== "publishing" && workspace !== "images") return { handled: true as const, reply: "这条要求属于书页，请回到书页继续；视频没有修改。" };
        if (/生成|添加|换|重新|制作/.test(instruction) && /音乐|配乐/.test(instruction)) {
          window.dispatchEvent(new CustomEvent(BOOK_MUSIC_OPEN, { detail: { storyId, wholeBook: true, instruction } }));
          return { handled: true as const, reply: "已带入这本书和你的音乐要求。确认算力后会生成新的整书配乐，原声音保留。" };
        }
        if (/生成|添加|重新|制作/.test(instruction) && /有声书|旁白|台词|朗读/.test(instruction)) {
          window.dispatchEvent(new CustomEvent(BOOK_NARRATION_OPEN, { detail: { storyId } }));
          return { handled: true as const, reply: "已打开当前整本书的朗读设置；分镜版只读取台词。确认算力后生成，原声音保留。" };
        }
        return { handled: true as const, reply: "当前是书页，可直接说“添加背景音乐”或“生成有声书 / 台词”。调整影片的音量、静音或淡入淡出，请在视频页说，我会修改对应的视频声音版本。" };
      }
      if (surface === "book") return null;
      const localCommand = parseLocalEditingChatCommand(instruction);
      if (localCommand?.type === "capabilities") {
        return {
          handled: true as const,
          reply: editingCapabilityReply(),
        };
      }
      if (localCommand?.type === "undo") {
        const status = await executeTimelineUndo(storyId);
        return {
          handled: true as const,
          reply:
            status === "undone"
              ? "已撤销上一步剪辑，时间线和预览都恢复了。"
              : status === "empty"
                ? "当前会话里没有可以撤销的剪辑。"
                : "剪辑台还没有载入完成，暂时不能撤销。请等右侧时间线出现后再试。",
        };
      }
      const acknowledgement = videoAcknowledgement(instruction, storySpineStore.getState().messages, storyId, selectionContext?.stableShotId);
      if (acknowledgement) return { handled: true as const, reply: acknowledgement };
      return editTimeline();
    },
    [workspace, activeStoryId, timelineEditMut, wordCut, quoteSceneAudioMut, generateSceneAudioMut, generateNarrationMut, utils, runArtPreviewChat, runImageRevisionChat, runFrameRegionReviewChat, runWarehouseFileChat, runVisualUnderstandingChat, runColorTransferChat]
  );

  return (
    <div className="shiguang-workspace desktop-compact-workspace relative flex h-screen flex-col overflow-hidden">
      <BeverageAmbience />
      {visualTheme === "shiguang" ? <WatercolorClickBloom /> : null}
      {visualTheme === "shiguang" ? <WatercolorScrollInk /> : null}
      <TopBar
        hideStoryLogo
        onOpenLetter={() => setDailyLetterOpen(true)}
        showStoryPanelNav={false}
        storyMenu={storyMenu}
        panelActions={
          <>
          <button
            type="button"
            aria-label={_ui("打开账号回忆")}
            aria-haspopup="dialog"
            aria-expanded={accountMemoriesOpen}
            aria-controls="account-memories"
            className="shiguang-toolbar-button min-h-[32px] rounded-sm px-2.5 font-sans text-[12px] font-bold uppercase tracking-[0.08em] transition-colors hover:brightness-110 focus-visible:outline-primary sm:min-w-[92px]"
            style={visualTheme === "nayin" ? { color: "var(--nayin-accent-dim)" } : undefined}
            onClick={() => setAccountMemoriesOpen(true)}
          >
            {visualTheme === "shiguang" ? (
              <img src="/shiguang/nav-memory-watercolor.png" alt="" aria-hidden="true" className="shiguang-nav-illustration" />
            ) : null}
            <span className="shiguang-nav-label">{_ui("回忆")}</span>
          </button>
          <button type="button" aria-label={_ui("打开仓库")} aria-pressed={materialVisible}
            aria-controls="editing-material-warehouse" data-testid="topbar-warehouse-toggle"
            disabled={pendingStoryRequestId !== null}
            className="shiguang-toolbar-button inline-flex min-h-[32px] items-center rounded-sm px-2.5 font-sans text-[12px] font-bold tracking-[0.08em] transition-colors hover:brightness-110 focus-visible:outline-primary sm:min-w-[92px]"
            style={visualTheme === "nayin" ? { color: "var(--nayin-accent-dim)" } : undefined}
            onClick={() => setMaterialVisible(value => !value)}>
            {visualTheme === "shiguang" ? (
              <img src="/shiguang/nav-warehouse-watercolor.webp" alt="" aria-hidden="true" className="shiguang-nav-illustration" />
            ) : null}
            <span className="shiguang-nav-label">{_ui("仓库")}</span>
          </button>
          <button type="button" aria-label={_ui("打开邮箱")} aria-haspopup="dialog" aria-expanded={mailboxOpen} aria-controls="story-mailbox" data-testid="topbar-mailbox-toggle"
            className="shiguang-toolbar-button inline-flex min-h-[32px] items-center gap-1.5 rounded-sm px-2.5 font-sans text-[12px] font-bold tracking-[0.08em] transition-colors hover:brightness-110 focus-visible:outline-primary sm:min-w-[92px]"
            style={visualTheme === "nayin" ? { color: "var(--nayin-accent-dim)" } : undefined}
            onClick={()=>{setMailboxSection(null);setMailboxOpen(true);}}>{visualTheme === "shiguang" ? (
              <img src="/shiguang/nav-mail-watercolor.png" alt="" aria-hidden="true" className="shiguang-nav-illustration" />
            ) : <Mail className="h-4 w-4" aria-hidden="true"/>}<span className="shiguang-nav-label">{_ui("邮箱")}</span></button>
          </>
        }
        panelToggles={STUDIO_WORKSPACE_OPTIONS.map(option => ({
          label: option.label,
          active: workspace === option.id || (option.id === "publishing" && workspace === "images"),
          illustrationSrc: option.illustrationSrc,
          controls:
            option.id === "publishing"
              ? "publishing-draft-workspace"
              : option.id === "editing"
                ? "editing-nle-workspace"
                : `studio-${option.id}-workspace`,
          testId: `topbar-${option.id}-workspace-toggle`,
          tourAnchor: `workspace-${option.id}`,
          onToggle: async () => {
            if (option.id === "editing" && (workspace === "publishing" || workspace === "images") && activeStoryId && activeStoryId > 0) {
              void selectWorkFormat("video", activeStoryId, undefined, true).catch(error => toast.error(error instanceof Error ? error.message : _ui("操作未完成，原稿已保留")));
              return;
            }
            if (workspace === "editing" && activeStoryId && activeStoryId > 0) {
              const ticket = ++navigation.current;
              try { await prepareMountedBook(activeStoryId, user?.id ?? null); }
              catch (error) { toast.error(error instanceof Error ? error.message : _ui("操作未完成，原稿已保留")); return; }
              if (ticket !== navigation.current || storySpineStore.getState().activeStoryId !== activeStoryId) return;
            }
            changeWorkspace(option.id);
          },

        }))}
        showLocalDraftRecovery
        onReplayTour={() => {
          window.dispatchEvent(new CustomEvent(STUDIO_TOUR_REPLAY_EVENT));
        }}
      />
      <StoryMailbox onDraftChange={setMailboxDraft} nativeReceipt={mailboxNativeReceipt?.ownerId === user?.id ? mailboxNativeReceipt : null} onContactChange={setMailboxContactIdAndClearMemory} onMemoryPreview={setMailboxMemoryPreview} initialSection={mailboxSection} open={mailboxOpen} onOpenChange={setMailboxOpen} userId={user?.id} currentStoryId={activeStoryId} shareBacks={shareBackNotices.notices} onOpenStory={(id,versionId)=>{pendingMailboxVersion.current=versionId??null;openStory(id);}} />
      <StudioTour blockedByOverlay={dailyLetterOpen || accountMemoriesOpen || mailboxOpen} />
      <DailyLetterWelcome
        suspended={accountMemoriesOpen || mailboxOpen}
        forceOpen={dailyLetterOpen}
        onRequestClose={() => setDailyLetterOpen(false)}
        onStartVisualConversation={message => {
          window.dispatchEvent(
            new CustomEvent("dt:start-daily-thought-conversation", {
              detail: { message, mode: "visual" },
            })
          );
        }}
        stories={storyList}
        onOpenStory={openStory}
        onStartLetterStory={message => {
          window.dispatchEvent(
            new CustomEvent("dt:start-daily-thought-conversation", {
              detail: { message, mode: "letter" },
            })
          );
        }}
      />
      <div className="relative z-10 min-h-0 flex-1">
        <DesktopStoryMenuContext.Provider value={storyMenu}>
        <ReviewedVideoDialog />
        <StoryAgentProvider
          userId={user?.id ?? null}
          projectId={currentProjectId}
          editingCommandRunner={runEditingCommand}
          interfaceCommandRunner={runInterfaceCommand}
          getInterfaceContext={getInterfaceContext}
          interactionMode={interactionMode}
        >
          <EditingStudioBody
            onSelectWorkFormat={async (format, storyId) => Boolean(await selectWorkFormat(format, storyId))}
            onEditBookSource={async cell => {
              if (!activeStoryId) return;
              try {
                const result = await selectWorkFormat("video", activeStoryId, cell);
                if (typeof result === "object") return result;
              } catch (error) { toast.error(error instanceof Error ? error.message : _ui("操作未完成，原稿已保留")); }
            }}
            accountMemoriesOpen={accountMemoriesOpen}
            onAccountMemoriesOpenChange={setAccountMemoriesOpen}
            workspace={workspace}
            interactionMode={interactionMode}
            onWorkspaceChange={changeWorkspace}
            materialVisible={materialVisible}
            onMaterialVisibleChange={setMaterialVisible}
            pendingStoryRequestId={pendingStoryRequestId}
          />
        </StoryAgentProvider>
        </DesktopStoryMenuContext.Provider>
      </div>
    </div>
  );
}
