import { FilmVersionDraft } from "../publishingDraft/FilmVersionDraft";
import { useBookVersionSelection, useReadingSelection, openReading } from "../publishingDraft/readingTrialSelection";
import { BookManuscriptPicker, SavedManuscriptReader, type SavedShotCue } from "./BookManuscriptPicker";
import { useCollaborationUpdates } from "@/features/storyMailbox/useCollaborationUpdates";
import { CollaborationReviewDialog } from "@/features/storyMailbox/CollaborationReviewDialog";
import { defaultManuscriptChapter, storyboardChapterChoices } from "./workingManuscripts";
import { LiveBookWriting } from "./LiveBookWriting";
import { BookFrameCatalog, type BookPictureChatSource } from "./BookFrameChip";
import { referenceBookPictureForEdit } from "./bookMediaSession";
import { useBookPictureFocus } from "./bookPictureNavigation";
import { bookManuscriptModules } from "@shared/bookShotDocument";
import { BookCharacterInvite, BookCharacterReview } from "./BookCharacterReview";
import { bookCastPortraits } from "@shared/bookCharacters";
import { pictureChosenEvent, ShotPictureVersions } from "./ShotPictureVersions";
import { useStoryboardScenes } from "../storyAgent/useStoryboardScenes";
import { OPEN_STORY_MAILBOX } from "@shared/storyMailbox";
import { ManuscriptComparison } from "./ManuscriptComparison";
import { VideoBookHistory } from "./VideoBookHistory";
import { ShotManuscriptReader } from "./ShotManuscriptReader";
import { BookShotDocument, type BookShotEditTarget } from "./BookShotDocument";
import { BookStoryboardSequence } from "./BookStoryboardSequence";
import { clearProductionQuestion, prepareBookShotPictureEvent, recordBookProductionTurn } from "./bookProductionChat";
import { resolvePictureChat, type BookShotPictureTarget } from "./bookPictureChatCue";
import { bookProductionChapters } from "@shared/bookShotFormat";
import type { ManuscriptKind } from "@shared/bookWorkflow";
import { requestNewVersion } from "@/features/publishingDraft/newVersionRequest";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { registerBookPreparation } from "@/features/bookVideo/bookPreparation";
import { precedingBookShots } from "@shared/bookBlockNumbering";
import { sameWritingStyle } from "@shared/bookWritingStyle";
import type { ChapterWritingDraft } from "./chapterWritingDraft";
import { ChapterWriting, type ChapterWritingHandle } from "./ChapterWriting";
import { OPEN_BOOK_SHARE_SETTINGS } from "../publishingDraft/StudioCreateMenu";
import { BookSendMenu } from "./BookSendMenu";
import { BookPlatformShareDialog } from "./BookPlatformShareDialog";
import type { PublishingPlatformId } from "@shared/publishingDraft";
import { bookShareArticle } from "./bookShareArticle";
import { prepareBookShare } from "./prepareBookShare";
import { ArtworkShareDialog } from "./ArtworkShareDialog";
import { StoryContextShareDialog } from "@/features/storyAgent/views/StoryContextShare";
import { storySpineStore } from "@/features/storyAgent/spine/storySpine";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import type { ModuleDocument } from "@shared/sharedLayout";
import type { PublishingImagePackCanvas } from "./PublishingImagePack";
import { useChapters, type Chapter, type ChapterEdit } from "./useChapters";
import { ChapterComparison } from "./ChapterComparison";

const button =
  "rounded-lg border border-[var(--panel-border)] px-3 py-2 text-xs focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)] disabled:opacity-40";
const field = `${button} bg-transparent text-sm`;
type Props = ComponentProps<typeof PublishingImagePackCanvas>;
import { deliveryImportAttempt, forgetDeliveryImportAttempt, deliveryCandidateMap, rememberDeliveryCandidate, forgetDeliveryCandidate, readDeliveryImages } from "./chapterDeliveryImport";

export function chapterImageAssets(chapter: Chapter, urls: Record<string, string>): Props["assets"] {
  return Object.keys(chapter.blocks.images).map((key, index) => {
    let hash = 2166136261;
    for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    const cover = key === chapter.blocks.coverKey;
    const background = key === chapter.blocks.bodyTextureKey;
    return {
      id: -4_000_000_000_000 - hash,
      imageUrl: urls[key] ?? key,
      sourceLabel: chapter.blocks.attribution?.sourceName ? "收到的图片" : "章节图片",
      label: `${chapter.blocks.attribution?.sourceName || "章节"} · ${cover ? "封面" : background ? "底图" : "插图"} ${index + 1}`,
      ...(cover ? {} : { kind: background ? "body-texture" as const : "illustration" as const }),
    };
  });
}

export function mapChapterImages(
  layout: ModuleDocument | null,
  urls: Record<string, string>
): ModuleDocument | null {
  return layout
    ? {
        ...layout,
        pages: layout.pages.map(page => ({
          ...page,
          modules: page.modules.map(module =>
            module.kind === "image"
              ? {
                  ...module,
                  imageUrl: urls[module.imageUrl] ?? module.imageUrl,
                }
              : module
          ),
        })),
      }
    : null;
}

/** Opening a story never creates an empty chapter; seeding needs real text to carry over. */
export function shouldSeedFirstChapter(input: {
  loading: boolean; queryError?: string | false | null; selectedKind?: string | null; chapterCount: number; body: string;
}) {
  return !input.loading && !input.queryError && input.selectedKind !== "storyboard" && input.chapterCount === 0 && Boolean(input.body.trim());
}

export function ChapterWorkspace({
  render,
  mode = "images",
  storyboardOnly = false,
  titleEditor,
  ...props
}: Props & { mode?: "text" | "images"; storyboardOnly?: boolean; titleEditor?: ReactNode; render(props: Props): ReactNode }) {
  const _ui = useDesktopUiText();
  const [displayMode, setDisplayMode] = useState(mode);
  const writing = useRef<ChapterWritingHandle | null>(null);
  const saveReading = useRef<(() => Promise<void>) | null>(null);
  const selectionKey = `book-manuscript:${props.accountId ?? "current"}:${props.storyId}`;
  const [selection, setSelection] = useState<{ key: string; kind: ManuscriptKind } | null>(() => {
    try {
      if (new URLSearchParams(window.location.search).has("chapterId")) return null;
      const kind = sessionStorage.getItem(selectionKey);
      return kind === "text" || kind === "storyboard" ? { key: selectionKey, kind } : null;
    } catch { return null; }
  });
  const manuscriptKind = selection?.key === selectionKey ? selection.kind : undefined;
  const setManuscriptKind = useCallback((kind: ManuscriptKind) => {
    setSelection({ key: selectionKey, kind });
    try { sessionStorage.setItem(selectionKey, kind); } catch { /* The current view still works without storage. */ }
  }, [selectionKey]);
  const state = useChapters(props.storyId, latest => displayMode !== 'text' || writing.current?.releaseCleanDraft(latest) === true, storyboardOnly ? "storyboard" : manuscriptKind, props.accountId);
  const { active } = state;
  const chapterChoices = state.selectedKind === "storyboard" ? storyboardChapterChoices(state.chapters, _ui) : [];
  const workingChoice = chapterChoices.find(choice => choice.id === active?.id);
  const showScenes = useStoryboardScenes(props.storyId, active?.blocks.storyboardScenes);
  const [shotTarget, setShotTarget] = useState<BookShotEditTarget | null>(null);
  const productionChapters = bookProductionChapters(state.chapters, active?.id);
  const shotOffset = Math.max(0, (active?.blocks.shotTextOrigin?.shotNo ?? 1) - 1);
  const [writingDraft, setWritingDraft] = useState<ChapterWritingDraft | null>(null);
  const localDraftConflict = active && writingDraft && (writingDraft.title !== active.title || writingDraft.body !== active.blocks.body || !sameWritingStyle(writingDraft.writingStyle,active.blocks.writingStyle)) && writingDraft.baseVersion !== active.version;
  const newerVersion = state.externalVersion ?? (localDraftConflict ? active?.version : null);
  const [generatedOpen, setGeneratedOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [comparingReading, setComparingReading] = useState<string | null>(null);
  const [collaborationEntryId, setCollaborationEntryId] = useState<string | null>(null);
  // 双方在自己的故事里查看对方已保存的版本。
  const collaborationUpdates = useCollaborationUpdates(props.storyId, true).updates;
  const latestLayout = useRef<ChapterEdit | null>(null);
  const comparisonCurrent = active ? { ...active,
    ...(displayMode === "text" && writingDraft ? { title: writingDraft.title, blocks: { ...active.blocks, body: writingDraft.body } } : {}),
    ...(displayMode === "images" && latestLayout.current ? { layout: latestLayout.current.layout } : {}),
  } : null;
  const utils = trpc.useUtils();
  const selectedVersionId = useBookVersionSelection(props.accountId,props.storyId);
  const workflow = trpc.bookWorkflow.get.useQuery({ storyId: props.storyId }, { enabled: historyOpen || displayMode === "text", refetchInterval:q=>q.state.data?.state.conversions.some(d=>d.status==="generating" && Date.now()-d.createdAt<15*60_000)?2500:false });
  const selectedVersion = workflow.data?.state.versions.find(v => v.id === selectedVersionId);
  const versionId = storyboardOnly && selectedVersion?.kind === "text" ? "" : selectedVersionId;
  const pictureScope = { storyId: props.storyId, accountId: props.accountId ?? 0 };
  const pictureList = trpc.chapters.shotPictures.useQuery(pictureScope, {
    enabled: Boolean(props.accountId && displayMode === "text" && (state.selectedKind === "storyboard" ||
      (versionId && versionId === workflow.data?.state.current.storyboard))),
    refetchOnWindowFocus: "always",
  });
  function pictureVersions(moduleId: string, chapterId?: number, inlineIds?: ReadonlySet<string>) {
    const rows = pictureList.data?.filter(shot => shot.moduleId === moduleId && (chapterId === undefined || shot.chapterId === chapterId));
    if (rows?.length !== 1 || (!rows[0].choices.length && !rows[0].placements.length)) return null;
    return <ShotPictureVersions scope={pictureScope} shot={rows[0]} showPlacements inlineIds={inlineIds}
      onEditImage={editSavedImage} />;
  }
  useEffect(() => {
    const chosen = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail || detail.storyId !== props.storyId || detail.accountId !== props.accountId || detail.chapterId !== active?.id) return;
      void state.acceptLatest(detail.version).catch(() => toast.info("选图已保存。当前文字草稿可在对比后接收更新。"));
    };
    window.addEventListener(pictureChosenEvent, chosen);
    return () => window.removeEventListener(pictureChosenEvent, chosen);
  }, [props.storyId, props.accountId, active?.id, state.acceptLatest]);
  const reading = useReadingSelection(props.accountId,props.storyId);
  const readingView = displayMode === "text" && (state.selectedKind === "storyboard" || Boolean(reading));
  const portraits = trpc.storyAgent.storyMaterialState.useQuery({storyId:props.storyId}, {
    enabled: Boolean(displayMode === "text" && props.accountId && workflow.data?.characters?.length),
    select: material => material && props.accountId ? bookCastPortraits(material, props.storyId, props.accountId, workflow.data?.characters ?? []) : [],
    refetchOnWindowFocus:"always",
  });
  const readings = workflow.data?.state.conversions.filter(d=>d.target==="storyboard" && d.status==="review" && d.chapters?.some(c=>!c.blocks.shotTextOrigin)) ?? [];
  const selectedTrial = readingView && readings.find(d=>d.id===reading);
  const currentKind = state.selectedKind ?? manuscriptKind ?? workflow.data?.preferredKind ?? "text";
  const snapshot = displayMode === "text" && versionId ? selectedVersion : undefined;
  const viewingSnapshot = displayMode === "text" && Boolean(versionId);
  const sequencePages = snapshot?.chapters ?? (selectedTrial ? selectedTrial.chapters ?? [] : undefined);
  const currentSnapshot = snapshot && workflow.data?.state.current[snapshot.kind] === snapshot.id ? snapshot : undefined;
  const snapshotScope = JSON.stringify([props.accountId, props.storyId, versionId, reading]);
  const readingScope = useRef(snapshotScope);
  readingScope.current = snapshotScope;
  const otherKind = snapshot && snapshot.kind !== currentKind ? snapshot.kind : undefined;
  const compareChapters = trpc.chapters.list.useQuery({storyId:props.storyId,kind:otherKind},
    {enabled:Boolean(otherKind && (comparingReading === versionId || currentSnapshot?.kind === "storyboard")),retry:false});
  const savedPictureChapters = currentSnapshot?.kind === "storyboard" ? (otherKind ? compareChapters.data : state.chapters) : undefined;
  useEffect(() => {
    const select = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.storyId !== props.storyId || detail.accountId !== props.accountId || (detail.kind !== "text" && detail.kind !== "storyboard")) return;
      setManuscriptKind(detail.kind);
      if ("openChapterId" in detail) state.selectPreparedChapter(detail.openChapterId);
    };
    window.addEventListener("dt:select-manuscript", select);
    return () => window.removeEventListener("dt:select-manuscript", select);
  }, [props.storyId, props.accountId, setManuscriptKind, state.selectPreparedChapter]);
  const create = trpc.chapters.create.useMutation();
  const exportPackage = trpc.chapters.exportPackage.useMutation();
  const restore = trpc.chapters.restoreVersion.useMutation();
  const resolve = trpc.chapters.resolveCandidate.useMutation();
  const deliveryEnabled = trpc.chapterDelivery.status.useQuery(undefined, { retry: false });
  const deliveryInbox = trpc.chapterDelivery.inbox.useQuery(undefined, { enabled: deliveryEnabled.data?.enabled === true, retry: false, refetchInterval: 15000, refetchOnWindowFocus: "always", refetchOnReconnect: "always" });
  const deliveryClaimLink = trpc.chapterDelivery.createClaimLink.useMutation();
  const deliveryReturn = trpc.chapterDelivery.return.useMutation();
  const deliveryResolve = trpc.chapterDelivery.resolve.useMutation();
  const deliveryImport = trpc.chapters.importPackage.useMutation();
  const candidates = trpc.chapters.candidates.useQuery(
    { chapterId: active?.id ?? 0 },
    { enabled: Boolean(active), retry: false, refetchInterval: 15000, refetchOnWindowFocus: "always", refetchOnReconnect: "always" }
  );
  const sharingHistory = trpc.chapters.sharingHistory.useQuery(
    { chapterId: active?.id ?? 0 }, { enabled: Boolean(active), retry: false }
  );
  const versions = trpc.chapters.versions.useQuery(
    { chapterId: active?.id ?? 0 },
    { enabled: Boolean(active), retry: false }
  );
  const prepare = useRef<(() => Promise<void>) | null>(null);
  const lock = useRef(false);
  const seeded = useRef(false);
  const [busy, setBusy] = useState(false);
  const [comparison, setComparison] = useState<{
    id: number;
    current: Chapter;
  } | null>(null);
  const [claimLink, setClaimLink] = useState("");
  const shareScope = `${props.accountId ?? "current"}:${props.storyId}:${active?.id}`;
  const currentShareScope = useRef(shareScope);
  currentShareScope.current = shareScope;
  const [textShare, setTextShare] = useState<{ scope: string; article: ReturnType<typeof bookShareArticle>; book: Awaited<ReturnType<typeof prepareBookShare>> } | null>(null);
  const [platformShare, setPlatformShare] = useState<{ scope: string; title: string; body: string; platform: PublishingPlatformId } | null>(null);
  useEffect(() => { setTextShare(null); setPlatformShare(null); }, [shareScope]);
  const changeNote = writingDraft?.changeNote ?? "";
  const [historyComparison, setHistoryComparison] = useState<{
    version: number; latest?: boolean; current: Chapter; chapter: Pick<Chapter, "title" | "blocks" | "layout">; imageUrls: Record<string, string>;
  } | null>(null);
  const [deliveryPanel, setDeliveryPanel] = useState<"send" | "inbox" | null>(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("chapterInbox") === "1" ? "inbox" : null);
  const [selectedDelivery, setSelectedDelivery] = useState<{
    deliveryId: string; kind: "send" | "return"; status: string;
    package: { packageId: string; storyTitle: string; sender: { displayName: string; changeNote?: string }; chapters: Array<{ chapterId: string; title: string; blocks: Array<{ type: string; text?: string }> }> };
    imageUrls: Record<string, string>;
  } | null>(null);
  const deliveryAttempt = useRef<{ kind: "link" | "return"; requestId: string; package: unknown; images: Array<{ assetId: string; base64: string }>; recipientContactId?: string } | null>(null);
  const change = useCallback(
    (edit: ChapterEdit) => {
      if (!active) return;
      const keys = Object.fromEntries(
        Object.entries(state.imageUrls).map(([key, url]) => [url, key])
      );
      const keyOf = (value: string | null) =>
        value ? (keys[value] ?? value) : null;
      latestLayout.current = edit;
      state.change(active.id, {
        ...edit,
        layout: mapChapterImages(edit.layout, keys),
        media: edit.media
          ? {
              coverKey: keyOf(edit.media.coverKey),
              bodyTextureKey: keyOf(edit.media.bodyTextureKey),
              illustrations: edit.media.illustrations.map(item => {
                const key = keyOf(item.key)!;
                const original = active.blocks.illustrations.find(
                  image => image.key === key
                );
                return { ...original, ...item, key };
              }),
            }
          : undefined,
      });
    },
    [active, state.imageUrls, state.change]
  );
  const openBookShare = () => void run(async () => {
    if (currentShareScope.current !== shareScope) return;
    const draft = writing.current?.snapshot();
    if (!draft) throw new Error("请回到当前书稿后重试");
    const story = storySpineStore.getState();
    const title = story.activeStoryId === props.storyId && story.accountId === props.accountId
      ? story.storyTitle || draft.title : draft.title;
    const book = await prepareBookShare(draft.body);
    if (currentShareScope.current !== shareScope) return;
    const article = bookShareArticle(title, draft.body, props.sharePlatform);
    setTextShare({ scope: shareScope, article, book });
  });
  useEffect(() => {
    const openShareSettings = (event: Event) => {
      if ((event as CustomEvent<{ storyId: number }>).detail?.storyId !== props.storyId) return;
      if (!active || displayMode !== "text" || selectedTrial || viewingSnapshot) {
        toast.info(_ui("请回到当前书稿后重试"));
        return;
      }
      openBookShare();
    };
    window.addEventListener(OPEN_BOOK_SHARE_SETTINGS, openShareSettings);
    return () => window.removeEventListener(OPEN_BOOK_SHARE_SETTINGS, openShareSettings);
  });

  useEffect(()=>registerBookPreparation(props.storyId,props.accountId,async()=>{
    if(displayMode === "text") { await saveReading.current?.(); await writing.current?.prepare(); } else await prepare.current?.();
    if(state.error) throw new Error(state.error);
    await state.flush();
  }, async chapters => {
    const saved=chapters.find(chapter => chapter.id === active?.id);
    if(saved && active && saved.version > active.version) await state.acceptLatest(saved.version);
    await state.reloadList();
  }));
  async function run(action: () => Promise<void>, flush = true, allowReviewed = false, reportError?: (message:string)=>void) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      if (flush) {
        if (displayMode === "text") { await saveReading.current?.(); await writing.current?.prepare(allowReviewed); }
        else await prepare.current?.();
        if (state.error) throw new Error(state.error);
        await state.flush();
      }
      await action();
    } catch (error) {
      const message = error instanceof Error ? error.message : "操作失败，请重试";
      if (reportError) reportError(message);
      else toast.error(message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (mode === displayMode) return;
    void run(async () => { await state.refresh(); setDisplayMode(mode); });
  }, [mode, displayMode]);
  useEffect(() => {
    latestLayout.current = null;
    // Child effects have already restored the live draft. Do not erase its
    // conflict signal on initial mount / chapter refresh.
    setWritingDraft(writing.current?.snapshot() ?? null);
  }, [active?.id, state.epoch]);
  const handledBookImage = useRef<string | null>(null);
  useEffect(() => {
    const request = props.createRequest;
    if (mode !== "text" || displayMode !== "text" || !active || !request?.warehouseImage || request.storyId !== props.storyId || handledBookImage.current === request.id) return;
    if (request.warehouseImage.role !== "illustration") {
      toast.info("书页保持原样；请从仓库选择‘作为插图’加入图片模块。");
      props.onCreateRequestHandled?.(); return;
    }
    handledBookImage.current = request.id;
    let cancelled = false;
    void utils.client.memorySpace.latestBookPicture.query({storyId:props.storyId,imageId:request.warehouseImage.imageId}).then(asset => {
      if (cancelled) return;
      writing.current?.insertImage(asset.url);
      props.onCreateRequestHandled?.();
    }).catch(error => {if (!cancelled) {toast.error(error instanceof Error ? error.message : "插图失败"); props.onCreateRequestHandled?.();}});
    return () => { cancelled = true; };
  }, [props.createRequest?.id, mode, displayMode, active?.id, props.storyId]);
  // Seed once per mounted story. A failure is explicit and can be retried from the toolbar.
  useEffect(() => {
    if (seeded.current || !shouldSeedFirstChapter({
      loading: state.loading, queryError: state.queryError, selectedKind: state.selectedKind,
      chapterCount: state.chapters.length, body: props.body,
    })) return;
    seeded.current = true;
    void startWriting(false);
  }, [state.loading, state.queryError, state.selectedKind, state.chapters.length, props.coverBusy, props.body]);
  function startWriting(notify = true) {
    return run(async () => {
      await create.mutateAsync({
        storyId: props.storyId,
        title: props.title.trim().slice(0, 200) || "第 1 章",
        body: props.body,
        draftSource: props.scope,
        containsAiText: Boolean(props.body.trim()),
      });
      await state.reloadList();
    }, notify);
  }

  function decodedBase64(value: string) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }
  async function uploadDeliveryAssets(result: { uploadTickets: Array<{ assetId: string; path: string; token: string; mime: string }> }, images: Array<{ assetId: string; base64: string }>) {
    const byId = new Map(images.map(image => [image.assetId, image.base64]));
    for (const ticket of result.uploadTickets) {
      const base64 = byId.get(ticket.assetId);
      if (!base64) throw new Error("图片清单不完整，请重新打包这一章");
      const url = new URL(ticket.path, window.location.origin);
      if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/chapter-delivery/media/") || url.search)
        throw new Error("图片上传地址无效");
      const response = await fetch(url, { method: "PUT", redirect: "error", headers: {
        authorization: `Bearer ${ticket.token}`, "content-type": ticket.mime,
      }, body: decodedBase64(base64) });
      if (!response.ok) throw new Error("图片上传没有完成，请重试");
    }
  }
  async function createDeliveryAttempt(kind: "link" | "return") {
    if (!active) throw new Error("请先选择一章");
    const output = await exportPackage.mutateAsync({ chapterId: active.id, changeNote: changeNote.trim() || undefined });
    if (output.droppedImages || output.missingImageBytes) throw new Error("章节图片未能完整读取，暂未发送。请重新选择缺失图片后重试");
    return { kind, requestId: crypto.randomUUID(), package: output.package, images: output.images };
  }
  async function deliverActiveChapter(kind: "link" | "return") {
    if (!active) return;
    await run(async () => {
      let attempt = deliveryAttempt.current;
      if (!attempt || attempt.kind !== kind) {
        attempt = await createDeliveryAttempt(kind);
        deliveryAttempt.current = attempt;
      }
      const payload = { package: attempt.package, requestId: attempt.requestId };
      const result = kind === "link"
          ? await deliveryClaimLink.mutateAsync(payload)
          : await deliveryReturn.mutateAsync(payload);
      await uploadDeliveryAssets(result, attempt.images);
      await deliveryInbox.refetch();
      if (kind === "link" && "claimUrl" in result && result.claimUrl) {
        const claimUrl = new URL(String(result.claimUrl), window.location.origin);
        if (claimUrl.origin !== window.location.origin || !/^\/chapter\/claim\/[A-Za-z0-9_-]{43}$/.test(claimUrl.pathname))
          throw new Error("领取链接地址无效");
        setClaimLink(claimUrl.href);
        try {
          await navigator.clipboard.writeText(claimUrl.href);
          toast.success("故事链接已复制");
        } catch { toast.success("领取链接已生成，请复制下方链接"); }
      } else toast.success("章节已发送");
      deliveryAttempt.current = null;
    });
  }
  async function loadDelivery(deliveryId: string) {
    const result = await utils.chapterDelivery.read.fetch({ deliveryId });
    setSelectedDelivery({ ...result, deliveryId, kind: result.delivery.kind, status: result.delivery.status });
  }
  async function importDelivery(mode: "keep" | "append") {
    if (!selectedDelivery) return;
    await run(async () => {
      const deliveryId = selectedDelivery.deliveryId;
      const currentStoryId = mode === "append" ? props.storyId : null;
      const attempt = deliveryImportAttempt(deliveryId, mode, currentStoryId);
      // Refresh short-lived media capabilities before retries. The import
      // request id and destination stay fixed until both import and resolution
      // have a durable receipt.
      const fresh = await utils.chapterDelivery.read.fetch({ deliveryId });
      setSelectedDelivery({ ...fresh, deliveryId, kind: fresh.delivery.kind, status: fresh.delivery.status });
      const images = await readDeliveryImages(fresh.imageUrls);
      const result = await deliveryImport.mutateAsync({
        requestId: attempt.requestId, mode, storyId: currentStoryId ?? undefined,
        package: fresh.package, images,
      });
      if (result.outcome === "candidate") {
        rememberDeliveryCandidate(fresh.package.packageId, deliveryId);
        forgetDeliveryImportAttempt(deliveryId);
      } else {
        await deliveryResolve.mutateAsync({ deliveryId, status: result.outcome === "append" ? "appended" : "kept" });
        forgetDeliveryImportAttempt(deliveryId);
      }
      setSelectedDelivery(null); setDeliveryPanel(null);
      await deliveryInbox.refetch();
      if (result.storyId === props.storyId) {
        await state.reloadList();
        if (result.chapterId) { await state.open(result.chapterId); await utils.chapters.candidates.invalidate({ chapterId: result.chapterId }); }
      }
      toast.success(result.outcome === "candidate" ? "已生成回发候选，请对照后采用" : "章节已导入");
    });
  }
  const pending =
    candidates.data?.candidates.filter(
      candidate => candidate.status === "pending"
    ) ?? [];
  const candidate = pending.find(item => item.id === comparison?.id);
  useEffect(() => { setComparison(null); setHistoryComparison(null); setGeneratedOpen(false); }, [active?.id]);
  // 用户决定：“生成新版本”成功后直接把新稿写入当前章节正文（会生成新的章节版本，旧版本仍可在历史里恢复）。
  // 若章节里还有未保存的手动修改，不覆盖，改为打开“生成的文字”对照让用户自己采用。
  const pendingGeneratedAdopt = useRef(false);
  useEffect(() => {
    const onGenerated = () => { pendingGeneratedAdopt.current = true; };
    window.addEventListener("dt:show-generated-text", onGenerated);
    return () => window.removeEventListener("dt:show-generated-text", onGenerated);
  }, []);
  useEffect(() => {
    if (!pendingGeneratedAdopt.current || !active || !props.body.trim()) return;
    if (props.body === active.blocks.body) { pendingGeneratedAdopt.current = false; return; }
    pendingGeneratedAdopt.current = false;
    const hasLocalEdits = Boolean(writingDraft && (writingDraft.body !== active.blocks.body || writingDraft.title !== active.title));
    if (hasLocalEdits) { setGeneratedOpen(true); toast.info("新稿已生成；你在本章还有未保存的修改，请对照后选择采用。"); return; }
    void run(async () => {
      await state.saveText({ title: props.title.slice(0, 200) || active.title, body: props.body });
      await versions.refetch(); setGeneratedOpen(false);
    }, false);
  }, [props.body, props.title, active?.id, active?.blocks.body]);
  useEffect(() => {
    for (const item of candidates.data?.candidates ?? []) {
      if (item.status === "pending") continue;
      const deliveryId = deliveryCandidateMap()[item.packageId];
      if (!deliveryId) continue;
      void deliveryResolve.mutateAsync({ deliveryId, status: item.status === "adopted" ? "adopted" : "declined" })
        .then(async () => { forgetDeliveryCandidate(item.packageId); await deliveryInbox.refetch(); await sharingHistory.refetch(); })
        .catch(() => toast.error("章节已处理，收件箱状态稍后重试同步"));
    }
  }, [candidates.data?.candidates]);
  async function openLatestComparison() {
    await run(async () => {
      if (!active) return;
      const fresh = await utils.client.chapters.get.query({ chapterId: active.id });
      setHistoryComparison({ ...fresh, version: fresh.chapter.version, latest: true, current: active });
      setComparison(null); setGeneratedOpen(false); setHistoryOpen(false);
    }, false);
  }
  async function openBookChapter(chapterId: number) {
    await state.open(chapterId);
    if (readingScope.current !== snapshotScope) return;
    const url = new URL(window.location.href);
    url.searchParams.set("storyId", String(props.storyId));
    url.searchParams.set("chapterId", String(chapterId));
    window.history.replaceState(window.history.state, "", url);
  }
  function editSavedImage(source: BookPictureChatSource) {
    const spine = storySpineStore.getState();
    const inScope = () => {
      const current = storySpineStore.getState();
      return readingScope.current === snapshotScope && current.activeStoryId === props.storyId &&
        current.accountId === spine.accountId && current.storyScopeEpoch === spine.storyScopeEpoch;
    };
    void run(async () => {
      if (source.blockId && (currentSnapshot || !viewingSnapshot)) {
        const kind = currentSnapshot?.kind ?? currentKind;
        const chapters = kind === currentKind ? state.chapters :
          await utils.client.chapters.list.query({ storyId: props.storyId, kind });
        if (!inScope()) return;
        const matches = chapters.filter(chapter => bookManuscriptModules(chapter.blocks)
          .some(({ row, image }) => row?.id === source.blockId && image?.url === source.url && !image.videoUrl));
        if (matches.length === 1) {
          const chapterId = matches[0].id;
          if (chapterId !== active?.id) {
            await writing.current?.prepare();
            if (!inScope()) return;
            await openBookChapter(chapterId);
          }
          if (!inScope()) return;
          if (kind !== currentKind) setManuscriptKind(kind);
          setShotTarget({ chapterId, moduleId: source.blockId, offset: 0, editImageUrl: source.url });
          return;
        }
      }
      const material = await utils.storyAgent.storyMaterialState.fetch({ storyId: props.storyId });
      if (!inScope()) return;
      const images = [...(material?.warehouseImages ?? []), ...(material?.visualAssets?.images ?? [])]
        .filter(image => image.storyId === props.storyId && image.availability !== "missing" && image.status !== "rejected");
      const image = images.find(image => image.imageUrl === source.url && (source.imageId === undefined || image.id === source.imageId));
      if (!image) throw new Error(_ui("这张图片在当前故事中不可用"));
      referenceBookPictureForEdit(props.storyId, { imageId: image.id, imageUrl: image.imageUrl, label: "#" + image.id });
    }, false);
  }
  function produceSavedCue(cue: SavedShotCue, chat?:BookShotPictureTarget) {
    if (snapshot?.kind !== "storyboard") return;
    void run(async () => {
      const chapters = await utils.client.chapters.list.query({storyId: props.storyId, kind: "storyboard"});
      if (readingScope.current !== snapshotScope) return;
      const matches = chapters.filter(c => c.blocks.shotTextOrigin?.trialId === cue.originTrialId &&
        c.blocks.writingStyle?.some(row => row.id === cue.moduleId));
      if (matches.length !== 1) throw new Error(_ui("这版的镜头已和工作稿不同。请先打开版本对比，核对要制作的镜头。"));
      const chapterId = matches[0].id;
      if (chapterId !== active?.id) {
        await writing.current?.prepare();
        await openBookChapter(chapterId);
      }
      if (readingScope.current !== snapshotScope) return;
      setManuscriptKind("storyboard");
      // Video uses the on-page image selection and motion editor. Other outputs open in a dialog.
      if (cue.output === "video") openReading(props.accountId, props.storyId, "");
      setShotTarget({chapterId, moduleId: cue.moduleId, offset: 0, output: cue.output, savedSourceKey: cue.sourceKey,
        currentEditionPictures:Boolean(savedPictureChapters), chatAction:chat?.action, initialDescription:chat?.description, extraPictures:chat?.extraPictures});
    }, false, false, chat ? message => {
      if (readingScope.current===snapshotScope) recordBookProductionTurn(props.storyId,chat.action,message);
    } : undefined);
  }
  function chooseManuscript(id: string) {
    const saved = workflow.data?.state.versions.find(v => v.id === id);
    const trial = readings.find(d => d.id === id);
    const chapterChoice = chapterChoices.find(choice => choice.value === id);
    const nextKind = id === "text" || id === "storyboard" ? id : trial || chapterChoice ? "storyboard" : undefined;
    if (!saved && !nextKind) return;
    const switchEditor = nextKind !== undefined && (nextKind !== currentKind || Boolean(chapterChoice && chapterChoice.id !== active?.id));
    void run(async () => {
      if (!switchEditor) await saveReading.current?.();
      if (switchEditor && nextKind) {
        const chapters = await utils.client.chapters.list.query({storyId:props.storyId,kind:nextKind});
        const chapter = chapterChoice ? chapters.find(c => c.id === chapterChoice.id) : defaultManuscriptChapter(chapters);
        if (chapterChoice && !chapter) throw new Error(_ui("所选版本暂不可用，请重新选择。"));
        if (chapter) await openBookChapter(chapter.id);
        else {
          const url = new URL(window.location.href);
          url.searchParams.delete("chapterId");
          history.replaceState(history.state, "", url);
        }
      }
      if (nextKind) setManuscriptKind(nextKind);
      openReading(props.accountId,props.storyId,trial?.id ?? "",saved?.id);
      setComparingReading(null);
      setHistoryOpen(false);
    }, switchEditor);
  }
  const organizeReading = trpc.bookWorkflow.organizeReading.useMutation({ retry: false });
  const organizeAttempt = useRef<{ key: string; id: string } | null>(null);
  const organizeCurrent = () => run(async () => {
    const storyId = props.storyId;
    const { drafts } = await utils.bookWorkflow.get.fetch({storyId}, {staleTime: 0});
    const expectedFingerprint = drafts.storyboard.fingerprint;
    const key = [props.accountId, storyId, expectedFingerprint].join(":");
    if (organizeAttempt.current?.key !== key) organizeAttempt.current = {key, id: crypto.randomUUID()};
    const next = await organizeReading.mutateAsync({storyId, expectedFingerprint, id: organizeAttempt.current.id});
    organizeAttempt.current = null;
    await utils.bookWorkflow.get.invalidate({storyId});
    setHistoryOpen(false);
    openReading(props.accountId, storyId, next.id);
  });
  function openShotTarget(target: BookShotEditTarget) {
    if (target.chapterId === active?.id) setShotTarget(target);
    else void run(async () => {
      if (readingScope.current !== snapshotScope) return;
      await openBookChapter(target.chapterId);
      if (readingScope.current === snapshotScope) setShotTarget(target);
    }, true, false, target.chatAction ? message => {
      if (readingScope.current===snapshotScope) recordBookProductionTurn(props.storyId,target.chatAction!,message);
    } : undefined);
  }
  const focusedPicture = useBookPictureFocus(s=>s.at?.storyId===props.storyId ? s.at : null);
  useEffect(() => {
    if (!focusedPicture || focusedPicture.epoch !== storySpineStore.getState().storyScopeEpoch ||
        !active || focusedPicture.chapterId===active.id || displayMode!=="text" || selectedTrial || viewingSnapshot ||
        state.selectedKind!=="storyboard" || comparison || historyComparison || busy || newerVersion ||
        !state.chapters.some(chapter=>chapter.id===focusedPicture.chapterId)) return;
    void run(()=>openBookChapter(focusedPicture.chapterId));
  }, [focusedPicture]);
  useEffect(() => {
    if (displayMode !== "text" || (viewingSnapshot ? snapshot?.kind : state.selectedKind) !== "storyboard" || selectedTrial) return;
    const receive = (event: Event) => {
      const target = (event as CustomEvent<BookShotPictureTarget>).detail;
      if (!target || event.defaultPrevented || target.storyId !== props.storyId || target.accountId !== props.accountId) return;
      event.preventDefault();
      const reply = (message: string) => target.placement ? target.placement(message) : recordBookProductionTurn(props.storyId,target.action,message);
      if (target.edition && (target.edition.version !== selectedVersionId || target.edition.reading !== reading)) {
        reply("稿件已切换，请重新选择。");
        return;
      }
      if (!target.placement) clearProductionQuestion();
      if (comparison || historyComparison || comparingReading || generatedOpen || busy || lock.current || newerVersion) {
        reply("请先完成当前保存或版本核对，再打开画面。");
        return;
      }
      const chapters = snapshot ? snapshot.chapters : productionChapters.map(ch => ch.id===active?.id && writingDraft
        ? {...ch,blocks:{...ch.blocks,body:writingDraft.body,writingStyle:writingDraft.writingStyle}} : ch);
      const choice = resolvePictureChat(chapters,snapshotScope,target);
      if (target.placement) {
        if (!choice.moduleId || !choice.shotId || !choice.number || !choice.shotNo) {
          reply(choice.reply ?? "未能定位到唯一图位，请重新选择。");
          return;
        }
        const matches = snapshot ? savedPictureChapters?.filter(c =>
          c.blocks.shotTextOrigin?.trialId === choice.originTrialId && c.blocks.writingStyle?.some(row => row.id === choice.moduleId)) :
          productionChapters.filter(c => c.id === choice.chapterId);
        if (matches?.length !== 1) { reply("稿件或图位已变化，请回到对应工作稿核对。"); return; }
        const chapter = matches[0];
        const local = !snapshot && chapter.id === active?.id ? writingDraft : null;
        target.placement({ chapterId: chapter.id, shotId: choice.shotId, title:choice.title, pictureModuleId: choice.moduleId,
          shotNo: choice.shotNo, number: choice.number, revision: local?.baseVersion ?? chapter.version, sourceKey:choice.sourceKey,
          pendingDraft: !!local && (local.title !== chapter.title || local.body !== chapter.blocks.body ||
            !sameWritingStyle(local.writingStyle,chapter.blocks.writingStyle) || !!local.changeNote?.trim()),
          workingChapterId: snapshot ? undefined : active?.id });
        return;
      }
      if ("reply" in choice && choice.reply) {
        recordBookProductionTurn(props.storyId,target.action,choice.reply,choice.basis && choice.pick!==undefined
          ? id=>["book-draw",choice.basis,choice.pick,target.origin ?? id.slice("book-production:".length),crypto.randomUUID().slice(0,8)].join("|") : undefined);
        return;
      }
      if (!choice.moduleId || !choice.sourceKey) return;
      if (snapshot) produceSavedCue({moduleId:choice.moduleId, output:"image", sourceKey:choice.sourceKey, originTrialId:choice.originTrialId},target);
      else if (choice.chapterId) openShotTarget({chapterId:choice.chapterId,moduleId:choice.moduleId,offset:0,output:"image",
        chatAction:target.action,initialDescription:target.description,extraPictures:target.extraPictures,chatSourceKey:choice.sourceKey});
    };
    window.addEventListener(prepareBookShotPictureEvent, receive);
    return () => window.removeEventListener(prepareBookShotPictureEvent, receive);
  });
  const openEditableDraft = trpc.chapters.openShotDraft.useMutation({ retry: false });
  const reader = displayMode === "text" && state.selectedKind === "storyboard" && <ShotManuscriptReader storyId={props.storyId} hideEmpty={state.chapters.some(c => c.blocks.writingStyle?.some(r => r.format === "shot"))} busy={busy} onEdit={trialId => void run(async () => {
    const { chapterId } = await openEditableDraft.mutateAsync({storyId: props.storyId, trialId});
    await state.reloadList();
    await openBookChapter(chapterId);
  })} />;
  const editorControls = (_changeNote?: ReactNode, liveDraft?: ChapterWritingDraft) => (
    <>
      <nav
        aria-label={_ui("章节栏")}
        className="flex flex-wrap items-start gap-2 border-b border-[var(--panel-border)] pb-3"
      >
        {active && <button className={button} aria-expanded={historyOpen} onClick={() => { setHistoryOpen(!historyOpen); void versions.refetch(); void sharingHistory.refetch(); }}>{_ui(displayMode === "text" ? "对比与记录" : "版本")}{newerVersion ? _ui(" · 有更新") : ''}</button>}
        <button className={button} disabled={busy} onClick={() => requestNewVersion({ storyId: props.storyId, accountId: props.accountId })}>{_ui("生成新版本")}</button>
      </nav>
      {displayMode === "text" && active && <BookFrameCatalog.Provider value={pictureList.data ?? []}><BookShotDocument storyId={props.storyId} showScenes={showScenes} key={`${props.storyId}:${active.blocks.shotTextOrigin?.trialId ?? "book"}`} preceding={shotOffset}
        pictureVersions={busy ? undefined : (chapterId, moduleId) => pictureVersions(moduleId, chapterId)}
        onEdit={busy ? undefined : openShotTarget} chapters={productionChapters.map(chapter =>
        chapter.id === active.id && liveDraft ? { id: chapter.id, blocks: liveDraft } : chapter
      )} /></BookFrameCatalog.Provider>}
      {!active && reader}
      {(state.error || state.queryError) && (
        <p role="alert" className="text-sm text-destructive">
          {state.error || state.queryError}{_ui("。本机草稿仍保留。")}<button
            className={button}
            onClick={() => {
              if (
                window.confirm(
                  "重新读取服务端版本？未保存的本机排版仍留在原缓存中。"
                )
              )
                void run(state.refresh, false);
            }}
          >
            {_ui("重新读取")}</button>
        </p>
      )}
      {active && (
        <>
          {newerVersion && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--panel-border)] bg-[var(--nayin-accent)]/10 p-3 text-sm">
            <span>{state.externalVersion ? _ui("这个故事已在其他页面更新到版本 {0}，要接收吗？", [newerVersion]) : _ui("本机草稿与已保存版本不同，要查看并接收吗？")} {_ui("当前文字会保留。")}</span>
            <button className={button} disabled={busy} onClick={() => void openLatestComparison()}>{_ui("查看并接收")}</button>
          </div>}
          {pending.length > 0 && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
            <span>{pending.map(item => item.senderName).filter((name, index, all) => all.indexOf(name) === index).join('、')} {_ui("发来了")}{" "}{pending.length} {_ui("个新版本，是否接收？")}</span>
            <button className={button} onClick={() => setHistoryOpen(true)}>{_ui("查看更新")}</button>
          </div>}
          {deliveryInbox.data?.some(row => row.status === 'pending') && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
            <span>{_ui("收件箱有 {0} 份待接收稿件{1}。", [deliveryInbox.data.filter(row => row.status === 'pending').length, deliveryInbox.data.some(row => row.status === 'pending' && row.kind === 'return') ? _ui("，包含别人发回的修改") : ''])}</span>
            <button className={button} onClick={() => { if (window.dispatchEvent(new CustomEvent(OPEN_STORY_MAILBOX, { cancelable: true, detail: { section: "legacy" } }))) setDeliveryPanel("inbox"); }}>{_ui("查看来稿")}</button>
          </div>}
          {historyOpen && <section aria-label={_ui("版本列表")} className="space-y-3 border-y py-3">
            {displayMode === "text" && state.selectedKind === "storyboard" && <button type="button" className={button} disabled={busy || !workflow.data} onClick={() => void organizeCurrent()}>{_ui("按栏目整理新版")}</button>}
            {reader && <details className="text-sm"><summary className="cursor-pointer">{_ui("镜头试稿与参考")}</summary>{reader}</details>}
            {workflow.data && <>
              {displayMode !== "text" && <label className="text-sm">{_ui("稿件")} <select aria-label={_ui("查看稿件版本")} className="rounded border bg-transparent p-1" value={state.selectedKind ?? workflow.data.preferredKind} onChange={event => { const kind = event.target.value as ManuscriptKind; void run(async () => setManuscriptKind(kind)); }}>
                {(["text", "storyboard"] as const).filter(kind => workflow.data.drafts[kind].count > 0).map(kind => <option key={kind} value={kind}>{kind === "text" ? _ui("文字版") : _ui("分镜版")}</option>)}
              </select></label>}
              <VideoBookHistory key={`${props.accountId}:${props.storyId}:${state.selectedKind}`} working={state.chapters.map(c => c.id === active.id && liveDraft
                ? { ...c, title: liveDraft.title, blocks: { ...c.blocks, body: liveDraft.body, writingStyle: liveDraft.writingStyle } } : c)} state={workflow.data.state} kind={state.selectedKind ?? workflow.data.preferredKind} storyId={props.storyId} accountId={props.accountId} />
            </>}

            <p className="text-xs">{_ui("章节草稿修订")}{" "}{active.version} · {active.blocks.attribution?.editorName || _ui("未记录编辑者")}{_ui("。选择版本只打开对比，不会替换正在写的内容。")}</p>
            {newerVersion && <button className={button} disabled={busy} onClick={() => void openLatestComparison()}>{_ui("最新已保存版本")}{" "}{newerVersion} {_ui("· 打开对比")}</button>}
            {props.body.trim() && props.body !== active.blocks.body && <button className={button} onClick={() => {
              setGeneratedOpen(true); setHistoryComparison(null); setComparison(null); setHistoryOpen(false);
            }}>{_ui("生成的文字 · 打开对比")}</button>}
            {pending.map(item => <div key={item.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span>{item.senderName} {_ui("发来的版本 ·")}{" "}{new Date(item.createdAt).toLocaleString()} · {item.title}</span>
              {item.blocks.attribution?.changeNote && <p className="w-full">{item.blocks.attribution.changeNote}</p>}
              <button className={button} disabled={busy} onClick={() => {
                setComparison({ id: item.id, current: active }); setHistoryComparison(null); setGeneratedOpen(false); setHistoryOpen(false);
              }}>{_ui("打开对比")}</button>
              <button className={button} disabled={busy} onClick={() => void run(async () => {
                await resolve.mutateAsync({ candidateId: item.id, status: 'dismissed' }); await candidates.refetch();
              }, false)}>{_ui("删除这条")}</button>
            </div>)}
            {versions.isPending && <p className="text-xs">{_ui("正在读取版本…")}</p>}
            {versions.error && <p role="alert" className="text-xs">{_ui("版本暂未读到，请关闭后重新打开。")}</p>}
            <ul className="max-h-48 space-y-2 overflow-y-auto">
              {versions.data?.map(version => <li key={version.version} className="flex flex-wrap items-center gap-2 border-b py-2 text-sm">
                <span>{version.attribution?.editorName || _ui("未记录编辑者")} · {new Date(version.createdAt).toLocaleString()} {_ui("· 版本")}{" "}{version.version}</span>
                <button className={button} disabled={busy} onClick={() => void run(async () => {
                  const old = await utils.chapters.version.fetch({ chapterId: active.id, version: version.version });
                  setHistoryComparison({ ...old, version: version.version, current: active });
                  setGeneratedOpen(false); setComparison(null); setHistoryOpen(false);
                }, false)}>{_ui("打开对比")}</button>
                {version.attribution?.changeNote && <p className="w-full">{version.attribution.changeNote}</p>}
              </li>)}
            </ul>
            {!versions.isPending && !versions.error && !versions.data?.length && <p className="text-xs text-muted-foreground">{_ui("还没有已保存的旧版本。")}</p>}
            <details>
              <summary className="cursor-pointer text-xs">{_ui("分享记录")}</summary>
              {active.blocks.attribution?.sourceName && <p className="text-xs">{_ui("来源署名：")}{active.blocks.attribution.sourceName}</p>}
              {sharingHistory.isPending && <p className="text-xs">{_ui("正在读取分享记录…")}</p>}
              {sharingHistory.error && <p role="alert" className="text-xs">{_ui("分享记录暂未读到，请重新打开版本。")}</p>}
              <ul className="space-y-2 py-2 text-xs">{sharingHistory.data?.map(item => <li key={item.id}>
                {item.direction === 'sent' ? _ui("你 → {0}", [item.recipientName]) : _ui("{0} → 你", [item.senderName])} · {({pending:_ui("等待接收"),kept:_ui("已留下"),appended:_ui("已加入"),adopted:_ui("已采用"),declined:_ui("已谢绝"),expired:_ui("已过期")} as Record<string,string>)[item.status] || item.status} · {new Date(item.createdAt).toLocaleString()}
              </li>)}</ul>
              <p className="text-xs text-muted-foreground">{_ui("显示你参与的最近200条收发记录；未接受的修改不会替换当前版本。")}</p>
            </details>
          </section>}
          {(generatedOpen || historyComparison || candidate) && <section aria-label={_ui("版本对照操作")} className="space-y-2 border-y py-3">
            <p className="text-xs text-muted-foreground">{_ui("左边是所选版本，右边是当前稿。红色删除线是旧稿中删掉的文字，红色下划线是当前稿新增的文字。可以复制旧稿文字，粘贴到右边继续编辑。")}</p>
            {displayMode !== 'text' && <ChapterComparison mode={generatedOpen ? 'text' : 'images'} current={comparisonCurrent!}
              candidate={generatedOpen ? { ...active, title: props.title, blocks: { ...active.blocks, body: props.body } } : historyComparison?.chapter ?? candidate!}
              currentUrls={state.imageUrls} candidateUrls={historyComparison?.imageUrls ?? candidates.data?.imageUrls ?? {}}
              candidateLabel={generatedOpen ? _ui("生成的文字") : historyComparison ? _ui("版本 {0}", [historyComparison.version]) : _ui("收到的版本")} />}
            <div className="flex flex-wrap gap-2">
              <button className={button} disabled={busy} onClick={() => void run(async () => {
                if (generatedOpen) {
                  await state.saveText({ title: props.title.slice(0, 200) || active.title, body: props.body });
                } else if (historyComparison) {
                  if (!historyComparison.latest || state.version() > historyComparison.version) {
                    await restore.mutateAsync({ chapterId: active.id, version: historyComparison.version, expectedVersion: state.version() });
                    await state.refresh();
                  } else {
                    await state.acceptLatest(historyComparison.version);
                  }
                } else if (candidate) {
                  await resolve.mutateAsync({ candidateId: candidate.id, status: 'adopted', expectedVersion: state.version() });
                  await state.refresh(); await candidates.refetch();
                }
                await versions.refetch(); setGeneratedOpen(false); setHistoryComparison(null); setComparison(null);
              }, true, historyComparison?.latest === true)}>{_ui("采用所选版本（保留当前稿）")}</button>
              {displayMode === 'text' && historyComparison?.latest && <button className={button} disabled={busy} onClick={()=>void run(async()=>{
                await versions.refetch();setHistoryComparison(null);
              }, true, true)}>{_ui("保留我的修改")}</button>}
              <button className={button} onClick={() => { setGeneratedOpen(false); setHistoryComparison(null); setComparison(null); }}>{_ui("结束对比")}</button>
            </div>
          </section>}
        </>)}
    </>
  );
  return (
    <BookCharacterReview storyId={props.storyId} accountId={props.accountId} chapterId={viewingSnapshot ? undefined : active?.id}
      chapters={otherKind ? compareChapters.data : state.chapters}
      portraits={portraits.data}
      workflow={displayMode === "text" && !selectedTrial && (!viewingSnapshot || currentSnapshot) ? workflow.data : undefined}
      version={viewingSnapshot ? currentSnapshot : workflow.data?.state.versions.find(v => v.id === workflow.data?.state.current[currentKind])}>
    <div className="space-y-3" aria-label={_ui("故事章节")}>
      {displayMode === "text" && <LiveBookWriting key={`${props.accountId}:${props.storyId}`} storyId={props.storyId} />}
      {displayMode === "text" && <section aria-label={_ui("稿件版本")} className="space-y-3">
        <BookManuscriptPicker kind={snapshot?.kind ?? currentKind} value={versionId || (selectedTrial && selectedTrial.id) || workingChoice?.value || currentKind} storyboardOnly={storyboardOnly}
          chapterChoices={chapterChoices} collaborationVersions={collaborationUpdates.map(update => ({ entryId: update.entryId,
            authorName: update.authorName, savedAt: update.savedAt, joined: update.joined }))} onSelectCollaboration={setCollaborationEntryId}
          versions={workflow.data?.state.versions ?? []} readings={readings} disabled={busy || workflow.isPending} onSelect={chooseManuscript}/>
        <CollaborationReviewDialog storyId={props.storyId} entryId={collaborationEntryId ?? ""} open={Boolean(collaborationEntryId)}
          onOpenChange={open => { if (!open) setCollaborationEntryId(null); }}/>
        {!viewingSnapshot && !selectedTrial && active && <span className="ml-2 text-xs tabular-nums text-muted-foreground">{_ui("章节草稿修订")} {active.version}</span>}
        {selectedTrial && <span className="ml-2 text-xs tabular-nums text-muted-foreground">{_ui("试稿修订")} {selectedTrial.revision}</span>}
        <BookCharacterInvite/>
        {(viewingSnapshot ? snapshot?.kind === "storyboard" : selectedTrial || currentKind === "storyboard") &&
          <BookStoryboardSequence storyId={props.storyId} accountId={props.accountId}
            chapters={sequencePages ? bookProductionChapters(sequencePages.map((page, i) => ({ ...page, id: i + 1 }))) :
              productionChapters.map(ch => ch.id === active?.id && writingDraft
                ? { ...ch, blocks: { ...ch.blocks, body: writingDraft.body, writingStyle: writingDraft.writingStyle } } : ch)}
            catalog={snapshot || selectedTrial ? undefined : pictureList.data}/>}
        {workflow.isError && <p role="alert">{_ui("稿件版本暂时无法读取。")}</p>}
        {viewingSnapshot && !snapshot && !workflow.isError && <p role="status">{_ui(workflow.isPending ? "正在读取所选版本…" : "这份稿件在当前故事中不可用，请选择其他版本。")}</p>}
        {(selectedTrial || snapshot) && <button type="button" className={button} onClick={() => setComparingReading(snapshot?.id ?? (selectedTrial ? selectedTrial.id : null))}>{_ui("打开对比")}</button>}
        {comparingReading && (snapshot?.id === comparingReading || (selectedTrial && selectedTrial.id === comparingReading)) && workflow.data &&
          (otherKind && !compareChapters.data ? <p role="status">{_ui(compareChapters.isError ? "当前工作稿读取失败。" : "正在读取当前工作稿…")}</p> :
            <ManuscriptComparison key={"compare:"+comparingReading} selectedId={comparingReading} kind={snapshot?.kind ?? "storyboard"} state={workflow.data.state}
              working={otherKind ? compareChapters.data ?? [] : state.chapters} close={() => setComparingReading(null)} />)}
        {snapshot && <BookFrameCatalog.Provider value={savedPictureChapters ? pictureList.data ?? [] : []}>
          <SavedManuscriptReader key={snapshot.id} version={snapshot} table={storyboardOnly} busy={busy} onProduce={produceSavedCue} onEditImage={editSavedImage} castChapters={savedPictureChapters}
            pictureVersions={!busy && snapshot.id === workflow.data?.state.current.storyboard ? pictureVersions : undefined} />
        </BookFrameCatalog.Provider>}
        {selectedTrial && <FilmVersionDraft key={selectedTrial.id} storyId={props.storyId} readingId={selectedTrial.id} table={storyboardOnly} flushRef={saveReading} request="" blocked={busy} onDone={()=>void state.reloadList()}
          onAdoptPicture={async (target, revision) => {
            try {
              if (active?.id === target.chapterId) await state.acceptLatest(revision);
              else await openBookChapter(target.chapterId);
              setShotTarget(target);
            } catch (cause) { toast.error(cause instanceof Error ? cause.message : _ui("请重新打开画面描述。")); }
          }}/>}
      </section>}
      {!active && editorControls()}
      {!active && !state.loading && !state.queryError && state.selectedKind !== "storyboard" && !props.body.trim() &&
        <button className={button} disabled={busy} onClick={() => void startWriting()}>{_ui("开始写文字")}</button>}
      {active && (<>
          <div hidden={displayMode !== "text" || Boolean(selectedTrial) || viewingSnapshot} className="space-y-3">
            {displayMode === "text" && <BookFrameCatalog.Provider value={pictureList.data?.filter(row => row.chapterId === active.id) ?? []}><ChapterWriting table={storyboardOnly} storyboard={state.selectedKind === "storyboard"} showScenes={showScenes} key={`${active.id}:${state.epoch}`} chapter={active} precedingShots={shotOffset + precedingBookShots(productionChapters, active.id)}
              shotTarget={shotTarget?.chapterId === active.id ? shotTarget : null} onShotFocused={() => setShotTarget(null)}
              titleEditor={active.blocks.chatDocument ? undefined : titleEditor}
              renderHeader={editorControls}
              footerActions={<BookSendMenu disabled={busy} onShare={openBookShare} onPlatform={platform => void run(async () => {
                if (currentShareScope.current !== shareScope) return;
                const draft = writing.current?.snapshot();
                if (!draft) throw new Error("请回到当前书稿后重试");
                const story = storySpineStore.getState();
                const title = story.activeStoryId === props.storyId && story.accountId === props.accountId
                  ? story.storyTitle || draft.title : draft.title;
                bookShareArticle(title, draft.body, platform);
                setPlatformShare({ scope: shareScope, title, body: draft.body, platform });
              })} delivery={deliveryEnabled.data?.enabled ? {
                onCreateLink: () => { setDeliveryPanel("send"); setSelectedDelivery(null); setClaimLink(""); },
                onInbox: () => { if (window.dispatchEvent(new CustomEvent(OPEN_STORY_MAILBOX, { cancelable: true, detail: { section: "legacy" } }))) { setDeliveryPanel("inbox"); setSelectedDelivery(null); void deliveryInbox.refetch(); } },
                ...(active.blocks.lineage?.parentPackageId ? { onReturn: () => setDeliveryPanel("send") } : {}),
              } : undefined} />}
              scope={`${props.accountId ?? "current"}:${props.storyId}`} handle={writing}
              readBase={async version => (await utils.client.chapters.version.query({chapterId:active.id,version})).chapter}
              readLatest={async () => (await utils.client.chapters.get.query({chapterId:active.id})).chapter}
              save={async draft => {
                const saved = await state.saveText(draft, (state.externalVersion || localDraftConflict) && historyComparison?.latest ? historyComparison.version : undefined);
                if (state.selectedKind === "storyboard" && props.accountId) void pictureList.refetch();
                return saved;
              }} onChange={setWritingDraft} disabled={busy}
              reviewedVersion={historyComparison?.latest ? historyComparison.version : undefined}
              comparison={generatedOpen ? { body: props.body, title: props.title, label: _ui("生成的文字") }
                : historyComparison ? { body: historyComparison.chapter.blocks.body, title: historyComparison.chapter.title, label: _ui("版本 {0}", [historyComparison.version]), editorName: historyComparison.chapter.blocks.attribution?.editorName, note: historyComparison.chapter.blocks.attribution?.changeNote }
                : candidate ? { body: candidate.blocks.body, title: candidate.title, label: _ui("收到的版本"), editorName: candidate.senderName, note: candidate.blocks.attribution?.changeNote } : undefined} /></BookFrameCatalog.Provider>}
          </div>
          {displayMode === "images" && render({
            ...props,
            layoutHeader: <div className="space-y-3 pb-3">{editorControls()}</div>,
            scope: `chapter:${props.accountId ?? "current"}:${props.storyId}:${active.id}:v${active.version}:${state.epoch}`,
            title: active.title,
            body: active.blocks.body,
            assets: [...props.assets, ...chapterImageAssets(active, state.imageUrls)],
            hasAlbum: false,
            adoptedCoverId:
              !active.layout &&
              active.blocks.draftMirror?.source === props.scope
                ? props.adoptedCoverId
                : null,
            onGenerateCover: props.onGenerateCover
              ? (instruction, selectedText) => props.onGenerateCover!(instruction, selectedText || active.blocks.body)
              : undefined,
            onGenerateIllustration: props.onGenerateIllustration
              ? (coverId, instruction, selectedText) => props.onGenerateIllustration!(coverId, instruction, selectedText || active.blocks.body)
              : undefined,
            onGenerateTexture: undefined,
            onIllustrationsChange: undefined,
            onOpenCoverStudio: undefined,
            advancedEditor: undefined,
            advancedOpen: false,
            chapterSession: {
              initial: mapChapterImages(active.layout, state.imageUrls),
              settings: active.blocks.settings,
              change,
              prepare,
              legacyScope:
                !active.layout &&
                active.blocks.draftMirror?.source === props.scope
                  ? props.scope
                  : undefined,
              imageOptions: {
                coverUrl: active.blocks.coverKey
                  ? (state.imageUrls[active.blocks.coverKey] ??
                    active.blocks.coverKey)
                  : undefined,
                bodyTextureUrl: active.blocks.bodyTextureKey
                  ? (state.imageUrls[active.blocks.bodyTextureKey] ??
                    active.blocks.bodyTextureKey)
                  : undefined,
                illustrations: active.blocks.illustrations.map(item => ({
                  after: item.after,
                  imageUrl: state.imageUrls[item.key] ?? item.key,
                })),
              },
            },
          } as Props)}
        </>
      )}
      {platformShare?.scope === shareScope && <BookPlatformShareDialog key={`${shareScope}:${platformShare.platform}`} title={platformShare.title} body={platformShare.body} platform={platformShare.platform} onClose={() => setPlatformShare(null)} />}
      {textShare?.scope === shareScope && (textShare.book
        ? <ArtworkShareDialog key={shareScope} storyId={props.storyId} title={textShare.article.title} pages={textShare.book.pages} reading={textShare.book.reading} work={textShare.article.body.trim() ? textShare.article : undefined} defaultOpen hideTrigger onClose={() => setTextShare(null)} />
        : <StoryContextShareDialog key={shareScope} storyId={props.storyId} article={textShare.article} open onOpenChange={open => { if (!open) setTextShare(null); }} />)}
      {deliveryEnabled.data?.enabled && displayMode !== "text" && (
        <div className="flex flex-wrap gap-2 border-t border-[var(--panel-border)] pt-3" aria-label={_ui("章节投递")}>
          <button className={button} disabled={busy || !active} onClick={() => {
            setDeliveryPanel("send"); setSelectedDelivery(null);
            void deliverActiveChapter("link");
          }}>{_ui("生成故事链接")}</button>
          {active?.blocks.lineage?.parentPackageId && (
            <button className={button} disabled={busy} onClick={() => setDeliveryPanel("send")}>{_ui("发回修改稿")}</button>
          )}
          <button className={button} disabled={busy} onClick={() => {
            setDeliveryPanel("inbox"); setSelectedDelivery(null);
            void deliveryInbox.refetch();
          }}>{_ui("收件箱")}{deliveryInbox.data?.length ? `（${deliveryInbox.data.filter(row => row.status === "pending").length}）` : ""}</button>
        </div>
      )}
      {deliveryPanel === "send" && (
        <section className="space-y-2 rounded-xl border p-3" aria-label={_ui("投递章节")}>
          <p className="text-sm">{_ui("链接包含当前故事的文字与图片，打开后可接收。")}</p>
          {!claimLink && <button className={button} disabled={busy || !deliveryEnabled.data?.enabled} onClick={() => void deliverActiveChapter("link")}>{_ui("生成故事链接")}</button>}

          {active?.blocks.lineage?.parentPackageId && <button className={button} disabled={busy} onClick={() => void deliverActiveChapter("return")}>{_ui("发回原作者")}</button>}
          <button className={button} onClick={() => { setDeliveryPanel(null); deliveryAttempt.current = null; }}>{_ui("关闭")}</button>
          {claimLink && <div role="status" className="space-y-2 rounded-lg bg-[var(--panel-bg)] p-3">
            <p className="text-sm">{_ui("故事链接已准备好")}</p>
            <label className="block text-xs">{_ui("故事链接")}<input className={`${field} mt-1 w-full`} readOnly value={claimLink} onFocus={event => event.currentTarget.select()} />
            </label>
            <button className={button} onClick={() => { void navigator.clipboard.writeText(claimLink).then(() => toast.success("链接已复制")).catch(() => toast.error("请选中上方链接复制")); }}>{_ui("复制领取链接")}</button>
            <p className="text-xs">{_ui("在拾光小程序打开书稿，点「更多 → 接收网页故事」，粘贴链接后接收。链接只能由一个账号领取。")}</p>
          </div>}

        </section>
      )}
      {deliveryPanel === "inbox" && (
        <section className="space-y-3 rounded-xl border p-3" aria-label={_ui("章节投递收件箱")}>
          <div className="flex items-center justify-between"><h3 className="text-sm font-medium">{_ui("章节投递收件箱")}</h3><button className={button} onClick={() => void deliveryInbox.refetch()}>{_ui("刷新")}</button></div>
          {deliveryInbox.isPending && <p role="status" className="text-xs">{_ui("正在读取收件箱…")}</p>}
          {deliveryInbox.error && <p role="alert" className="text-xs">{_ui("收件箱暂时无法读取，请重试。")}</p>}
          {!deliveryInbox.isPending && !deliveryInbox.data?.some(row => row.status === "pending") && <p className="text-xs text-muted-foreground">{_ui("没有等待接收的章节。")}</p>}
          <ul className="space-y-2">
            {(deliveryInbox.data ?? []).filter(row => row.status === "pending").map(row => (
              <li key={row.deliveryId} className="flex items-center justify-between gap-2 text-xs">
                <span>{row.kind === "return" ? _ui("发回的修改稿") : _ui("收到的章节")} · {new Date(row.createdAt).toLocaleDateString()}</span>
                <button className={button} disabled={busy} onClick={() => {
                  void loadDelivery(row.deliveryId).catch(() => toast.error("章节内容暂时无法读取，请重试"));
                }}>{_ui("查看")}</button>
              </li>
            ))}
          </ul>
          {selectedDelivery && (
            <div className="space-y-2 border-t pt-3">
              <p className="text-sm">{selectedDelivery.package.sender.displayName} {_ui("发来的「")}{selectedDelivery.package.chapters[0]?.title || selectedDelivery.package.storyTitle}」</p>
              {selectedDelivery.package.sender.changeNote && <p className="text-sm">{selectedDelivery.package.sender.changeNote}</p>}
              <p className="max-h-72 overflow-auto whitespace-pre-wrap text-sm">{selectedDelivery.package.chapters[0]?.blocks.filter(block => block.type === "text").map(block => block.text).join("\n")}</p>
              {selectedDelivery.kind === "return" ? (
                <>
                  <p className="text-xs text-muted-foreground">{_ui("先与原章节对照，确认采用后才生成新版本；旧版本会保留。")}</p>
                  <button className={button} disabled={busy} onClick={() => void importDelivery("append")}>{_ui("与原章节对照")}</button>{" "}
                </>
              ) : (
                <>
                  <button className={button} disabled={busy} onClick={() => void importDelivery("keep")}>{_ui("留下成新故事")}</button>{" "}
                  <button className={button} disabled={busy} onClick={() => void importDelivery("append")}>{_ui("加入当前故事末尾")}</button>{" "}
                </>
              )}
              <button className={button} disabled={busy} onClick={() => void run(async () => {
                await deliveryResolve.mutateAsync({ deliveryId: selectedDelivery.deliveryId, status: "declined" });
                setSelectedDelivery(null); await deliveryInbox.refetch();
              })}>{_ui("删除这条")}</button>
            </div>
          )}
          <button className={button} onClick={() => { setDeliveryPanel(null); setSelectedDelivery(null); }}>{_ui("关闭收件箱")}</button>
        </section>
      )}
    </div></BookCharacterReview>
  );
}
