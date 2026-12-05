import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { bookMotionCost, bookMotionModels, reviewedVideoRetryProfile } from "../../shared/bookMotionModels";
import { bookVideoShotId } from "../../shared/warehouseVideoSequence";
import { findVideoTakeByIdempotencyKey, getVideoTakeById } from "../repositories/videos";
import { bookShotPictures } from "./bookShotPictures";
import { bookMediaTargetIsCurrent } from "./bookMediaTarget";
import { startShotVideoJob } from "./videoJobs";
import { getShotVideoProviderStatus } from "./videoGen";

type RetryTarget = { storyId: number; takeId: number };

async function prepareRetry(input: RetryTarget, userId: number) {
  const take = await getVideoTakeById(input.takeId, userId);
  if (!take || take.userId !== userId || take.storyId !== input.storyId) throw new TRPCError({ code: "NOT_FOUND" });
  const profile = reviewedVideoRetryProfile(take);
  const { sourceImageId: imageId, durationSec, prompt } = take;
  if (!profile || !imageId || !durationSec || !prompt.trim()) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "这条回执无法按单图视频换模型重试。" });
  }
  if (!getShotVideoProviderStatus(undefined, profile).ready) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "备用视频模型暂时不可用。" });
  }
  // Single-image orders use the picture block's identity; it can differ from the shot heading.
  const chapterId = Number(take.stableShotId.split(":")[1]);
  const shots = (await bookShotPictures({ storyId: input.storyId, userId })).filter(shot => shot.chapterId === chapterId);
  for (const [index, shot] of shots.entries()) {
    const moduleIds = new Set([
      ...shot.placements.filter(frame => frame.imageId === imageId).map(frame => frame.blockId),
      ...(shot.plan ?? []).map(slot => slot.moduleId),
    ]);
    for (const moduleId of moduleIds) {
      if (!moduleId || await bookVideoShotId(chapterId, moduleId) !== take.stableShotId) continue;
      const target = { chapterId, moduleId };
      const scope = { ...target, storyId: input.storyId, imageId, userId };
      const bookTarget = await bookMediaTargetIsCurrent(scope) ? target : { ...target, candidateClip: true as const };
      if ("candidateClip" in bookTarget && !await bookMediaTargetIsCurrent({ ...scope, candidateClip: true })) continue;
      const amount = bookMotionCost(profile, durationSec);
      // Two identical failed source orders share one purchase. A later failed replacement can start its own retry.
      const generation = (take.parameterSnapshot as { retryOfTakeId?: number } | null)?.retryOfTakeId ? take.id : null;
      const key = createHash("sha256").update(JSON.stringify([userId, input.storyId, take.stableShotId,
        imageId, prompt, take.subtitle, take.model, take.aspectRatio, durationSec, profile, amount, generation])).digest("hex");
      const orderKey = "book-video-retry:" + key;
      const fingerprint = createHash("sha256").update(key + ":" + shot.revision).digest("hex");
      const existing = await findVideoTakeByIdempotencyKey(input.storyId, userId, orderKey);
      const quote = { fingerprint, model: bookMotionModels[profile].label, previousModel: take.model, imageId,
        durationSec, estimatedCny: amount, title: shot.title, shotNo: index + 1, prompt,
        receipt: existing ? { id: existing.id, status: existing.status, error: existing.errorMessage } : null };
      return { quote, take, bookTarget, profile, orderKey };
    }
  }
  throw new TRPCError({ code: "CONFLICT", message: "原图已从这个图位移走，请从当前分镜重新选择画面。" });
}

export async function quoteBookVideoRetry(input: RetryTarget, userId: number) {
  return (await prepareRetry(input, userId)).quote;
}

export async function submitBookVideoRetry(input: RetryTarget & { fingerprint: string; estimatedCny: number }, userId: number) {
  const { quote, take, bookTarget, profile, orderKey } = await prepareRetry(input, userId);
  if (quote.fingerprint !== input.fingerprint || quote.estimatedCny !== input.estimatedCny) {
    throw new TRPCError({ code: "CONFLICT", message: "本镜或报价已更新，请重新核对后确认。" });
  }
  if (quote.receipt) return quote.receipt;
  const result = await startShotVideoJob({
    storyId: input.storyId, shotNo: quote.shotNo, stableShotId: take.stableShotId, bookTarget,
    imageId: quote.imageId, prompt: quote.prompt, subtitle: take.subtitle ?? undefined, durationSec: quote.durationSec,
    aspectRatio: take.aspectRatio, directorPromptApproved: true,
    rerenderRequestId: (take.parameterSnapshot as { rerenderRequestId?: string } | null)?.rerenderRequestId,
    reviewedRetry: { profile, sourceTakeId: take.id, key: orderKey },
  }, userId);
  if (!result.take) throw new TRPCError({ code: "PRECONDITION_FAILED", message: result.status === "error" ? result.error : "暂未收到任务回执。" });
  return { id: result.take.id, status: result.take.status, error: result.take.errorMessage };
}
