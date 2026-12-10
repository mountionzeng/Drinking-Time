import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
} from "@/components/ui/select";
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
  const request = useRef(0);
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
  const liveLabel =
    ui("当前剪辑") +
    (source
      ? " · " + ui("分镜版 V{0}", [source.number])
      : hasBook && !workingMatches
        ? " · " + ui("来源未记录")
        : "");
  const versionLabel = (v: (typeof saved)[number]) =>
    ui("视频版 V{0}", [v.number]) +
    (v.manuscriptSource
      ? " · " + ui("分镜版 V{0}", [v.manuscriptSource.number])
      : " · " + ui("来源未记录"));
  const manuscriptLabel = manuscript
    ? ui("分镜版 V{0}", [manuscript.number])
    : readingDraft
      ? readingDraft.trial?.label || ui("分镜试稿")
      : workingChoice?.label ?? ui("分镜版 · 当前工作稿");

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
  const picker = (
    <Select
      value={
        edition !== "manuscript"
          ? edition
          : reading
            ? "trial"
            : bookId ? "book/" + bookId : workingChoice?.value ?? "book/"
      }
      disabled={!ready || busy}
      onValueChange={value => void choose(value)}
    >
      <SelectTrigger
        size="sm"
        aria-label={ui("切换视频版本")}
        className="max-w-full"
      >
        <span className="truncate">
          {!ready
            ? ui("视频版本")
            : edition === "missing"
              ? ui("选择版本")
              : current
                ? liveLabel
                : selected
                  ? versionLabel(selected)
                  : manuscriptLabel}
        </span>
      </SelectTrigger>
      <SelectContent align="start" className="max-h-[min(65dvh,28rem)]">
        <SelectGroup>
          <SelectLabel>{ui("视频版本")}</SelectLabel>
          <SelectItem value="current">{liveLabel}</SelectItem>
          {[...saved]
            .sort((a, b) => b.number - a.number)
            .map(v => (
              <SelectItem key={v.id} value={v.id}>
                {versionLabel(v)}
              </SelectItem>
            ))}
        </SelectGroup>
        {hasBook && (
          <SelectGroup>
            <SelectLabel>{ui("分镜稿")}</SelectLabel>
            {chapterChoices.length ? chapterChoices.map(choice => (
              <SelectItem key={choice.value} value={choice.value}>{choice.label}</SelectItem>
            )) : <SelectItem value="book/">{ui("分镜版 · 当前工作稿")}</SelectItem>}
            {books
              .filter(v => v.kind === "storyboard")
              .sort((a, b) => b.number - a.number)
              .map(v => (
                <SelectItem key={v.id} value={"book/" + v.id}>
                  {ui("分镜版 V{0}", [v.number])}
                </SelectItem>
              ))}
            {readingDraft && (
              <SelectItem value="trial" disabled>
                {readingDraft.trial?.label || ui("分镜试稿")}
              </SelectItem>
            )}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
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
            if (!sendShotSoundChat({storyId, buttonShot: shotNo, text: shotNo === "all" ? "生成全片配乐和配音" : `生成第 ${String(shotNo).padStart(2, "0")} 镜的配乐和配音`, draft}))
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
