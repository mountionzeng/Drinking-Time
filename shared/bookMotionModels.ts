/** 302 prices for a square 480p segment, using the storyboard's existing PTC/CNY conversion. */
export const bookMotionProfiles = ["video.seedance-pro-fast", "video.wan-fast"] as const;
export type BookMotionProfile = typeof bookMotionProfiles[number];
export const bookMotionModels = {
  "video.seedance-pro-fast": {label:"即梦 Seedance 1.0 Pro Fast", model:"doubao-seedance-1-0-pro-fast-251015",
    endpoint:"/doubao/doubao-seedance", pollPath:"/doubao/doubao-seedance/{taskId}"},
  "video.wan-fast": {label:"通义万相 Wan 2.2 Fast", model:"wan-2.2-i2v-fast",
    endpoint:"/302/submit/wan-2.2-i2v-fast", pollPath:"/302/task/{taskId}/fetch"},
} as const;

export function isBookMotionProfile(id: unknown): id is BookMotionProfile {
  return id === "video.seedance-pro-fast" || id === "video.wan-fast";
}

export function bookMotionCost(id: BookMotionProfile, seconds: number) {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 10) throw Error("视频时长需为 1–10 秒。");
  const ptc = id === "video.wan-fast" ? 0.05 : 640 * 640 * 24 * Math.max(2,seconds) / 1024 * 0.6 / 1_000_000;
  return Math.ceil(ptc * 0.35 / 0.052 * 100) / 100;
}

type RetryableVideo = {
  status: string; model: string; provider: string; stableShotId: string;
  sourceImageId: number | null; durationSec: number | null; aspectRatio: string;
  errorMessage: string | null; parameterSnapshot: unknown;
};

function isRetryableBookVideoFailure(take: RetryableVideo) {
  if (take.status !== "failed" || take.provider !== "302" || take.aspectRatio !== "1:1" ||
      !/^book:[1-9]\d*:[a-f0-9]{32}$/u.test(take.stableShotId)) return false;
  const snapshot = take.parameterSnapshot as Record<string, unknown> | null;
  const state = snapshot?.generationState;
  if (snapshot?.assemblyFailed) return false;
  if (state === "not_sent_after_rejection") return take.model === "viduq2-pro-fast" && Boolean(snapshot?.sequenceParentTakeId);
  if (state && state !== "task_failed" && state !== "submit_rejected") return false;
  const message = take.errorMessage ?? "";
  if (take.model === "viduq2-pro-fast" && (state === "task_failed" || state === "submit_rejected" ||
      /Vidu (?:视频生成失败|未提供具体失败原因)/iu.test(message))) return true;
  return /AuditSubmitIllegal|未通过.{0,16}审核|审核(?:未通过|不通过|失败)|content.?moderation|content.?policy|content.?filter|content.?sensitive/iu.test(message);
}

export function reviewedSegmentModel(take: RetryableVideo): BookMotionProfile | undefined {
  if (!isRetryableBookVideoFailure(take) || !take.sourceImageId) return;
  const seconds = take.durationSec ?? 0;
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 10) return;
  if (take.model === "viduq2-pro-fast") return "video.wan-fast";
  if (seconds < 2) return;
  if (take.model === bookMotionModels["video.wan-fast"].model) return "video.seedance-pro-fast";
  if (take.model === bookMotionModels["video.seedance-pro-fast"].model && seconds >= 4) return "video.wan-fast";
}

/** A sequence child can only be retried together with its retained sibling. */
export function reviewedVideoRetryProfile(take: RetryableVideo) {
  const snapshot = take.parameterSnapshot as Record<string,unknown> | null;
  if (snapshot?.sequenceParentTakeId || snapshot?.bookCut) return;
  return reviewedSegmentModel(take);
}

export function reviewedBookSequenceFailure(take: RetryableVideo) {
  const snapshot = take.parameterSnapshot as Record<string,unknown> | null;
  const ids = snapshot?.selectedBookImageIds ?? snapshot?.imageIds;
  if (snapshot?.sequenceParentTakeId) return !snapshot.sequenceRetryUnavailable && Boolean(reviewedSegmentModel(take));
  const cut = snapshot?.bookCut as { fromSelection?: boolean; onlySegment?: number } | undefined;
  return isRetryableBookVideoFailure(take) && Boolean(cut && !cut.onlySegment && !snapshot?.frameTransitions &&
    (cut.fromSelection || snapshot?.selectedBookImageIds) && Array.isArray(ids) && ids.length === 2);
}

export function bookVideoRetryAction(take: RetryableVideo) {
  const sequence = reviewedBookSequenceFailure(take);
  if (!sequence && !reviewedVideoRetryProfile(take)) return;
  if (take.model === "viduq2-pro-fast") return "改用万相";
  return sequence ? "补渲染失败分段" : "换模型重新渲染";
}
