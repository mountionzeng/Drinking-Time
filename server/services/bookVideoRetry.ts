import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { bookMotionCost, bookMotionModels, reviewedBookSequenceFailure, reviewedVideoRetryProfile } from "../../shared/bookMotionModels";
import { bookVideoShotId } from "../../shared/warehouseVideoSequence";
import { findVideoTakeByIdempotencyKey, getVideoTakeById } from "../repositories/videos";
import { bookShotPictures } from "./bookShotPictures";
import { bookMediaTargetIsCurrent } from "./bookMediaTarget";
import { startShotVideoJob } from "./videoJobs";
import { getShotVideoProviderStatus } from "./videoGen";
import { failedBookSegment } from "./bookSegmentRetry";
import { findWarehouseVideoSequence, planBookVideoSelection, quoteWarehouseVideoSequence, submitWarehouseVideoSequence } from "./warehouseVideoSequence";

type RetryTarget = { storyId: number; takeId: number };

async function prepareRetry(input: RetryTarget, userId: number) {
  const take = await getVideoTakeById(input.takeId, userId);
  if (!take || take.userId !== userId || take.storyId !== input.storyId) throw new TRPCError({ code: "NOT_FOUND" });
  if (reviewedBookSequenceFailure(take)) {
    const {retry,parent,failed,part,imageIds,cut,profile}=await failedBookSegment(take,userId);
    if (!getShotVideoProviderStatus(undefined,profile).ready) throw Error("备用视频模型暂时不可用。");
    const plan=await planBookVideoSelection(input.storyId,imageIds,userId,{stableShotId:parent.stableShotId});
    const {bookCut}=plan.input;
    const directionChanged = parent.prompt !== plan.input.prompt;
    if (!bookCut || (directionChanged && (retry.retained || retry.edit)) || bookCut.chapterId!==cut.chapterId || bookCut.moduleId!==cut.moduleId ||
        bookCut.durationSec!==parent.durationSec || plan.input.segmentSeconds!==retry.seconds[0] ||
        bookCut.durationSec-plan.input.segmentSeconds!==retry.seconds[1] || plan.input.imageIds.some((id,i)=>id!==imageIds[i]))
      throw Error("本镜的图位、切点或运镜已变化，请重新核对整镜方案。");
    if (directionChanged) retry.useCurrentDirection = true;
    const sequence={...plan.input,bookCut:{...bookCut,onlySegment:part},motionProfile:profile};
    const terms=await quoteWarehouseVideoSequence(sequence,userId,retry);
    const key=createHash("sha256").update(JSON.stringify(["book-segment-retry",userId,input.storyId,parent.id,failed.id,profile])).digest("hex");
    const requestId=`${key.slice(0,8)}-${key.slice(8,12)}-4${key.slice(13,16)}-8${key.slice(17,20)}-${key.slice(20,32)}`;
    const existing=await findWarehouseVideoSequence(input.storyId,requestId,userId);
    return {kind:"sequence" as const,sequence,requestId,retry,quote:{
      fingerprint:terms.fingerprint,model:bookMotionModels[profile].label,previousModel:failed.model,imageId:failed.sourceImageId!,
      durationSec:terms.totalSeconds,estimatedCny:terms.totalCny,shotNo:plan.shotNo,title:plan.title,prompt:failed.prompt,
      ...(retry.retained ? {segment:{part:part!,keptTakeId:retry.retained.takeId,wholeSeconds:bookCut.durationSec}} :
        {frames:terms.images.map((image,i)=>({imageId:image.id,seconds:terms.durations[i],cost:terms.segmentCosts[i]})),
          directionChanged, prompt:directionChanged ? plan.input.prompt : [retry.failedPrompt,retry.secondFailedPrompt].join("\n\n")}),
      receipt:existing ? {id:existing.id,status:existing.status,error:existing.errorMessage} : null,
    }};
  }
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
      const renderSeconds = profile === "video.wan-fast" ? Math.max(4, durationSec) : durationSec;
      const amount = bookMotionCost(profile, renderSeconds);
      // Two identical failed source orders share one purchase. A later failed replacement can start its own retry.
      const generation = (take.parameterSnapshot as { retryOfTakeId?: number } | null)?.retryOfTakeId ? take.id : null;
      const key = createHash("sha256").update(JSON.stringify([userId, input.storyId, take.stableShotId,
        imageId, prompt, take.subtitle, take.model, take.aspectRatio, durationSec, profile, amount, generation])).digest("hex");
      const orderKey = "book-video-retry:" + key;
      const fingerprint = createHash("sha256").update(key + ":" + shot.revision).digest("hex");
      const existing = await findVideoTakeByIdempotencyKey(input.storyId, userId, orderKey);
      const quote = { fingerprint, model: bookMotionModels[profile].label, previousModel: take.model, imageId,
        durationSec:renderSeconds, ...(renderSeconds !== durationSec && {originalDurationSec:durationSec}),
        estimatedCny: amount, title: shot.title, shotNo: index + 1, prompt,
        receipt: existing ? { id: existing.id, status: existing.status, error: existing.errorMessage } : null };
      return {kind:"single" as const, quote, take, bookTarget, profile, orderKey };
    }
  }
  throw new TRPCError({ code: "CONFLICT", message: "原图已从这个图位移走，请从当前分镜重新选择画面。" });
}

export async function quoteBookVideoRetry(input: RetryTarget, userId: number) {
  return (await prepareRetry(input, userId)).quote;
}

export async function submitBookVideoRetry(input: RetryTarget & { fingerprint: string; estimatedCny: number }, userId: number) {
  const prepared=await prepareRetry(input,userId);
  const {quote}=prepared;
  if (quote.fingerprint !== input.fingerprint || quote.estimatedCny !== input.estimatedCny) {
    throw new TRPCError({ code: "CONFLICT", message: "本镜或报价已更新，请重新核对后确认。" });
  }
  if (quote.receipt) return quote.receipt;
  if (prepared.kind==="sequence") {
    const result=await submitWarehouseVideoSequence({...prepared.sequence,requestId:prepared.requestId,
      fingerprint:input.fingerprint,confirmedCny:input.estimatedCny},userId,prepared.retry);
    return {id:result.id,status:result.status,error:result.errorMessage};
  }
  const {take,bookTarget,profile,orderKey}=prepared;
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
