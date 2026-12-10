import { shotFilmRequest } from "../../shared/bookShotFilm";
import { alternateRequestId, readSequenceRecovery } from "../services/warehouseSequenceRecovery";
import { shotFilmReceipt,renderPhotoColor } from "../services/bookShotFilm";
import { z } from "zod";
import { getStoryById } from "../repositories/stories";
import { localFeedbackInput, localFeedbackProgress, submitLocalVideoFeedback } from "../services/localVideoFeedback";
import { activityReport, reportVideoFeedbackActivity } from "../services/videoFeedbackActivity";
import { storedFeedbackActivity } from "../../shared/videoFeedbackActivity";
import { protectedProcedure, router } from "../_core/trpc";
import { warehouseVideoSequenceInput, warehouseCueOpeningInput } from "../../shared/warehouseVideoSequence";
import { quoteCueOpening, submitCueOpening } from "../services/warehouseCueOpening";
import { refreshVideoTakeStatus } from "../services/videoJobs";
import { cleanVideoOpening } from "../services/cleanVideoOpening";
import { cutVideoWord, persistWordCutReply, wordCutInput } from "../services/videoWordTiming";
import { saveReviewedTake } from "../services/saveReviewedTake";
import { placeFirstReviewTake } from "../services/placeFirstReviewTake";
import { replacePrimaryTake } from "../repositories/replacePrimaryTake";
import { withVisualEditServiceLock } from "../services/visualClipEditing";
import {
  quoteWarehouseVideoSequence,
  planBookVideoSelection,
  reviewBookSequenceMotion,
  submitWarehouseVideoSequence,
  findWarehouseVideoSequence,
} from "../services/warehouseVideoSequence";

function canStartSequence(input: { motionProfile?: string; bookCut?: { fromSelection?: boolean; onlySegment?: number; edit?: { keepFromTakeId?: number } } }) {
  return !input.motionProfile || Boolean(input.bookCut?.fromSelection && input.bookCut.onlySegment && input.bookCut.edit?.keepFromTakeId);
}

const reviewPlacementInput = z.object({
    storyId:z.number().int().positive(), stableShotId:z.string().min(1).max(128),
    takeId:z.number().int().positive(), expectedTakeId:z.number().int().positive().nullable(), expectedVersion:z.number().int().nonnegative(),
  });

export const warehouseVideoSequenceRouter = router({
  recovery: protectedProcedure.input(z.object({ storyId:z.number().int().positive(), takeId:z.number().int().positive() }))
    .query(async ({ctx,input})=>{
      const {parent, meta, cut, segments, canOfferWan, coverageInput} = await readSequenceRecovery(input.storyId,input.takeId,ctx.user.id);
      const alternateId = alternateRequestId(parent.id);
      const replacement = cut.sameSceneShot && !cut.fallbackFromTakeId
        ? await findWarehouseVideoSequence(input.storyId, alternateId, ctx.user.id) : null;
      return {status:parent.status, requestId:typeof meta.requestId==="string" ? meta.requestId : null,
        totalCny:typeof meta.estimatedCny==="number" ? meta.estimatedCny : null,
        fingerprint:typeof meta.fingerprint==="string" ? meta.fingerprint : null,
        segments:segments.map(({id,index,seconds,cost,state})=>({id,index,seconds,cost,state})),
        errorMessage:parent.errorMessage, coverageInput, canOfferWan, alternateId, replacementId:replacement?.id ?? null};
    }),
  shotFilmPlan: protectedProcedure.input(shotFilmRequest.extend({since:z.number().nonnegative().optional()}))
    .query(({ctx,input})=>shotFilmReceipt(input,ctx.user.id,input.since ?? 0)),
  renderPhotoColor: protectedProcedure.input(shotFilmRequest.extend({fingerprint:z.string().length(64)}))
    .mutation(({ctx,input})=>renderPhotoColor(input,ctx.user.id,input.fingerprint)),
  reviewMotion: protectedProcedure.input(z.object({storyId:z.number().int().positive(),takeId:z.number().int().positive()}))
    .query(({ctx,input})=>reviewBookSequenceMotion(input.storyId,input.takeId,ctx.user.id)),
  localFeedback: protectedProcedure.input(localFeedbackInput).mutation(({ctx,input}) => submitLocalVideoFeedback(ctx.user.id,input)),
  cutWordTiming: protectedProcedure.input(wordCutInput).mutation(async ({ctx,input}) => {
    const result = await withVisualEditServiceLock(input.storyId, ctx.user.id, () => cutVideoWord(input, ctx.user.id))
      .catch((error: unknown) => ({ takeId: null, reply: "剪辑未完成。" + (error instanceof Error ? error.message : "请查看当前时间线。") }));
    const saved = await persistWordCutReply(input, ctx.user.id, result.reply).catch(() => false);
    return saved ? result : { ...result, reply: result.reply + " 聊天记录仍待保存。" };
  }),
  reportFeedbackActivity: protectedProcedure.input(activityReport)
    .mutation(({ctx,input}) => reportVideoFeedbackActivity(ctx.user.id, input)),
  feedbackActivity: protectedProcedure
    .input(z.object({storyId:z.number().int().positive(), id:z.string().startsWith("video-feedback-activity:").max(160)}))
    .query(async ({ctx,input}) => {
      const live = localFeedbackProgress(ctx.user.id, input.storyId, input.id);
      if (live) return live;
      const story = await getStoryById(input.storyId, ctx.user.id);
      return storedFeedbackActivity(story?.body, input.id);
    }),
  quoteOpening: protectedProcedure.input(warehouseCueOpeningInput)
    .mutation(({ctx,input})=>quoteCueOpening(input,ctx.user.id)),
  submitOpening: protectedProcedure.input(warehouseCueOpeningInput.extend({
    requestId:z.string().uuid(), fingerprint:z.string().length(64),
    costConfirmation:z.object({accepted:z.literal(true),estimatedCny:z.number().nonnegative()}),
  })).mutation(({ctx,input})=>submitCueOpening({...input,confirmedCny:input.costConfirmation.estimatedCny},ctx.user.id)),
  saveReviewedTake: protectedProcedure.input(reviewPlacementInput).mutation(({ctx,input}) =>
    withVisualEditServiceLock(input.storyId, ctx.user.id, () => saveReviewedTake({ ...input, userId: ctx.user.id }))),
  replacePrimary: protectedProcedure.input(reviewPlacementInput).mutation(async ({ctx,input}) => {
    await withVisualEditServiceLock(input.storyId, ctx.user.id, () =>
      input.expectedTakeId === null
        ? placeFirstReviewTake({ ...input, userId: ctx.user.id })
        : replacePrimaryTake({ ...input, expectedTakeId: input.expectedTakeId, userId: ctx.user.id })
    );
    return {takeId:input.takeId};
  }),
  cleanOpening: protectedProcedure
    .input(warehouseVideoSequenceInput.pick({storyId:true,stableShotId:true}))
    .mutation(({ctx,input})=>cleanVideoOpening({...input,userId:ctx.user.id})),
  status: protectedProcedure
    .input(
      z.object({
        storyId: z.number().int().positive(),
        requestId: z.string().uuid(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const take = await findWarehouseVideoSequence(input.storyId,input.requestId,ctx.user.id);
      if (take && ["submitted","processing"].includes(take.status) && (take.parameterSnapshot as {kind?:string})?.kind === "chat-cue-opening") {
        const result = await refreshVideoTakeStatus(take.id,ctx.user.id);
        if (result.status === "ok") return {take:result.take};
      }
      return {take};
    }),
  planBookSelection: protectedProcedure.input(z.object({
    storyId:z.number().int().positive(),imageIds:z.array(z.number().int().positive()).min(2).max(5),
    stableShotId:z.string().regex(/^book:[1-9]\d*:[a-f0-9]{32}$/u).optional(),
  })).query(({ctx,input})=>planBookVideoSelection(input.storyId,input.imageIds,ctx.user.id,{stableShotId:input.stableShotId})),
  quote: protectedProcedure
    .input(warehouseVideoSequenceInput.refine(canStartSequence,
      "整镜方案请使用 Vidu，换模型可用于已选定的单段。"))
    .mutation(({ ctx, input }) =>
      quoteWarehouseVideoSequence(input, ctx.user.id),
    ),
  submit: protectedProcedure
    .input(
      warehouseVideoSequenceInput.extend({
        requestId: z.string().uuid(),
        fingerprint: z.string().length(64),
        onlyUnsentTakeId: z.number().int().positive().optional(),
        planRoot: z.string().uuid().optional(),
        costConfirmation: z.object({
          accepted: z.literal(true),
          estimatedCny: z.number().nonnegative(),
        }),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (!canStartSequence(input) &&
          !await findWarehouseVideoSequence(input.storyId, input.requestId, ctx.user.id)) {
        throw new Error("整镜方案请使用 Vidu，换模型可用于已选定的单段。");
      }
      const take = await submitWarehouseVideoSequence(
        { ...input, confirmedCny: input.costConfirmation.estimatedCny },
        ctx.user.id,
      );
      return {
        status: "ok" as const,
        take,
        takeId: take.id,
        videoStatus: take.status,
        videoUrl: take.videoUrl,
      };
    }),
});
