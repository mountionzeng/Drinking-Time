import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Plus } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useCreationEditor } from "../creationEditor/CreationEditorContext";
import { VideoWorkflowControls } from "../creationEditor/VideoWorkflowControls";
import { waitForCreationEditorOperations } from "../creationEditor/timelineUndoStore";
import {
  openReading,
  useBookVersionSelection,
  useReadingSelection,
  useVideoVersionSelection,
  useWorkingChapterId,
} from "../publishingDraft/readingTrialSelection";
import { defaultManuscriptChapter, storyboardChapterChoices } from "../publishingAlbum/workingManuscripts";
import { storySpineStore } from "../storyAgent/spine/storySpine";
import { useUiText } from "../uiLanguage/UiLanguage";
import { readBookShotChapter } from "@shared/bookShotDocument";
import { bookProductionChapters } from "@shared/bookShotFormat";
import EditingNleWorkspace from "../creationEditor/views/EditingNleWorkspace";
import { manuscriptTimeline, savedEditionTimeline } from "./editionTimeline";
import { prepareMountedBook } from "./bookPreparation";
import { resolveVideoEdition } from "./videoEdition";
import { shotSoundSelection } from "@shared/bookShotSound";
import { ShotSoundOrder } from "./ShotSoundOrder";
import { sendShotSoundChat, VideoShotSoundContext } from "./shotSoundChat";
import { buildVersionMenu } from "./versionMenu";

export function VideoEditionWorkspace({
  storyId,
  accountId,
  hasBook,
  forceLive,
  onHandledLive,
  onPreviewChange,
  header,
  toolbar,
  editor,
}: {
  storyId: number;
  accountId: number;
  hasBook: boolean;
  forceLive: boolean;
  onPreviewChange: (preview: boolean) => void;
  onHandledLive: (requested: boolean) => void;
  header: (picker: ReactNode, actions?: ReactNode) => ReactNode;
  toolbar: ReactNode;
  editor: ReactNode;
}) {
  const ui = useUiText();
  const video = trpc.videoWorkflow.get.useQuery({ storyId });
  const bookId = useBookVersionSelection(accountId, storyId);
  const videoId = useVideoVersionSelection(accountId, storyId);
  const reading = useReadingSelection(accountId, storyId);
  const needBook = Boolean(
    hasBook ||
      bookId ||
      reading ||
      video.data?.source ||
      video.data?.state.versions.some(v => v.manuscriptSource)
  );
  const book = trpc.bookWorkflow.get.useQuery(
    { storyId },
    { enabled: needBook }
  );
  const chapters = trpc.chapters.list.useQuery(
    { storyId, kind: "storyboard" },
    { enabled: hasBook, refetchOnMount: "always", refetchOnWindowFocus: "always" }
  );
  const { shots } = useCreationEditor();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createDraft, setCreateDraft] = useState("");
  const [renamingTarget, setRenamingTarget] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const renameVersion = trpc.videoWorkflow.rename.useMutation();
  const setVersionHidden = trpc.videoWorkflow.setHidden.useMutation();
  const createVersion = trpc.videoWorkflow.create.useMutation();
  const request = useRef(0);
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
        setCreating(false);
        setRenamingTarget(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !renamingTarget && !creating) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, renamingTarget, creating]);
  useEffect(
    () => () => {
      ++request.current;
    },
    []
  );
  const saved = video.data?.state.versions ?? [];
  const books = book.data?.state.versions ?? [];
  const source = video.data?.source;
  const readingDraft = book.data?.state.conversions.find(
    v => v.id === reading && v.status === "review"
  );
  const manuscript = books.find(v => v.id === bookId);
  const chapterId = useWorkingChapterId(storyId);
  const main = defaultManuscriptChapter(chapters.data ?? []);
  const working = chapters.data?.find(ch => ch.id === chapterId) ?? main;
  const chapterChoices = useMemo(() => storyboardChapterChoices(chapters.data ?? [], ui), [chapters.data, ui]);
  const workingChoice = chapterChoices.find(choice => choice.id === working?.id);
  const workingPages = useMemo(
    () => (working === main ? bookProductionChapters(chapters.data ?? [], main?.id) : working ? [working] : [])
      .map(chapter => readBookShotChapter(chapter)),
    [working, main, chapters.data]
  );
  const workingShots = useMemo(
    () => workingPages.flatMap(page => page.shots),
    [workingPages]
  );
  const links = shots.map(s => s.publishingVideo?.draftShotId);
  const matchesTimeline = (rows: typeof workingShots) =>
    rows.length > 0 &&
    rows.length === links.length &&
    rows.every((row, i) => row.id === links[i]);
  const workingMatches = matchesTimeline(workingShots);
  const edition = resolveVideoEdition({
    videoId,
    bookId,
    reading,
    liveSource: source,
    versions: saved,
    workingMatches:
      workingMatches ||
      (!source && (!hasBook || (!workingShots.length && !links.some(Boolean)))),
  });
  const selected = saved.find(v => v.id === edition);
  const current = edition === "current";
  const ready = Boolean(
    video.data && (!needBook || book.data) && (!hasBook || chapters.data)
  );
  useEffect(() => {
    onPreviewChange(!current || !ready);
    return () => onPreviewChange(false);
  }, [current, ready, onPreviewChange]);
  const selectValue =
    edition !== "manuscript"
      ? edition
      : reading
        ? "trial"
        : bookId
          ? "book/" + bookId
          : workingChoice?.value ?? "book/";
  const storyboardBooks = useMemo(
    () => books.filter(v => v.kind === "storyboard"),
    [books]
  );
  const versionMenu = useMemo(
    () =>
      buildVersionMenu({
        ui,
        currentValue: selectValue,
        saved,
        chapters: hasBook ? chapterChoices : [],
        bookSnapshots: hasBook ? storyboardBooks : [],
        currentName: video.data?.state.currentName,
        customNames: video.data?.state.customNames,
        hiddenTargets: video.data?.state.hiddenTargets,
        showHistory,
      }),
    [
      ui,
      selectValue,
      saved,
      hasBook,
      chapterChoices,
      storyboardBooks,
      video.data?.state.currentName,
      video.data?.state.customNames,
      video.data?.state.hiddenTargets,
      showHistory,
    ]
  );
  const activeLabel = !ready
    ? ui("版本")
    : edition === "missing"
      ? ui("选择版本")
      : readingDraft
        ? readingDraft.trial?.label || ui("试稿")
        : versionMenu.labelFor(selectValue, ui("当前版本"));

  function startRename(target: string) {
    setRenamingTarget(target);
    setRenameDraft(versionMenu.labelFor(target, ""));
    setError("");
  }

  async function commitRename() {
    if (!renamingTarget) return;
    setError("");
    try {
      await renameVersion.mutateAsync({
        storyId,
        target: renamingTarget,
        name: renameDraft,
      });
      await video.refetch();
      setRenamingTarget(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : ui("版本重命名失败"));
    }
  }

  async function toggleHidden(target: string, hidden: boolean) {
    setError("");
    try {
      await setVersionHidden.mutateAsync({ storyId, target, hidden });
      await video.refetch();
      if (hidden && selectValue === target) {
        selectVideo("current");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : ui("更新版本显示失败"));
    }
  }

  async function commitCreate() {
    const name = createDraft.trim();
    if (!name) return;
    setError("");
    try {
      await createVersion.mutateAsync({
        storyId,
        id: crypto.randomUUID(),
        name,
      });
      await video.refetch();
      selectVideo("current");
      setCreateDraft("");
      setCreating(false);
      setMenuOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : ui("新建版本失败"));
    }
  }

  function selectVideo(id: string) {
    const ref =
      id === "current"
        ? source
        : saved.find(v => v.id === id)?.manuscriptSource;
    if (
      ref &&
      !books.some(
        v => v.id === ref.id && v.kind === ref.kind && v.number === ref.number
      )
    ) {
      setError(ui("这版视频的来源书稿暂时无法读取。"));
      return;
    }
    openReading(accountId, storyId, ref ? "" : reading, ref?.id ?? bookId, id);
    storySpineStore.getState().setActiveSelection(null);
    if (ref)
      window.dispatchEvent(
        new CustomEvent("dt:select-manuscript", {
          detail: { storyId, accountId, kind: ref.kind },
        })
      );
  }
  // A take-placement or clip-edit handoff explicitly targets the editable cut.
  useEffect(() => {
    if (
      ready &&
      forceLive &&
      !video.isFetching &&
      (!needBook || !book.isFetching)
    ) {
      selectVideo("current");
      onHandledLive(false);
    }
  }, [
    forceLive,
    ready,
    video.isFetching,
    book.isFetching,
    needBook,
    onHandledLive,
  ]);

  async function choose(value: string) {
    const ticket = ++request.current;
    setBusy(true);
    setError("");
    try {
      await prepareMountedBook(storyId, accountId);
      await waitForCreationEditorOperations(storyId);
      const scope = storySpineStore.getState();
      if (
        request.current !== ticket ||
        scope.activeStoryId !== storyId ||
        scope.accountId !== accountId
      )
        return;
      const chapter = chapterChoices.find(choice => choice.value === value);
      if (chapter || value.startsWith("book/")) {
        const id = chapter ? "" : value.slice(5);
        openReading(accountId, storyId, "", id, "", chapter?.id);
        scope.setActiveSelection(null);
        window.dispatchEvent(
          new CustomEvent("dt:select-manuscript", {
            detail: { storyId, accountId, kind: "storyboard", ...(chapter && { openChapterId: chapter.id }) },
          })
        );
      } else selectVideo(value);
    } catch (cause) {
      if (ticket === request.current)
        setError(cause instanceof Error ? cause.message : ui("版本切换失败"));
    } finally {
      if (ticket === request.current) setBusy(false);
    }
  }
  const hiddenItems = versionMenu.manageable.filter(item => item.hidden);
  const visibleItems = [
    versionMenu.current,
    ...versionMenu.visibleSaved,
    ...versionMenu.visibleChapters,
  ];
  const renderMenuRow = (item: (typeof visibleItems)[number]) => {
    const isSelected = selectValue === item.value;
    const isEditing = renamingTarget === item.value;
    return (
      <li
        key={item.value}
        className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 ${
          isSelected ? "bg-muted/80 font-medium" : "hover:bg-muted/50"
        }`}
      >
        {isEditing ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-1"
            onSubmit={event => {
              event.preventDefault();
              void commitRename();
            }}
          >
            <input
              type="text"
              autoFocus
              maxLength={80}
              aria-label={ui("编辑版本名称")}
              className="h-7 min-w-0 flex-1 rounded border bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--nayin-accent)]"
              value={renameDraft}
              placeholder={ui("输入版本名称")}
              disabled={renameVersion.isPending}
              onChange={event => setRenameDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setRenamingTarget(null);
                }
              }}
            />
            <button
              type="submit"
              disabled={renameVersion.isPending}
              className="h-7 shrink-0 rounded border px-2 text-[11px] hover:bg-muted disabled:opacity-40"
            >
              {ui("保存")}
            </button>
          </form>
        ) : (
          <>
            <button
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => {
                setMenuOpen(false);
                void choose(item.value);
              }}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            >
              <span className="inline-flex w-3.5 shrink-0 items-center justify-center">
                {isSelected && <Check className="h-3.5 w-3.5 text-[var(--nayin-accent)]" />}
              </span>
              <span
                className={`truncate ${
                  item.hidden ? "text-muted-foreground line-through" : ""
                }`}
              >
                {item.label}
              </span>
            </button>
            <button
              type="button"
              aria-label={ui("重命名 {0}", [item.label])}
              onClick={() => startRename(item.value)}
              className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-background hover:text-foreground"
            >
              {ui("改名")}
            </button>
            {item.canHide && (
              <button
                type="button"
                disabled={setVersionHidden.isPending}
                onClick={() => void toggleHidden(item.value, !item.hidden)}
                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40"
              >
                {item.hidden ? ui("恢复") : ui("隐藏")}
              </button>
            )}
          </>
        )}
      </li>
    );
  };
  const picker = (
    <div ref={menuContainerRef} className="relative min-w-0">
      <button
        type="button"
        disabled={!ready || busy}
        aria-label={ui("切换视频版本")}
        aria-expanded={menuOpen}
        aria-haspopup="dialog"
        onClick={() => {
          setMenuOpen(open => !open);
          setCreating(false);
          setRenamingTarget(null);
        }}
        className="shiguang-quiet-button inline-flex h-8 max-w-[14rem] items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium shadow-xs hover:bg-muted/60 disabled:opacity-40"
      >
        <span className="truncate">{activeLabel}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </button>
      {menuOpen && ready && (
        <div
          role="dialog"
          aria-label={ui("版本管理")}
          className="absolute left-0 top-10 z-40 w-80 space-y-2 rounded-lg border bg-background p-2.5 text-xs shadow-lg"
        >
          {creating ? (
            <form
              className="space-y-1.5 rounded-md border bg-muted/30 p-2"
              onSubmit={event => {
                event.preventDefault();
                void commitCreate();
              }}
            >
              <input
                type="text"
                autoFocus
                maxLength={80}
                aria-label={ui("新版本名称")}
                className="h-7 w-full rounded border bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--nayin-accent)]"
                value={createDraft}
                placeholder={ui("输入新版本名称，如：满城 · 新版")}
                disabled={createVersion.isPending}
                onChange={event => setCreateDraft(event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setCreating(false);
                  }
                }}
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  {ui("当前版本会自动存档，素材库共享")}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={createVersion.isPending}
                    onClick={() => setCreating(false)}
                    className="rounded px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
                  >
                    {ui("取消")}
                  </button>
                  <button
                    type="submit"
                    disabled={createVersion.isPending || !createDraft.trim()}
                    className="rounded bg-[var(--nayin-accent)] px-2.5 py-0.5 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                  >
                    {ui("创建")}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <button
              type="button"
              aria-label={ui("新建版本")}
              onClick={() => {
                setCreating(true);
                setRenamingTarget(null);
                setCreateDraft("");
              }}
              className="flex w-full items-center justify-center gap-1 rounded-md border border-dashed py-1.5 text-xs font-medium text-foreground hover:bg-muted/60"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{ui("新建版本")}</span>
            </button>
          )}
          <ul role="listbox" className="max-h-60 space-y-0.5 overflow-auto">
            {visibleItems.map(renderMenuRow)}
            {readingDraft && (
              <li className="px-2 py-1 text-muted-foreground">
                {readingDraft.trial?.label || ui("试稿")}
              </li>
            )}
          </ul>
          {hiddenItems.length > 0 && (
            <div className="border-t pt-1.5">
              <button
                type="button"
                onClick={() => setShowHidden(open => !open)}
                className="flex w-full items-center justify-between rounded px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted/50"
              >
                <span>{ui("已隐藏 ({0})", [hiddenItems.length])}</span>
                <span>{showHidden ? ui("收起") : ui("展开")}</span>
              </button>
              {showHidden && (
                <ul className="mt-1 max-h-36 space-y-0.5 overflow-auto">
                  {hiddenItems.map(renderMenuRow)}
                </ul>
              )}
            </div>
          )}
          {hasBook && versionMenu.historyCount > 0 && (
            <div className="border-t pt-1.5">
              <button
                type="button"
                onClick={() => setShowHistory(open => !open)}
                className="flex w-full items-center justify-between rounded px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted/50"
              >
                <span>{ui("历史快照 ({0})", [versionMenu.historyCount])}</span>
                <span>{showHistory ? ui("收起") : ui("展开")}</span>
              </button>
              {showHistory && (
                <ul className="mt-1 max-h-40 space-y-0.5 overflow-auto">
                  {versionMenu.allHistory.map(item => (
                    <li key={item.value}>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          void choose(item.value);
                        }}
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[11px] text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                      >
                        <span className="truncate">{item.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="border-t pt-1.5 text-[11px] text-muted-foreground">
            {ui("各版本独立编号，图像、视频、音乐素材跨版本共享。")}
          </p>
        </div>
      )}
    </div>
  );

  const pages = readingDraft?.chapters ?? manuscript?.chapters;
  const fromWorking = edition === "manuscript" && !reading && !bookId;
  const soundSurface = useRef<HTMLDivElement>(null);
  const soundShots = useMemo(() => workingShots.map((shot, i) => shotSoundSelection(shot, i + 1)), [workingShots]);
  const pictures = trpc.chapters.shotPictures.useQuery(
    { storyId, accountId, workingChapterId: working?.id },
    { enabled: fromWorking && hasBook && ready, refetchOnMount: "always", refetchOnWindowFocus: "always" }
  );
  const projection = useMemo(() => {
    if (selected) return savedEditionTimeline(selected);
    if (edition !== "manuscript") return;
    const docs = fromWorking
      ? workingPages
      : bookProductionChapters(
          (pages ?? []).map((page, i) => ({ ...page, id: i + 1 }))
        ).map(page => readBookShotChapter(page));
    return manuscriptTimeline({
      storyId,
      key: reading || bookId || "working/" + (working?.id ?? ""),
      working: fromWorking,
      documents: docs,
      pictures: fromWorking ? pictures.data : undefined,
    });
  }, [
    selected,
    edition,
    pages,
    fromWorking,
    workingPages,
    working?.id,
    storyId,
    bookId,
    reading,
    pictures.data,
  ]);
  const failed =
    video.isError ||
    (needBook && book.isError) ||
    (hasBook && chapters.isError);
  return (
    <>
      {header(
        picker,
        ready && current ? (
          toolbar
        ) : ready && selected ? (
          <details key={selected.id} className="relative z-30 text-xs">
            <summary className="cursor-pointer rounded-md border px-3 py-1.5">
              {ui("版本记录与导出")}
            </summary>
            <div className="absolute right-0 mt-1 max-h-[65vh] w-72 overflow-auto rounded-md border bg-background p-3 shadow-md">
              <VideoWorkflowControls
                storyId={storyId}
                disabled={false}
                selectedId={selected.id}
              />
            </div>
          </details>
        ) : undefined
      )}
      {error && (
        <p role="alert" className="px-4 py-1 text-sm text-destructive">
          {error}
        </p>
      )}
      {!ready ? (
        <p role="status" className="p-4 text-sm">
          {failed ? (
            <>
              {ui("版本读取失败")}{" "}
              <button
                className="underline"
                onClick={() => {
                  if (video.isError) void video.refetch();
                  if (book.isError && needBook) void book.refetch();
                  if (chapters.isError && hasBook) void chapters.refetch();
                }}
              >
                {ui("重试")}
              </button>
            </>
          ) : (
            ui("正在读取视频版本…")
          )}
        </p>
      ) : edition === "missing" ||
        (bookId && !manuscript) ||
        (reading && !readingDraft) ? (
        <p role="status" className="p-4 text-sm">
          {ui("所选版本暂不可用，请重新选择。")}
        </p>
      ) : (
        <div ref={soundSurface} className="relative min-h-0 flex-1 overflow-hidden">
          {fromWorking && working && <ShotSoundOrder listenerOnly table={soundSurface} storyId={storyId} chapterId={working.id} shots={soundShots} />}
          <VideoShotSoundContext.Provider value={fromWorking ? (shotNo, draft) => {
            if (!sendShotSoundChat({storyId, buttonShot: shotNo, text: shotNo === "all" ? "生成全片配乐、音效和配音" : `生成第 ${String(shotNo).padStart(2, "0")} 镜的配乐、音效和配音`, draft}))
              setError("当前视图的分镜表没有接收这次请求。请切到分镜工作稿、等镜头列表出现后再点。");
          } : null}>
          {current
            ? editor
            : projection && (
                <EditingNleWorkspace
                  key={projection.key}
                  edition={projection}
                  loadingBookPictures={fromWorking && pictures.isFetching}
                />
              )}
          </VideoShotSoundContext.Provider>
        </div>
      )}
    </>
  );
}
