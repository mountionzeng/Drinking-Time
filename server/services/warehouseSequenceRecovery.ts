import { createHash } from "node:crypto";
import type { VideoTake } from "../../drizzle/schema";
import { bookMotionModels } from "../../shared/bookMotionModels";
import { warehouseVideoSequenceInput } from "../../shared/warehouseVideoSequence";
import { getVideoTakeById } from "../repositories/videos";
import { jsonRecord } from "../repositories/storyValues";
import { ownsBookSegment } from "./bookSegmentRetry";

type SegmentState =
  | "ready"
  | "unsent"
  | "failed"
  | "accepted"
  | "unconfirmedResult"
  | "unknown"
  | "pending";

export function segmentState(take: VideoTake): SegmentState {
  const meta = jsonRecord(take.parameterSnapshot);
  if (take.status === "available") return "ready";
  if (
    take.status === "failed" &&
    !take.taskId &&
    meta.submissionState === "not_submitted" &&
    !meta.generationState
  )
    return "unsent";
  if (take.status === "failed") return "failed";
  if (take.status === "timeout" || take.status === "unfollowable")
    return take.taskId ? "unconfirmedResult" : "unknown";
  if (take.taskId) return "accepted";
  if (meta.submissionState === "unknown") return "unknown";
  return "pending";
}

// One explicitly confirmed replacement per original order, including across tabs.
export function alternateRequestId(parentId: number) {
  const key = createHash("sha256")
    .update("book-coverage-wan:" + parentId)
    .digest("hex");
  return [
    key.slice(0, 8),
    key.slice(8, 12),
    "4" + key.slice(13, 16),
    "8" + key.slice(17, 20),
    key.slice(20, 32),
  ].join("-");
}

export async function readSequenceRecovery(
  storyId: number,
  takeId: number,
  userId: number
) {
  const parent = await getVideoTakeById(takeId, userId);
  const meta = jsonRecord(parent?.parameterSnapshot);
  if (
    !parent ||
    parent.storyId !== storyId ||
    parent.userId !== userId ||
    meta.kind !== "warehouse-image-sequence"
  )
    throw Error("找不到这个作品的分段订单。");
  const ids = Array.isArray(meta.childTakeIds) ? meta.childTakeIds : [];
  const cut = jsonRecord(meta.bookCut);
  const snapshots = Array.isArray(meta.frameSnapshots)
    ? meta.frameSnapshots.map(jsonRecord)
    : [];
  if (
    ids.some(id => !Number.isSafeInteger(id) || id <= 0) ||
    new Set(ids).size !== ids.length
  )
    throw Error("原单分段编号有误，请反馈订单号。");
  const segments = await Promise.all(
    ids.map(async (id: number, index: number) => {
      const take = await getVideoTakeById(id, userId);
      if (!take || !ownsBookSegment(parent, take, index))
        throw Error("无法核对分段归属，请反馈订单号。");
      const cost = jsonRecord(take.parameterSnapshot).estimatedCny;
      return {
        id,
        index,
        seconds: take.durationSec,
        state: segmentState(take),
        cost:
          typeof cost === "number" && Number.isFinite(cost) && cost >= 0
            ? cost
            : null,
        imageId: take.sourceImageId,
        prompt: take.prompt,
      };
    })
  );
  const technicalTimeout = /time[\s_-]*out|timed[\s_-]*out|超时/iu.test(
    parent.errorMessage ?? ""
  );
  const canOfferWan =
    technicalTimeout &&
    parent.status === "unfollowable" &&
    parent.provider === "302" &&
    parent.model === bookMotionModels["video.seedance-pro-fast"].model &&
    !!cut.sameSceneShot &&
    segments.length === snapshots.length &&
    segments.length > 0 &&
    segments.every(
      s =>
        s.state === "unknown" &&
        s.seconds != null &&
        s.seconds >= 4 &&
        s.seconds <= 10
    );
  const savedInput = cut.sameSceneShot
    ? warehouseVideoSequenceInput.safeParse(meta.coverageInput)
    : null;
  return {
    parent,
    meta,
    cut,
    snapshots,
    segments,
    canOfferWan,
    coverageInput: savedInput?.data,
  };
}
