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

/** Only standalone single-image receipts can be replayed as a single clip. */
export function reviewedVideoRetryProfile(take: RetryableVideo): BookMotionProfile | undefined {
  const snapshot = take.parameterSnapshot as Record<string, unknown> | null;
  if (take.status !== "failed" || take.provider !== "302" || !take.sourceImageId ||
      !/^book:[1-9]\d*:[a-f0-9]{32}$/u.test(take.stableShotId) || take.aspectRatio !== "1:1" ||
      snapshot?.sequenceParentTakeId || snapshot?.bookCut ||
      !/AuditSubmitIllegal|未通过.{0,16}审核|审核(?:未通过|不通过|失败)|content.?moderation|content.?policy|content.?filter|content.?sensitive/iu.test(take.errorMessage ?? "")) return;
  const seconds = take.durationSec ?? 0;
  if (!Number.isInteger(seconds) || seconds < 2 || seconds > 10) return;
  if (take.model === "viduq2-pro-fast") return seconds >= 4 ? "video.wan-fast" : "video.seedance-pro-fast";
  if (take.model === bookMotionModels["video.wan-fast"].model) return "video.seedance-pro-fast";
  if (take.model === bookMotionModels["video.seedance-pro-fast"].model && seconds >= 4) return "video.wan-fast";
}
