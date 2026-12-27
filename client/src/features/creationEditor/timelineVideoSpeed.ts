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

export function resolveSelectedVideoPlaybackRate(input: {
  shots: readonly StoryboardEditShot[];
  selectedVisualObject: VisualObjectRef | null;
  targetedShot: StoryboardEditShot | null;
}): { target: VisualObjectRef; playbackRate: number } | null {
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
    return {
      target: selectedVisualObject,
      playbackRate: clampVideoPlaybackRate(clip.effects?.playbackRate ?? 1),
    };
  }

  if (!targetedShot) return null;
  const item = targetedShot.timelineItem;
  const target: VisualObjectRef = {
    type: "story-shot",
    stableShotId: targetedShot.stableShotId,
    shotNo: targetedShot.shotNo,
  };
  if (item?.visualClips?.length) {
    return {
      target,
      playbackRate: clampVideoPlaybackRate(
        item.visualClips[0].effects?.playbackRate ?? 1
      ),
    };
  }
  if (item?.primaryVideoEdit) {
    return {
      target,
      playbackRate: clampVideoPlaybackRate(
        item.primaryVideoEdit.effects?.playbackRate ?? 1
      ),
    };
  }
  if (targetedShot.primaryFrameSource?.takeId) {
    return { target, playbackRate: 1 };
  }
  return null;
}

export async function applyVisualObjectPlaybackRate(input: {
  target: VisualObjectRef;
  nextRate: number;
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
}): Promise<void> {
  const playbackRate = clampVideoPlaybackRate(input.nextRate);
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
    if (!clip) throw new Error("找不到要调速的视频片段");
    await updateTimelineVideoEdit({
      stableShotId,
      takeId: clip.takeId,
      clipId: clip.id,
      sourceStartSec: clip.sourceStartSec,
      sourceEndSec: clip.sourceEndSec,
      effects: {
        ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
        ...clip.effects,
        playbackRate,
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
          playbackRate,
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
        playbackRate,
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
    throw new Error("当前镜头没有可调速的视频");
  }
  await updateTimelineVideoEdit({
    stableShotId,
    takeId: primarySource.takeId,
    clipId: null,
    sourceStartSec: primarySource.sourceStartSec,
    sourceEndSec: primarySource.sourceEndSec,
    effects: {
      ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
      playbackRate,
    },
    transform: defaultTransform,
  });
}
