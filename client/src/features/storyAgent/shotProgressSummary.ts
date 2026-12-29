import { displayShotCode } from "@shared/shotIdentity";
import { isBookPacingVisualClip } from "@shared/bookVideoPacing";
import type { StoryMaterialState, StoryTimelineItem } from "@shared/storyMaterial";
import { normalizeAudioState } from "@shared/timelineAudioModel";
import { normalizeSubtitleState } from "@shared/timelineSubtitleModel";
import {
  detectTimelineVisualGaps,
  findTrailingVisualGapForShot,
  type TimelineVisualGap,
} from "@shared/timelineVisualGaps";
import { videoSourceNotice, type VideoTakeAsset } from "@shared/videoAsset";
import type { CreationEditorShot } from "@/features/creationEditor/types";
import { overlappingBaseShotIds } from "@/features/creationEditor/warehouseShotMedia";
import {
  buildKeyframeGaps,
  reconcileKeyframesWithTimeline,
  type SceneVisualHookState,
  type TimelineImageClipSnapshot,
} from "./sceneVisualHook";
import { shotConversationImages } from "./shotConversation";
import {
  storyboardFrameRoleConfig,
  storyboardFrameRoleForImage,
  storyboardShotFrameImages,
} from "./views/storyboardReviewModel";

export type ShotInlineWarehouseMedia = {
  key: string;
  kind: "image" | "video";
  id: number;
  url: string;
  inUse: boolean;
  label: string;
};

export type ShotReadyFrame = {
  imageId: number;
  imageUrl: string;
  role: "first" | "reference" | "last";
  roleLabel: "首帧" | "中间参考" | "尾帧";
};

export type ShotDiagnosisKind =
  | "empty_shot"
  | "planned_needs_image"
  | "image_only_ready_for_video"
  | "candidate_video_ready"
  | "video_rendering"
  | "trailing_blank_gap"
  | "audio_or_duration_check"
  | "complete";

export type ShotDiagnosis = {
  kind: ShotDiagnosisKind;
  headline: string;
  detail?: string;
  actionLabel?: string;
  tone: "info" | "action" | "warning" | "ok";
};

export type ShotProgressSummary = {
  stableShotId: string;
  displayCode: string;
  trackLabel: string;
  startSec: number | null;
  endSec: number | null;
  durationSec: number | null;
  isImageOnlyShot: boolean;
  continuityImageId: number | null;
  trailingGap: TimelineVisualGap | null;
  diagnosis: ShotDiagnosis;
  keyframes: {
    plannedCount: number;
    placedCount: number;
    bridgeableGapCount: number;
    readyFrames: ShotReadyFrame[];
    firstFrameImageId: number | null;
    lastFrameImageId: number | null;
    referenceFrameImageIds: number[];
  };
  video: {
    status: "adopted" | "rendering" | "candidates_ready" | "none";
    adoptedTakeId: number | null;
    adoptedSegmentTakeIds: number[];
    succeededCount: number;
    renderingCount: number;
    summary: string;
  };
  tracks: {
    hasDialogue: boolean;
    hasNarration: boolean;
    hasMusic: boolean;
  };
  warehouseMedia: ShotInlineWarehouseMedia[];
  totalWarehouseCount: number;
  nextActionHint: string;
};

type ProgressShotInput = {
  shotKey?: string;
  stableShotId?: string | null;
  shotIdentity?: string | null;
  shotNo: number;
  cueCode?: string | null;
  subject?: string | null;
  dialogue?: string | null;
  sound?: string | null;
  imageId?: number | null;
  imageUrl?: string | null;
  generationParams?: string | null;
  imageVersions?: CreationEditorShot["imageVersions"];
  videoTakes?: readonly VideoTakeAsset[];
  timelineItem?: StoryTimelineItem | null;
};

type ProgressArchiveImage = {
  id: number;
  imageUrl: string;
  shotIdentity?: string | null;
  parentImageId?: number | null;
  assignment?: string;
  availability?: string;
  libraryShotIds?: readonly string[];
};

const FPS = 30;

function collectAllTimelineImageClips(
  items: readonly StoryTimelineItem[]
): TimelineImageClipSnapshot[] {
  const out: TimelineImageClipSnapshot[] = [];
  for (const item of items) {
    const baseStart = item.timelineStartFrame ?? 0;
    for (const clip of item.imageClips ?? []) {
      const timelineFrame = Math.max(
        0,
        Math.round(clip.timelineStartFrame ?? baseStart + clip.offsetFrames)
      );
      out.push({
        clipId: clip.id,
        ownerStableShotId: item.stableShotId,
        imageId: clip.imageId,
        imageUrl: clip.imageUrl,
        label: clip.label || `图 #${clip.imageId}`,
        timelineFrame,
        atSec: +(timelineFrame / FPS).toFixed(2),
        visualLayer: clip.visualLayer ?? 1,
      });
    }
  }
  return out;
}

export function buildShotProgressSummary(input: {
  shot: ProgressShotInput;
  materialState?: StoryMaterialState | null;
  activeHook?: SceneVisualHookState | null;
  archiveImages?: readonly ProgressArchiveImage[];
}): ShotProgressSummary {
  const { shot, materialState, activeHook, archiveImages } = input;
  const stableShotId = shot.stableShotId ?? shot.shotIdentity ?? "";
  const displayCode = displayShotCode(shot);

  const timelineItems = materialState?.timeline?.items ?? [];
  const timelineItem =
    timelineItems.find(item => item.stableShotId === stableShotId) ??
    shot.timelineItem ??
    null;

  const trackLabel =
    (timelineItem?.visualLayer ?? 0) >= 1 ? "V2 上层" : "V1 主轨";

  const startFrame =
    typeof timelineItem?.timelineStartFrame === "number"
      ? timelineItem.timelineStartFrame
      : null;
  const durationFrames =
    typeof timelineItem?.durationFrames === "number" && timelineItem.durationFrames > 0
      ? timelineItem.durationFrames
      : typeof timelineItem?.plannedDurationMs === "number" &&
          timelineItem.plannedDurationMs > 0
        ? Math.round((timelineItem.plannedDurationMs / 1000) * FPS)
        : null;
  const endFrame =
    startFrame != null && durationFrames != null
      ? startFrame + durationFrames
      : null;

  const startSec = startFrame != null ? +(startFrame / FPS).toFixed(1) : null;
  const endSec = endFrame != null ? +(endFrame / FPS).toFixed(1) : null;
  const durationSec =
    durationFrames != null ? +(durationFrames / FPS).toFixed(1) : null;

  // Keyframe reconciliation (timeline is source of truth)
  const allClips = collectAllTimelineImageClips(timelineItems);
  const syncedKeyframes = reconcileKeyframesWithTimeline({
    plannedFrames:
      activeHook && activeHook.stableShotId === stableShotId
        ? activeHook.plannedFrames ?? []
        : [],
    timelineClips: allClips,
    stableShotId,
    shotStartFrame: startFrame ?? undefined,
    shotDurationFrames: durationFrames ?? undefined,
  });
  const gaps = buildKeyframeGaps(syncedKeyframes);

  const ROLE_LABEL: Record<"first" | "reference" | "last", "首帧" | "中间参考" | "尾帧"> = {
    first: "首帧",
    reference: "中间参考",
    last: "尾帧",
  };
  const materialShot = materialState?.shots.find(s => s.stableShotId === stableShotId);
  const candidates = storyboardShotFrameImages(shot as CreationEditorShot);
  const roleCfg = storyboardFrameRoleConfig(shot.generationParams, candidates);
  // Version order is not a first/last-frame instruction. Preserve authored
  // roles and placed clips, but never turn superseded stills into end frames.
  const refImgId = timelineItem?.referencedImageId ?? materialShot?.currentImage?.id ?? shot.imageId;
  const configured = new Set([roleCfg.firstImageId, roleCfg.lastImageId, ...roleCfg.referenceImageIds]);
  const boardFrames = refImgId
    ? candidates.filter(img => configured.has(img.id) || (!roleCfg.firstImageId && img.id === refImgId))
    : candidates;
  const resolvedFrames: ShotReadyFrame[] = boardFrames.map(img => {
    const role = storyboardFrameRoleForImage(shot.generationParams, boardFrames, img.id);
    return {
      imageId: img.id,
      imageUrl: img.imageUrl,
      role,
      roleLabel: ROLE_LABEL[role],
    };
  });
  const roleRank: Record<"first" | "reference" | "last", number> = {
    first: 0,
    reference: 1,
    last: 2,
  };
  resolvedFrames.sort((a, b) => {
    const diff = roleRank[a.role] - roleRank[b.role];
    if (diff !== 0) return diff;
    if (a.role === "reference" && roleCfg.referenceImageIds.length > 0) {
      const ia = roleCfg.referenceImageIds.indexOf(a.imageId);
      const ib = roleCfg.referenceImageIds.indexOf(b.imageId);
      if (ia !== -1 && ib !== -1) return ia - ib;
    }
    return a.imageId - b.imageId;
  });
  if (
    !roleCfg.firstImageId &&
    typeof refImgId === "number" &&
    refImgId > 0 &&
    !resolvedFrames.some(f => f.imageId === refImgId)
  ) {
    const refPool = [
      ...(archiveImages ?? []),
      ...(materialState?.warehouseImages ?? []),
      ...(materialState?.unassignedImages ?? []),
      ...(materialState?.shots ?? []).flatMap(s => [
        ...s.imageVersions,
        ...(s.relatedImages ?? []),
        ...(s.currentImage ? [s.currentImage] : []),
      ]),
    ];
    const matchedRef = refPool.find(img => img.id === refImgId && img.imageUrl);
    if (matchedRef?.imageUrl) {
      resolvedFrames.unshift({
        imageId: matchedRef.id,
        imageUrl: matchedRef.imageUrl,
        role: "first",
        roleLabel: "首帧",
      });
    }
  }
  const ownClipIds = new Set((timelineItem?.imageClips ?? []).map(c => c.id));
  for (const clip of syncedKeyframes) {
    if (!clip.onTimeline || !clip.imageId || !clip.imageUrl) continue;
    // Only merge live imageClips actually belonging to this shot; never pull neighbor clips.
    if (!ownClipIds.has(clip.clipId)) continue;
    if (resolvedFrames.some(f => f.imageId === clip.imageId)) continue;
    const role: "first" | "reference" | "last" =
      resolvedFrames.length === 0
        ? "first"
        : resolvedFrames.length === 1 && !resolvedFrames.some(f => f.role === "last")
          ? "last"
          : "reference";
    resolvedFrames.push({
      imageId: clip.imageId,
      imageUrl: clip.imageUrl,
      role,
      roleLabel: ROLE_LABEL[role],
    });
  }
  const firstFrameImageId =
    resolvedFrames.find(f => f.role === "first")?.imageId ??
    resolvedFrames[0]?.imageId ??
    null;
  const lastFrameImageId =
    resolvedFrames.length >= 2
      ? (resolvedFrames.find(f => f.role === "last")?.imageId ??
          resolvedFrames[resolvedFrames.length - 1]?.imageId ??
          null)
      : null;
  const referenceFrameImageIds = resolvedFrames
    .filter(f => f.imageId !== firstFrameImageId && f.imageId !== lastFrameImageId)
    .map(f => f.imageId);

  const placedCount = Math.max(
    syncedKeyframes.filter(k => k.onTimeline).length,
    resolvedFrames.length
  );
  const plannedCount = Math.max(syncedKeyframes.length, resolvedFrames.length);
  const bridgeableGapCount = Math.max(
    gaps.filter(g => g.canBridge).length,
    resolvedFrames.length >= 2 ? resolvedFrames.length - 1 : 0
  );

  // Video takes belonging to this shot (including multi-segment visualClips)
  const adoptedVisualClips = (timelineItem?.visualClips ?? []).filter(
    clip =>
      !isBookPacingVisualClip(clip) &&
      ((typeof clip.takeId === "number" && clip.takeId > 0) ||
        Boolean(clip.videoUrl))
  );
  const adoptedSegmentTakeIds = Array.from(
    new Set(
      adoptedVisualClips
        .map(clip => clip.takeId)
        .filter((id): id is number => typeof id === "number" && id > 0)
    )
  );
  const takeMap = new Map<number, VideoTakeAsset>();
  for (const t of [
    ...(shot.videoTakes ?? []),
    ...(materialShot?.videoTakes ?? []),
  ]) {
    if (!t.stableShotId || t.stableShotId === stableShotId) {
      takeMap.set(t.id, t);
    }
  }
  const allTakes = [...takeMap.values()].sort((a, b) => b.id - a.id);
  const adoptedTakeId =
    timelineItem?.primaryVideoEdit?.takeId ??
    adoptedSegmentTakeIds[0] ??
    materialShot?.currentVideo?.id ??
    allTakes.find(t => t.isTimelineSelected)?.id ??
    null;
  const succeededTakes = allTakes.filter(
    t => t.status === "available" && Boolean(t.videoUrl)
  );
  const renderingTakes = allTakes.filter(
    t => t.status === "submitted" || t.status === "processing"
  );

  let videoStatus: ShotProgressSummary["video"]["status"] = "none";
  let videoSummary = "尚未生成视频";
  if (adoptedVisualClips.length >= 2) {
    videoStatus = "adopted";
    videoSummary = `成片已上轨 · ${adoptedVisualClips.length} 段视频${
      adoptedSegmentTakeIds.length
        ? `（${adoptedSegmentTakeIds.map(id => `#${id}`).join(" / ")}）`
        : ""
    }`;
  } else if (adoptedTakeId || adoptedVisualClips.length === 1) {
    videoStatus = "adopted";
    videoSummary = `成片已上轨 · Take #${adoptedTakeId ?? adoptedVisualClips[0]?.takeId}`;
  } else if (renderingTakes.length > 0) {
    videoStatus = "rendering";
    videoSummary = `正在渲染 (${renderingTakes.length})`;
  } else if (succeededTakes.length > 0) {
    videoStatus = "candidates_ready";
    videoSummary = `${succeededTakes.length} 条备选成片待采用`;
  }

  if (adoptedTakeId && adoptedVisualClips.length < 2) {
    const notice = videoSourceNotice(
      firstFrameImageId ?? refImgId,
      takeMap.get(adoptedTakeId)
    );
    if (notice) videoSummary += " · " + notice;
  }

  const isImageOnlyShot =
    videoStatus !== "adopted" &&
    videoStatus !== "rendering" &&
    resolvedFrames.length >= 1;

  const latestAdoptedTake = adoptedSegmentTakeIds.length
    ? takeMap.get(adoptedSegmentTakeIds[adoptedSegmentTakeIds.length - 1])
    : adoptedTakeId
      ? takeMap.get(adoptedTakeId)
      : undefined;
  const continuityImageId =
    lastFrameImageId ??
    latestAdoptedTake?.sourceImageId ??
    firstFrameImageId ??
    (typeof refImgId === "number" && refImgId > 0 ? refImgId : null);

  // Subtitles & audio track checks overlapping this shot
  const extensions = materialState?.timeline?.extensions as
    | { subtitleTracks?: unknown; audioTracks?: unknown }
    | undefined;
  const subtitleCues = extensions?.subtitleTracks
    ? normalizeSubtitleState(extensions.subtitleTracks).tracks.flatMap(
        t => t.cues
      )
    : [];
  const audioTracks = extensions?.audioTracks
    ? normalizeAudioState(extensions.audioTracks).tracks
    : [];

  const overlapsShot = (clipStart: number, clipDur: number) => {
    if (startFrame == null || endFrame == null) return false;
    return clipStart < endFrame && clipStart + clipDur > startFrame;
  };

  const hasSubtitleCue = subtitleCues.some(
    cue =>
      (cue.provenance.kind === "shot-dialogue" &&
        cue.provenance.stableShotId === stableShotId) ||
      overlapsShot(cue.startFrame, cue.durationFrames)
  );
  const hasDialogue = Boolean(shot.dialogue?.trim()) || hasSubtitleCue;

  const narrationClips = audioTracks
    .filter(t => t.kind === "narration" || t.kind === "dialogue")
    .flatMap(t => t.clips);
  const hasNarration = narrationClips.some(clip =>
    overlapsShot(clip.timelineStartFrame, clip.durationFrames)
  );

  const musicClips = audioTracks
    .filter(t => t.kind === "music" || t.kind === "sfx" || t.kind === "ambience")
    .flatMap(t => t.clips);
  const hasMusic =
    Boolean(shot.sound?.trim()) ||
    musicClips.some(clip =>
      overlapsShot(clip.timelineStartFrame, clip.durationFrames)
    );

  // Inline warehouse media (succeeded/available only, never failed)
  const clipImageIds = new Set(
    (timelineItem?.imageClips ?? []).map(c => c.imageId)
  );
  const coLocatedBaseIds = overlappingBaseShotIds(timelineItems, stableShotId);
  const coLocatedMaterials = (materialState?.shots ?? []).filter(s =>
    coLocatedBaseIds.includes(s.stableShotId)
  );
  const candidateImages = [
    ...(archiveImages ?? []),
    ...(materialShot?.imageVersions ?? []),
    ...(materialShot?.relatedImages ?? []),
    ...coLocatedMaterials.flatMap(m => [
      ...m.imageVersions,
      ...(m.relatedImages ?? []),
      ...(m.currentImage ? [m.currentImage] : []),
    ]),
  ];
  const dedupedImages = new Map<number, ProgressArchiveImage>();
  for (const img of candidateImages) {
    if (img.imageUrl && img.availability !== "missing") {
      dedupedImages.set(img.id, img);
    }
  }
  const dedupedList = [...dedupedImages.values()];
  const relatedImageIds = [
    ...(materialShot?.imageVersions ?? []).map(i => i.id),
    ...(materialShot?.relatedImages ?? []).map(i => i.id),
    ...clipImageIds,
    ...(materialShot?.currentImage?.id ? [materialShot.currentImage.id] : []),
    ...allTakes
      .map(t => t.sourceImageId)
      .filter((id): id is number => typeof id === "number" && id > 0),
    ...coLocatedMaterials.flatMap(m => [
      ...m.imageVersions.map(i => i.id),
      ...(m.relatedImages ?? []).map(i => i.id),
      ...(m.currentImage ? [m.currentImage.id] : []),
    ]),
    ...coLocatedBaseIds.flatMap(baseId =>
      shotConversationImages(dedupedList, baseId, []).map(i => i.id)
    ),
  ];
  const shotImages = shotConversationImages(
    dedupedList,
    stableShotId,
    relatedImageIds
  );

  const rawMedia: ShotInlineWarehouseMedia[] = [];
  for (const img of shotImages) {
    const inUse =
      clipImageIds.has(img.id) ||
      img.id === materialShot?.currentImage?.id ||
      (Boolean(shot.imageUrl) && img.imageUrl === shot.imageUrl);
    rawMedia.push({
      key: `image:${img.id}`,
      kind: "image",
      id: img.id,
      url: img.imageUrl,
      inUse,
      label: `图 #${img.id}`,
    });
  }
  for (const take of succeededTakes) {
    if (!take.videoUrl) continue;
    rawMedia.push({
      key: `video:${take.id}`,
      kind: "video",
      id: take.id,
      url: take.videoUrl,
      inUse: take.id === adoptedTakeId,
      label: `Take #${take.id}`,
    });
  }

  rawMedia.sort((a, b) => {
    if (a.inUse !== b.inUse) return a.inUse ? -1 : 1;
    return b.id - a.id;
  });

  // Detect visual blank gap immediately after this shot
  const allGaps = detectTimelineVisualGaps({
    items: timelineItems,
    subtitleTracks: extensions?.subtitleTracks,
    audioTracks: extensions?.audioTracks,
    minGapFrames: 30,
  });
  const trailingGap = findTrailingVisualGapForShot(
    allGaps,
    stableShotId,
    endFrame,
    15
  );

  const missingAudioLabels = [
    ...(!hasDialogue ? ["台词"] : []),
    ...(!hasNarration ? ["旁白"] : []),
    ...(!hasMusic ? ["配乐"] : []),
  ];

  // Accurate next-step diagnosis prioritizing live timeline state over stale checklists
  let diagnosis: ShotDiagnosis;
  if (videoStatus === "rendering") {
    diagnosis = {
      kind: "video_rendering",
      headline: `正在渲染本镜视频（${renderingTakes.length} 条）`,
      detail: "完成后会自动同步到剪辑栏",
      tone: "info",
    };
  } else if (videoStatus === "adopted" && trailingGap) {
    diagnosis = {
      kind: "trailing_blank_gap",
      headline: `本镜成片已就绪 · 后方 ${trailingGap.startSec}s–${trailingGap.endSec}s 有 ${trailingGap.durationSec}s 画面空白`,
      detail: trailingGap.dialogueSummary
        ? `空白段台词：「${trailingGap.dialogueSummary.slice(0, 60)}${trailingGap.dialogueSummary.length > 60 ? "…" : ""}」`
        : trailingGap.hasUncoveredNarration
          ? "空白段已有旁白/配音覆盖，但缺少画面"
          : "可直接沿用本镜画面角度继续补齐下一镜",
      actionLabel: `接着做后方空白（${trailingGap.durationSec}s）`,
      tone: "warning",
    };
  } else if (videoStatus === "candidates_ready") {
    diagnosis = {
      kind: "candidate_video_ready",
      headline: `仓库已有 ${succeededTakes.length} 条可用成片待采用`,
      detail: "打开仓库或点下方第 3 步采用上轨",
      actionLabel: "去采用成片",
      tone: "action",
    };
  } else if (isImageOnlyShot) {
    diagnosis = {
      kind: "image_only_ready_for_video",
      headline:
        resolvedFrames.length >= 2
          ? `当前是静态图片镜头（已就绪 ${resolvedFrames.length} 张参考帧），可直接制作视频`
          : `当前是静态图片镜头（首帧 #${firstFrameImageId}），可直接制作视频`,
      detail: "点击直接打开视频制作台，生成后将原位替换为动态视频",
      actionLabel: "开始制作视频",
      tone: "action",
    };
  } else if (videoStatus === "adopted") {
    if (missingAudioLabels.length > 0) {
      diagnosis = {
        kind: "audio_or_duration_check",
        headline: `本镜成片已上轨，待核对${missingAudioLabels.join(" / ")}`,
        detail: "可展开第 4 步微调台词、旁白或配乐",
        tone: "info",
      };
    } else {
      diagnosis = {
        kind: "complete",
        headline: "本镜画面、视频与音字轨均已就绪",
        detail: "可随时在时间轴拖动、调速，或点击任意步骤重做",
        tone: "ok",
      };
    }
  } else if (plannedCount > placedCount) {
    diagnosis = {
      kind: "planned_needs_image",
      headline: `已规划 ${plannedCount} 张关键帧，尚有 ${plannedCount - placedCount} 张待上轨`,
      detail: "去生图/改图并放上剪辑栏后即可连成视频",
      actionLabel: "去生图/改图",
      tone: "action",
    };
  } else {
    diagnosis = {
      kind: "empty_shot",
      headline: "本镜尚无画面素材",
      detail: "可先规划关键帧，或在下方说你想看到的画面 / 从仓库放图",
      actionLabel: "规划关键帧",
      tone: "info",
    };
  }

  // Next-action guidance in plain Chinese
  const nextActionHint = diagnosis.headline;

  return {
    stableShotId,
    displayCode,
    trackLabel,
    startSec,
    endSec,
    durationSec,
    isImageOnlyShot,
    continuityImageId,
    trailingGap,
    diagnosis,
    keyframes: {
      plannedCount,
      placedCount,
      bridgeableGapCount,
      readyFrames: resolvedFrames,
      firstFrameImageId,
      lastFrameImageId,
      referenceFrameImageIds,
    },
    video: {
      status: videoStatus,
      adoptedTakeId,
      adoptedSegmentTakeIds,
      succeededCount: succeededTakes.length,
      renderingCount: renderingTakes.length,
      summary: videoSummary,
    },
    tracks: {
      hasDialogue,
      hasNarration,
      hasMusic,
    },
    warehouseMedia: rawMedia.slice(0, 12),
    totalWarehouseCount: rawMedia.length,
    nextActionHint,
  };
}
