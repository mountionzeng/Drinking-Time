import type { FinishedFilmShot } from "../../shared/storyFinishedFilm";
import { videoStoryboardReader } from "./videoStoryboardManuscript";
import { listChapters } from "../repositories/chapters";
import { rememberStoryFinishedFilm } from "../repositories/storyFinishedFilm";
import { compositeTimelineImages, type CompositeImageInterval } from "./compositeTimelineImages";
/**
 * 成片导出：把故事时间轴合成为一条 mp4——「从聊天到成片」闭环的最后一环。
 *
 * 原则：所见即所得。导出以 materialState 的「当前视频」为准（界面上每镜头
 * 显示什么就导什么）；修剪来自时间轴选择的片段范围（range），计划时长
 * （plannedDurationMs）封顶。两步管线：每镜头先归一化转码成中间段
 * （统一分辨率/帧率/音轨，缺音补静音），再 concat 无损拼接——单段失败
 * 可定位，不会产出半坏的成片。
 */
import { renderExportImage } from "./videoExportImage";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  VIDEO_TARGET_DIMENSIONS,
  type VideoTargetAspectRatio,
} from "../../shared/videoConform";
import {
  DEFAULT_TIMELINE_TRANSFORM,
  DEFAULT_TIMELINE_VIDEO_EFFECTS,
  STORY_TIMELINE_FPS, timelineFramesToMs,
  timelineMsToFrames,
  timelineOffsetMsToFrames,
  timelineImageClipStartFrame,
  type StoryMaterialState,
  type TimelineTransform,
  type TimelineTransitionKind,
  type TimelineVideoEffects,
} from "../../shared/storyMaterial";
import { resolveTimelineTransitions } from "../../shared/timelineCommands";
import {
  buildTransitionMixGraph,
  mergeTransitionSeams,
  seamBodyRange,
} from "./videoExportTransitions";
import {
  buildAudioMixPlan,
  normalizeAudioState,
  type AudioMixPlan,
  type TimelineAudioState,
  type TimelineVisualAudioSource,
} from "../../shared/timelineAudioModel";
import { timelineMediaTotalFrames } from "../../shared/timelineMediaDuration";
import {
  buildSubtitleRenderPlan,
  normalizeSubtitleState,
  type TimelineSubtitleState,
} from "../../shared/timelineSubtitleModel";
import {
  buildTimelineLayout,
  resolveTimelineVisualFrame,
  timelineTotalFrames,
  type TimelineLayoutRow,
} from "../../shared/timelineLayout";
import { resolveTimelineItemSource } from "../../shared/timelineSource";
import { getOwnedStoryBody, getStoryMaterialState } from "./storyMaterials";
import { resolveManagedAudioPath } from "./audioMedia";
import { loadReadyStoryAudioAsset } from "./storyAudioAssets";
import {
  composeTimelineMedia,
  probeMediaAudioStream, atempoFilters,
  type ResolvedAudioMixInput,
} from "./timelineMediaExport";
import { videoFileName } from "./videoConform";
import { localVideoDir } from "./videoMedia";
import { fetchTrustedAudioBytes } from "./storyAudioImport";
import {
  projectLegacyTimelineMedia,
  type LegacyExportAudioSource,
} from "./legacyTimelineMedia";

export type ExportSegment = {
  shotNo: number;
  stableShotId: string;
  file: string;
  startSec: number;
  sourceDurationSec: number;
  durationSec: number;
  effects: TimelineVideoEffects;
  transform: TimelineTransform;
};

/**
 * 时间轴切成的一个区间。三种变体分得很清：真有素材的段、创作者有意留的空档、
 * 素材找不到的占位。后两种都要占满同样长的时间，否则后面所有镜头的绝对时间
 * 都会被压回去。
 */
export type ExportPart =
  | ({ kind: "source" } & ExportSegment)
  | {
      kind: "image";
      imageId: number;
      shotNo: number;
      stableShotId: string;
      startFrame: number;
      durationFrames: number;
      durationSec: number;
      transform: TimelineTransform;
    }
  | {
      kind: "gap";
      startFrame: number;
      durationFrames: number;
      durationSec: number;
    }
  | {
      kind: "missing";
      shotNo: number;
      stableShotId: string;
      reason: string;
      startFrame: number;
      durationFrames: number;
      durationSec: number;
    };

/** 两个相邻画面段之间的转场；窗口以接缝为中心，不改变任何段的时长。 */
export type ExportTransition = {
  leftPartIndex: number;
  rightPartIndex: number;
  boundaryFrame: number;
  kind: TimelineTransitionKind;
  durationFrames: number;
};

export type ExportPlan = {
  compositeImages?: CompositeImageInterval[];
  transitions: ExportTransition[];
  /** 只含真有素材的段；旧调用点和旧测试仍按这个读。 */
  segments: ExportSegment[];
  /** 完整的区间序列，含空档与缺素材占位。 */
  parts: ExportPart[];
  /** 解析出来的成片长度 = 最大结束时间。 */
  totalSec: number;
  totalFrames: number;
  skipped: Array<{ shotNo: number; reason: string }>;
};

export type ExportResult =
  | {
      status: "ok";
      videoUrl: string;
      videoKey: string;
      durationSec: number;
      segmentCount: number;
      shotRanges?: FinishedFilmShot[];
      mailboxRecorded?: boolean;
      skipped: Array<{ shotNo: number; reason: string }>;
      /** 缺失但在 relaxed 模式下被等长静音替代的媒体。 */
      mediaDiagnostics?: string[];
    }
  | { status: "error"; error: string };

export type TimelineExportStage = "queued" | "preparing" | "picture" | "media" | "file";

const standardVideoFormat = [
  "scale=out_color_matrix=bt709:out_range=tv",
  "format=yuv420p",
  "setsar=1",
  "setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709",
].join(",");

type ShotVideoLike = {
  id: number;
  status: string;
  videoUrl?: string | null;
  videoKey?: string | null;
  durationSec?: number | null;
  isTimelineSelected?: boolean;
  selectedSelectionType?: string | null;
  selectedRangeId?: number | null;
  ranges: Array<{ id: number; startSec: number; endSec: number }>;
};

/**
 * 素材兜底：镜头没有「当前视频」时（常见于新鲜度审判误杀，见架构诊断
 * R1/R2），退回该镜头名下【已被时间轴选择】的素材，其次最新可用素材。
 */
function fallbackTakeForShot(
  shot: { videoTakes?: ShotVideoLike[] } | undefined
): ShotVideoLike | null {
  const takes = (shot?.videoTakes ?? []).filter(
    take => take.status === "available" && take.videoUrl
  );
  if (takes.length === 0) return null;
  return (
    takes.find(take => take.isTimelineSelected) ??
    [...takes].sort((left, right) => right.id - left.id)[0]
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function inferredEffects(input: {
  sourceStartSec: number;
  sourceEndSec: number;
  durationMs: number;
  effects?: TimelineVideoEffects;
}): TimelineVideoEffects {
  if (input.effects) return { ...input.effects };
  return {
    ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
    playbackRate: clamp(
      (input.sourceEndSec - input.sourceStartSec) /
        Math.max(0.1, input.durationMs / 1_000),
      0.25,
      4
    ),
  };
}

/** 一个镜头内部所有会改变画面来源的边界，换算成绝对帧。 */
function internalBoundaryFrames(row: TimelineLayoutRow): number[] {
  return (row.item.visualClips ?? []).flatMap(clip => {
    const offsetFrame = timelineOffsetMsToFrames(clip.offsetMs);
    const durationFrames = timelineMsToFrames(clip.durationMs);
    return [
      row.startFrame + offsetFrame,
      row.startFrame + offsetFrame + durationFrames,
    ];
  });
}

function framesToSec(frames: number): number {
  return frames / STORY_TIMELINE_FPS;
}

function secondsToFrames(seconds: number): number {
  return Math.max(0, Math.round(seconds * STORY_TIMELINE_FPS));
}

function audibleTimelineFrames(input: {
  sourceInFrame: number;
  sourceOutFrame: number;
  timelineFrames: number;
  playbackRate: number;
}): number {
  const sourceFrames = Math.max(1, input.sourceOutFrame - input.sourceInFrame);
  const rate = clamp(input.playbackRate, 0.25, 4);
  return Math.max(
    1,
    Math.min(input.timelineFrames, Math.ceil(sourceFrames / rate))
  );
}

export type ExportVisualAudioSource = TimelineVisualAudioSource & {
  file: string;
};

/**
 * Server projection of the same persisted visual-source identities used by the
 * browser mixer. Visual winner order is deliberately irrelevant to audio;
 * explicit `linkedVisualSourceId` is the only de-duplication signal.
 */
export function buildExportVisualAudioSources(
  material: StoryMaterialState
): ExportVisualAudioSource[] {
  const rows = buildTimelineLayout(
    material.timeline.items.filter(item => item.included !== false)
  );
  const shotsById = new Map(
    material.shots.map(shot => [shot.stableShotId, shot] as const)
  );
  const takesById = new Map<number, ShotVideoLike>();
  for (const shot of material.shots) {
    for (const take of shot.videoTakes ?? []) takesById.set(take.id, take);
    if (shot.currentVideo)
      takesById.set(shot.currentVideo.id, shot.currentVideo);
  }
  for (const take of [
    ...(material.unassignedVideoTakes ?? []),
    ...(material.reusableVideoTakes ?? []),
  ]) {
    takesById.set(take.id, take);
  }

  const sources: ExportVisualAudioSource[] = [];
  for (const row of rows) {
    const item = row.item;
    const shot = shotsById.get(item.stableShotId);
    if (!shot) continue;

    if (!item.visualClipsReplacePrimary) {
      const persistedTakeId = item.primaryVideoEdit?.takeId;
      const take =
        shot.currentVideo ??
        (persistedTakeId == null
          ? null
          : (takesById.get(persistedTakeId) ?? null));
      const file = take
        ? videoFileName({ id: take.id, videoKey: take.videoKey ?? null })
        : null;
      if (take?.status === "available" && take.videoUrl && file) {
        const selectedRange =
          take.selectedSelectionType === "range" && take.selectedRangeId != null
            ? take.ranges.find(range => range.id === take.selectedRangeId)
            : null;
        const edit =
          item.primaryVideoEdit?.takeId === take.id
            ? item.primaryVideoEdit
            : null;
        const sourceStartSec = Math.max(
          0,
          edit?.sourceStartSec ?? selectedRange?.startSec ?? 0
        );
        const mediaDurationSec = Math.max(
          sourceStartSec + 1 / STORY_TIMELINE_FPS,
          take.durationSec ?? selectedRange?.endSec ?? sourceStartSec + 3
        );
        const sourceEndSec = clamp(
          edit?.sourceEndSec ?? selectedRange?.endSec ?? mediaDurationSec,
          sourceStartSec + 1 / STORY_TIMELINE_FPS,
          mediaDurationSec
        );
        const effects =
          edit?.effects ??
          inferredEffects({
            sourceStartSec,
            sourceEndSec,
            durationMs: item.plannedDurationMs,
          });
        const sourceInFrame = secondsToFrames(sourceStartSec);
        const sourceOutFrame = secondsToFrames(sourceEndSec);
        sources.push({
          id: `primary:${item.stableShotId}:take-${take.id}`,
          timelineStartFrame: row.startFrame,
          sourceInFrame,
          sourceOutFrame,
          durationFrames: audibleTimelineFrames({
            sourceInFrame,
            sourceOutFrame,
            timelineFrames: row.durationFrames,
            playbackRate: effects.playbackRate,
          }),
          gain: effects.volume,
          muted: effects.muted,
          playbackRate: effects.playbackRate,
          reverse: effects.reverse,
          file,
        });
      }
    }

    for (const clip of item.visualClips ?? []) {
      const take = takesById.get(clip.takeId);
      const file = take
        ? videoFileName({ id: take.id, videoKey: take.videoKey ?? null })
        : null;
      if (!take || take.status !== "available" || !file) continue;
      const effects = inferredEffects({
        sourceStartSec: clip.sourceStartSec,
        sourceEndSec: clip.sourceEndSec,
        durationMs: clip.durationMs,
        effects: clip.effects,
      });
      const sourceInFrame = secondsToFrames(clip.sourceStartSec);
      const sourceOutFrame = secondsToFrames(clip.sourceEndSec);
      const timelineFrames = timelineOffsetMsToFrames(clip.durationMs);
      sources.push({
        id: `clip:${clip.id}`,
        timelineStartFrame:
          row.startFrame + timelineOffsetMsToFrames(clip.offsetMs),
        sourceInFrame,
        sourceOutFrame,
        durationFrames: audibleTimelineFrames({
          sourceInFrame,
          sourceOutFrame,
          timelineFrames,
          playbackRate: effects.playbackRate,
        }),
        gain: effects.volume,
        muted: effects.muted,
        playbackRate: effects.playbackRate,
        reverse: effects.reverse,
        file,
      });
    }
  }

  for (const overlay of material.timeline.overlays ?? []) {
    const take = takesById.get(overlay.takeId);
    const file = take
      ? videoFileName({ id: take.id, videoKey: take.videoKey ?? null })
      : null;
    if (!take || take.status !== "available" || !file) continue;
    const effects = overlay.effects ?? DEFAULT_TIMELINE_VIDEO_EFFECTS;
    const sourceInFrame = 0;
    const sourceOutFrame = Math.max(
      1,
      overlay.mediaEndFrame - overlay.startFrame
    );
    sources.push({
      id: `overlay:${overlay.id}`,
      timelineStartFrame: overlay.startFrame,
      sourceInFrame,
      sourceOutFrame,
      durationFrames: audibleTimelineFrames({
        sourceInFrame,
        sourceOutFrame,
        timelineFrames: sourceOutFrame,
        playbackRate: effects.playbackRate,
      }),
      gain: effects.volume,
      muted: effects.muted,
      playbackRate: effects.playbackRate,
      reverse: effects.reverse,
      file,
    });
  }

  return sources.sort(
    (left, right) =>
      left.timelineStartFrame - right.timelineStartFrame ||
      left.id.localeCompare(right.id)
  );
}

/** 两段能不能合成一段：同一个源、而且源时间接得上。 */
function continuous(previous: ExportSegment, next: ExportSegment): boolean {
  if (previous.file !== next.file) return false;
  if (JSON.stringify(previous.transform) !== JSON.stringify(next.transform))
    return false;
  if (JSON.stringify(previous.effects) !== JSON.stringify(next.effects))
    return false;
  if (previous.effects.reverse !== next.effects.reverse) return false;
  if (previous.effects.playbackRate !== next.effects.playbackRate) return false;
  const expected = previous.effects.reverse
    ? next.startSec + next.sourceDurationSec
    : previous.startSec + previous.sourceDurationSec;
  const actual = previous.effects.reverse ? previous.startSec : next.startSec;
  return Math.abs(expected - actual) < 1 / (STORY_TIMELINE_FPS * 4);
}

/**
 * 纯函数：把时间轴切成区间导出计划。
 *
 * 先按所有结构边界（每一镜的头尾、镜头内部每个视频切片的头尾）把时间轴切开，
 * 每个区间问一次共享 resolver「这一刻播的是谁」，因此预览里看到的 gap、
 * overlap 和锚点优先级，导出时会一模一样。
 */
/**
 * 只有接缝两侧都是视频段时才保留转场；空档、缺素材占位和静态图都不混合。
 * 段起点从累计帧数推出，不依赖 coalesce 之前的帧号。
 */
function exportTransitions(
  material: StoryMaterialState,
  parts: readonly ExportPart[]
): ExportTransition[] {
  const resolved = resolveTimelineTransitions(
    material.timeline.items.filter(item => item.included !== false),
    material.timeline.visualLayerState?.hidden ?? []
  );
  if (resolved.length === 0) return [];
  const startFrames: number[] = [];
  let cursor = 0;
  for (const part of parts) {
    startFrames.push(cursor);
    cursor += part.kind === "source" ? secondsToFrames(part.durationSec) : part.durationFrames;
  }
  // 预览里图片是独立的上层图片元素，不参与转场；导出只混合两侧都是视频的接缝，保证所见即所得。
  const isVideo = (part: ExportPart | undefined) => part?.kind === "source";
  return resolved.flatMap(join => {
    const rightPartIndex = startFrames.findIndex(start => start === join.boundaryFrame);
    if (rightPartIndex < 1) return [];
    if (!isVideo(parts[rightPartIndex - 1]) || !isVideo(parts[rightPartIndex])) return [];
    return [{
      leftPartIndex: rightPartIndex - 1,
      rightPartIndex,
      boundaryFrame: join.boundaryFrame,
      kind: join.kind,
      durationFrames: join.durationFrames,
    }];
  });
}

export function buildExportPlan(
  material: StoryMaterialState,
  opts: {
    fallbackToLatestTake?: boolean;
    /** strict 时缺素材直接失败，不出半成品。 */
    missingSourceMode?: "strict" | "relaxed";
    /** Resolved authority; callers may supply a legacy projection only when the slice is absent. */
    subtitleState?: TimelineSubtitleState;
    audioState?: TimelineAudioState;
  } = {}
): ExportPlan {
  // Alpha image clips have their own independently editable layer. Resolve their
  // visibility with the same priority rules as preview, then composite over the
  // lower visual plan instead of turning transparent pixels into a black frame.
  const composited = material.timeline.items.flatMap(item => item.imageClips ?? []).filter(c => c.composition);
  if (composited.length) {
    const lower = { ...material, timeline: { ...material.timeline,
      items: material.timeline.items.map(item => ({ ...item, imageClips: item.imageClips?.filter(c => !c.composition) })) } };
    const plan = buildExportPlan(lower, opts);
    const rows = buildTimelineLayout(material.timeline.items.filter(i => i.included !== false));
    const placements = rows.flatMap(row => (row.item.imageClips ?? []).map(clip => ({ clip, start: timelineImageClipStartFrame(clip, row.startFrame) })));
    const totalFrames = Math.max(plan.totalFrames, ...placements.map(p => p.start+p.clip.durationFrames));
    const bounds = [...new Set([0, totalFrames, ...rows.flatMap(row => [row.startFrame, row.endFrame, ...internalBoundaryFrames(row)]),
      ...placements.flatMap(p => [p.start, p.start+p.clip.durationFrames]),
      ...(material.timeline.overlays ?? []).flatMap(o => [o.startFrame, o.mediaEndFrame, o.endFrame])])].sort((a,b) => a-b);
    const images: CompositeImageInterval[] = [];
    for (let i=0; i<bounds.length-1; i++) {
      const startFrame=bounds[i], endFrame=bounds[i+1];
      const visible=resolveTimelineVisualFrame({ items: material.timeline.items, overlays: material.timeline.overlays,
        hiddenVisualLayers: material.timeline.visualLayerState?.hidden, frame: startFrame });
      if (visible.kind !== "image" || !visible.placement.clip.composition) continue;
      const { clip, stableShotId, startFrame: clipStartFrame }=visible.placement;
      images.push({ imageId: clip.imageId, stableShotId, startFrame, endFrame, clipStartFrame, durationFrames: clip.durationFrames,
        composition: clip.composition!, transform: clip.transform ?? DEFAULT_TIMELINE_TRANSFORM });
    }
    if (totalFrames>plan.totalFrames) plan.parts.push({ kind: "gap", startFrame: plan.totalFrames,
      durationFrames: totalFrames-plan.totalFrames, durationSec: framesToSec(totalFrames-plan.totalFrames) });
    return { ...plan, transitions: [], totalFrames, totalSec: framesToSec(totalFrames), compositeImages: images };
  }
  const byIdentity = new Map(
    material.shots.map(shot => [shot.stableShotId, shot] as const)
  );
  const takesById = new Map<number, ShotVideoLike>();
  for (const shot of material.shots) {
    for (const take of shot.videoTakes ?? []) takesById.set(take.id, take);
    if (shot.currentVideo)
      takesById.set(shot.currentVideo.id, shot.currentVideo);
  }
  for (const take of [
    ...(material.unassignedVideoTakes ?? []),
    ...(material.reusableVideoTakes ?? []),
  ]) {
    takesById.set(take.id, take);
  }

  const skipped: ExportPlan["skipped"] = [];
  const rows = buildTimelineLayout(
    material.timeline.items.filter(item => item.included !== false)
  );
  const overlays = material.timeline.overlays ?? [];
  const imagePlacements = rows.flatMap(row =>
    (row.item.imageClips ?? []).map(clip => ({
      start: timelineImageClipStartFrame(clip, row.startFrame),
      end:
        timelineImageClipStartFrame(clip, row.startFrame) + clip.durationFrames,
    }))
  );
  const visualEndFrame = Math.max(
    timelineTotalFrames(rows),
    ...imagePlacements.map(clip => clip.end),
    ...overlays.map(overlay => overlay.endFrame)
  );
  const totalFrames = timelineMediaTotalFrames({
    visualEndFrame,
    subtitleState:
      opts.subtitleState ??
      normalizeSubtitleState(material.timeline.extensions?.subtitleTracks),
    audioState:
      opts.audioState ??
      normalizeAudioState(material.timeline.extensions?.audioTracks),
  });
  const boundaries = Array.from(
    new Set(
      rows
        .flatMap(row => [
          row.startFrame,
          row.endFrame,
          ...internalBoundaryFrames(row),
        ])
        .filter(frame => frame >= 0 && frame <= totalFrames)
        .concat(
          overlays.flatMap(overlay => [
            overlay.startFrame,
            overlay.mediaEndFrame,
            overlay.endFrame,
          ])
        )
        .concat(imagePlacements.flatMap(clip => [clip.start, clip.end]))
        .concat(totalFrames > 0 ? [0, totalFrames] : [])
    )
  ).sort((left, right) => left - right);

  const parts: ExportPart[] = [];
  const reported = new Set<string>();
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const startFrame = boundaries[index];
    const endFrame = boundaries[index + 1];
    const durationFrames = endFrame - startFrame;
    if (durationFrames <= 0) continue;
    const durationSec = framesToSec(durationFrames);

    const resolved = resolveTimelineVisualFrame({
      items: material.timeline.items,
      overlays,
      hiddenVisualLayers: material.timeline.visualLayerState?.hidden,
      frame: startFrame,
    });
    if (resolved.kind === "gap") {
      parts.push({ kind: "gap", startFrame, durationFrames, durationSec });
      continue;
    }
    if (resolved.kind === "image") {
      const { clip, stableShotId } = resolved.placement;
      parts.push({
        kind: "image",
        imageId: clip.imageId,
        stableShotId,
        shotNo: byIdentity.get(stableShotId)?.shotNo ?? 0,
        startFrame,
        durationFrames,
        durationSec,
        transform: clip.transform ?? DEFAULT_TIMELINE_TRANSFORM,
      });
      continue;
    }
    if (resolved.kind === "overlay") {
      const overlay = resolved.overlay;
      const take = takesById.get(overlay.takeId);
      const shotNo = byIdentity.get(overlay.sourceStableShotId)?.shotNo ?? 0;
      const file = take
        ? videoFileName({ id: take.id, videoKey: take.videoKey ?? null })
        : null;
      if (!take || take.status !== "available" || !file) {
        const reason =
          !take || take.status !== "available"
            ? "上层覆盖视频不可用"
            : "上层覆盖视频缺少本地文件";
        parts.push({
          kind: "missing",
          shotNo,
          stableShotId: overlay.sourceStableShotId,
          reason,
          startFrame,
          durationFrames,
          durationSec,
        });
        skipped.push({ shotNo, reason });
        continue;
      }
      const sourceStartSec = resolved.localFrame / STORY_TIMELINE_FPS;
      const effects = overlay.effects ?? { ...DEFAULT_TIMELINE_VIDEO_EFFECTS };
      parts.push({
        kind: "source",
        shotNo,
        stableShotId: overlay.sourceStableShotId,
        file,
        startSec: sourceStartSec,
        sourceDurationSec: durationSec * effects.playbackRate,
        durationSec,
        effects,
        transform: overlay.transform,
      });
      continue;
    }
    const item = resolved.row.item;
    const shot = byIdentity.get(item.stableShotId);
    const shotNo = shot?.shotNo ?? 0;
    const missing = (reason: string): void => {
      const key = `${item.stableShotId}:${reason}`;
      if (!reported.has(key)) {
        reported.add(key);
        skipped.push({ shotNo, reason });
      }
      parts.push({
        kind: "missing",
        shotNo,
        stableShotId: item.stableShotId,
        reason,
        startFrame,
        durationFrames,
        durationSec,
      });
    };

    // 镜头没写 primaryVideoEdit 时，它显示的就是「当前视频」加上被选中的片段范围。
    // 把它当成兜底来源交给共享 resolver，选谁播由 resolver 一家说了算。
    const currentVideo =
      shot?.currentVideo ??
      (opts.fallbackToLatestTake ? fallbackTakeForShot(shot) : null);
    const range =
      currentVideo?.selectedSelectionType === "range" &&
      currentVideo.selectedRangeId != null
        ? currentVideo.ranges.find(
            entry => entry.id === currentVideo.selectedRangeId
          )
        : null;
    const source = resolveTimelineItemSource({
      item,
      localFrame: resolved.localFrame,
      durationFrames: resolved.row.durationFrames,
      fallback: currentVideo
        ? {
            sourceType: "primary-video",
            sourceId: `take-${currentVideo.id}`,
            offsetFrame: 0,
            durationFrames: resolved.row.durationFrames,
            sourceStartSec: range?.startSec ?? 0,
            sourceEndSec:
              range?.endSec ??
              currentVideo.durationSec ??
              framesToSec(resolved.row.durationFrames),
            effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS },
            transform: item.transform,
          }
        : null,
    });
    if (source.kind === "gap" || source.sourceTimeSec == null) {
      // 镜头里有切片、只是没盖住这一刻——那是创作者有意留的空档。
      // 整个镜头一点素材都没有则是缺素材，两者的诊断必须分开。
      if (
        (item.visualClips?.length ?? 0) > 0 ||
        item.visualClipsReplacePrimary
      ) {
        parts.push({ kind: "gap", startFrame, durationFrames, durationSec });
      } else {
        if (shot?.currentImage) {
          parts.push({
            kind: "image",
            imageId: shot.currentImage.id,
            shotNo,
            stableShotId: item.stableShotId,
            startFrame,
            durationFrames,
            durationSec,
            transform:
              item.imageTransforms?.[String(shot.currentImage.id)] ??
              item.transform ??
              DEFAULT_TIMELINE_TRANSFORM,
          });
        } else missing("没有可用的当前视频或图片");
      }
      continue;
    }

    const clip =
      source.sourceType === "visual-clip"
        ? (item.visualClips ?? []).find(entry => entry.id === source.sourceId)
        : null;
    const takeId =
      clip?.takeId ??
      (source.sourceType === "primary-video"
        ? (item.primaryVideoEdit?.takeId ?? currentVideo?.id)
        : null);
    const video =
      (takeId != null ? takesById.get(takeId) : null) ?? currentVideo;
    if (!video || video.status !== "available") {
      missing("没有可用的当前视频");
      continue;
    }
    const file = videoFileName({
      id: video.id,
      videoKey: video.videoKey ?? null,
    });
    if (!file) {
      missing("视频缺少本地文件");
      continue;
    }

    const effects = clip
      ? inferredEffects({
          sourceStartSec: clip.sourceStartSec,
          sourceEndSec: clip.sourceEndSec,
          durationMs: clip.durationMs,
          effects: clip.effects,
        })
      : (item.primaryVideoEdit?.effects ?? {
          ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
          playbackRate: source.rate,
        });
    // 区间两端的源时间；倒放时画面从大往小走，所以取点在小的那头。
    // 源不够长就只取剩下的那点，区间长度不变——余下的时间冻在最后一帧，
    // 绝不把后面镜头的绝对时间压回去。
    const remainingSec = source.sourceWindow
      ? effects.reverse
        ? source.sourceTimeSec - source.sourceWindow.startSec
        : source.sourceWindow.endSec - source.sourceTimeSec
      : durationSec * source.rate;
    const spanSec = Math.max(
      0,
      Math.min(durationSec * source.rate, remainingSec)
    );
    if (spanSec <= 0) {
      // 画面已经停在窗口尽头：这一段没有新素材可取，按空档补等长黑场。
      parts.push({ kind: "gap", startFrame, durationFrames, durationSec });
      continue;
    }
    const startSec = effects.reverse
      ? Math.max(0, source.sourceTimeSec - spanSec)
      : Math.max(0, source.sourceTimeSec);
    parts.push({
      kind: "source",
      shotNo,
      stableShotId: item.stableShotId,
      file,
      startSec,
      sourceDurationSec: spanSec,
      durationSec,
      effects,
      transform:
        clip?.transform ?? item.transform ?? DEFAULT_TIMELINE_TRANSFORM,
    });
  }

  for (const item of material.timeline.items) {
    if (item.included !== false) continue;
    skipped.push({
      shotNo: byIdentity.get(item.stableShotId)?.shotNo ?? 0,
      reason: "已从成片移除",
    });
  }

  // 连续同源的区间合成一段；跨 winner、跨锚点或源时间接不上的一律不合。
  const coalesced: ExportPart[] = [];
  for (const part of parts) {
    const previous = coalesced.at(-1);
    if (
      part.kind === "source" &&
      previous?.kind === "source" &&
      previous.stableShotId === part.stableShotId &&
      continuous(previous, part)
    ) {
      coalesced[coalesced.length - 1] = {
        ...previous,
        startSec: previous.effects.reverse ? part.startSec : previous.startSec,
        sourceDurationSec: previous.sourceDurationSec + part.sourceDurationSec,
        durationSec: previous.durationSec + part.durationSec,
      };
      continue;
    }
    if (
      (part.kind === "gap" || part.kind === "missing") &&
      previous?.kind === part.kind &&
      (part.kind === "gap" ||
        (previous.kind === "missing" &&
          previous.stableShotId === part.stableShotId))
    ) {
      coalesced[coalesced.length - 1] = {
        ...previous,
        durationFrames: previous.durationFrames + part.durationFrames,
        durationSec: previous.durationSec + part.durationSec,
      } as ExportPart;
      continue;
    }
    coalesced.push(part);
  }

  return {
    parts: coalesced,
    transitions: exportTransitions(material, coalesced),
    segments: coalesced.flatMap(part =>
      part.kind === "source" ? [stripKind(part)] : []
    ),
    totalSec: framesToSec(totalFrames),
    totalFrames,
    skipped,
  };
}

function stripKind(part: { kind: "source" } & ExportSegment): ExportSegment {
  const { kind: _kind, ...segment } = part;
  return segment;
}

// NOTE: audio retiming moved to timelineMediaExport.ts with the rest of the
// mix graph (U8). The visual master is muxed with `-an`, so this file no longer
// builds any audio filter.

function videoFilters(
  segment: ExportSegment,
  dims: { width: number; height: number }
): string {
  const zoom = clamp(segment.transform.zoom, 1, 8);
  const cropX = ((clamp(segment.transform.panX, -1, 1) + 1) / 2).toFixed(5);
  const cropY = ((clamp(segment.transform.panY, -1, 1) + 1) / 2).toFixed(5);
  const heartbeat =
    segment.effects.motionPreset?.kind === "heartbeat"
      ? segment.effects.motionPreset
      : null;
  const heartbeatScale = heartbeat
    ? (() => {
        const bpm = clamp(heartbeat.bpm, 36, 180).toFixed(4);
        const amount = clamp(heartbeat.scaleAmount, 0.01, 0.16).toFixed(5);
        const pulse = `((sin(2*PI*${bpm}/60*t)+1)/2)`;
        const scale = `(1+${amount}*${pulse}*${pulse}*${pulse}*${pulse})`;
        return `scale=iw*${scale}:ih*${scale}:eval=frame,crop=${dims.width}:${dims.height}:(iw-${dims.width})/2:(ih-${dims.height})/2`;
      })()
    : null;
  return [
    `scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease`,
    `pad=${dims.width}:${dims.height}:(ow-iw)/2:(oh-ih)/2:color=black`,
    zoom > 1
      ? `crop=iw/${zoom.toFixed(5)}:ih/${zoom.toFixed(5)}:(iw-iw/${zoom.toFixed(5)})*${cropX}:(ih-ih/${zoom.toFixed(5)})*${cropY}`
      : null,
    zoom > 1 ? `scale=${dims.width}:${dims.height}` : null,
    segment.transform.flipX ? "hflip" : null,
    segment.transform.flipY ? "vflip" : null,
    heartbeatScale,
    segment.effects.reverse ? "reverse" : null,
    `setpts=(PTS-STARTPTS)/${segment.effects.playbackRate.toFixed(5)}`,
    // 源比区间短时冻在最后一帧补满，绝不允许把后面镜头的绝对时间压回去。
    `tpad=stop_mode=clone:stop_duration=${segment.durationSec.toFixed(3)}`,
    "fps=30",
    standardVideoFormat,
  ]
    .filter(Boolean)
    .join(",");
}

/** 等长黑画面，无音轨。最终声音只允许由统一 mix pass 产生。 */
function previewDimensions(aspectRatio: string | null | undefined) {
  if (aspectRatio === "9:16") return { width: 360, height: 640 };
  if (aspectRatio === "1:1") return { width: 480, height: 480 };
  return { width: 640, height: 360 };
}

export async function renderCollaborationClip(segment: ExportSegment & { aspectRatio?: string | null }, file: string, output: string, dimensions = previewDimensions(segment.aspectRatio)) {
  const hasAudio = !segment.effects.muted && await probeMediaAudioStream(file) === "present";
  const sound = hasAudio ? [
    "-map", "0:a:0", "-af", [
      ...(segment.effects.reverse ? ["areverse"] : []),
      ...atempoFilters(segment.effects.playbackRate),
      `volume=${clamp(segment.effects.volume, 0, 2).toFixed(5)}`,
    ].join(","), "-c:a", "aac",
  ] : ["-an"];
  await runFfmpeg(["-nostdin", "-y", "-ss", segment.startSec.toFixed(6), "-t", segment.sourceDurationSec.toFixed(6),
    "-i", file, "-map", "0:v:0", "-map_metadata", "-1", "-map_chapters", "-1", "-vf", videoFilters(segment, dimensions),
    "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", ...sound,
    "-t", segment.durationSec.toFixed(6), "-movflags", "+faststart", output],
    Math.min(5 * 60_000, Math.max(75_000, segment.durationSec * 2_000)));
}

function blackVideoArgs(input: {
  durationSec: number;
  dims: { width: number; height: number };
  output: string;
}): string[] {
  const duration = Math.max(1 / 30, input.durationSec).toFixed(3);
  return [
    "-y",
    "-f",
    "lavfi",
    "-t",
    duration,
    "-i",
    `color=c=black:s=${input.dims.width}x${input.dims.height}:r=30`,
    "-vf",
    standardVideoFormat,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "19",
    "-pix_fmt",
    "yuv420p",
    "-an",
    "-t",
    duration,
    input.output,
  ];
}

function partFrames(part: ExportPart): number {
  return part.kind === "source" ? secondsToFrames(part.durationSec) : part.durationFrames;
}

/**
 * 把有转场的接缝换成「段体、混合、段体」。每个段先各自裁掉被混合的那一半，
 * 总帧数与没有转场时完全一致；没有转场时原样返回，不多跑任何 ffmpeg。
 * 任何一个接缝失败都抛出，不会静默导出一个缺转场的半成品。
 */
export async function applyTransitionSeams(input: {
  workDir: string;
  plan: ExportPlan;
  parts: readonly string[];
  colorFinish: string;
}): Promise<string[]> {
  const seams = mergeTransitionSeams(
    input.plan.parts.map((part, index) => ({ file: input.parts[index] ?? "", frames: partFrames(part) })),
    input.plan.transitions
  );
  if (seams.length === 0) return [...input.parts];
  const inboundOf = new Map(seams.map(seam => [seam.rightPartIndex, seam] as const));
  const outboundOf = new Map(seams.map(seam => [seam.leftPartIndex, seam] as const));
  const pieces: string[] = [];
  for (let index = 0; index < input.parts.length; index += 1) {
    const frames = partFrames(input.plan.parts[index]);
    const { startFrame, endFrame } = seamBodyRange(frames, inboundOf.get(index), outboundOf.get(index));
    if (startFrame === 0 && endFrame === frames) {
      pieces.push(input.parts[index]);
    } else {
      const body = path.join(input.workDir, `body-${String(index).padStart(3, "0")}.mp4`);
      await runFfmpeg(
        [
          "-y", "-i", input.parts[index],
          "-vf", `trim=start_frame=${startFrame}:end_frame=${endFrame},setpts=PTS-STARTPTS,${input.colorFinish}`,
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-an", body,
        ],
        120_000
      );
      pieces.push(body);
    }
    const seam = outboundOf.get(index);
    if (!seam) continue;
    const mix = path.join(input.workDir, `mix-${String(index).padStart(3, "0")}.mp4`);
    await runFfmpeg(
      [
        "-y", "-i", input.parts[seam.leftPartIndex], "-i", input.parts[seam.rightPartIndex],
        "-filter_complex",
        buildTransitionMixGraph({
          kind: seam.kind,
          durationFrames: seam.durationFrames,
          leftFrames: partFrames(input.plan.parts[seam.leftPartIndex]),
          rightFrames: partFrames(input.plan.parts[seam.rightPartIndex]),
          finish: input.colorFinish,
        }),
        "-map", "[o]", "-frames:v", String(seam.durationFrames),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-an", mix,
      ],
      120_000
    );
    pieces.push(mix);
  }
  return pieces;
}

function runFfmpeg(args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("ffmpeg 超时"));
    }, timeoutMs);
    child.stderr.on("data", chunk => {
      stderr = (stderr + String(chunk)).slice(-2000);
    });
    child.on("error", err => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg 退出码 ${code}: ${stderr.slice(-300)}`));
    });
  });
}

/**
 * Resolve every planned mix input to a real file path, enforcing Story
 * ownership + `ready` before any byte is read. Exported for the U8 ownership /
 * strict-vs-relaxed contract tests.
 */
export async function resolveExportAudioInputs(input: {
  storyId: number;
  userId: number;
  audioPlan: AudioMixPlan;
  visualSources: readonly ExportVisualAudioSource[];
  videoDirectory: string;
  missingSourceMode: "strict" | "relaxed";
  diagnostics: string[];
  /** Ephemeral paths for read-only legacy audio; formal assets still resolve through ownership checks. */
  assetFilePaths?: ReadonlyMap<number, string>;
  projectedAssetIds?: ReadonlySet<number>;
}): Promise<ResolvedAudioMixInput[]> {
  const visualById = new Map(
    input.visualSources.map(source => [source.id, source] as const)
  );
  const resolved: ResolvedAudioMixInput[] = [];
  const audioStreams = new Map<string, Awaited<ReturnType<typeof probeMediaAudioStream>>>();

  for (const planned of input.audioPlan.inputs) {
    if (planned.muted || planned.baseGain <= 0) continue;
    if (planned.source.kind === "asset") {
      const projectedPath = input.assetFilePaths?.get(planned.source.assetId);
      if (projectedPath) {
        resolved.push({ input: planned, filePath: projectedPath });
        continue;
      }
      if (input.projectedAssetIds?.has(planned.source.assetId)) continue;
      // A missing row is deliberately indistinguishable from cross-Story or
      // cross-user access. All three are contract failures in both modes;
      // relaxed mode applies only after an owned ready row resolves safely.
      const asset = await loadReadyStoryAudioAsset({
        scope: { storyId: input.storyId, userId: input.userId },
        assetId: planned.source.assetId,
      });
      if (!asset) {
        throw new Error(
          `声音 ${planned.id} 的资产不存在、未就绪或不属于当前故事`
        );
      }
      const filePath = resolveManagedAudioPath(asset.storageKey);
      if (!fs.existsSync(filePath)) {
        const diagnostic = `声音 ${planned.id} 的受管文件缺失`;
        if (input.missingSourceMode === "strict") throw new Error(diagnostic);
        input.diagnostics.push(`${diagnostic}，已保留时长并以静音替代`);
        continue;
      }
      resolved.push({ input: planned, filePath });
      continue;
    }

    const source = visualById.get(planned.source.visualSourceId);
    if (!source) {
      throw new Error(`视频原声 ${planned.source.visualSourceId} 无法解析`);
    }
    const filePath = path.join(input.videoDirectory, source.file);
    if (!fs.existsSync(filePath)) {
      const diagnostic = `视频原声 ${source.id} 的本地文件缺失`;
      if (input.missingSourceMode === "strict") throw new Error(diagnostic);
      input.diagnostics.push(`${diagnostic}，已保留时长并以静音替代`);
      continue;
    }
    const stream = audioStreams.get(filePath) ?? await probeMediaAudioStream(filePath);
    audioStreams.set(filePath, stream);
    if (stream === "absent") continue;
    if (stream === "unavailable") {
      const diagnostic = "无法读取一个视频素材的原声音轨";
      if (input.missingSourceMode === "strict") throw new Error(diagnostic);
      input.diagnostics.push(`${diagnostic}，已保留时长并以静音替代`);
      continue;
    }
    resolved.push({ input: planned, filePath });
  }

  return resolved;
}

export const MAX_LEGACY_EXPORT_AUDIO_SOURCES = 32;
export const MAX_LEGACY_EXPORT_AUDIO_BYTES = 256 * 1024 * 1024;
export const MAX_LEGACY_EXPORT_AUDIO_DOWNLOAD_MS = 60_000;
const MAX_LEGACY_EXPORT_AUDIO_FILE_BYTES = 36 * 1024 * 1024;

type LegacyAudioDownloadOutcome =
  | { status: "ready"; filePath: string }
  | { status: "unavailable"; diagnostic: string };

/**
 * Materialize only-legacy audio under one request-wide resource budget.
 * Results include failures so duplicate URLs are attempted at most once.
 */
export async function downloadLegacyAudioForExport(
  input: {
    sources: readonly LegacyExportAudioSource[];
    workDir: string;
    missingSourceMode: "strict" | "relaxed";
    diagnostics: string[];
  },
  dependencies: {
    fetchBytes?: typeof fetchTrustedAudioBytes;
    now?: () => number;
    limits?: {
      maxSources?: number;
      maxBytes?: number;
      maxDownloadMs?: number;
      maxFileBytes?: number;
    };
  } = {}
): Promise<Map<number, string>> {
  const fetchBytes = dependencies.fetchBytes ?? fetchTrustedAudioBytes;
  const now = dependencies.now ?? Date.now;
  const limits = {
    maxSources:
      dependencies.limits?.maxSources ?? MAX_LEGACY_EXPORT_AUDIO_SOURCES,
    maxBytes: dependencies.limits?.maxBytes ?? MAX_LEGACY_EXPORT_AUDIO_BYTES,
    maxDownloadMs:
      dependencies.limits?.maxDownloadMs ?? MAX_LEGACY_EXPORT_AUDIO_DOWNLOAD_MS,
    maxFileBytes:
      dependencies.limits?.maxFileBytes ?? MAX_LEGACY_EXPORT_AUDIO_FILE_BYTES,
  };
  const paths = new Map<number, string>();
  const outcomeByUrl = new Map<string, LegacyAudioDownloadOutcome>();
  const startedAt = now();
  let downloadedBytes = 0;

  const unavailable = (
    source: LegacyExportAudioSource,
    reason: string
  ): LegacyAudioDownloadOutcome => {
    const diagnostic = `旧音频 ${source.displayName || source.clipId} ${reason}`;
    if (input.missingSourceMode === "strict") throw new Error(diagnostic);
    input.diagnostics.push(`${diagnostic}，已保留时长并以静音替代`);
    return { status: "unavailable", diagnostic };
  };

  for (const [index, source] of input.sources.entries()) {
    let outcome = outcomeByUrl.get(source.url);
    if (!outcome) {
      if (outcomeByUrl.size >= limits.maxSources) {
        outcome = unavailable(source, "超过单次导出的来源数量上限");
        outcomeByUrl.set(source.url, outcome);
      } else {
        const remainingMs = limits.maxDownloadMs - (now() - startedAt);
        const remainingBytes = limits.maxBytes - downloadedBytes;
        if (remainingMs <= 0) {
          outcome = unavailable(source, "超过单次导出的下载时间上限");
          outcomeByUrl.set(source.url, outcome);
        } else if (remainingBytes <= 0) {
          outcome = unavailable(source, "超过单次导出的下载容量上限");
          outcomeByUrl.set(source.url, outcome);
        } else {
          const filePath = path.join(
            input.workDir,
            `legacy-audio-${String(index).padStart(4, "0")}.media`
          );
          try {
            const bytes = await fetchBytes(source.url, {
              maxBytes: Math.min(limits.maxFileBytes, remainingBytes),
              totalTimeoutMs: Math.min(30_000, remainingMs),
            });
            if (bytes.byteLength > remainingBytes) {
              outcome = unavailable(source, "超过单次导出的下载容量上限");
            } else {
              await fs.promises.writeFile(filePath, bytes, { flag: "wx" });
              downloadedBytes += bytes.byteLength;
              outcome = { status: "ready", filePath };
            }
          } catch (error) {
            if (
              input.missingSourceMode === "strict" &&
              error instanceof Error &&
              error.message.startsWith("旧音频 ")
            ) {
              throw error;
            }
            outcome = unavailable(source, "无法下载");
          }
          outcomeByUrl.set(source.url, outcome);
        }
      }
    }
    if (outcome.status === "ready") {
      paths.set(source.assetId, outcome.filePath);
    }
  }
  return paths;
}

/** The frozen timeline canvas outranks individual source-media aspect ratios. */
export function resolveVideoExportAspectRatio(
  material: StoryMaterialState,
  explicit?: VideoTargetAspectRatio
): VideoTargetAspectRatio {
  if (explicit) return explicit;
  const migration = material.timeline.extensions?.chatCutMigration as
    { canvas?: { width?: number; height?: number } } | undefined;
  const canvas = migration?.canvas;
  if (canvas && Number.isFinite(canvas.width) && Number.isFinite(canvas.height) &&
      canvas.width! > 0 && canvas.height! > 0) {
    const ratio = canvas.width! / canvas.height!;
    if (Math.abs(ratio - 9 / 16) < 0.001) return "9:16";
    if (Math.abs(ratio - 16 / 9) < 0.001) return "16:9";
    if (Math.abs(ratio - 1) < 0.001) return "1:1";
  }
  const counts = new Map<string, number>();
  for (const shot of material.shots) {
    const ratio = shot.currentVideo?.aspectRatio;
    if (ratio) counts.set(ratio, (counts.get(ratio) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return top === "1:1" || top === "9:16" ? top : "16:9";
}

function resolveTimelineExportMedia(
  material: StoryMaterialState,
  storyBody: NonNullable<Awaited<ReturnType<typeof getOwnedStoryBody>>>
) {
  const extensions = material.timeline.extensions;
  const hasFormalSubtitles = Object.prototype.hasOwnProperty.call(
    extensions ?? {},
    "subtitleTracks"
  );
  const hasFormalAudio = Object.prototype.hasOwnProperty.call(
    extensions ?? {},
    "audioTracks"
  );
  const legacyMedia = projectLegacyTimelineMedia(storyBody);
  const subtitleState = hasFormalSubtitles
    ? normalizeSubtitleState(extensions?.subtitleTracks)
    : legacyMedia.subtitleState;
  const audioState = hasFormalAudio
    ? normalizeAudioState(extensions?.audioTracks)
    : legacyMedia.audioState;
  return { subtitleState, audioState, hasFormalAudio, legacyMedia };
}

export async function getTimelineExportSettings(storyId: number, userId: number) {
  const material = await getStoryMaterialState(storyId, userId);
  if (!material) return null;
  const storyBody = await getOwnedStoryBody(storyId, userId);
  if (!storyBody) return null;
  const { subtitleState, audioState } = resolveTimelineExportMedia(material, storyBody);
  const plan = buildExportPlan(material, { fallbackToLatestTake: false, subtitleState, audioState });
  return {
    revision: material.timeline.version,
    totalFrames: plan.totalFrames,
    aspectRatio: resolveVideoExportAspectRatio(material),
    subtitleTracks: subtitleState.tracks.filter(track => track.cues.length > 0)
      .map(({ id, name }) => ({ id, name })),
  };
}

/** Project the delivered film, including its intentional gaps and any image compositing. */
function finishedShotRanges(plan: ExportPlan, material: StoryMaterialState, rawShots: unknown): FinishedFilmShot[] {
  const shotNumber = new Map(material.shots.map(shot => [shot.stableShotId, shot.shotNo]));
  const descriptions = new Map<string, string>();
  if (Array.isArray(rawShots)) {
    for (const shot of rawShots) {
      if (typeof shot?.stableShotId !== "string") continue;
      const description = [shot.subject, shot.action].filter(value => typeof value === "string" && value.trim()).join(" · ");
      if (description) descriptions.set(shot.stableShotId, description.trim().slice(0, 180));
    }
  }
  let cursor = 0;
  const intervals = plan.parts.map(part => {
    const start = cursor;
    cursor += Math.round(part.durationSec * STORY_TIMELINE_FPS);
    return { start, end: cursor, shotId: part.kind === "gap" || part.kind === "missing" ? undefined : part.stableShotId };
  });
  const composites = plan.compositeImages ?? [];
  const boundaries = [...new Set(intervals.map(part => part.start).concat(
    cursor, ...composites.flatMap(part => [part.startFrame, part.endFrame])))].sort((a, b) => a - b);
  const ranges: FinishedFilmShot[] = [];
  let partIndex = 0, compositeIndex = 0, previousShotId: string | undefined;
  for (let index = 0; index + 1 < boundaries.length; index++) {
    const start = boundaries[index], end = boundaries[index + 1];
    while (intervals[partIndex] && intervals[partIndex].end <= start) partIndex++;
    while (composites[compositeIndex] && composites[compositeIndex].endFrame <= start) compositeIndex++;
    const composite = composites[compositeIndex];
    const shotId = composite && composite.startFrame <= start ? composite.stableShotId : intervals[partIndex]?.shotId;
    const shotNo = shotId ? shotNumber.get(shotId) : undefined;
    if (!shotId || !shotNo || end > plan.totalFrames) continue;
    const startMs = timelineFramesToMs(start), endMs = timelineFramesToMs(end);
    const previous = ranges.at(-1);
    if (previous && previousShotId === shotId && previous.endMs === startMs) previous.endMs = endMs;
    else {
      const description = descriptions.get(shotId);
      // Freeze the stable shot identity with the timing. Later edits must target
      // this id, because `shotNo` is only the delivery order of this version.
      ranges.push({ shotNo, shotId, startMs, endMs, ...(description ? { description } : {}) });
    }
    previousShotId = shotId;
  }
  return ranges.slice(0, 2000);
}

export async function exportStoryTimeline(params: {
  storyId: number;
  userId: number;
  targetAspectRatio?: VideoTargetAspectRatio;
  resolution?: 720 | 1080;
  subtitleTrackIds?: string[];
  expectedRevision?: number;
  onStage?: (stage: TimelineExportStage) => void;
  fallbackToLatestTake?: boolean;
  /** strict 时缺素材直接失败；relaxed 补等长黑场并记录诊断。 */
  missingSourceMode?: "strict" | "relaxed";
  /** Server-owned version snapshot only; never exposed as client input. */
  frozenMaterial?: StoryMaterialState;
  frozenLegacyAudioSources?: LegacyExportAudioSource[];
  frozenShots?: readonly Record<string, unknown>[];
}): Promise<ExportResult> {
  const material = params.frozenMaterial ?? await getStoryMaterialState(params.storyId, params.userId);
  if (!material) return { status: "error", error: "故事不存在或无权访问" };
  if (params.expectedRevision !== undefined && material.timeline.version !== params.expectedRevision) {
    return { status: "error", error: "剪辑已更新，请重新确认导出设置" };
  }
  const storyBody = await getOwnedStoryBody(params.storyId, params.userId);
  if (!storyBody) return { status: "error", error: "故事不存在或无权访问" };
  const { subtitleState, audioState, hasFormalAudio, legacyMedia } = resolveTimelineExportMedia(material, storyBody);
  const subtitleTrackIds = params.subtitleTrackIds;
  if (subtitleTrackIds?.some(id => !subtitleState.tracks.some(track => track.id === id))) {
    return { status: "error", error: "字幕轨已更新，请重新确认导出设置" };
  }
  const selectedSubtitles = subtitleTrackIds === undefined ? subtitleState : {
    tracks: subtitleState.tracks.filter(track => subtitleTrackIds.includes(track.id)),
  };

  const missingSourceMode = params.missingSourceMode ?? "strict";
  const plan = buildExportPlan(material, {
    fallbackToLatestTake: params.fallbackToLatestTake,
    missingSourceMode,
    subtitleState,
    audioState,
  });
  if (plan.totalFrames <= 0) {
    return {
      status: "error",
      error: "时间轴上没有可导出的画面、字幕或声音",
    };
  }
  const missingParts = plan.parts.filter(part => part.kind === "missing");
  const unsupportedImageText = plan.parts.find(
    part =>
      part.kind === "image" &&
      material.timeline.items.some(
        item =>
          item.stableShotId === part.stableShotId &&
          item.imageTextOverlays?.[String(part.imageId)]?.text?.trim()
      )
  );
  if (unsupportedImageText) {
    return {
      status: "error",
      error:
        "当前图片包含自定义文字层，成片尚不支持此文字层；请先改用时间轴字幕后再导出，避免遗漏文字。",
    };
  }
  if (missingSourceMode === "strict" && missingParts.length > 0) {
    return {
      status: "error",
      error: `有 ${missingParts.length} 段缺少素材，严格模式不出半成品：${plan.skipped
        .map(entry => `镜头 ${entry.shotNo} ${entry.reason}`)
        .join("；")}`,
    };
  }

  const ratio = resolveVideoExportAspectRatio(material, params.targetAspectRatio);
  const baseDimensions = VIDEO_TARGET_DIMENSIONS[ratio];
  const scale = (params.resolution ?? 1080) / 1080;
  const dims = { width: Math.round(baseDimensions.width * scale), height: Math.round(baseDimensions.height * scale) };

  const dir = localVideoDir();
  const stamp = Date.now();
  await fs.promises.mkdir(dir, { recursive: true });
  const workDir = await fs.promises.mkdtemp(path.join(dir, `export-work-${params.storyId}-${stamp}-`));
  const key = `export-${params.storyId}-${stamp}.mp4`;
  const outputPath = path.join(dir, key);
  const visualMasterPath = path.join(workDir, "visual-master.mp4");
  const mediaDiagnostics: string[] = plan.parts.flatMap(part => part.kind === "gap"
    ? [`${(part.startFrame / STORY_TIMELINE_FPS).toFixed(2)}–${((part.startFrame + part.durationFrames) / STORY_TIMELINE_FPS).toFixed(2)}s 无画面 / No picture; retained timeline gap`]
    : []);

  try {
    // Fix the source at the start of the render, before the author can revise it during encoding.
    const rawShots = params.frozenShots ?? (storyBody as { shots?: unknown }).shots;
    const shotRanges = finishedShotRanges(plan, material, rawShots);
    const renderedNumbers = [...new Set(shotRanges.map(range => range.shotNo))];
    const readStoryboard = !params.frozenMaterial && renderedNumbers.length
      ? videoStoryboardReader(await listChapters(params.storyId, params.userId, "storyboard"), rawShots)
      : undefined;
    const storyboard = readStoryboard ? renderedNumbers.flatMap(no => {
      const shot = material.shots.find(s => s.shotNo === no);
      return shot ? readStoryboard(shot.stableShotId) : [];
    }) : [];
    params.onStage?.("picture");
    const parts: string[] = [];
    for (let index = 0; index < plan.parts.length; index += 1) {
      const planned = plan.parts[index];
      const part = path.join(
        workDir,
        `part-${String(index).padStart(3, "0")}.mp4`
      );
      if (planned.kind === "image") {
        const imagePath = path.join(workDir, `image-${index}.png`);
        await renderExportImage({
          storyId: params.storyId,
          userId: params.userId,
          imageId: planned.imageId,
          transform: planned.transform,
          dimensions: dims,
          outputPath: imagePath,
        });
        await runFfmpeg(
          [
            "-y",
            "-loop",
            "1",
            "-framerate",
            "30",
            "-i",
            imagePath,
            "-t",
            planned.durationSec.toFixed(6),
            "-vf",
            standardVideoFormat,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "19",
            "-pix_fmt",
            "yuv420p",
            "-an",
            part,
          ],
          120_000
        );
        parts.push(part);
        continue;
      }
      // 有意的空档和缺素材占位都不去摸文件系统：直接生成等长的黑画面加静音，
      // 规格和真实片段完全一致，concat 时才不会串流失败。
      if (planned.kind !== "source") {
        await runFfmpeg(
          blackVideoArgs({
            durationSec: planned.durationSec,
            dims,
            output: part,
          }),
          120_000
        );
        parts.push(part);
        continue;
      }
      const seg = planned;
      const src = path.join(dir, seg.file);
      if (!fs.existsSync(src)) {
        plan.skipped.push({ shotNo: seg.shotNo, reason: "本地文件缺失" });
        if (missingSourceMode === "strict") {
          throw new Error(`镜头 ${seg.shotNo} 的本地文件缺失`);
        }
        await runFfmpeg(
          blackVideoArgs({
            durationSec: seg.durationSec,
            dims,
            output: part,
          }),
          120_000
        );
        parts.push(part);
        continue;
      }
      // 视觉 master 必须严格无音轨。视频原声会在 shared AudioMixPlan
      // 中作为 visual-source 进入最后一次 mix，不能在这里先带一份。
      await runFfmpeg(
        [
          "-y",
          "-ss",
          seg.startSec.toFixed(3),
          "-t",
          seg.sourceDurationSec.toFixed(3),
          "-i",
          src,
          "-filter_complex",
          `[0:v]${videoFilters(seg, dims)}[outv]`,
          "-map",
          "[outv]",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "19",
          "-an",
          "-t",
          seg.durationSec.toFixed(3),
          part,
        ],
        120_000
      );
      parts.push(part);
    }
    if (parts.length === 0) {
      return { status: "error", error: "所有镜头的本地文件都缺失，无法导出" };
    }

    const joined = await applyTransitionSeams({
      workDir,
      plan,
      parts,
      colorFinish: standardVideoFormat,
    });
    const listPath = path.join(workDir, "concat.txt");
    await fs.promises.writeFile(
      listPath,
      joined.map(p => `file '${p.replace(/'/g, "'\\''")}'`).join("\n")
    );
    await runFfmpeg(
      [
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        listPath,
        "-c",
        "copy",
        "-an",
        visualMasterPath,
      ],
      120_000
    );

    const compositedMasterPath = await compositeTimelineImages({
      storyId: params.storyId, userId: params.userId, workDir, visualMasterPath,
      images: plan.compositeImages ?? [], dimensions: dims, totalFrames: plan.totalFrames,
    });
    params.onStage?.("media");
    const visualSources = buildExportVisualAudioSources(material);
    const audioPlan = buildAudioMixPlan({ audioState, visualSources });
    const legacyAudioSources = params.frozenMaterial ? params.frozenLegacyAudioSources : hasFormalAudio ? undefined : legacyMedia.audioSources;
    const legacyAudioPaths = legacyAudioSources
      ? await downloadLegacyAudioForExport({
          sources: legacyAudioSources,
          workDir,
          missingSourceMode,
          diagnostics: mediaDiagnostics,
        }) : undefined;
    const resolvedAudioInputs = await resolveExportAudioInputs({
      storyId: params.storyId,
      userId: params.userId,
      audioPlan,
      visualSources,
      videoDirectory: dir,
      missingSourceMode,
      diagnostics: mediaDiagnostics,
      assetFilePaths: legacyAudioPaths,
      projectedAssetIds: legacyAudioSources ? new Set(legacyAudioSources.map(source => source.assetId)) : undefined,
    });
    await composeTimelineMedia({
      visualMasterPath: compositedMasterPath,
      outputPath,
      workDir,
      totalFrames: plan.totalFrames,
      dimensions: dims,
      subtitlePlan: buildSubtitleRenderPlan(selectedSubtitles),
      audioPlan,
      resolvedAudioInputs,
      onMux: () => params.onStage?.("file"),
      timeoutMs: Math.min(30 * 60_000, Math.max(120_000, plan.totalSec * 5_000)),
    });

    // 成片长度就是解析出来的最大结束时间——空档和占位都占满了它们那份时间。
    const totalSec = plan.totalSec;
    let mailboxRecorded: boolean | undefined;
    if (!params.frozenMaterial) {
      try {
        await rememberStoryFinishedFilm(params.userId, params.storyId, {
          videoUrl: `/api/videos/${key}`, durationSec: totalSec, createdAt: stamp, shotRanges,
          ...(storyboard.length ? { storyboard } : {}),
        });
        mailboxRecorded = true;
      } catch {
        mailboxRecorded = false;
      }
    }
    return {
      status: "ok",
      videoUrl: `/api/videos/${key}`,
      videoKey: key,
      durationSec: Math.round(totalSec * 10) / 10,
      segmentCount: parts.length,
      shotRanges, mailboxRecorded,
      skipped: plan.skipped,
      ...(mediaDiagnostics.length > 0 ? { mediaDiagnostics } : {}),
    };
  } catch (error) {
    await fs.promises.rm(outputPath, { force: true }).catch(() => {});
    return {
      status: "error",
      error: error instanceof Error ? error.message : "导出失败",
    };
  } finally {
    await fs.promises
      .rm(workDir, { recursive: true, force: true })
      .catch(() => {});
  }
}
