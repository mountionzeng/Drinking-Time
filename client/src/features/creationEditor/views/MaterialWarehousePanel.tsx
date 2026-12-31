import { writeVideoTakeDragPayload } from "@/features/storyAgent/views/videoTakeDrag";
import { WarehouseImageSelection, toggleWarehouseImage, MAX_WAREHOUSE_VIDEO_IMAGES, type WarehouseSelectedImage } from "./WarehouseImageSelection";
import {insertFilmImage,type FilmShotFocus} from "../../publishingAlbum/bookFilmFocus";
import { READ_WAREHOUSE_CHAT_SELECTION, type WarehouseChatSelectionRequest } from "../warehouseChatSelection";
import { WarehouseVideoSequenceDialog } from "./WarehouseVideoSequenceDialog";
import { WarehouseConnectionStatus } from "./WarehouseConnectionStatus";
import { WarehouseVideoThumbnail } from "./WarehouseVideoThumbnail";
import { BookVideoRetryButton } from "@/features/publishingAlbum/BookVideoRetryButton";
import { bookVideoRetryAction } from "@shared/bookMotionModels";
import { BookRenderAdoption } from "@/features/publishingAlbum/BookRenderAdoption";
import { WAREHOUSE_CONVERSATION_FOCUS, type WarehouseConversationFocus, resolveWarehouseConversationGroup } from "../warehouseConversationFocus";
import { SHOT_CHAT_FOCUS_EVENT } from "@/features/storyAgent/shotChatFocus";
import { PAUSED_FRAME_SHORTCUT_EVENT } from "../frameNavigation";
import { WarehouseReceiptStatus, WarehouseRenderCards } from "./WarehouseRenderCards";
import { mergeImageAttempts, renderJobResult, warehouseReceiptAction, type WarehouseRenderJob } from "../warehouseRenderActivity";
import { WarehouseShotGroups, WarehouseShotMenu, useWarehouseShotGroups } from "./WarehouseShotGroups";
import { OPEN_SHOT_WAREHOUSE, SYNC_WAREHOUSE_SHOT, UNASSIGNED_MEDIA, formatWarehouseShotTimingLabel, getSyncedWarehouseShot, getSyncedWarehouseShotDetail, type WarehouseMedia, type WarehouseShotGroup } from "../warehouseShotMedia";
import { useStorySpine, storySpineStore } from "@/features/storyAgent/spine/storySpine";
import { useUiLanguage, useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { WarehouseBookMedia } from "./WarehouseBookMedia";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { THUMBNAIL_PREVIEW_DELAY_MS } from "@/components/ui/thumbnail-preview";
import { WarehouseImageActions } from "./WarehouseImageActions";
import { FloatingWarehouse } from "./FloatingWarehouse";
import { focusTimelineVideoAt } from "@/features/storyAgent/timelineFeedbackLocation";
import { timelineRowVisualSpans, timelineTotalFrames } from "@shared/timelineLayout";
import { timelineFramesToMs } from "@shared/storyMaterial";
import {
  Archive,
  Ban,
  Check,
  Clapperboard,
  Image as ImageIcon,
  Loader2,
  Link2,
  Layers3,
  Maximize2,
  Minimize2,
  RotateCcw,
  Upload,
  Video,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { toast } from "sonner";
import type { ImageAsset } from "@shared/imageAsset";
import { displayImageMentions } from "@/features/storyAgent/views/shotImageNames";
import { formatHumanFrameLabel, keyframesByImage } from "@shared/storyKeyframes";
import type { SelectionContext } from "@shared/selectionContext";
import type { StoryMaterialState } from "@shared/storyMaterial";
import { videoSourceNotice, type VideoTakeAsset } from "@shared/videoAsset";
import {
  displayShotCode,
  normalizeShotIdentity,
  type ShotDisplayLike,
} from "@shared/shotIdentity";
import { useStoryAgentActions } from "@/features/storyAgent/StoryAgentContext";
import { chatImageRefsStore } from "@/features/storyAgent/chatImageRefsStore";
import { INSERT_WAREHOUSE_IMAGE } from "@/features/publishingAlbum/warehouseImageInsert";
import ImageRefToggleButton from "@/features/storyAgent/views/ImageRefToggleButton";
import { writeStoryImageDragPayload } from "@/features/storyAgent/storyImageDrag";
import { trpc } from "@/lib/trpc";
import { useRecordPictureOpen } from "@/features/storyAgent/useRecordPictureOpen";
import { useCreationEditor } from "../CreationEditorContext";
import OneClickEditAssistant from "./OneClickEditAssistant";
import VisualAssetLibrary from "../visualAssets/VisualAssetLibrary";
import ArtSystemLibrary from "../visualAssets/ArtSystemLibrary";
import { ArtPreviewGallery } from "@/features/storyAgent/views/ArtPreviewGallery";
import { bookRenderSlot, bookWarehouseGroups, type BookWarehouse } from "../bookWarehouse";
import { BookWarehouseReferences } from "./BookWarehouseReferences";

type WarehouseImage = Pick<
  ImageAsset,
  "id" | "imageUrl" | "shotIdentity" | "prompt" | "storyId"
> & Partial<Pick<ImageAsset, "availability" | "createdAt" | "assignment">>;
type WarehouseImageItem = {
  image: WarehouseImage;
  shotNo: number | null;
  cueCode: string | null;
  stableShotId: string | null;
  relatedStableShotIds: string[];
  isCurrent: boolean;
};
type WarehouseVideoItem = {
  take: VideoTakeAsset;
  shotNo: number | null;
  cueCode: string | null;
  stableShotId: string | null;
  isCurrent: boolean;
  isUnmatched: boolean;
  isReusable: boolean;
};
type SelectedMaterialKey = `image:${number}` | `video:${number}`;

type PendingImportItem = {
  id: string;
  file: File;
  previewUrl: string;
  isVideo: boolean;
  isFile: boolean;
  targetStableShotId: string | null;
  note: string;
};

type DirectorAdviceItem = {
  imageId: number;
  imageUrl: string;
  verdict: "use" | "maybe" | "skip";
  reason: string;
  targetShotNo: number | null;
  targetStableShotId: string | null;
  videoDirection: {
    videoPrompt: string;
    cameraMove: string;
    durationSec: number;
    motion: "low" | "high";
    emotionalTone: string;
  } | null;
  note?: string;
};

function adviceVerdictTone(verdict: DirectorAdviceItem["verdict"]) {
  if (verdict === "use")
    return "border-emerald-300/60 bg-emerald-50 text-emerald-700";
  if (verdict === "skip")
    return "border-border bg-muted/70 text-muted-foreground";
  return "border-amber-300/70 bg-amber-50 text-amber-800";
}

function adviceVerdictLabel(verdict: DirectorAdviceItem["verdict"]) {
  if (verdict === "use") return "建议用";
  if (verdict === "skip") return "不建议";
  return "可以用";
}

function startWarehouseVideo(video: HTMLVideoElement) {
  video.dataset.warehouseHover = "true";
  video.muted = true;
  video.playsInline = true;
  void video.play().catch(() => undefined);
}

function resumeWarehouseVideoIfHovered(video: HTMLVideoElement) {
  if (video.dataset.warehouseHover === "true") {
    void video.play().catch(() => undefined);
  }
}

function stopWarehouseVideo(video: HTMLVideoElement) {
  delete video.dataset.warehouseHover;
  video.pause();
  video.currentTime = 0;
}

/**
 * 导演顾问区：把仓库里待安排的图片交给聊聊（导演视角）逐图判断——
 * 服务哪一镜、为什么、怎么渲染成视频；采纳后图进故事版看板成为首帧，
 * 渲染参数写进镜头设计表。
 */
function DirectorAdviceSection({
  storyId,
  unassignedCount,
}: {
  storyId: number | null;
  unassignedCount: number;
}) {
  const _ui = useDesktopUiText();
  const { shots } = useCreationEditor();
  const utils = trpc.useUtils();
  const adviseMut = trpc.creationAgent.adviseStoryImages.useMutation();
  const applyMut = trpc.creationAgent.applyImageAdvice.useMutation();
  const [advices, setAdvices] = useState<DirectorAdviceItem[]>([]);
  const [advising, setAdvising] = useState(false);
  const [busyImageId, setBusyImageId] = useState<number | null>(null);
  const adviceShotLabel = (advice: DirectorAdviceItem) =>
    displayShotCode(
      shots.find(
        shot =>
          shot.stableShotId === advice.targetStableShotId ||
          shot.shotIdentity === advice.targetStableShotId ||
          shot.shotNo === advice.targetShotNo
      ) ?? { shotNo: advice.targetShotNo }
    );

  if (storyId == null || (unassignedCount === 0 && advices.length === 0)) {
    return null;
  }

  const ask = async () => {
    setAdvising(true);
    try {
      const result = await adviseMut.mutateAsync({ storyId });
      if (result.status === "ok") {
        setAdvices(result.advices);
        const usable = result.advices.filter(a => a.verdict !== "skip").length;
        toast.success(
          `导演看完了 ${result.advices.length} 张图，${usable} 张有安排`
        );
      } else {
        toast.error(result.message);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导演分析失败");
    } finally {
      setAdvising(false);
    }
  };

  const apply = async (advice: DirectorAdviceItem) => {
    if (advice.targetShotNo == null || !advice.targetStableShotId) {
      toast.error("这条建议没有明确的目标镜头");
      return;
    }
    setBusyImageId(advice.imageId);
    try {
      const result = await applyMut.mutateAsync({
        storyId,
        imageId: advice.imageId,
        targetShotNo: advice.targetShotNo,
        targetStableShotId: advice.targetStableShotId,
        reason: advice.reason.slice(0, 500),
        videoDirection: advice.videoDirection,
      });
      if (result.status === "ok") {
        toast.success(
          `已放进故事版看板 ${displayShotCode(
            shots.find(shot => shot.shotNo === result.shotNo) ?? result
          )}，渲染参数已写入镜头`
        );
        setAdvices(current =>
          current.filter(item => item.imageId !== advice.imageId)
        );
        await Promise.all([
          utils.storyAgent.storyMaterialState.invalidate({ storyId }),
          utils.storyAgent.storyImages.invalidate({ storyId }),
          utils.storyAgent.storyGet.invalidate({ id: storyId }),
        ]);
      } else {
        toast.error(result.message);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "采纳失败");
    } finally {
      setBusyImageId(null);
    }
  };

  return (
    <div className="mx-4 mb-3 rounded-md border border-border bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold">{_ui("导演顾问")}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {unassignedCount > 0
              ? _ui("{0} 张图片还没安排——让聊聊以导演视角判断它们怎么为故事服务", [unassignedCount])
              : _ui("建议已生成，逐条裁决")}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void ask()}
          disabled={advising || unassignedCount === 0}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-primary transition hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {advising ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Clapperboard className="h-3.5 w-3.5" />
          )}
          {advising ? _ui("导演看片中…") : _ui("问导演怎么用")}
        </button>
      </div>
      {advices.length > 0 ? (
        <div className="grid gap-2 p-3">
          {advices.map(advice => (
            <div
              key={advice.imageId}
              className={`flex items-start gap-3 rounded-md border p-2 ${adviceVerdictTone(advice.verdict)}`}
            >
              <img
                src={advice.imageUrl}
                alt={_ui("待安排素材")}
                className="h-16 w-16 shrink-0 rounded object-cover"
                loading="lazy"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
                  <span className="rounded border border-current/30 px-1 py-0.5 text-[10px]">
                    {adviceVerdictLabel(advice.verdict)}
                  </span>
                  {advice.targetShotNo != null ? (
                    <span>{_ui("建议给")}{" "}{adviceShotLabel(advice)}</span>
                  ) : null}
                  {advice.videoDirection ? (
                    <span className="text-[10px] text-muted-foreground">
                      {advice.videoDirection.cameraMove || _ui("运镜待定")} ·{" "}
                      {advice.videoDirection.durationSec}s ·{" "}
                      {advice.videoDirection.emotionalTone || _ui("情绪待定")}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed">
                  {advice.reason}
                </p>
                {advice.videoDirection ? (
                  <p className="mt-1 truncate text-[10px] text-muted-foreground">
                    {_ui("视频提示：")}{advice.videoDirection.videoPrompt}
                  </p>
                ) : null}
                {advice.note ? (
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {advice.note}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-col gap-1">
                {advice.verdict !== "skip" && advice.targetShotNo != null ? (
                  <button
                    type="button"
                    onClick={() => void apply(advice)}
                    disabled={busyImageId != null}
                    className="h-7 rounded-md bg-primary px-2 text-[11px] font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busyImageId === advice.imageId ? _ui("采纳中…") : _ui("采纳")}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() =>
                    setAdvices(current =>
                      current.filter(item => item.imageId !== advice.imageId)
                    )
                  }
                  disabled={busyImageId != null}
                  className="h-7 rounded-md border border-border bg-background px-2 text-[11px] text-muted-foreground transition hover:text-foreground"
                >
                  {_ui("忽略")}</button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function videoWarehouseActionState(input: {
  item: WarehouseVideoItem;
  activeStoryId: number | null | undefined;
  currentStableShotId: string | null | undefined;
  playable: boolean;
  busy?: boolean;
}) {
  const sameCurrentStoryShot =
    input.item.take.storyId === input.activeStoryId &&
    input.item.take.stableShotId === input.currentStableShotId;
  // 只有素材已经是“当前选中镜头”的当前视频时才禁用；
  // 它属于别的镜头但仍可播放时，应该允许复用到当前镜头。
  if (input.item.isCurrent && sameCurrentStoryShot) {
    return {
      disabled: true,
      icon: "check" as const,
      label: "已采用",
    };
  }
  return {
    disabled:
      Boolean(input.busy) || !input.playable || !input.currentStableShotId,
    icon: sameCurrentStoryShot ? ("check" as const) : ("reuse" as const),
    label: sameCurrentStoryShot ? "采用" : "复用",
  };
}

export function buildMaterialWarehouseVideoItems(
  materialState: StoryMaterialState | null | undefined
): WarehouseVideoItem[] {
  const storyId = materialState?.storyId;
  const belongsToStory = (take: VideoTakeAsset) => take.storyId === storyId;
  const rows: WarehouseVideoItem[] = [];
  for (const shot of materialState?.shots ?? []) {
    for (const take of shot.videoTakes) {
      if (!belongsToStory(take)) continue;
      rows.push({
        take,
        shotNo: shot.shotNo,
        cueCode: shot.cueCode ?? null,
        stableShotId: shot.stableShotId,
        isCurrent: shot.currentVideo?.id === take.id,
        isUnmatched: false,
        isReusable: false,
      });
    }
  }
  for (const take of materialState?.unassignedVideoTakes ?? []) {
    if (!belongsToStory(take)) continue;
    rows.push({
      take,
      shotNo: null,
      cueCode: null,
      stableShotId: take.stableShotId,
      isCurrent: false,
      isUnmatched: true,
      isReusable: false,
    });
  }
  for (const take of materialState?.reusableVideoTakes ?? []) {
    if (!belongsToStory(take)) continue;
    rows.push({
      take,
      shotNo: null,
      cueCode: null,
      stableShotId: take.stableShotId,
      isCurrent: false,
      isUnmatched: false,
      isReusable: true,
    });
  }
  const seen = new Set<number>();
  return rows
    .filter(item => {
      if (seen.has(item.take.id)) return false;
      seen.add(item.take.id);
      return true;
    })
    .sort((left, right) => {
      const currentDiff = Number(right.isCurrent) - Number(left.isCurrent);
      if (currentDiff) return currentDiff;
      const selectedDiff =
        Number(right.take.isTimelineSelected) -
        Number(left.take.isTimelineSelected);
      if (selectedDiff) return selectedDiff;
      return (
        Date.parse(right.take.createdAt) - Date.parse(left.take.createdAt) ||
        right.take.id - left.take.id
      );
    });
}

function warehouseCreatedOrder(a: { id: number; createdAt?: string | Date | null }, b: { id: number; createdAt?: string | Date | null }) {
  const time = (v: typeof a) => v.createdAt ? (+new Date(v.createdAt) || 0) : 0;
  const at = time(a), bt = time(b);
  if (!at || !bt) return at ? -1 : bt ? 1 : b.id - a.id;
  return bt - at || b.id - a.id;
}

function shotLabel(shot: ShotDisplayLike | number | null | undefined) {
  if (shot == null) return "未选镜头";
  return displayShotCode(typeof shot === "number" ? { shotNo: shot } : shot);
}

/** 引用篮子和提示词清单里显示的来源；仓库里没归位的图就叫「待归类」。 */
function warehouseImageRefLabel(item: WarehouseImageItem) {
  return item.shotNo != null ? shotLabel(item) : "待归类";
}

function videoSourceLabel(item: WarehouseVideoItem) {
  if (item.shotNo != null) return shotLabel(item);
  if (item.isReusable) return `素材 #${item.take.storyId}`;
  if (item.take.parameterSnapshot?.bookCut) return "书稿整镜";
  if (item.take.parameterSnapshot?.sequenceParentTakeId && item.take.sourceImageId)
    return `分段 · 源图 #${item.take.sourceImageId}`;
  return item.stableShotId ? `旧镜头 ${item.stableShotId}` : "未绑定";
}

function fileMime(file: File): string {
  if (file.type) return file.type;
  const name = file.name.toLowerCase();
  if (name.endsWith(".webm")) return "video/webm";
  if (name.endsWith(".mov")) return "video/quicktime";
  if (name.endsWith(".mp4") || name.endsWith(".m4v")) return "video/mp4";
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("文件读取失败"));
    reader.onload = () => {
      const value = String(reader.result ?? "");
      resolve(value.includes(",") ? (value.split(",").pop() ?? "") : value);
    };
    reader.readAsDataURL(file);
  });
}

function imageMatchesShot(image: WarehouseImage, stableShotId: string | null) {
  return Boolean(stableShotId && image.shotIdentity === stableShotId);
}

function imageItemRelatesToShot(
  item: WarehouseImageItem,
  stableShotId: string | null
) {
  const normalizedStableShotId = normalizeShotIdentity(stableShotId);
  return Boolean(
    normalizedStableShotId &&
      (normalizeShotIdentity(item.stableShotId) === normalizedStableShotId ||
        item.relatedStableShotIds.some(
          relatedStableShotId =>
            normalizeShotIdentity(relatedStableShotId) ===
            normalizedStableShotId
        ))
  );
}

function runOnSelectKey(event: KeyboardEvent, action: () => void) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  action();
}

function plannedDurationSec(
  shot: { durationMs?: number; durationSec?: number } | null,
  plannedDurationMs: number | null | undefined
) {
  const ms =
    typeof plannedDurationMs === "number" && Number.isFinite(plannedDurationMs)
      ? plannedDurationMs
      : typeof shot?.durationMs === "number" && Number.isFinite(shot.durationMs)
        ? shot.durationMs
        : null;
  if (ms != null) return Math.max(0.1, ms / 1000);
  return typeof shot?.durationSec === "number" &&
    Number.isFinite(shot.durationSec)
    ? Math.max(0.1, shot.durationSec)
    : 3;
}

export default function MaterialWarehousePanel({
  variant = "page",
  onClose,
  videoActions = true,
  insertIntoLayout = false,
  focus,
  renderJobs = [],
  bookWarehouse,
}: {
  variant?: "page" | "drawer";
  videoActions?: boolean;
  insertIntoLayout?: boolean;
  onClose?: () => void;
  focus?: { bookShot?:FilmShotFocus; groupId: string | null; takeId?: number; tab?: "images" | "videos" | "music"; bookPicture?:WarehouseRenderJob["bookPicture"] };
  renderJobs?: readonly WarehouseRenderJob[];
  bookWarehouse?: BookWarehouse;
} = {}) {
  const _ui = useDesktopUiText();
  const sourceFrameCapture = trpc.creationAgent.chatFrameReferences.useMutation();
  const recordOpen = useRecordPictureOpen();
  const sourceFrameUtils = trpc.useUtils();
  const { setActiveSelection } = useStoryAgentActions();
  const {
    activeStoryId,
    shots,
    selectedShot,
    selectedShotNo,
    setSelectedShotNo,
    timelineShotIds,
    resetTimelineShots,
    materialState,
    isLoading,
    error,
    refetch,
    assignStoryImageToShot,
    importStoryMaterial,
    promoteStoryImage,
    adoptVideoTake,
    reuseVideoTake,
    insertTimelineShotAt,
    discardPersistedShot,
    commitInsertedTimelineShotUndo,
    timelineLayoutRows,
    timelineOverlays,
    timelineWritePending,
    markVideoTakeUnusable,
    conformVideoTakes,
    analyzeShotConsistency,
    shotVideoProviderStatus,
  } = useCreationEditor();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoRail = useRef<HTMLDivElement>(null);
  const appendingTake = useRef(false);
  const [placingAtTail, setPlacingAtTail] = useState(false);
  const [placementError, setPlacementError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [importing, setImporting] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [selectedMaterialKey, setSelectedMaterialKey] =
    useState<SelectedMaterialKey | null>(focus?.takeId ? `video:${focus.takeId}` : null);
  const [warehouseExpanded, setWarehouseExpanded] = useState(false);
  const {language:warehouseLanguage} = useUiLanguage();
  const sequenceUi = (zh:string, en:string) => warehouseLanguage === "en" ? en : zh;
  const [multiSelect, setMultiSelect] = useState(false);
  const [imageSelection, setImageSelection] = useState<{scope:string;images:WarehouseSelectedImage[]}>({scope:"",images:[]});
  const [sequenceOpen, setSequenceOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState<WarehouseImageItem | null>(null);
  const historyAnchor = useRef<number | null>(null);
  const [historyImageId, setHistoryImageId] = useState<number | null>(null);
  const hoverClose = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverOpen = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const previewLocked = useRef(false);
  const cancelPreviewClose = () => { if (hoverClose.current) clearTimeout(hoverClose.current); };
  const closePreviewSoon = () => { cancelPreviewClose(); hoverClose.current = setTimeout(() => { if (!previewLocked.current && historyAnchor.current === null) setPreviewImage(null); }, 220); };
  useEffect(() => {
    if (previewImage?.image.id !== historyAnchor.current) { historyAnchor.current = null; setHistoryImageId(null); }
  }, [previewImage?.image.id]);
  useEffect(() => () => { cancelPreviewClose(); clearTimeout(hoverOpen.current); }, []);

  const [drawerTab, setDrawerTab] = useState<"shots" | "book-shots" | "images" | "videos" | "assets" | "music" | "text">(
    focus?.tab ?? (bookWarehouse ? "book-shots" : videoActions ? "shots" : "images")
  );
  const [bookGroupId, setBookGroupId] = useState<string>();
  const bookGroups = useMemo(() => bookWarehouse ? bookWarehouseGroups(bookWarehouse, materialState, _ui) : [],
    [bookWarehouse, materialState, _ui]);
  const filmGroup = focus?.bookShot && bookGroups.find(g=>
    g.live?.chapterId===focus.bookShot!.chapterId && g.live.moduleId===focus.bookShot!.moduleId);
  const bookGroup = bookGroups.find(group => group.id === bookGroupId) ?? (focus?.bookShot ? filmGroup || undefined : bookGroups[0]);
  const bookVideoLocations = trpc.bookVideo.renderPlacements.useQuery({
    storyId: activeStoryId ?? 0, chapterId: bookGroup?.live?.chapterId ?? 0,
  }, {enabled: !!activeStoryId && !!bookGroup?.live && drawerTab === "book-shots" && bookWarehouse?.edition === "working"});
  const [groupId, setGroupId] = useState<string | null | undefined>(focus?.groupId);
  const grouped = useWarehouseShotGroups(activeStoryId, shots, materialState);
  const libraryUtils = trpc.useUtils();
  const [conversationFocus, setConversationFocus] = useState<WarehouseConversationFocus | null>(null);
  const [warehouseOpenRevision, setWarehouseOpenRevision] = useState(0);
  const compositionHistory = trpc.bookMedia.compositionHistory.useQuery({storyId:activeStoryId ?? 0},{
    enabled: Boolean(activeStoryId) && variant === "drawer" && drawerTab === "images",
    refetchInterval: q => q.state.data?.some(t => t.status === "preparing" || t.status === "accepted") ? 6000 : false,
  });
  const attempts = trpc.storyAgent.warehouseImageAttempts.useQuery({ storyId: activeStoryId ?? 0 }, {
    enabled: Boolean(activeStoryId) && variant === "drawer",
    refetchInterval: query => query.state.data?.some(row => row.status === "accepted" || row.status === "preparing") ? 4000 : false,
  });
  const lastImageChange = renderJobs.filter(job => job.kind === "image" && job.storyId === activeStoryId).map(job => job.id + job.state).join(",");
  const recoveringArchive = useRef(new Set<string>());
  useEffect(() => {
    if (!activeStoryId || variant !== "drawer") return;
    for (const row of attempts.data ?? []) {
      if (!row.archivedPreviewReceipt || row.status !== "accepted" || row.storyId !== activeStoryId) continue;
      const key = activeStoryId + ":" + row.requestId;
      if (recoveringArchive.current.has(key)) continue;
      recoveringArchive.current.add(key);
      void libraryUtils.client.storyAgent.recoverStoryboardImage.mutate({storyId:activeStoryId,requestId:row.requestId})
        .then(result => {
          if (result.status === "ok") return Promise.allSettled([
            libraryUtils.storyAgent.storyMaterialState.invalidate({storyId:activeStoryId}),
            libraryUtils.storyAgent.warehouseImageAttempts.invalidate({storyId:activeStoryId}),
          ]);
        }).catch(()=>{}).finally(()=>recoveringArchive.current.delete(key));
    }
  }, [activeStoryId,variant,attempts.data,attempts.dataUpdatedAt,libraryUtils]);
  useEffect(() => {
    if (activeStoryId && variant === "drawer") void libraryUtils.storyAgent.warehouseImageAttempts.invalidate({ storyId: activeStoryId });
  }, [activeStoryId, variant, warehouseOpenRevision, lastImageChange, libraryUtils]);
  useEffect(() => {
    if (!videoActions || variant !== "drawer") return;
    const follow = (event: Event) => {
      const focus = (event as CustomEvent<WarehouseConversationFocus>).detail;
      if (focus?.storyId !== activeStoryId) return;
      const group = resolveWarehouseConversationGroup(grouped.groups, focus);
      if (!group) { setConversationFocus(null); return; }
      setConversationFocus(focus); setGroupId(group.id); setDrawerTab("shots"); setPreviewImage(null);
    };
    window.addEventListener(WAREHOUSE_CONVERSATION_FOCUS, follow);
    return () => window.removeEventListener(WAREHOUSE_CONVERSATION_FOCUS, follow);
  }, [videoActions, variant, activeStoryId, grouped.groups]);
  useEffect(() => {
    if (activeStoryId && variant === "drawer") void libraryUtils.storyAgent.storyMaterialState.invalidate({ storyId: activeStoryId });
  }, [activeStoryId, warehouseOpenRevision, variant]);
  const latestRender = renderJobs[renderJobs.length - 1];
  const latestRenderSeen = useRef(0);
  useEffect(() => {
    if (bookWarehouse || focus?.takeId) return;
    if (!latestRender || latestRender.storyId !== activeStoryId || latestRender.startedAt <= latestRenderSeen.current) return;
    latestRenderSeen.current = latestRender.startedAt;
    setDrawerTab(latestRender.shotId && videoActions ? "shots" : latestRender.kind === "audio" ? "music" : latestRender.kind === "video" ? "videos" : "images");
    if (latestRender.shotId) setGroupId(latestRender.shotId);
  }, [latestRender?.id, activeStoryId, videoActions, bookWarehouse?.edition, focus?.takeId]);
  const focusedBookGroup = focus?.bookPicture && bookGroups.find(group => bookRenderSlot(group, focus.bookPicture))?.id;
  useEffect(() => {
    if (!focus) return;
    if (focus.bookShot) {
      setBookGroupId(filmGroup ? filmGroup.id : undefined);setDrawerTab("book-shots");setPreviewImage(null);return;
    }
    if (focus.bookPicture) {
      if (focusedBookGroup) { setBookGroupId(focusedBookGroup); setDrawerTab("book-shots"); setPreviewImage(null); }
      return;
    }
    if(bookWarehouse && !focus.tab){
      const match=bookGroups.find(g=>g.id===focus.groupId);
      if(match) setBookGroupId(match.id);
      setDrawerTab("book-shots");return;
    }
    setGroupId(focus.groupId);
    setConversationFocus(null);
    setDrawerTab(focus.tab ?? "shots");
    if (focus.takeId) {
      setSelectedMaterialKey(`video:${focus.takeId}`);
      setWarehouseExpanded(false);
      setPlacementError(null);
    }
    setPreviewImage(null);
  }, [focus, focusedBookGroup, filmGroup && filmGroup.id,bookWarehouse?.edition]);
  useEffect(() => {
    if (drawerTab === "videos" && focus?.takeId && videoRail.current)
      videoRail.current.scrollLeft = 0;
  }, [drawerTab, focus]);
  useEffect(() => {
    const applySynced = (detail: { groupId?: string | null; shotNo?: number | null } | null) => {
      if (!detail || (!detail.groupId && !detail.shotNo)) return;
      if (bookWarehouse) {
        const paddedNo =
          detail.shotNo != null ? String(detail.shotNo).padStart(2, "0") : null;
        const match =
          bookGroups.find(g => detail.groupId && g.id === detail.groupId) ??
          bookGroups.find(
            g =>
              detail.groupId &&
              g.live?.moduleId &&
              detail.groupId.endsWith(g.live.moduleId)
          ) ??
          bookGroups.find(
            g =>
              paddedNo != null &&
              Boolean(
                g.shotCode &&
                  (g.shotCode === paddedNo ||
                    g.shotCode === `SH${paddedNo}` ||
                    g.shotCode.includes(paddedNo))
              )
          );
        if (match) {
          setBookGroupId(match.id);
          setDrawerTab("book-shots");
        }
        return;
      }
      if (detail.groupId) {
        setConversationFocus(null);
        setGroupId(detail.groupId);
        setDrawerTab("shots");
      }
    };
    applySynced(getSyncedWarehouseShotDetail(activeStoryId));
    const onSync = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          storyId: number;
          groupId?: string | null;
          shotNo?: number | null;
        }>
      ).detail;
      if (detail?.storyId !== activeStoryId) return;
      applySynced(detail);
    };
    window.addEventListener(SYNC_WAREHOUSE_SHOT, onSync);
    return () => window.removeEventListener(SYNC_WAREHOUSE_SHOT, onSync);
  }, [activeStoryId, bookWarehouse, bookGroups]);

  useEffect(() => {
    if (bookWarehouse) return;
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ storyId: number; groupId?: string; stableShotId?: string }>).detail;
      if (detail?.storyId !== activeStoryId) return;
      setWarehouseOpenRevision(revision => revision + 1);
      setConversationFocus(null); setGroupId(detail.groupId ?? detail.stableShotId ?? null); setDrawerTab("shots"); setPreviewImage(null);
    };
    window.addEventListener(OPEN_SHOT_WAREHOUSE, open);
    window.addEventListener(SHOT_CHAT_FOCUS_EVENT, open);
    return () => {
      window.removeEventListener(OPEN_SHOT_WAREHOUSE, open);
      window.removeEventListener(SHOT_CHAT_FOCUS_EVENT, open);
    };
  }, [activeStoryId, bookWarehouse?.edition]);
  // 导入暂存区：拖入的文件先在这里交代目标镜头 + 运动/场景/道具说明，再入库。
  const [pendingImports, setPendingImports] = useState<PendingImportItem[]>([]);

  const selected = selectedShot ?? shots[0] ?? null;
  const selectedShotStableId =
    selectedShot?.stableShotId ?? selectedShot?.shotIdentity ?? null;
  const prevSelectedShotIdRef = useRef<string | null>(selectedShotStableId);
  useEffect(() => {
    if (bookWarehouse || !selectedShotStableId) return;
    if (prevSelectedShotIdRef.current !== selectedShotStableId) {
      prevSelectedShotIdRef.current = selectedShotStableId;
      setConversationFocus(null);
      setGroupId(selectedShotStableId);
      setDrawerTab("shots");
      setPreviewImage(null);
    }
  }, [bookWarehouse, selectedShotStableId]);

  const activeGroupId =
    groupId === undefined
      ? getSyncedWarehouseShot(activeStoryId) ??
        selected?.stableShotId ??
        selected?.shotIdentity ??
        UNASSIGNED_MEDIA
      : groupId;
  const groupShot = shots.find(shot => (shot.stableShotId ?? shot.shotIdentity) === activeGroupId);
  const currentShot = drawerTab === "shots" && groupShot ? groupShot : selected;
  const currentStableShotId =
    currentShot?.stableShotId ?? currentShot?.shotIdentity ?? null;
  const sequenceShot = drawerTab === "shots" ? groupShot : currentShot;
  const selectionScope = `${activeStoryId}:${drawerTab}:${drawerTab === "shots" ? activeGroupId : currentStableShotId}`;
  const selectedImages = imageSelection.scope === selectionScope ? imageSelection.images : [];
  const setSelectedImages = (value: WarehouseSelectedImage[] | ((rows:WarehouseSelectedImage[])=>WarehouseSelectedImage[])) => setImageSelection(previous=>({scope:selectionScope,images:typeof value === "function" ? value(previous.scope===selectionScope?previous.images:[]) : value}));
  useEffect(() => {
    setSequenceOpen(false);
    const readSelection = (event: Event) => {
      const detail = (event as CustomEvent<WarehouseChatSelectionRequest>).detail;
      const stableShotId = sequenceShot?.stableShotId ?? sequenceShot?.shotIdentity;
      if (detail.storyId === activeStoryId && multiSelect && stableShotId && selectedImages.length)
        detail.selection = { stableShotId, imageIds: selectedImages.map(image => image.id) };
    };
    window.addEventListener(READ_WAREHOUSE_CHAT_SELECTION, readSelection);
    return () => window.removeEventListener(READ_WAREHOUSE_CHAT_SELECTION, readSelection);
  }, [selectionScope, activeStoryId, multiSelect, imageSelection, sequenceShot?.stableShotId, sequenceShot?.shotIdentity]);
  const toggleSelectedImage = (image: WarehouseSelectedImage) => {
    if (selectedImages.length >= MAX_WAREHOUSE_VIDEO_IMAGES && !selectedImages.some(item => item.id === image.id)) { toast.info(sequenceUi("一次最多选择5张图片 / Select up to 5 images", "Select up to 5 images")); return; }
    setSelectedImages(rows => toggleWarehouseImage(rows, image));
  };
  const currentMaterial = useMemo(() => {
    if (!currentShot) return null;
    return (
      materialState?.shots.find(item =>
        currentStableShotId
          ? item.stableShotId === currentStableShotId
          : item.shotNo === currentShot.shotNo
      ) ?? null
    );
  }, [currentShot, currentStableShotId, materialState]);

  const framesByImage = useMemo(() => keyframesByImage(materialState?.storyId === activeStoryId ? materialState?.keyframeFamilies : []), [activeStoryId, materialState]);
  const imageItems = useMemo(() => {
    const rows = new Map<number, WarehouseImageItem>();
    if (materialState && materialState.storyId !== activeStoryId) return [];
    const addRow = (row: WarehouseImageItem) => {
      if (!row.image.imageUrl || row.image.availability === "missing" || (row.image.storyId != null && row.image.storyId !== activeStoryId)) return;
      const previous = rows.get(row.image.id);
      if (!previous) {
        rows.set(row.image.id, row);
        return;
      }
      rows.set(row.image.id, {
        ...(previous.stableShotId == null && row.stableShotId != null
          ? row
          : previous),
        relatedStableShotIds: Array.from(
          new Set([
            ...previous.relatedStableShotIds,
            ...row.relatedStableShotIds,
          ])
        ),
        isCurrent: previous.isCurrent || row.isCurrent,
      });
    };
    for (const image of [...(materialState?.warehouseImages ?? materialState?.unassignedImages ?? []), ...(materialState?.visualAssets?.images ?? [])]) {
      if (!image.imageUrl || image.availability === "missing" || (image.storyId != null && image.storyId !== activeStoryId)) continue;
      const associations = image.libraryShotIds ?? [];
      const owner = image.shotIdentity || (associations.length === 1 ? associations[0] : null);
      const shot = owner ? shots.find(row => (row.stableShotId ?? row.shotIdentity) === owner) : undefined;
      addRow({
        image,
        shotNo: shot?.shotNo ?? null,
        cueCode: shot?.cueCode ?? null,
        stableShotId: shot ? owner : null,
        relatedStableShotIds: associations,
        isCurrent: false,
      });
    }
    for (const shot of materialState?.shots ?? []) {
      for (const image of shot.imageVersions) {
        addRow({
          image,
          shotNo: shot.shotNo,
          cueCode: shot.cueCode ?? null,
          stableShotId: shot.stableShotId,
          relatedStableShotIds: [],
          isCurrent: shot.currentImage?.id === image.id,
        });
      }
      for (const image of shot.relatedImages ?? []) {
        addRow({
          image,
          shotNo: null,
          cueCode: null,
          stableShotId: null,
          relatedStableShotIds: [shot.stableShotId],
          isCurrent: false,
        });
      }
    }
    for (const shot of shots) {
      if (shot.imageId == null || !shot.imageUrl) continue;
      addRow({
        image: {
          id: shot.imageId,
          imageUrl: shot.imageUrl,
          shotIdentity: shot.stableShotId ?? shot.shotIdentity ?? null,
          prompt: shot.imagePrompt ?? null,
          storyId: activeStoryId,
        },
        shotNo: shot.shotNo,
        cueCode: shot.cueCode?.trim() || null,
        stableShotId: shot.stableShotId ?? shot.shotIdentity ?? null,
        relatedStableShotIds: [],
        isCurrent: true,
      });
    }
    for (const item of rows.values()) {
      if (item.stableShotId || item.image.assignment === "unassigned") continue;
      const frame = framesByImage.get(item.image.id);
      const shot = frame && shots.find(s => (s.stableShotId ?? s.shotIdentity) === frame.stableShotId);
      if (frame && shot) rows.set(item.image.id, { ...item, stableShotId: frame.stableShotId, shotNo: shot.shotNo, cueCode: shot.cueCode ?? null });
    }
    return Array.from(rows.values()).sort((a, b) => warehouseCreatedOrder(a.image, b.image));
  }, [activeStoryId, materialState, shots, framesByImage]);
  // The shot shelf groups revisions; the Images tab includes every saved output.
  const visibleImages = useMemo(() => {
    const groups = new Map<number, WarehouseImageItem[]>();
    for (const item of imageItems) {
      const frame = framesByImage.get(item.image.id);
      if (drawerTab !== "images" && frame && frame.latestImageId !== item.image.id) continue;
      const key = frame?.rootId ?? item.image.id;
      const versions = groups.get(key);
      if (versions) versions.push(item);
      else groups.set(key, [item]);
    }
    return Array.from(groups.values()).flat();
  }, [drawerTab, imageItems, framesByImage]);

  const videoItems = useMemo(() => {
    const rows = buildMaterialWarehouseVideoItems(materialState);
    return variant === "drawer" ? rows.sort((a, b) =>
      Number(b.take.id === focus?.takeId) - Number(a.take.id === focus?.takeId) ||
      Number(a.take.status === "failed") - Number(b.take.status === "failed") ||
      warehouseCreatedOrder(a.take, b.take)
    ) : rows;
  }, [materialState, variant, focus?.takeId]);
  const imageNames = useMemo(() => new Map(imageItems.map(item => {
    const frame = framesByImage.get(item.image.id);
    return [item.image.id, frame ? formatHumanFrameLabel(frame, item.image.id, warehouseLanguage) : warehouseImageRefLabel(item)];
  })), [imageItems, framesByImage, warehouseLanguage]);
  const visualAssetImages = useMemo(
    () => {
      const rows = imageItems.map(item => ({
        id: item.image.id,
        imageUrl: item.image.imageUrl,
        label: imageNames.get(item.image.id)!,
      }));
      for (const image of materialState?.visualAssets?.images ?? []) {
        rows.push({
          id: image.id,
          imageUrl: image.imageUrl,
          label: imageNames.get(image.id) ?? "资产标准视图",
        });
      }
      return Array.from(new Map(rows.map(row => [row.id, row])).values());
    },
    [imageItems, imageNames, materialState?.visualAssets?.images]
  );
  const hasArtSystem = useStorySpine(state => state.activeStoryId === activeStoryId && Boolean(state.artDirection.recipe?.system));
  const visualAssetCount = (materialState?.visualAssets?.assets.length ?? 0) + (hasArtSystem ? 1 : 0);

  const unavailableTakeCount = videoItems.filter(
    item => item.take.status === "unfollowable"
  ).length;
  const selectedDurationSec = plannedDurationSec(
    currentShot,
    currentMaterial?.timelineItem?.plannedDurationMs
  );

  const openMaterialChat = (keepWarehouseOpen = false, imageId?: number, stableShotId?: string | null) => {
    window.dispatchEvent(new CustomEvent(PAUSED_FRAME_SHORTCUT_EVENT, { detail: { kind: "clear", storyId: activeStoryId } }));
    setPreviewImage(null);
    if (!keepWarehouseOpen) onClose?.();
    window.dispatchEvent(new CustomEvent("dt:open-creation-chat", { detail: { focusComposer: true, preserveSelection: true, imageId, stableShotId, storyId: activeStoryId } }));
  };
  const selectImageMaterial = (item: WarehouseImageItem) => {
    if(insertFilmImage(activeStoryId,item.image.id,item.image.imageUrl)){setPreviewImage(null);return;}
    if (insertIntoLayout) {
      const event = new CustomEvent(INSERT_WAREHOUSE_IMAGE, { cancelable: true, detail: { storyId: activeStoryId, imageId: item.image.id } });
      window.dispatchEvent(event);
      if (!event.defaultPrevented) toast.info("请先打开图像里的排版，再选用这张图片。");
      return;
    }
    if (!videoActions) {
      const basket = chatImageRefsStore.getState();
      if (basket.storyId === activeStoryId && basket.refs.some(ref => ref.imageId === item.image.id)) return;
      const rejected = basket.toggle(activeStoryId, { imageId: item.image.id, imageUrl: item.image.imageUrl, label: imageNames.get(item.image.id) ?? warehouseImageRefLabel(item) });
      if (rejected) toast.error(rejected);
      else toast.success("图片已加入左侧对话");
      return;
    }
    const key: SelectedMaterialKey = `image:${item.image.id}`;
    setSelectedMaterialKey(key);
    const label = item.shotNo ? shotLabel(item) : "未绑定";
    const text = `${label} 图片 #${item.image.id}`;
    setActiveSelection({
      sourceType: "storyboard-image",
      sourceId: String(item.image.id),
      selectedText: text,
      fullText: item.image.prompt || text,
      storyId: activeStoryId,
      stableShotId: item.stableShotId,
      shotNo: item.shotNo,
      cueCode: item.cueCode,
      imageId: item.image.id,
      objectVersion: `image:${item.image.id}`,
      materialStatus: item.isCurrent ? "current-image" : "candidate-image",
    });
    openMaterialChat(true, item.image.id, item.stableShotId);
  };

  const selectVideoMaterial = (item: WarehouseVideoItem, sourceTimeSec?: number) => {
    const key: SelectedMaterialKey = `video:${item.take.id}`;
    setSelectedMaterialKey(key);
    const text = `${videoSourceLabel(item)} · Take ${item.take.id}`;
    const status: SelectionContext["materialStatus"] = item.isCurrent
      ? "current-video"
      : item.take.status === "failed" || item.take.status === "timeout"
        ? "failed-video"
        : item.isUnmatched || item.isReusable
          ? "unadopted-video"
          : "timeline-material";
    setActiveSelection({
      sourceType: "animatic-video",
      sourceId: String(item.take.id),
      selectedText: text,
      fullText: item.take.prompt || text,
      storyId: activeStoryId,
      stableShotId: item.take.stableShotId,
      shotNo: item.take.stableShotId === item.stableShotId ? item.shotNo : null,
      cueCode: item.take.stableShotId === item.stableShotId ? item.cueCode : null,
      videoTakeId: item.take.id,
      objectVersion: `video:${item.take.id}`,
      materialStatus: status,
    });
    openMaterialChat(sourceTimeSec == null);
    if (sourceTimeSec != null && activeStoryId != null) {
      const source = { storyId: activeStoryId, takeId: item.take.id, sourceTimeSec };
      const extraction = sourceFrameCapture.mutateAsync({ storyId: activeStoryId,
        instruction: "引用仓库视频当前帧 / Reference warehouse video frame", warehouseFrame: source,
      }).then(result => {
        void sourceFrameUtils.storyAgent.storyMaterialState.invalidate({ storyId: source.storyId });
        void sourceFrameUtils.storyAgent.storyImages.invalidate({ storyId: source.storyId });
        if (!result.frames[0]) throw new Error(result.failures.join("; ") || "无法读取这一帧 / Frame unavailable");
        return result.frames[0];
      });
      window.dispatchEvent(new CustomEvent(PAUSED_FRAME_SHORTCUT_EVENT, { detail: { kind: "warehouse", source, extraction } }));
      // Also surface failures when the chat panel is not mounted yet.
      const scope = storySpineStore.getState();
      void extraction.catch(error => { const current = storySpineStore.getState();
        if (current.activeStoryId === source.storyId && current.storyScopeEpoch === scope.storyScopeEpoch && current.accountId === scope.accountId)
          toast.error(error instanceof Error ? error.message : "Frame unavailable");
      });
    }
  };

  // 拖入/选择的文件先进暂存区，交代目标镜头和运动/场景说明后再确认入库。
  const stageFiles = (files: FileList | File[]) => {
    const list = Array.from(files).filter(file => {
      if (!/^(image|video)\//.test(fileMime(file)) && (!file.size || file.size > 25 * 1024 * 1024)) {
        toast.error(`${file.name}：文件需为1字节至25MB / File must be 1 byte to 25 MB`); return false;
      }
      return true;
    });
    if (list.length === 0) return;
    if (activeStoryId == null) {
      toast.error("请先打开一个故事");
      return;
    }
    setPendingImports(current => [
      ...current,
      ...list.map(file => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        isVideo: fileMime(file).startsWith("video/"),
        isFile: !/^(image|video)\//.test(fileMime(file)),
        targetStableShotId: videoActions ? currentStableShotId : null,
        note: "",
      })),
    ]);
    if (inputRef.current) inputRef.current.value = "";
  };

  const updatePendingImport = (
    id: string,
    patch: Partial<Pick<PendingImportItem, "targetStableShotId" | "note">>
  ) => {
    setPendingImports(current =>
      current.map(item => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const removePendingImport = (id: string) => {
    setPendingImports(current => {
      const target = current.find(item => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return current.filter(item => item.id !== id);
    });
  };

  const confirmImports = async () => {
    if (pendingImports.length === 0) return;
    const missingShotVideo = pendingImports.find(
      item => item.isVideo && !item.targetStableShotId
    );
    if (missingShotVideo) {
      toast.error(
        `「${missingShotVideo.file.name}」是视频，需要先指定归属镜头`
      );
      return;
    }
    setImporting(true);
    setPanelError(null);
    let imageCount = 0;
    let videoCount = 0;
    let fileCount = 0;
    try {
      for (const item of pendingImports) {
        const result = await importStoryMaterial({
          fileName: item.file.name,
          mimeType: fileMime(item.file),
          fileBase64: await readFileBase64(item.file),
          targetStableShotId: item.targetStableShotId,
          note: item.note.trim() || undefined,
        });
        if (result.kind === "image") imageCount += 1;
        if (result.kind === "video") videoCount += 1;
        if (result.kind === "file") fileCount += 1;
        removePendingImport(item.id);
      }
      const parts = [
        imageCount > 0 ? `${imageCount} 张图片` : null,
        videoCount > 0 ? `${videoCount} 条视频` : null,
        fileCount > 0 ? `${fileCount} 份文件 / files` : null,
      ].filter(Boolean);
      toast.success(`已导入 ${parts.join("、")}`);
      if (fileCount) setDrawerTab("text");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "素材导入失败";
      setPanelError(message);
      // 已导入的从暂存区移除，失败及未处理的保留，用户改完可以重试。
      toast.error(message);
    } finally {
      setImporting(false);
    }
  };

  useEffect(
    () => () => {
      // 卸载时释放暂存预览的 blob URL。
      setPendingImports(current => {
        for (const item of current) URL.revokeObjectURL(item.previewUrl);
        return [];
      });
    },
    []
  );

  const timelineTimingRows = useMemo(
    () =>
      timelineLayoutRows?.map(row => ({
        item: row.item,
        startFrame: row.startFrame,
        endFrame: row.endFrame,
        visualSpans: timelineRowVisualSpans(row),
      })) ?? [],
    [timelineLayoutRows]
  );
  const shotTimingLabel = (
    shot: Pick<typeof shots[number], "shotNo" | "stableShotId" | "shotIdentity"> | null | undefined
  ) =>
    formatWarehouseShotTimingLabel({
      shot,
      timelineRows: timelineTimingRows,
      language: warehouseLanguage,
    });
  const assignImageToShot = async (
    image: WarehouseImage,
    targetStableShotId: string | null
  ) => {
    setBusyKey(`image:${image.id}`);
    setPanelError(null);
    try {
      if (targetStableShotId === null) {
        await assignStoryImageToShot({
          imageId: image.id,
          targetStableShotId: null,
        });
        toast.success("已取消镜头分类");
      } else {
        const targetShot = shots.find(
          s => (s.stableShotId ?? s.shotIdentity) === targetStableShotId
        );
        const label = shotTimingLabel(targetShot) ?? shotLabel(targetShot);
        if (imageMatchesShot(image, targetStableShotId)) {
          await promoteStoryImage(image.id, targetStableShotId);
          toast.success(`已设为 ${label} 首帧`);
        } else {
          await assignStoryImageToShot({
            imageId: image.id,
            targetStableShotId,
          });
          toast.success(`已归类到 ${label}`);
        }
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "图片分类失败";
      setPanelError(message);
      toast.error(message);
    } finally {
      setBusyKey(null);
    }
  };
  const renderShotAssignSelect = (
    image: WarehouseImage,
    currentAssignedShotId: string | null,
    className: string
  ) => (
    <select
      aria-label={_ui("选择所属镜头")}
      value={currentAssignedShotId ?? ""}
      disabled={busyKey === `image:${image.id}`}
      onClick={event => event.stopPropagation()}
      onChange={event => {
        const value = event.currentTarget.value;
        void assignImageToShot(image, value || null);
      }}
      className={className}
    >
      <option value="">{_ui("不归类")}</option>
      {shots.map(shot => {
        const id = shot.stableShotId ?? shot.shotIdentity;
        if (!id) return null;
        return (
          <option key={id} value={id}>
            {shotTimingLabel(shot) ?? shotLabel(shot)}
          </option>
        );
      })}
    </select>
  );
  const bindImage = async (image: WarehouseImage) => {
    if (!currentStableShotId) {
      toast.error("请先选择一个镜头");
      return;
    }
    setBusyKey(`image:${image.id}`);
    setPanelError(null);
    try {
      if (imageMatchesShot(image, currentStableShotId)) {
        await promoteStoryImage(image.id, currentStableShotId);
      } else {
        await assignStoryImageToShot({
          imageId: image.id,
          targetStableShotId: currentStableShotId,
        });
      }
      toast.success(`已设为 ${shotLabel(currentShot)} 当前首帧 #${image.id}。` +
        videoSourceNotice(image.id, currentMaterial?.currentVideo));
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "图片绑定失败";
      setPanelError(message);
      toast.error(message);
    } finally {
      setBusyKey(null);
    }
  };

  const useVideo = async (take: VideoTakeAsset) => {
    if (!currentStableShotId) {
      toast.error("请先选择一个镜头");
      return;
    }
    setBusyKey(`video:${take.id}`);
    setPanelError(null);
    try {
      if (
        take.storyId === activeStoryId &&
        take.stableShotId === currentStableShotId
      ) {
        await adoptVideoTake({
          stableShotId: currentStableShotId,
          takeId: take.id,
          plannedDurationSec: selectedDurationSec,
        });
        toast.success(`已采用到 ${shotLabel(currentShot)}`);
      } else {
        await reuseVideoTake({
          sourceTakeId: take.id,
          targetStableShotId: currentStableShotId,
          plannedDurationSec: selectedDurationSec,
        });
        toast.success(`已复用到 ${shotLabel(currentShot)}`);
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "视频采用失败";
      setPanelError(message);
      toast.error(message);
    } finally {
      setBusyKey(null);
    }
  };

  function originalShotAction(item: WarehouseVideoItem) {
    const {take} = item;
    if (activeStoryId !== take.storyId) return null;
    if (bookVideoRetryAction(take)) return <BookVideoRetryButton storyId={take.storyId} take={take}/>;
    if (take.status !== "available" || !take.videoUrl) return null;
    if (take.stableShotId.startsWith("book:")) return <BookRenderAdoption warehouse segment={Boolean(take.parameterSnapshot?.sequenceParentTakeId)} storyId={take.storyId} stableShotId={take.stableShotId} takeId={take.id}/>;
    const source = materialState?.shots.find(shot => shot.stableShotId === take.stableShotId);
    if (!source?.timelineItem?.included) return null;
    const rawSegIndex = Number(take.parameterSnapshot?.sequenceSegmentIndex);
    const segIndex =
      Number.isSafeInteger(rawSegIndex) && rawSegIndex > 0 ? rawSegIndex : null;
    const placedInVisualClips = Boolean(
      source.timelineItem?.visualClips?.some(clip => clip.takeId === take.id)
    );
    const placed = source.timelineItem?.visualClipsReplacePrimary
      ? placedInVisualClips
      : source.currentVideo?.id === take.id || placedInVisualClips;
    const label =
      "第 " +
      String(source.shotNo).padStart(2, "0") +
      " 镜" +
      (segIndex != null ? ` · 段${segIndex}` : "");
    return <button type="button" disabled={placed || busyKey === `video:${take.id}`}
      className="rounded-md border border-primary/40 px-2 py-1 text-xs text-primary disabled:opacity-60"
      onClick={async event => {
        event.stopPropagation();
        setBusyKey(`video:${take.id}`);
        try {
          const targetDurationSec =
            take.durationSec && take.durationSec > 0
              ? take.durationSec
              : plannedDurationSec(
                  shots.find(s => s.stableShotId === take.stableShotId) ?? null,
                  source.timelineItem?.plannedDurationMs
                );
          await adoptVideoTake({
            stableShotId: take.stableShotId,
            takeId: take.id,
            plannedDurationSec: targetDurationSec,
          });
          await sourceFrameUtils.chapters.shotPictures.invalidate({storyId: take.storyId});
        } catch (error) { toast.error(error instanceof Error ? error.message : "视频采用失败"); }
        finally { setBusyKey(null); }
      }}>{(placed ? "已放入" : "放入") + label}</button>;
  }

  const addVideoToTail = async (take: VideoTakeAsset) => {
    if (appendingTake.current || timelineWritePending || !timelineLayoutRows?.length) return;
    appendingTake.current = true;
    setPlacingAtTail(true);
    setPlacementError(null);
    let inserted: Awaited<ReturnType<typeof insertTimelineShotAt>> | undefined;
    try {
      const timelineFrame = Math.max(timelineTotalFrames(timelineLayoutRows), ...timelineOverlays.map(row => row.endFrame));
      inserted = await insertTimelineShotAt({ timelineFrame, visualLayer: 0 });
      await reuseVideoTake({
        sourceTakeId: take.id,
        targetStableShotId: inserted.stableShotId,
        plannedDurationSec: Math.max(1 / 30, take.durationSec ?? 3),
      });
      commitInsertedTimelineShotUndo(inserted.stableShotId);
    } catch (error) {
      if (inserted) {
        try {
          await discardPersistedShot(inserted.stableShotId);
        } catch {
          setPlacementError(_ui("放置失败，空镜头清理未完成。请先核对片尾。"));
          return;
        }
      }
      setPlacementError(error instanceof Error ? error.message : _ui("视频放置失败，请重试。"));
    } finally {
      appendingTake.current = false;
      setPlacingAtTail(false);
    }
  };

  const markUnusable = async (take: VideoTakeAsset) => {
    setBusyKey(`video:${take.id}:unusable`);
    setPanelError(null);
    try {
      await markVideoTakeUnusable(take.id, take.storyId);
      toast.success(`Take ${take.id} 已标记不可用`);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "标记失败";
      setPanelError(message);
      toast.error(message);
    } finally {
      setBusyKey(null);
    }
  };

  const importQueue = pendingImports.length > 0 ? (
              <div className="mt-3 border-t border-border/70 pt-3">
                <div className="mb-2 text-xs text-muted-foreground">
                  {videoActions ? _ui("可选择归属镜头并填写素材说明。") : _ui("图片可直接入库；说明选填。视频需选择归属镜头。")}
                </div>
                <div className="grid gap-2">
                  {pendingImports.map(item => (
                    <div
                      key={item.id}
                      className="flex items-start gap-3 rounded-md border border-border bg-muted/30 p-2"
                    >
                      {item.isVideo ? (
                        <video
                          src={item.previewUrl}
                          muted
                          preload="metadata"
                          className="h-16 w-16 shrink-0 rounded object-cover"
                        />
                      ) : item.isFile ? (
                        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded bg-muted text-xs">{item.file.name.split(".").pop()?.toUpperCase() || "FILE"}</span>
                      ) : (
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          className="h-16 w-16 shrink-0 rounded object-cover"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="max-w-56 truncate text-xs font-medium">
                            {item.file.name}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {(item.file.size / 1024 / 1024).toFixed(1)}MB
                          </span>
                          {!item.isFile && (videoActions || item.isVideo) && <select
                            value={item.targetStableShotId ?? ""}
                            onChange={event =>
                              updatePendingImport(item.id, {
                                targetStableShotId:
                                  event.currentTarget.value || null,
                              })
                            }
                            className="h-7 rounded border border-border bg-background px-1.5 text-xs"
                          >
                            {item.isVideo ? null : (
                              <option value="">{_ui("暂不绑定镜头")}</option>
                            )}
                            {shots.map(shot => {
                              const identity =
                                shot.stableShotId ?? shot.shotIdentity ?? null;
                              if (!identity) return null;
                              return (
                                <option key={identity} value={identity}>
                                  {shotLabel(shot)}{" "}
                                  {(shot.action || shot.dialogue || "").slice(
                                    0,
                                    12
                                  )}
                                </option>
                              );
                            })}
                          </select>}
                        </div>
                        <textarea
                          value={item.note}
                          onChange={event =>
                            updatePendingImport(item.id, {
                              note: event.currentTarget.value,
                            })
                          }
                          rows={2}
                          placeholder={_ui("素材说明（选填）")}
                          className="w-full resize-none rounded border border-border bg-background px-2 py-1 text-xs leading-relaxed placeholder:text-muted-foreground/60"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removePendingImport(item.id)}
                        disabled={importing}
                        className="rounded p-1 text-muted-foreground transition hover:text-destructive"
                        aria-label={_ui("移除 {0}", [item.file.name])}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      for (const item of pendingImports) {
                        URL.revokeObjectURL(item.previewUrl);
                      }
                      setPendingImports([]);
                    }}
                    disabled={importing}
                    className="h-8 rounded-md border border-border px-2.5 text-xs text-muted-foreground transition hover:text-foreground"
                  >
                    {_ui("清空")}</button>
                  <button
                    type="button"
                    onClick={() => void confirmImports()}
                    disabled={importing}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {importing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {_ui("导入")}{" "}{pendingImports.length} {_ui("个素材")}</button>
                </div>
              </div>
            ) : null;

  const renderDrawerImage = (item: WarehouseImageItem, caption?: string) => {
                    if (multiSelect) {
                      const image = {id:item.image.id,imageUrl:item.image.imageUrl,label:caption ?? imageCaption(item.image.id) ?? ""};
                      return <WarehouseImageSelection key={image.id} image={image} order={selectedImages.findIndex(i=>i.id===image.id)+1} onToggle={()=>toggleSelectedImage(image)} />;
                    }

                    const frame = framesByImage.get(item.image.id);
                    const hasHistory = Boolean(frame && frame.versions.length > 1 && drawerTab !== "images" && drawerTab !== "book-shots");
                    const preview = hasHistory && frame && historyAnchor.current === item.image.id && historyImageId && frame.versions.includes(historyImageId)
                      ? imageItems.find(row => row.image.id === historyImageId) ?? item : item;
                    const busy = busyKey === `image:${item.image.id}`;
                    const belongsToCurrent =
                      imageItemRelatesToShot(item, currentStableShotId);
                    return (
                      <Popover key={item.image.id} open={previewImage?.image.id === item.image.id} onOpenChange={value => { if (!previewLocked.current) setPreviewImage(value ? item : null); }}>
                      <article
                        className="group relative flex w-[84px] shrink-0 flex-col overflow-hidden rounded-md bg-background"
                      >
                        <PopoverTrigger asChild><button
                          type="button"
                          onPointerEnter={event => {
                            if (event.pointerType !== "mouse" || event.buttons || previewLocked.current) return;
                            cancelPreviewClose();
                            clearTimeout(hoverOpen.current);
                            const trigger = event.currentTarget;
                            hoverOpen.current = setTimeout(() => {
                              if (trigger.isConnected && trigger.matches(":hover") && !previewLocked.current) setPreviewImage(item);
                            }, THUMBNAIL_PREVIEW_DELAY_MS);
                          }}
                          onPointerLeave={() => { clearTimeout(hoverOpen.current); closePreviewSoon(); }}
                          onFocus={() => {cancelPreviewClose(); setPreviewImage(item);}}
                          onClick={event => { clearTimeout(hoverOpen.current); recordOpen(event,item.image.id);
                            if(insertFilmImage(activeStoryId,item.image.id,item.image.imageUrl)) {event.preventDefault();setPreviewImage(null);return;}
                            if (hasHistory) {
                            event.preventDefault(); cancelPreviewClose(); historyAnchor.current = item.image.id; setHistoryImageId(item.image.id); setPreviewImage(item);
                          } else if (videoActions) { event.preventDefault(); selectImageMaterial(item); } else setPreviewImage(item); }}
                          aria-label={_ui(videoActions ? "编辑图片 / Edit image {0}" : "预览图片 {0}", [frame ? formatHumanFrameLabel(frame, item.image.id, warehouseLanguage) : item.image.id])}
                          className="h-[84px] w-full shrink-0 overflow-hidden bg-muted/30 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                        >
                          <img
                            data-thumbnail-preview-own
                            src={item.image.imageUrl}
                            alt={caption ?? imageNames.get(item.image.id) ?? _ui("图片")}
                            draggable
                            onDragStart={event =>
                              writeStoryImageDragPayload(event.dataTransfer, {
                                imageId: item.image.id,
                                imageUrl: item.image.imageUrl,
                                label: imageNames.get(item.image.id) ?? warehouseImageRefLabel(item),
                              })
                            }
                            className="h-full w-full cursor-grab object-contain active:cursor-grabbing"
                            loading="lazy"
                          />
                        </button></PopoverTrigger>
                        {!videoActions && <ImageRefToggleButton showLabel storyId={activeStoryId} imageId={item.image.id} imageUrl={item.image.imageUrl}
                          label={imageNames.get(item.image.id) ?? warehouseImageRefLabel(item)} className="absolute right-0.5 top-0.5" />}
                        {caption && <p className="line-clamp-2 py-1 text-[10px] leading-4" title={caption}>{caption}{hasHistory && <span className="block text-muted-foreground">{_ui("版本")} · {frame!.versions.length}</span>}</p>}
                        {drawerTab === "book-shots" && item.image.createdAt && <time className="text-[10px] text-muted-foreground"
                          title={_ui("入库时间") + " · " + new Date(item.image.createdAt).toLocaleString()}>
                          {new Date(item.image.createdAt).toLocaleString(undefined,{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false})}
                        </time>}
                        <div className="absolute top-14 right-0 flex items-center bg-background/90 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                          <span className="sr-only">
                            {displayImageMentions(item.image.prompt?.trim() || caption || _ui("图片"), imageNames)}
                          </span>
                        {!videoActions && !bookWarehouse && <button type="button" aria-label={_ui("使用图片 {0}", [frame ? formatHumanFrameLabel(frame, item.image.id, warehouseLanguage) : item.image.id])} onClick={() => selectImageMaterial(item)} className="shrink-0 rounded px-2 py-1 text-xs text-primary hover:bg-primary/10">{_ui("使用")}</button>}
                          {videoActions && <button
                            type="button"
                            onClick={() => void bindImage(item.image)}
                            disabled={busy || !currentStableShotId}
                            className="inline-flex min-h-7 w-full items-center justify-center gap-1 rounded-md border border-border px-1 text-[10px] leading-4 font-medium transition hover:border-primary/50 hover:text-primary disabled:opacity-50"
                          >
                            {busy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : belongsToCurrent ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Link2 className="h-3 w-3" />
                            )}
                            {belongsToCurrent ? _ui("设为首帧") : _ui("绑定到当前镜头")}
                          </button>}
                        </div>
                      </article>
                      <PopoverContent side="left" align="start" sideOffset={6} collisionPadding={12}
                        onPointerEnter={cancelPreviewClose} onPointerLeave={closePreviewSoon}
                        onOpenAutoFocus={event => event.preventDefault()}
                        onCloseAutoFocus={event => event.preventDefault()}
                        onInteractOutside={event => {if(previewLocked.current) event.preventDefault();}}
                        className="w-[460px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-24px)] overflow-y-auto p-2 space-y-2" aria-label={_ui("仓库图片预览")}>
              {frame && <div className="flex items-center gap-2 text-xs"><span className="min-w-0 flex-1">{formatHumanFrameLabel(frame, preview.image.id, warehouseLanguage)} {frame.label}</span>
                {hasHistory && <select aria-label={frame.code + " 图片版本"} value={preview.image.id} onChange={event => {
                  historyAnchor.current = item.image.id; setHistoryImageId(Number(event.target.value));
                }} className="max-w-44 rounded border bg-background px-1 py-1">{[...frame.versions].reverse().map(id => <option key={id} value={id} disabled={!imageItems.some(i => i.image.id === id)}>{formatHumanFrameLabel(frame, id, warehouseLanguage)}{id === frame.latestImageId ? "（最新）" : ""}</option>)}</select>}</div>}
              <img src={preview.image.imageUrl} alt={imageNames.get(preview.image.id) ?? _ui("所选图片")} data-thumbnail-preview-own
                className="mx-auto block w-full max-h-[min(62vh,440px)] rounded object-contain" draggable
                onDragStart={event => writeStoryImageDragPayload(event.dataTransfer,{imageId:preview.image.id,imageUrl:preview.image.imageUrl,label:imageNames.get(preview.image.id) ?? warehouseImageRefLabel(preview)})}/>
              <div className="grid grid-cols-2 items-center gap-1.5">
                <details className="col-span-2 min-w-0 text-xs text-muted-foreground">
                  <summary className="cursor-pointer py-2">{_ui("图片说明")}</summary>
                  <p className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words py-2">{displayImageMentions(preview.image.prompt || _ui("这张图片没有附带文字说明。"), imageNames)}</p>
                </details>
                {!videoActions && activeStoryId != null && <WarehouseImageActions key={preview.image.id} storyId={activeStoryId} imageId={preview.image.id} imageUrl={preview.image.imageUrl} onDialogOpenChange={value => { previewLocked.current=value; cancelPreviewClose(); }}/>}
                {(insertIntoLayout || videoActions) && <ImageRefToggleButton storyId={activeStoryId} imageId={preview.image.id} imageUrl={preview.image.imageUrl} label={imageNames.get(preview.image.id) ?? warehouseImageRefLabel(preview)}/>}
                {(!insertIntoLayout || hasHistory) && <button type="button" onClick={() => selectImageMaterial(preview)} className="shrink-0 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">
                  {insertIntoLayout ? _ui("使用") : videoActions ? _ui("选中图片") : _ui("加入对话")}
                </button>}
                {videoActions && renderShotAssignSelect(
                  preview.image,
                  preview.stableShotId,
                  "h-9 w-full rounded-md border border-border bg-background px-2 text-sm disabled:opacity-50"
                )}
              </div>
                      </PopoverContent>
                      </Popover>
                    );
  };
  const referenceGeneratedImage = videoActions && !insertIntoLayout
    ? (imageId: number, stableShotId?: string) => openMaterialChat(true, imageId, stableShotId) : undefined;
  const previewShotCode = (id: string) => {
    const shot = shots.find(s => (s.stableShotId ?? s.shotIdentity) === id);
    return shot && displayShotCode(shot);
  };
  const renderGroupedImage = (media: WarehouseMedia, _group: WarehouseShotGroup, name: string) => {
    const existing = imageItems.find(item => item.image.id === media.id);
    const ownerId = media.stableShotId === undefined ? existing?.stableShotId : media.stableShotId;
    const shot = ownerId ? shots.find(s => (s.stableShotId ?? s.shotIdentity) === ownerId) : undefined;
    const item: WarehouseImageItem = {
      image: existing?.image ?? { id: media.id, imageUrl: media.url!, storyId: activeStoryId, shotIdentity: ownerId ?? null, prompt: null },
      shotNo: shot?.shotNo ?? null, cueCode: shot?.cueCode ?? null, stableShotId: shot ? ownerId ?? null : null,
      relatedStableShotIds: existing?.relatedStableShotIds ?? [], isCurrent: existing?.isCurrent ?? false,
    };
    return renderDrawerImage(item, drawerTab === "book-shots" ? name : shotTimingLabel(shot));
  };
  const imageCaption = (id: number) => {
    const item = imageItems.find(row => row.image.id === id);
    const shot = item?.stableShotId
      ? shots.find(s => (s.stableShotId ?? s.shotIdentity) === item.stableShotId)
      : undefined;
    return shot ? shotTimingLabel(shot) : undefined;
  };

  if (variant === "drawer") {
    const compositions = drawerTab === "images" && activeStoryId ? compositionHistory.data ?? [] : [];
    const knownCompositions = new Map(compositions.map(task => [task.id,task]));
    const jobs = renderJobs.flatMap(job => {
      const task = job.storyId === activeStoryId && job.compositionId ? knownCompositions.get(job.compositionId) : undefined;
      if (!task) return [job];
      return task.status === "succeeded" ? [renderJobResult(job,task)] : [];
    });
    for (const task of compositions) {
      if (task.status === "succeeded") continue;
      jobs.push({id:task.id, storyId:activeStoryId!, kind:"image", state:task.status === "accepted" || task.status === "preparing" ? "rendering" : task.status,
        startedAt:task.createdAt ?? 0, compositionId:task.id, compositionVersion:task.version, error:task.error, receiptAction:task.receiptAction});
    }
    const matchingJobs = mergeImageAttempts(jobs, attempts.data ?? []).filter(job => drawerTab !== "book-shots" && job.storyId === activeStoryId &&
      (drawerTab === "shots" ? (job.shotId ?? UNASSIGNED_MEDIA) === activeGroupId
        : job.kind === (drawerTab === "music" ? "audio" : drawerTab === "videos" ? "video" : "image")) &&
      // Archived results use their ordinary, chronologically sorted tiles.
      !(job.kind === "image" && job.state === "ready" && imageItems.some(item => item.image.id === job.assetId)) &&
      !(job.kind === "video" && videoItems.some(item => item.take.id === job.takeId)));
    const startOfToday = new Date().setHours(0, 0, 0, 0);
    const earlierFailure = (job: WarehouseRenderJob) =>
      job.state === "failed" &&
      (videoActions || (job.startedAt > 0 && job.startedAt < startOfToday));
    const historyJobs = matchingJobs.filter(earlierFailure);
    const visibleJobs = matchingJobs.filter(job => (job.state !== "unknown" || warehouseReceiptAction(job)) && !earlierFailure(job));
    const videoRetryFor = (id: number) => {
      const item = videoItems.find(row => row.take.id === id);
      return item && item.take.storyId === activeStoryId && bookVideoRetryAction(item.take)
        ? <BookVideoRetryButton storyId={item.take.storyId} take={item.take} hasFeedback/> : null;
    };
    const renderCards = visibleJobs.length ? <WarehouseRenderCards videoRetryFor={videoRetryFor} onReference={referenceGeneratedImage} jobs={visibleJobs} shots={shots} inline /> : undefined;
    const drawerItems =
      drawerTab === "images" ? imageItems : drawerTab === "videos" ? videoItems : [];
    const placingTake = videoActions && drawerTab === "videos" ? focus?.takeId : undefined;
    const placementVideo = placingTake ? videoItems.find(item => item.take.id === placingTake)?.take : undefined;
    const placementReady = placementVideo?.status === "available" && Boolean(placementVideo.videoUrl);
    const placedShot = placingTake && materialState?.shots.find(shot => {
      const current = shot.currentVideo;
      return shot.timelineItem?.included && current?.videoUrl &&
        (current.id === placingTake || current.parameterSnapshot?.reusedFromTakeId === placingTake);
    });
    const placedRow = placedShot ? timelineLayoutRows?.find(row => row.item.stableShotId === placedShot.stableShotId) : undefined;
    const placementText = placementReady
      ? "把高亮的视频拖到下方视频轨的目标位置。放下后可以播放或修剪片段。"
      : isLoading && !placementVideo
        ? "正在仓库里查找这条视频。"
        : placementVideo
          ? "这条视频暂时无法拖入剪辑线。可以回到聊聊查看生成回执。"
          : "仓库里暂时找不到这条视频。可以回到聊聊查看生成回执。";
    const drawer = (
      <FloatingWarehouse expanded={warehouseExpanded} aboveTimeline={Boolean(placingTake)} compact={(drawerTab === "images" || drawerTab === "shots" || drawerTab === "book-shots" || drawerTab === "videos") && pendingImports.length === 0}>
        <div data-warehouse-handle role="toolbar" tabIndex={0} aria-label={_ui("仓库工具栏 / Warehouse toolbar")}
          title={_ui("拖动位置")} className="flex shrink-0 flex-nowrap items-center gap-1 border-b border-border p-1.5 cursor-grab active:cursor-grabbing">
          <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>button]:shrink-0 [&>button]:whitespace-nowrap">
              {videoActions && <WarehouseShotMenu groups={grouped.groups} groupId={activeGroupId} active={drawerTab === "shots"}
                onGroupChange={id => {setConversationFocus(null); setGroupId(id); setDrawerTab("shots"); setPreviewImage(null);}} />}
              {bookWarehouse && <>
                <span className="shrink-0 whitespace-nowrap px-1.5 text-xs text-muted-foreground" data-book-warehouse-edition={bookWarehouse.edition}>
                  {bookWarehouse.version === undefined ? _ui(bookWarehouse.trial ? "分镜试稿" : "分镜版 · 当前工作稿")
                    : _ui("分镜版 V{0}", [bookWarehouse.version])}
                </span>
                <WarehouseShotMenu groups={bookGroups} groupId={bookGroup?.id ?? null} active={drawerTab === "book-shots"} showUnassigned={false}
                  onGroupChange={id => { setBookGroupId(id); setDrawerTab("book-shots"); setPreviewImage(null); }} />
              </>}
              <button
                type="button"
                onClick={() => {setDrawerTab("images"); setPreviewImage(null);}}
                aria-pressed={drawerTab === "images"}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-medium transition ${drawerTab === "images" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
              >
                <ImageIcon className="h-3.5 w-3.5" /> {_ui(videoActions || bookWarehouse ? "全部图片" : "图片")}{" "}{imageItems.length}
              </button>
              <button
                type="button"
                onClick={() => {setDrawerTab("videos"); setPreviewImage(null);}}
                aria-pressed={drawerTab === "videos"}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-medium transition ${drawerTab === "videos" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
              >
                <Video className="h-3.5 w-3.5" /> {_ui(videoActions || bookWarehouse ? "全部视频" : "视频")}{" "}{videoItems.length}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("assets");

                }}
                aria-pressed={drawerTab === "assets"}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-medium transition ${drawerTab === "assets" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
              >
                <Layers3 className="h-3.5 w-3.5" /> {_ui("资产")}{" "}{visualAssetCount}
              </button>
              {([['music','音乐'],['text','文字 / 文件']] as const).map(([kind,label])=><button key={kind} type="button" aria-pressed={drawerTab===kind} className={`h-7 rounded-md px-2 text-xs ${drawerTab===kind?'bg-primary/10 text-primary':'text-muted-foreground'}`} onClick={()=>{setDrawerTab(kind);setPreviewImage(null);}}>{_ui(label)}</button>)}
            {drawerTab === "assets" && !bookWarehouse ? (
              <label className="flex shrink-0 items-center gap-1 text-xs">
                {_ui("目标镜头")}<select
                  aria-label={_ui("资产关联目标镜头")}
                  value={currentShot?.shotNo ?? ""}
                  onChange={event =>
                    setSelectedShotNo(Number(event.currentTarget.value))
                  }
                  className="h-7 max-w-[140px] rounded-md border border-border bg-background px-1.5"
                >
                  <option value="" disabled>
                    {_ui("选择镜头")}</option>
                  {shots.map(shot => (
                    <option key={shot.shotNo} value={shot.shotNo}>
                      {shotLabel(shot)} · {(shot.dialogue || shot.action || "空镜头").slice(0, 32)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {videoActions && (drawerTab === "shots" || drawerTab === "images") && <button type="button" aria-pressed={multiSelect}
              onClick={()=>{setMultiSelect(value=>!value);setSelectedImages([]);setPreviewImage(null);}}
              className={`h-7 shrink-0 whitespace-nowrap rounded px-2 text-xs ${multiSelect ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted"}`}>
              {sequenceUi(multiSelect ? "取消多选 / Cancel" : "多选 / Select", multiSelect ? "Cancel selection" : "Select")}
            </button>}
            <button
              type="button"
              onClick={() => setWarehouseExpanded(value => !value)}
              aria-label={warehouseExpanded ? _ui("恢复仓库大小") : _ui("放大仓库")}
              title={warehouseExpanded ? _ui("恢复大小") : _ui("放大")}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-primary hover:bg-muted"
            >
              {warehouseExpanded ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>
            <button
              hidden={drawerTab === "music"}
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={importing}
              className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium whitespace-nowrap transition hover:bg-muted hover:text-primary disabled:opacity-50"
            >
              {importing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              {_ui("导入")}{" "}</button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="*/*"
              className="hidden"
              onChange={event =>
                event.currentTarget.files &&
                stageFiles(event.currentTarget.files)
              }
            />
            <button
              type="button"
              onClick={onClose}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
              aria-label={_ui("收起素材仓库")}
              title={_ui("收起素材仓库")}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {placingTake && <div role="status" aria-label={_ui("放入剪辑线的下一步")}
          className="mx-1.5 mt-1.5 shrink-0 rounded-md border border-primary/25 bg-primary/10 px-2.5 py-2 text-xs leading-5 text-foreground">
          <span className="font-semibold">{_ui(placedShot ? "已放入剪辑线" : "选一个放置位置")} · Take {placingTake}</span>
          <p className="text-muted-foreground">{_ui(placedShot ? "可定位到这个片段，播放检查衔接或拖动两端修剪。" : placementText)}</p>
          {placementError && <p role="alert" className="text-destructive">{placementError}</p>}
          {placedShot && placedRow && activeStoryId ? <button type="button"
            className="mt-1 rounded-md border border-primary/40 px-2 py-1 font-medium text-primary hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary"
            onClick={() => {
              if (focusTimelineVideoAt(activeStoryId, timelineFramesToMs(placedRow.startFrame))) onClose?.();
              else setPlacementError(_ui("剪辑线还在加载，请稍后再定位。"));
            }}>{_ui("定位片段")}</button> : !placedShot && placementReady && placementVideo && timelineLayoutRows?.length ? <button type="button"
            className="mt-1 rounded-md bg-primary px-2 py-1 font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
            disabled={placingAtTail || timelineWritePending}
            onClick={() => addVideoToTail(placementVideo)}>{_ui(placingAtTail ? "正在放入剪辑线…" : "加到视频轨末尾")}</button> : null}
        </div>}
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5 custom-scrollbar">
          {multiSelect && (drawerTab === "shots" || drawerTab === "images") && <div className="mb-2 flex items-center justify-between gap-2 text-xs">
            <span>{sequenceUi("按点击顺序，选择2–5张图片 / Select 2–5 images in order", "Select 2–5 images in order")} · {selectedImages.length}</span>
            <button type="button" disabled={selectedImages.length < 2 || !sequenceShot}
              onClick={()=>setSequenceOpen(true)} className="shrink-0 rounded bg-primary px-2 py-1 text-primary-foreground disabled:opacity-40">{sequenceUi("生成视频 / Make video", "Make video")}</button>
          </div>}
          {sequenceOpen && imageSelection.scope === selectionScope && selectedImages.length >= 2 && activeStoryId && sequenceShot && <WarehouseVideoSequenceDialog key={selectionScope}
            storyId={activeStoryId} stableShotId={(sequenceShot.stableShotId ?? sequenceShot.shotIdentity)!} shotNo={sequenceShot.shotNo} images={selectedImages}
            onClose={()=>setSequenceOpen(false)} />}

          {panelError ? <div role="alert" className="mb-2 text-xs text-destructive">{panelError}</div> : null}
          <WarehouseConnectionStatus error={error ?? grouped.error}
            retry={() => { refetch(); grouped.refetch(); }} />
          <WarehouseReceiptStatus jobs={matchingJobs} />
          {historyJobs.length > 0 && (
            <details key={`${activeStoryId}:${drawerTab}:${activeGroupId}`} className="mb-1">
              <summary className="cursor-pointer text-xs text-muted-foreground">
                {sequenceUi(`以往的生成失败记录（${historyJobs.length}）`, `Earlier failed renders (${historyJobs.length})`)}
              </summary>
              <div className="flex gap-1.5 overflow-x-auto py-1 custom-scrollbar">
                {historyJobs.map(job => (
                  <div key={job.id} className="shrink-0">
                    <time className="text-[11px] text-muted-foreground" dateTime={new Date(job.startedAt).toISOString()}>
                      {new Date(job.startedAt).toLocaleString(warehouseLanguage === "en" ? "en-GB" : "zh-CN",
                        { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </time>
                    <WarehouseRenderCards videoRetryFor={videoRetryFor} jobs={[job]} shots={shots} inline />
                  </div>
                ))}
              </div>
            </details>
          )}
          {pendingImports.length > 0 ? importQueue : drawerTab === "book-shots" && bookWarehouse ? (
            <section aria-label={_ui("本镜素材")} key={bookGroup?.id}>
              <div className="flex flex-nowrap items-start gap-1.5 overflow-x-auto overflow-y-hidden pb-1 custom-scrollbar" data-testid="book-warehouse-shot-strip">
                {bookGroup && renderJobs.map(job => {
                  const slot = bookRenderSlot(bookGroup,job.bookPicture);
                  if (!slot || job.storyId !== activeStoryId || job.state === "ready" && bookGroup.items.some(item => item.id === job.assetId)) return null;
                  return <WarehouseRenderCards key={job.id} jobs={[job]} shots={shots} inline
                    label={_ui("第 {0} 张",[slot.number])}/>;
                })}
                {bookWarehouse.edition === "working" && bookGroup?.live && (() => {
                  const moduleId = bookGroup.live!.moduleId;
                  const timelineItems = materialState?.timeline?.items ?? [];
                  const baseItem = timelineItems.find(
                    it => it.stableShotId && it.stableShotId.endsWith(moduleId)
                  );
                  const overlayShotIds = new Set<string>(
                    baseItem
                      ? timelineItems
                          .filter(
                            it =>
                              (it.visualLayer ?? 0) > 0 &&
                              (it.timelineStartFrame ?? -1) === (baseItem.timelineStartFrame ?? -2)
                          )
                          .map(it => it.stableShotId)
                      : []
                  );
                  return videoItems
                    .filter(
                      ({ take }) =>
                        (take.status === "available" || bookVideoRetryAction(take)) &&
                        (bookVideoLocations.data?.[take.stableShotId]?.moduleId === moduleId ||
                          overlayShotIds.has(take.stableShotId))
                    )
                    .sort((a, b) => b.take.id - a.take.id)
                    .map(item => (
                      <article
                        key={item.take.id}
                        aria-label={`Take ${item.take.id}`}
                        draggable={Boolean(videoActions && item.take.status === "available" && item.take.videoUrl && !placingAtTail)}
                        onDragStart={event => {
                          writeVideoTakeDragPayload(event.dataTransfer, {
                            takeId: item.take.id,
                            sourceStableShotId: item.take.stableShotId,
                            sourceShotNo: item.shotNo ?? 0,
                          });
                        }}
                        className="w-32 shrink-0 space-y-1"
                      >
                        <WarehouseVideoThumbnail url={item.take.videoUrl} ready={item.take.status === "available"}
                          state={item.take.status === "failed" ? "failed" : undefined} errorMessage={item.take.errorMessage} label={`引用视频 #${item.take.id}`}
                          durationSec={item.take.durationSec ?? undefined} aspectRatio={item.take.aspectRatio}
                          onReferenceVideo={() => selectVideoMaterial(item)} onSelect={time => selectVideoMaterial(item,time)}/>
                        <span className="block text-xs">视频 #{item.take.id}</span>{originalShotAction(item)}
                      </article>
                    ));
                })()}
                {bookGroup?.items.map(item => renderGroupedImage(item, bookGroup, `${item.role} · ${item.version}`))}
                {bookGroup?.live ? <BookWarehouseReferences storyId={activeStoryId ?? 0} shot={bookGroup}
                  imageUrl={id => imageItems.find(item => item.image.id === id)?.image.imageUrl}
                  renderImage={item => renderGroupedImage(item, bookGroup, `${item.role} · ${item.version}`)} /> : null}
              </div>
              {bookWarehouse.error ? <p role="status" className="px-1.5 py-2 text-xs text-muted-foreground">{_ui("部分素材暂未读到，正在重试。")}</p>
                : bookWarehouse.loading ? <p role="status" className="px-1.5 py-2 text-xs text-muted-foreground">{_ui("正在读取素材…")}</p>
                : !bookGroup ? <p className="px-1.5 py-2 text-xs text-muted-foreground">{_ui(focus?.bookShot ? "当前分镜版本找不到这张方案对应的镜头。" : "这份分镜稿还没有镜头")}</p>
                : !bookGroup.live && !bookGroup.items.length ? <p className="px-1.5 py-2 text-xs text-muted-foreground">{_ui("这版没有记录本镜素材")}</p>
                : null}
            </section>
          ) : drawerTab === "shots" ? <WarehouseShotGroups
            key={`${activeStoryId}:${warehouseOpenRevision}`}
            leading={renderCards} storyId={activeStoryId ?? 0} focusedKeys={conversationFocus?.mediaKeys}
            {...grouped} error={grouped.error} groupId={activeGroupId}
            renderVideoAction={id => { const item = videoItems.find(v => v.take.id === id); return item && originalShotAction(item); }}
            canDragVideo={id => {
              const item = videoItems.find(v => v.take.id === id);
              return Boolean(videoActions && item && item.take.status === "available" && item.take.videoUrl && !placingAtTail);
            }}
            onDragStartVideo={(event, id) => {
              const item = videoItems.find(v => v.take.id === id);
              if (!item) return;
              writeVideoTakeDragPayload(event.dataTransfer, {
                takeId: item.take.id,
                sourceStableShotId: item.take.stableShotId,
                sourceShotNo: item.shotNo ?? 0,
              });
            }}
            renderImage={renderGroupedImage} onSelectVideo={(id, time) => {const item = videoItems.find(v => v.take.id === id); if (item) selectVideoMaterial(item, time);}} /> : (drawerTab === "music" || drawerTab === "text") && activeStoryId ? <WarehouseBookMedia key={`${activeStoryId}:${drawerTab}`} storyId={activeStoryId} kind={drawerTab} leading={drawerTab === "music" ? renderCards : undefined}/> : drawerTab === "assets" ? (
            <>
            <ArtSystemLibrary storyId={activeStoryId ?? null} images={visualAssetImages} />
            {activeStoryId != null && <ArtPreviewGallery shotCode={previewShotCode} onReference={referenceGeneratedImage} key={activeStoryId} storyId={activeStoryId} includePlans />}
            <VisualAssetLibrary
              storyId={activeStoryId ?? null}
              images={visualAssetImages}
              compact
              spacious={warehouseExpanded}
              currentShotLabel={shotLabel(currentShot ?? selectedShotNo)}
              currentShotContext={bookWarehouse ? undefined : {
                imageUrl: currentMaterial?.currentImage?.imageUrl ?? currentShot?.imageUrl,
                dialogue: currentShot?.dialogue,
                action: currentShot?.action,
                imagePrompt: currentShot?.imagePrompt || currentShot?.promptDraft,
              }}
              currentStableShotId={bookWarehouse ? undefined : currentStableShotId}
              showCharacterPortraitHistory={Boolean(bookWarehouse)}
              onRequestImport={() => inputRef.current?.click()}
            />
            </>
          ) : drawerItems.length === 0 && !visibleJobs.length ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              {isLoading
                ? _ui("正在读取素材")
                : drawerTab === "images"
                  ? _ui("暂无图片素材")
                  : _ui("暂无视频素材")}
            </div>
          ) : (
            <div ref={drawerTab === "videos" ? videoRail : undefined} className="flex flex-nowrap gap-1.5 overflow-x-auto overflow-y-hidden pb-1 custom-scrollbar">
              {!placingTake && renderCards}
              {drawerTab === "images"
                ? visibleImages.map(item => renderDrawerImage(item, imageCaption(item.image.id)))
                : videoItems.map(item => {
                    const busy = busyKey === `video:${item.take.id}`;
                    const playable =
                      Boolean(item.take.videoUrl) &&
                      (item.take.status === "available" ||
                        item.take.status === "unfollowable");
                    const action = videoWarehouseActionState({
                      item,
                      activeStoryId,
                      currentStableShotId,
                      playable,
                      busy,
                    });
                    return (
                      <article
                        key={item.take.id}
                        aria-label={`Take ${item.take.id}`}
                        draggable={videoActions && item.take.status === "available" && playable && !placingAtTail}
                        title={item.take.status === "failed" ? item.take.errorMessage ?? undefined : undefined}
                        onDragStart={event => {
                          writeVideoTakeDragPayload(event.dataTransfer,{
                            takeId:item.take.id,sourceStableShotId:item.take.stableShotId,sourceShotNo:item.shotNo ?? 0,
                          });
                        }}
                        className={`flex w-[128px] shrink-0 flex-col overflow-hidden rounded-md border bg-background ${placingTake === item.take.id || selectedMaterialKey === `video:${item.take.id}` ? "border-primary" : "border-border"}`}
                      >
                        <WarehouseVideoThumbnail url={item.take.videoUrl} ready={playable}
                          errorMessage={item.take.errorMessage}
                          state={["submitted", "processing"].includes(item.take.status) ? "rendering" : item.take.status === "failed" ? "failed" : "unknown"}
                          durationSec={item.take.durationSec ?? undefined} aspectRatio={item.take.aspectRatio}
                          label={`${_ui("编辑视频 / Edit video")} · Take ${item.take.id}`} onSelect={time => selectVideoMaterial(item, time)} onReferenceVideo={() => selectVideoMaterial(item)} />
                        <div className="flex shrink-0 flex-col items-start gap-1 p-1">
                          <span className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground">
                            {focus?.takeId === item.take.id ? `Take ${item.take.id}` : `${videoSourceLabel(item)} · Take ${item.take.id}`}
                          </span>
                          {originalShotAction(item)}
                          {videoActions && <button
                            type="button"
                            onClick={() => void useVideo(item.take)}
                            disabled={action.disabled}
                            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2 text-[11px] font-medium transition hover:border-primary/50 hover:text-primary disabled:opacity-50"
                          >
                            {busy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : action.icon === "check" ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Link2 className="h-3 w-3" />
                            )}
                            {action.label === _ui("已采用")
                              ? _ui("已绑定当前镜头")
                              : _ui("绑定到当前镜头")}
                          </button>}
                        </div>
                      </article>
                    );
                  })}
              {placingTake && renderCards}
            </div>
          )}
        </div>
      </FloatingWarehouse>
    );
    return drawer;
  }

  return (
    <section
      className="creation-board-panel flex h-full min-h-0 flex-col overflow-hidden"
      aria-label={_ui("素材仓库")}
      data-testid="analysis-material-warehouse-panel"
    >
      <div className="creation-board-panel-header justify-between">
        <div className="creation-board-panel-title">
          <Archive className="creation-board-panel-icon" />
          <h2 className="creation-board-panel-title-text">{_ui("素材仓库")}</h2>
        </div>
        <div className="flex items-center gap-2">
          <OneClickEditAssistant
            activeStoryId={activeStoryId ?? null}
            shots={shots}
            materialState={materialState}
            timelineShotIds={timelineShotIds}
            aiExpandReady={Boolean(
              shotVideoProviderStatus &&
                !shotVideoProviderStatus.missing.includes("API302_KEY")
            )}
            onSelectShot={setSelectedShotNo}
            onPrepareTimeline={resetTimelineShots}
            onConformVideos={conformVideoTakes}
            onAnalyzeConsistency={analyzeShotConsistency}
          />
          <span className="creation-board-panel-status">
            {shotLabel(currentShot ?? selectedShotNo)}
          </span>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className="w-56 shrink-0 overflow-y-auto border-r border-border/70 bg-muted/20 p-3">
          <div className="mb-3 grid grid-cols-4 gap-2 text-center text-[11px] text-muted-foreground">
            <div>
              <div className="text-base font-semibold text-foreground">
                {imageItems.length}
              </div>
              {_ui("图片")}{" "}</div>
            <div>
              <div className="text-base font-semibold text-foreground">
                {videoItems.length}
              </div>
              {_ui("视频")}{" "}</div>
            <div>
              <div className="text-base font-semibold text-foreground">
                {unavailableTakeCount}
              </div>
              {_ui("不可用")}</div>
            <div>
              <div className="text-base font-semibold text-foreground">
                {visualAssetCount}
              </div>
              {_ui("资产")}{" "}</div>
          </div>

          <div className="space-y-2">
            {shots.map(shot => {
              const stableShotId =
                shot.stableShotId ?? shot.shotIdentity ?? null;
              const material = materialState?.shots.find(item =>
                stableShotId
                  ? item.stableShotId === stableShotId
                  : item.shotNo === shot.shotNo
              );
              const selected =
                currentShot?.shotNo === shot.shotNo ||
                selectedShotNo === shot.shotNo;
              return (
                <button
                  key={stableShotId ?? shot.shotNo}
                  type="button"
                  onClick={() => setSelectedShotNo(shot.shotNo)}
                  className={`w-full rounded-md border px-3 py-2 text-left transition ${
                    selected
                      ? "border-primary/60 bg-primary/10 text-foreground"
                      : "border-border bg-background hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">
                      {shotLabel(shot)}
                    </span>
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      {material?.currentImage ? (
                        <ImageIcon className="h-3 w-3" />
                      ) : null}
                      {material?.currentVideo ? (
                        <Video className="h-3 w-3" />
                      ) : null}
                    </span>
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    {shot.dialogue || shot.action || _ui("空镜头")}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div
            className={`m-4 rounded-md border border-dashed px-4 py-3 transition ${
              dragOver
                ? "border-primary bg-primary/10"
                : "border-border bg-background"
            }`}
            onDragOver={event => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={event => {
              event.preventDefault();
              setDragOver(false);
              stageFiles(event.dataTransfer.files);
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-foreground">
                  {_ui("导入图片 / 视频")}</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {_ui("当前目标：")}{shotLabel(currentShot)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={importing}
                className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm font-medium transition hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {importing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                {_ui("导入")}{" "}</button>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept="*/*"
                className="hidden"
                onChange={event => {
                  if (event.currentTarget.files) {
                    stageFiles(event.currentTarget.files);
                  }
                }}
              />
            </div>

            {importQueue}
          </div>

          <div className="mx-4 mb-4 rounded-lg border border-border bg-background p-3">
            <ArtSystemLibrary storyId={activeStoryId ?? null} images={visualAssetImages} />
            {activeStoryId != null && <ArtPreviewGallery shotCode={previewShotCode} onReference={referenceGeneratedImage} key={activeStoryId} storyId={activeStoryId} includePlans />}
            <VisualAssetLibrary
              storyId={activeStoryId ?? null}
              images={visualAssetImages}
              currentStableShotId={currentStableShotId}
              onRequestImport={() => inputRef.current?.click()}
            />
          </div>

          <DirectorAdviceSection
            storyId={activeStoryId ?? null}
            unassignedCount={materialState?.unassignedImages?.length ?? 0}
          />

          {panelError || error ? (
            <div className="mx-4 mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {panelError ?? error?.message}
            </div>
          ) : null}

          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
            <div className="grid gap-4 xl:grid-cols-2">
              <section className="min-w-0">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <ImageIcon className="h-4 w-4 text-primary" />
                  {_ui("图片")}{" "}</div>
                {isLoading && imageItems.length === 0 ? (
                  <div className="rounded-md border border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    {_ui("正在读取素材")}</div>
                ) : imageItems.length === 0 ? (
                  <div className="rounded-md border border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    {_ui("暂无图片素材")}</div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {visibleImages.map(item => {
                      if (framesByImage.has(item.image.id)) return renderDrawerImage(item, imageCaption(item.image.id));
                      const { image, isCurrent } = item;
                      const selected =
                        selectedMaterialKey === `image:${image.id}`;
                      return (
                        <article
                          key={image.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={selected}
                          onClick={() => selectImageMaterial(item)}
                          onKeyDown={event =>
                            runOnSelectKey(event, () =>
                              selectImageMaterial(item)
                            )
                          }
                          className={`cursor-pointer overflow-hidden rounded-md border bg-background transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
                            selected
                              ? "border-primary/70 ring-2 ring-primary/20"
                              : "border-border hover:border-primary/50"
                          }`}
                        >
                          <div className="aspect-video bg-muted">
                            <img
                              src={image.imageUrl}
                              alt={
                                item.stableShotId
                                  ? _ui("{0} 图片", [shotTimingLabel(shots.find(s => (s.stableShotId ?? s.shotIdentity) === item.stableShotId)) ?? shotLabel(item)])
                                  : _ui("图片")
                              }
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          </div>
                          <div className="space-y-2 p-3">
                            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                              <span>
                                {shotTimingLabel(
                                  item.stableShotId
                                    ? shots.find(s => (s.stableShotId ?? s.shotIdentity) === item.stableShotId)
                                    : undefined
                                ) ?? null}
                              </span>
                              {isCurrent ? (
                                <span className="inline-flex items-center gap-1 text-primary">
                                  <Check className="h-3 w-3" />
                                  {_ui("当前")}</span>
                              ) : null}
                            </div>
                            {renderShotAssignSelect(
                              image,
                              item.stableShotId,
                              "h-8 w-full rounded-md border border-border bg-background px-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-60"
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="min-w-0">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Video className="h-4 w-4 text-primary" />
                  {_ui("视频 Take")}</div>
                {isLoading && videoItems.length === 0 ? (
                  <div className="rounded-md border border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    {_ui("正在读取素材")}</div>
                ) : videoItems.length === 0 ? (
                  <div className="rounded-md border border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    {_ui("暂无视频素材")}</div>
                ) : (
                  <div className="space-y-3">
                    {videoItems.map(item => {
                      const { take, isCurrent } = item;
                      const playable =
                        Boolean(take.videoUrl) &&
                        (take.status === "available" ||
                          take.status === "unfollowable");
                      const busy = busyKey === `video:${take.id}`;
                      const unusableBusy =
                        busyKey === `video:${take.id}:unusable`;
                      const selected =
                        selectedMaterialKey === `video:${take.id}`;
                      const action = videoWarehouseActionState({
                        item,
                        activeStoryId,
                        currentStableShotId,
                        playable,
                        busy,
                      });
                      return (
                        <article
                          key={take.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={selected}
                          onClick={() => selectVideoMaterial(item)}
                          onKeyDown={event =>
                            runOnSelectKey(event, () =>
                              selectVideoMaterial(item)
                            )
                          }
                          className={`cursor-pointer overflow-hidden rounded-md border bg-background transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
                            selected
                              ? "border-primary/70 ring-2 ring-primary/20"
                              : "border-border hover:border-primary/50"
                          }`}
                        >
                          {take.videoUrl ? (
                            <video
                              src={take.videoUrl}
                              muted
                              playsInline
                              className="aspect-video w-full bg-black object-contain"
                              controls
                              preload="metadata"
                              onMouseEnter={event => {
                                startWarehouseVideo(event.currentTarget);
                              }}
                              onCanPlay={event => {
                                resumeWarehouseVideoIfHovered(event.currentTarget);
                              }}
                              onMouseLeave={event => {
                                stopWarehouseVideo(event.currentTarget);
                              }}
                              onClick={() => selectVideoMaterial(item)}
                            />
                          ) : (
                            <div className="flex aspect-video items-center justify-center whitespace-pre-line bg-muted p-2 text-sm text-muted-foreground">
                              {take.status === "failed" ? take.errorMessage || _ui("生成失败") : take.status}
                            </div>
                          )}
                          <div className="space-y-2 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                              <span>
                                {videoSourceLabel(item)} · Take {take.id}
                              </span>
                              <span className={isCurrent ? "text-primary" : ""}>
                                {isCurrent
                                  ? _ui("当前")
                                  : item.isUnmatched
                                    ? _ui("旧素材 · {0}", [take.status])
                                    : item.isReusable
                                      ? _ui("可复用")
                                      : take.status}
                              </span>
                            </div>
                            <div className="flex gap-2">
                              {originalShotAction(item)}
                              <button
                                type="button"
                                onClick={event => {
                                  event.stopPropagation();
                                  void useVideo(take);
                                }}
                                disabled={action.disabled}
                                className="inline-flex h-8 flex-1 items-center justify-center gap-2 rounded-md border border-border text-xs font-medium transition hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {busy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : action.icon === "check" ? (
                                  <Check className="h-3.5 w-3.5" />
                                ) : (
                                  <RotateCcw className="h-3.5 w-3.5" />
                                )}
                                {_ui(action.label)}
                              </button>
                              <button
                                type="button"
                                onClick={event => {
                                  event.stopPropagation();
                                  void markUnusable(take);
                                }}
                                disabled={
                                  unusableBusy || take.status === "unfollowable"
                                }
                                className="inline-flex h-8 w-9 items-center justify-center rounded-md border border-border text-muted-foreground transition hover:border-destructive/50 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-50"
                                aria-label={_ui("标记 Take {0} 不可用", [take.id])}
                                title={_ui("标记不可用")}
                              >
                                {unusableBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Ban className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
