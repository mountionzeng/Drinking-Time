import { STORY_TIMELINE_FPS, type StoryMaterialState } from "@shared/storyMaterial";
import { normalizeAudioState } from "@shared/timelineAudioModel";
import { normalizeSubtitleState } from "@shared/timelineSubtitleModel";
import type { CreationEditorShot } from "../creationEditor/types";

export type CompletedShotReceipt = {
  shotNo?: number;
  takeId?: number;
  stableShotId?: string;
  completedAt: number;
};

export type ShortFilmActionKind =
  | "resume_parked"
  | "focus_shot"
  | "focus_gap"
  | "send_prompt"
  | "preview_film";

export type ShortFilmNextAction = {
  id: string;
  kind: ShortFilmActionKind;
  label: string;
  description: string;
  primary?: boolean;
  shotNo?: number;
  stableShotId?: string;
  timelineFrame?: number;
  prefill?: string;
};

export type ShortFilmShotStatus = {
  shotNo: number;
  code: string;
  stableShotId?: string;
  hasVideo: boolean;
  readyFrameCount?: number;
  timelineFrame?: number;
  subject?: string;
};

export type ShortFilmProgressionPlan = {
  stage: "visuals" | "audio" | "polish" | "ready";
  headline: string;
  subline: string;
  metrics: {
    totalShots: number;
    videoShots: number;
    hasNarration: boolean;
    hasMusic: boolean;
    hasSubtitles: boolean;
    tailGapSec: number;
  };
  shotStatuses?: ShortFilmShotStatus[];
  actions: ShortFilmNextAction[];
};

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function padShot(shotNo: number): string {
  return String(shotNo).padStart(2, "0");
}

function shotHasReadyVideo(
  shot: CreationEditorShot,
  materialState?: StoryMaterialState | null
): boolean {
  const id = shot.stableShotId ?? shot.shotIdentity;
  if (
    shot.videoTakes?.some(
      t => t.videoUrl && ["available", "unfollowable"].includes(t.status)
    )
  ) {
    return true;
  }
  const mat = id
    ? materialState?.shots.find(s => s.stableShotId === id)
    : undefined;
  if (
    mat?.currentVideo?.videoUrl &&
    ["available", "unfollowable"].includes(mat.currentVideo.status)
  ) {
    return true;
  }
  if (
    mat?.videoTakes?.some(
      t => t.videoUrl && ["available", "unfollowable"].includes(t.status)
    )
  ) {
    return true;
  }
  return false;
}

function shotReadyFrameCount(
  shot: CreationEditorShot,
  materialState?: StoryMaterialState | null
): number {
  const id = shot.stableShotId ?? shot.shotIdentity;
  const ids = new Set<number>();
  for (const img of shot.imageVersions ?? []) {
    if (img.id > 0 && img.imageUrl && img.status !== "rejected" && !img.referenceOnly) {
      ids.add(img.id);
    }
  }
  if (shot.imageId && shot.imageId > 0 && shot.imageUrl) {
    ids.add(shot.imageId);
  }
  const mat = id
    ? materialState?.shots.find(s => s.stableShotId === id)
    : undefined;
  if (ids.size === 0) {
    for (const img of mat?.imageVersions ?? []) {
      if (img.id > 0 && img.imageUrl && img.availability !== "missing") {
        ids.add(img.id);
      }
    }
  }
  const item = id
    ? materialState?.timeline?.items?.find(r => r.stableShotId === id)
    : undefined;
  for (const clip of item?.imageClips ?? []) {
    if (clip.imageId > 0 && clip.imageUrl) {
      ids.add(clip.imageId);
    }
  }
  return ids.size;
}

function timelineFrameForShot(
  stableShotId: string | undefined,
  materialState?: StoryMaterialState | null
): number | undefined {
  if (!stableShotId || !materialState?.timeline?.items?.length) return undefined;
  const item = materialState.timeline.items.find(
    row => row.stableShotId === stableShotId
  );
  if (item && typeof item.timelineStartFrame === "number" && item.timelineStartFrame >= 0) {
    return item.timelineStartFrame;
  }
  return undefined;
}

export function buildShortFilmProgressionPlan(input: {
  shots: readonly CreationEditorShot[];
  materialState?: StoryMaterialState | null;
  lastCompleted?: CompletedShotReceipt | null;
  parkedCount?: number;
  storyTitle?: string;
}): ShortFilmProgressionPlan | null {
  const { shots, materialState, lastCompleted, parkedCount = 0 } = input;
  if (!shots.length) return null;

  const sortedShots = [...shots].sort((a, b) => a.shotNo - b.shotNo);
  const shotStatuses: ShortFilmShotStatus[] = sortedShots.map(shot => {
    const stableShotId = shot.stableShotId ?? shot.shotIdentity ?? undefined;
    return {
      shotNo: shot.shotNo,
      code: padShot(shot.shotNo),
      stableShotId,
      hasVideo: shotHasReadyVideo(shot, materialState),
      readyFrameCount: shotReadyFrameCount(shot, materialState),
      timelineFrame: timelineFrameForShot(stableShotId, materialState),
      subject: shot.subject?.trim() || undefined,
    };
  });
  const missingVideoShots = sortedShots.filter(
    shot => !shotHasReadyVideo(shot, materialState)
  );
  const totalShots = sortedShots.length;
  const videoShots = totalShots - missingVideoShots.length;

  const audioState = normalizeAudioState(materialState?.timeline?.extensions?.audioTracks);
  const audioTracks = audioState.tracks;
  const narrationTrack = audioTracks.find(t => t.kind === "narration" || t.kind === "dialogue");
  const musicTrack = audioTracks.find(t => t.kind === "music");
  const hasNarration = Boolean(
    audioTracks.some(t => (t.kind === "narration" || t.kind === "dialogue") && t.clips.length > 0) ||
      (narrationTrack && narrationTrack.clips.length > 0)
  );
  const hasMusic = Boolean(musicTrack && musicTrack.clips.length > 0);
  const subtitleState = normalizeSubtitleState(materialState?.timeline?.extensions?.subtitleTracks);
  const subtitleCues = subtitleState.tracks.flatMap(t => t.cues);
  const hasSubtitles = subtitleCues.length > 0;

  // Compute visual end vs audio/subtitle end to detect noticeable tail gap
  const timelineItems = materialState?.timeline?.items ?? [];
  let visualEndFrame = 0;
  for (const item of timelineItems) {
    if (item.included === false) continue;
    const start = item.timelineStartFrame ?? 0;
    const dur = Math.max(0, item.durationFrames ?? 0);
    if (start + dur > visualEndFrame) visualEndFrame = start + dur;
  }
  let audioEndFrame = 0;
  for (const track of audioTracks) {
    for (const clip of track.clips) {
      const end = (clip.timelineStartFrame ?? 0) + Math.max(0, clip.durationFrames ?? 0);
      if (end > audioEndFrame) audioEndFrame = end;
    }
  }
  for (const cue of subtitleCues) {
    const end = (cue.startFrame ?? 0) + Math.max(0, cue.durationFrames ?? 0);
    if (end > audioEndFrame) audioEndFrame = end;
  }
  const tailGapFrames =
    visualEndFrame > 0 && audioEndFrame > visualEndFrame
      ? audioEndFrame - visualEndFrame
      : 0;
  const tailGapSec =
    tailGapFrames >= STORY_TIMELINE_FPS * 1.5
      ? Math.round((tailGapFrames / STORY_TIMELINE_FPS) * 10) / 10
      : 0;

  const stage: ShortFilmProgressionPlan["stage"] =
    missingVideoShots.length > 0
      ? "visuals"
      : !hasNarration && !hasMusic
        ? "audio"
        : tailGapSec > 0
          ? "polish"
          : "ready";

  const headline = lastCompleted?.shotNo
    ? `第 ${padShot(lastCompleted.shotNo)} 镜已完成${
        lastCompleted.takeId ? `（Take #${lastCompleted.takeId} 已入轨）` : ""
      } · 继续推进短片`
    : missingVideoShots.length > 0
      ? `短片推进 · ${videoShots}/${totalShots} 镜已出视频`
      : `短片推进 · ${totalShots} 镜画面已齐，可继续打磨或预演`;

  const subline = lastCompleted?.shotNo
    ? "这一镜已经稳妥放进剪辑栏。选一个下一步，我们顺着把整条短片打磨成型："
    : missingVideoShots.length > 0
      ? `还有 ${missingVideoShots.length} 个镜头尚未生成动态视频，可以按顺序逐镜补齐：`
      : tailGapSec > 0
        ? `全片镜头已齐全，末尾 ${formatClock(visualEndFrame / STORY_TIMELINE_FPS)}–${formatClock(audioEndFrame / STORY_TIMELINE_FPS)} 有 ${tailGapSec.toFixed(1)}s 画面留白，可直接进入精修或全片预演：`
        : "全片画面与音字轨都已齐备，可以再抽查情绪节奏，或直接从头预演准备导出成片：";

  const actions: ShortFilmNextAction[] = [];

  const firstMissing = missingVideoShots[0];
  const firstMissingReadyFrames = firstMissing
    ? shotReadyFrameCount(firstMissing, materialState)
    : 0;

  const pushFirstMissing = () => {
    if (!firstMissing) return;
    const id = firstMissing.stableShotId ?? firstMissing.shotIdentity ?? undefined;
    const code = padShot(firstMissing.shotNo);
    actions.push({
      id: `fill-shot-${firstMissing.shotNo}`,
      kind: "focus_shot",
      label: `补齐第 ${code} 镜视频`,
      description:
        firstMissingReadyFrames > 0
          ? `画面已齐（${firstMissingReadyFrames} 张参考帧）· 打开第 ${code} 镜 Todo 直接进入视频环节`
          : firstMissing.subject?.trim()
            ? `定位到第 ${code} 镜：${firstMissing.subject.trim().slice(0, 22)}`
            : `定位到第 ${code} 镜并梳理画面/视频方案`,
      primary: actions.length === 0 || firstMissingReadyFrames > 0,
      shotNo: firstMissing.shotNo,
      stableShotId: id,
      timelineFrame: timelineFrameForShot(id, materialState),
      prefill: `帮我看看第 ${code} 镜，梳理一下这一镜的画面和动态方案，准备生成视频`,
    });
  };

  if (firstMissing && firstMissingReadyFrames > 0) {
    pushFirstMissing();
  }

  // 1. Resume parked shot todo if any
  if (parkedCount > 0) {
    actions.push({
      id: "resume-parked",
      kind: "resume_parked",
      label: `继续已保留的镜头进度（${parkedCount}）`,
      description: "接上刚才挂起的画面/视频制作进度",
      primary: actions.length === 0,
    });
  }

  // 2. Next shot to refine (either first missing video shot without ready frames, or shotNo + 1 after lastCompleted)
  if (firstMissing && firstMissingReadyFrames === 0) {
    pushFirstMissing();
  } else if (!firstMissing) {
    const nextShot = lastCompleted?.shotNo
      ? sortedShots.find(s => s.shotNo > lastCompleted.shotNo!) ??
        sortedShots.find(s => s.shotNo !== lastCompleted.shotNo)
      : sortedShots[0];
    if (nextShot) {
      const id = nextShot.stableShotId ?? nextShot.shotIdentity ?? undefined;
      const code = padShot(nextShot.shotNo);
      actions.push({
        id: `refine-shot-${nextShot.shotNo}`,
        kind: "focus_shot",
        label: lastCompleted?.shotNo
          ? `顺着看第 ${code} 镜`
          : `精修第 ${code} 镜`,
        description: nextShot.subject?.trim()
          ? `检查第 ${code} 镜画面与节奏：${nextShot.subject.trim().slice(0, 20)}`
          : `定位到第 ${code} 镜，看是否需要重画或调运镜`,
        primary: actions.length === 0,
        shotNo: nextShot.shotNo,
        stableShotId: id,
        timelineFrame: timelineFrameForShot(id, materialState),
        prefill: `看看第 ${code} 镜，帮我诊断一下这一镜的画面、节奏和情绪衔接，看要不要微调`,
      });
    }
  }

  // 3. Tail gap handling if present
  if (tailGapSec > 0) {
    const gapStartClock = formatClock(visualEndFrame / STORY_TIMELINE_FPS);
    actions.push({
      id: "handle-tail-gap",
      kind: "focus_gap",
      label: `查看末尾留白（${gapStartClock} 起 ${tailGapSec.toFixed(1)}s）`,
      description: "决定保持自然余韵留白，还是补一个收尾画面",
      timelineFrame: visualEndFrame,
      prefill: `片尾 ${gapStartClock} 之后有大约 ${tailGapSec.toFixed(1)} 秒的画面留白，帮我结合最后一句旁白和配乐判断：保持自然留白更好，还是补一个收尾镜头？`,
    });
  }

  // 4. Audio / Emotion rhythm polish
  if (!hasNarration || !hasMusic) {
    const missingLabel = !hasNarration && !hasMusic ? "旁白与配乐" : !hasNarration ? "旁白" : "配乐";
    actions.push({
      id: "plan-audio",
      kind: "send_prompt",
      label: `梳理全片${missingLabel}`,
      description: "按各镜情绪起伏先出方案与报价，确认后再生成",
      prefill: `帮我按全片镜头顺序梳理一下${missingLabel}方案，先给我人话方案和报价，别直接扣费`,
    });
  } else {
    actions.push({
      id: "check-rhythm",
      kind: "send_prompt",
      label: "检查全片情绪与节奏曲线",
      description: "免费诊断哪几镜偏平、时长或配乐衔接可以更出彩",
      prefill: "帮我做一次全片情绪起伏与节奏诊断（免费分析，不改动素材），指出哪几镜最值得再打磨",
    });
  }

  // 5. Full preview / export readiness
  actions.push({
    id: "preview-film",
    kind: "preview_film",
    label: "从头播放预演",
    description: "立刻从 00:00 自动播放全片，满意后可右上角导出",
    timelineFrame: 0,
  });

  return {
    stage,
    headline,
    subline,
    metrics: {
      totalShots,
      videoShots,
      hasNarration,
      hasMusic,
      hasSubtitles,
      tailGapSec,
    },
    shotStatuses,
    actions: actions.slice(0, 5),
  };
}
