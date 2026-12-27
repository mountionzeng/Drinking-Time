import type {
  StoryTimelineItem,
  TimelineTransform,
  TimelineVideoEffects,
} from "@shared/storyMaterial";
import { DEFAULT_TIMELINE_TRANSFORM, DEFAULT_TIMELINE_VIDEO_EFFECTS } from "@shared/storyMaterial";
import type { VisualObjectRef } from "@shared/visualObject";
import { storyboardPrimaryFrameSource } from "@/features/storyAgent/views/storyboardReviewModel";
import type { CreationEditorShot } from "./types";
import type { StoryboardEditShot } from "./views/StoryboardVisualLayerRow";

export const VIDEO_PLAYBACK_RATE_MIN = 0.25;
export const VIDEO_PLAYBACK_RATE_MAX = 4;
export const VIDEO_PLAYBACK_RATE_STEP = 0.05;

export function clampVideoPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  const clamped = Math.min(
    VIDEO_PLAYBACK_RATE_MAX,
    Math.max(VIDEO_PLAYBACK_RATE_MIN, rate)
  );
  return Math.round(clamped * 100) / 100;
}

export function stepVideoPlaybackRate(current: number, delta: number): number {
  return clampVideoPlaybackRate(
    Math.round((current + delta) / VIDEO_PLAYBACK_RATE_STEP) *
      VIDEO_PLAYBACK_RATE_STEP
  );
}

export function formatVideoSpeedButtonLabel(rate: number): string {
  const normalized = clampVideoPlaybackRate(rate);
  if (Math.abs(normalized - 1) < 0.01) return "倍速";
  return `倍速 ${Number(normalized.toFixed(2))}x`;
}

function resolveSelectedVideoEffects(input: {
  shots: readonly StoryboardEditShot[];
  selectedVisualObject: VisualObjectRef | null;
  targetedShot: StoryboardEditShot | null;
}): { target: VisualObjectRef; effects: Partial<TimelineVideoEffects> } | null {
  const { shots, selectedVisualObject, targetedShot } = input;
  if (selectedVisualObject?.type === "image-clip") return null;

  if (selectedVisualObject?.type === "owned-video-clip") {
    const owner = shots.find(
      shot => shot.stableShotId === selectedVisualObject.ownerStableShotId
    );
    const clip = owner?.timelineItem?.visualClips?.find(
      candidate => candidate.id === selectedVisualObject.clipId
    );
    if (!clip) return null;
    return { target: selectedVisualObject, effects: clip.effects ?? {} };
  }

  if (!targetedShot) return null;
  const item = targetedShot.timelineItem;
  const target: VisualObjectRef = {
    type: "story-shot",
    stableShotId: targetedShot.stableShotId,
    shotNo: targetedShot.shotNo,
  };
  if (item?.visualClips?.length) {
    return { target, effects: item.visualClips[0].effects ?? {} };
  }
  if (item?.primaryVideoEdit) {
    return { target, effects: item.primaryVideoEdit.effects ?? {} };
  }
  if (targetedShot.primaryFrameSource?.takeId) {
    return { target, effects: {} };
  }
  return null;
}

export function resolveSelectedVideoPlaybackRate(input: {
  shots: readonly StoryboardEditShot[];
  selectedVisualObject: VisualObjectRef | null;
  targetedShot: StoryboardEditShot | null;
}): { target: VisualObjectRef; playbackRate: number } | null {
  const resolved = resolveSelectedVideoEffects(input);
  if (!resolved) return null;
  return {
    target: resolved.target,
    playbackRate: clampVideoPlaybackRate(resolved.effects.playbackRate ?? 1),
  };
}

export function resolveSelectedVideoReverse(input: {
  shots: readonly StoryboardEditShot[];
  selectedVisualObject: VisualObjectRef | null;
  targetedShot: StoryboardEditShot | null;
}): { target: VisualObjectRef; reversed: boolean } | null {
  const resolved = resolveSelectedVideoEffects(input);
  if (!resolved) return null;
  return {
    target: resolved.target,
    reversed: Boolean(resolved.effects.reverse),
  };
}

type VideoEffectEditInput = {
  target: VisualObjectRef;
  shots: readonly CreationEditorShot[];
  timelineItems: readonly StoryTimelineItem[];
  updateTimelineVideoEdit: (edit: {
    stableShotId: string;
    takeId: number;
    clipId?: string | null;
    sourceStartSec: number;
    sourceEndSec: number;
    effects: TimelineVideoEffects;
    transform: TimelineTransform;
  }) => Promise<void>;
};

async function applyVisualObjectVideoEffectPatch(
  input: VideoEffectEditInput,
  patch: Partial<TimelineVideoEffects>,
  missingLabel: string
): Promise<void> {
  const { target, shots, timelineItems, updateTimelineVideoEdit } = input;
  if (target.type === "image-clip") return;

  const stableShotId =
    target.type === "owned-video-clip"
      ? target.ownerStableShotId
      : target.stableShotId;
  const item = timelineItems.find(
    candidate => candidate.stableShotId === stableShotId
  );
  const defaultTransform: TimelineTransform = {
    ...DEFAULT_TIMELINE_TRANSFORM,
    ...(item?.transform ?? {}),
  };

  if (target.type === "owned-video-clip") {
    const clip = item?.visualClips?.find(
      candidate => candidate.id === target.clipId
    );
    if (!clip) throw new Error(`找不到要${missingLabel}的视频片段`);
    await updateTimelineVideoEdit({
      stableShotId,
      takeId: clip.takeId,
      clipId: clip.id,
      sourceStartSec: clip.sourceStartSec,
      sourceEndSec: clip.sourceEndSec,
      effects: {
        ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
        ...clip.effects,
        ...patch,
      },
      transform: { ...defaultTransform, ...(clip.transform ?? {}) },
    });
    return;
  }

  if (item?.visualClips?.length) {
    for (const clip of item.visualClips) {
      await updateTimelineVideoEdit({
        stableShotId,
        takeId: clip.takeId,
        clipId: clip.id,
        sourceStartSec: clip.sourceStartSec,
        sourceEndSec: clip.sourceEndSec,
        effects: {
          ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
          ...clip.effects,
          ...patch,
        },
        transform: { ...defaultTransform, ...(clip.transform ?? {}) },
      });
    }
    return;
  }

  if (item?.primaryVideoEdit) {
    const primary = item.primaryVideoEdit;
    await updateTimelineVideoEdit({
      stableShotId,
      takeId: primary.takeId,
      clipId: null,
      sourceStartSec: primary.sourceStartSec,
      sourceEndSec: primary.sourceEndSec,
      effects: {
        ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
        ...primary.effects,
        ...patch,
      },
      transform: defaultTransform,
    });
    return;
  }

  const shot = shots.find(
    candidate =>
      candidate.stableShotId === stableShotId ||
      candidate.shotIdentity === stableShotId ||
      (target.shotNo != null && candidate.shotNo === target.shotNo)
  );
  const primarySource = shot ? storyboardPrimaryFrameSource(shot) : null;
  if (!primarySource?.takeId) {
    throw new Error(`当前镜头没有可${missingLabel}的视频`);
  }
  await updateTimelineVideoEdit({
    stableShotId,
    takeId: primarySource.takeId,
    clipId: null,
    sourceStartSec: primarySource.sourceStartSec,
    sourceEndSec: primarySource.sourceEndSec,
    effects: {
      ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
      ...patch,
    },
    transform: defaultTransform,
  });
}

export async function applyVisualObjectPlaybackRate(
  input: VideoEffectEditInput & { nextRate: number }
): Promise<void> {
  return applyVisualObjectVideoEffectPatch(
    input,
    { playbackRate: clampVideoPlaybackRate(input.nextRate) },
    "调速"
  );
}

export async function applyVisualObjectReverse(
  input: VideoEffectEditInput & { nextReverse: boolean }
): Promise<void> {
  return applyVisualObjectVideoEffectPatch(
    input,
    { reverse: Boolean(input.nextReverse) },
    "倒放"
  );
}
