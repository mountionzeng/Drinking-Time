import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import type { BookSourceCell, BookSourceFocus } from "./bookSourceField";
import { prepareMountedBook } from "./bookPreparation";
import { VideoEditionWorkspace } from "./VideoEditionWorkspace";
import { BookCutSelectionContext, type BookCutSelection } from "./bookCutSelection";
import { useBookVersionSelection, useReadingSelection, useVideoVersionSelection, useWorkingChapterId } from "../publishingDraft/readingTrialSelection";
import { storySpineStore } from "@/features/storyAgent/spine/storySpine";
import { toast } from "sonner";
import { useCreationEditor } from "@/features/creationEditor/CreationEditorContext";
import { browserStoryViewStorage, readStoryView, saveStoryView, type VideoView } from "@/pages/storyWorkspacePreference";

type VideoWorkspace = {
  viewingVideoSnapshot: boolean;
  setViewingVideoSnapshot: (value: boolean) => void;
  liveRequested: boolean;
  setLiveRequested: (value: boolean) => void;
  editSource?: (cell: BookSourceCell) => void;
  sourceFocus: BookSourceFocus | null;
  setSourceFocus: (focus: BookSourceFocus | null) => void;
  host: HTMLDivElement | null;
  setHost: (host: HTMLDivElement | null) => void;
  view: VideoView;
  setView: (view: VideoView, openCurrent?: boolean) => void;
  reviewRequested: boolean;
  openReview: () => void;
  showEditing: () => void;
  discuss: () => void;
};

const Context = createContext<VideoWorkspace | null>(null);
export const useBookVideoWorkspace = () => useContext(Context);
export const openVideoStoryboardEvent = "dt:open-video-storyboard";
export const openVideoEditingEvent = "dt:open-video-editing";

/** Only the presentation moves. BookVideoChat remains the single owner of the review draft. */
export function BookVideoWorkspaceProvider({
  onEditSource,
  storyId,
  userId,
  onOpen,
  onDiscuss,
  children,
}: {
  onEditSource?: (cell: BookSourceCell) => Promise<BookSourceFocus | undefined>;
  storyId: number | null;
  userId?: number | null;
  onOpen: () => void;
  onDiscuss: () => void;
  children: ReactNode;
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [viewingVideoSnapshot, setViewingVideoSnapshot] = useState(false);
  const [liveRequested, setLiveRequested] = useState(false);
  const bookId = useBookVersionSelection(userId, storyId ?? 0);
  const readingId = useReadingSelection(userId, storyId);
  const videoId = useVideoVersionSelection(userId, storyId ?? 0);
  const chapterId = useWorkingChapterId(storyId ?? 0);
  const cutSelection = useMemo(() => ({ current: null as BookCutSelection | null }), [userId, storyId, bookId, readingId, chapterId, videoId]);
  const [sourceFocus, setSourceFocus] = useState<BookSourceFocus | null>(null);
  const editSource = useMemo(() => onEditSource && ((cell: BookSourceCell) => {
    void onEditSource(cell).then(focus => { if (focus) setSourceFocus(focus); });
  }), [onEditSource]);
  const [view, updateView] = useState<VideoView>(readStoryView(browserStoryViewStorage(), userId, storyId, "video") ?? "editing");
  const [reviewRequested, setReviewRequested] = useState(false);
  const setView = useCallback((next: VideoView, openCurrent = false) => {
    if (openCurrent) cutSelection.current = null;
    setLiveRequested(openCurrent);
    setReviewRequested(false);
    updateView(next);
    saveStoryView(browserStoryViewStorage(), userId, storyId, "video", next);
  }, [userId, storyId, cutSelection]);
  const openReview = useCallback(() => {
    setReviewRequested(true);
    updateView("plan");
    saveStoryView(browserStoryViewStorage(), userId, storyId, "video", "plan");
    onOpen();
  }, [onOpen, userId, storyId]);
  const showEditing = useCallback(() => {
    setView("editing", true);
    onOpen();
  }, [onOpen, setView]);
  useEffect(() => {
    const focus = (event: Event) => {
      const detail = (event as CustomEvent<{ storyId: number; target: string }>)
        .detail;
      if (detail?.storyId === storyId && detail.target === "editing")
        setView("editing", true);
    };
    const openStoryboard = (event: Event) => {
      if ((event as CustomEvent<number>).detail === storyId) setView("plan");
    };
    const openEditing = (event: Event) => {
      if ((event as CustomEvent<number>).detail === storyId) setView("editing");
    };
    window.addEventListener("dt:creation-flow-focus", focus);
    window.addEventListener(openVideoStoryboardEvent, openStoryboard);
    window.addEventListener(openVideoEditingEvent, openEditing);
    return () => {
      window.removeEventListener("dt:creation-flow-focus", focus);
      window.removeEventListener(openVideoStoryboardEvent, openStoryboard);
      window.removeEventListener(openVideoEditingEvent, openEditing);
    };
  }, [storyId, setView]);
  const value = useMemo(
    () => ({
      viewingVideoSnapshot, setViewingVideoSnapshot, liveRequested, setLiveRequested,
      editSource, sourceFocus, setSourceFocus,
      host,
      setHost,
      view,
      setView,
      reviewRequested,
      openReview,
      showEditing,
      discuss: onDiscuss,
    }),
    [host, view, setView, reviewRequested, openReview, showEditing, onDiscuss, editSource, sourceFocus, viewingVideoSnapshot, liveRequested]
  );
  return <Context.Provider value={value}><BookCutSelectionContext.Provider value={cutSelection}>
    {children}
  </BookCutSelectionContext.Provider></Context.Provider>;
}

export function BookVideoWorkspace({
  active,
  editionScope,
  toolbar,
  editor,
  book,
  hasBookStoryboard = false,
  preferEditing = false,
}: {
  active: boolean;
  editionScope?: { storyId: number; accountId: number };
  toolbar: ReactNode;
  editor: (
    presentation: "manuscript" | "editing",
    suspended: boolean
  ) => ReactNode;
  preferEditing?: boolean;
  hasBookStoryboard?: boolean;
  book?(showingStoryboard: boolean): ReactNode;
}) {
  const _ui = useUiText();
  const workspace = useBookVideoWorkspace()!;
  const { shots } = useCreationEditor();
  const tabRequest = useRef(0);
  const showingBook = active && workspace.view === "plan" && hasBookStoryboard && !workspace.reviewRequested && Boolean(book);
  const showingReview =
    workspace.view === "plan" &&
    !showingBook &&
    (workspace.reviewRequested || shots.length === 0);
  useEffect(() => {
    if (preferEditing) workspace.setView("editing", true);
  }, [preferEditing, workspace.setView]);
  const header = (picker: ReactNode, actions?: ReactNode) => (
        <div className="shiguang-quiet-bar flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2">
          <div className="flex min-w-0 items-center gap-2"><div
            className="inline-flex shrink-0 gap-1 rounded-md bg-muted/40 p-0.5"
            aria-label={_ui("视频工作区视图")}
          >
            {(
              [
                ["editing", "剪辑与预览"],
                ["plan", hasBookStoryboard && !workspace.reviewRequested ? "分镜表" : "分镜稿"],
              ] as const
            ).map(([view, label]) => (
              <button
                key={view}
                type="button"
                aria-pressed={workspace.view === view}
                onClick={async () => {
                  const ticket = ++tabRequest.current;
                  const scope = storySpineStore.getState();
                  if (showingBook && view === "editing" && scope.activeStoryId) {
                    try { await prepareMountedBook(scope.activeStoryId, scope.accountId); }
                    catch (error) { toast.error(error instanceof Error ? error.message : _ui("操作未完成，原稿已保留")); return; }
                    if (ticket !== tabRequest.current || storySpineStore.getState().storyScopeEpoch !== scope.storyScopeEpoch) return;
                  }
                  workspace.setView(view);
                }}
                className={`rounded px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)] ${workspace.view === view ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {_ui(label)}
              </button>
            ))}
            {showingReview && (
              <span className="self-center px-2 text-xs text-muted-foreground">
                {_ui("待核对方案")}
              </span>
            )}
          </div>{picker}</div>
          <div
            className="flex shrink-0 items-center justify-end gap-2"
            aria-label={_ui("视频导出操作")}
          >
            {actions}
          </div>
        </div>
  );
  const editions = active && workspace.view === "editing" && editionScope;
  return <>
    <div hidden={!active} className={showingBook ? "shrink-0" : "h-full"} id="editing-nle-workspace"
      data-story-panel="editing-nle" aria-label={_ui("视频")}>
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        {editions ? <VideoEditionWorkspace key={editions.accountId + ":" + editions.storyId} {...editions}
          hasBook={hasBookStoryboard} forceLive={workspace.liveRequested} onHandledLive={workspace.setLiveRequested}
          onPreviewChange={workspace.setViewingVideoSnapshot} header={header} toolbar={toolbar} editor={editor("editing", false)}/> :
          header(null, !showingBook && toolbar)}
        {/* Keep this target mounted while reading the book or editing: unsaved review text stays in one session. */}
        <div hidden={!showingReview} className="min-h-0 flex-1 overflow-hidden">
          <div
            ref={workspace.setHost}
            className="h-full min-h-0"
            data-testid="video-storyboard-manuscript"
          />
        </div>
        {active && !showingBook && !editions && (
          <div
            hidden={showingReview}
            className="relative min-h-0 flex-1 overflow-hidden"
          >
            {editor(
              workspace.view === "plan" ? "manuscript" : "editing",
              showingReview
            )}
          </div>
        )}
      </div>
    </div>
    {book?.(showingBook)}
  </>;
}
