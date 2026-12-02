import { resolveVideoExportAspectRatio } from "../services/videoExport";
import { getStoryMaterialState } from "../services/storyMaterials";
import { decideVideoRenderStrategy } from "../../shared/videoMotionPolicy";
import { wholeBookSoundSchema, narrationSegments } from "../../shared/bookSound";
import { translateBookModule } from "../services/bookModuleTranslation";
import { generateBookImageComposition, readBookImageComposition, refreshBookImageComposition, listBookImageCompositions } from '../services/bookImageComposition';
import { writingModuleTexts } from "../../shared/bookWritingStyle";
import type { BookShotChapter } from "../../shared/bookShotDocument";
import type { ImageAsset } from "../../shared/imageAsset";
import { quoteStoryNarration } from "../services/storyNarration";
import { insertMemoryCard } from "../repositories/memoryCards";
import { randomUUID } from "node:crypto";
import { resolveBookModuleSource, describeBookModule } from "../services/bookModuleSource";
import { shotVideoPriceProfile } from "../../shared/shotDirector";
import { createHash } from "node:crypto";
import { getStoryVideoTakes } from "../repositories/videos";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { protectedProcedure, router } from "../_core/trpc";
import { bookMediaTargetIsCurrent } from "../services/bookMediaTarget";
import { getStoryImageAssets } from "../services/imageAssets";
import { getChapter } from "../repositories/chapters";
import { getStoryGeneratedImages } from "../repositories/images";
import { getStoryById } from "../repositories/stories";
import { bookModuleEmotion } from "../services/creationEmotion";
import { storyboardEmotionBrief } from "../../shared/creationEmotion";
import { historicalBookImageFeedback } from "../../shared/bookImageFeedback";
import { readBookImage } from "../../shared/bookImageBlock";
import { estimateShotVideoCost } from "../../shared/shotDirector";
import { getShotVideoProviderStatus } from "../services/videoGen";
import { startShotVideoJob } from "../services/videoJobs";
import { bookPictureCutModel, inspectBookPictureCut, planBookPictureCut, type BookPictureCutPlan } from "../services/bookPictureCutPreview";
import { createLocalMotionVideoTake } from "../services/localMotionVideo";

const target = z.object({
  storyId: z.number().int().positive(),
  chapterId: z.number().int().positive(),
  moduleId: z.string().min(1).max(100),
});
const videoIdentity = (chapterId: number, moduleId: string) =>
  `book:${chapterId}:${createHash("sha256").update(moduleId).digest("hex").slice(0, 32)}`;
const compositionTarget = z.object({ storyId: z.number().int().positive(), chapterId: z.number().int().positive(), moduleIds: z.array(z.string().min(1).max(100)).min(1).max(200) });
const durationInput = z.number().int().min(1).max(10).optional();
function bookVideoQuote(prompt: string | undefined, seconds: number | undefined) {
  const durationSec = seconds ?? 5;
  const renderMode = durationSec !== 5 ? "economy" as const : undefined;
  const provider = getShotVideoProviderStatus(renderMode);
  const local = seconds !== undefined && prompt && decideVideoRenderStrategy({ videoPrompt: prompt }).strategy === "local-transform";
  const estimatedCny = local ? 0 : estimateShotVideoCost({
    durationSec, motion: provider.motion, priceProfile: renderMode ? "vidu-economy" : shotVideoPriceProfile(provider.submitPath),
  }).estimatedCny;
  return { durationSec, renderMode, motion: provider.motion, estimatedCny };
}
async function videoTerms(scope: {storyId:number; chapterId:number; moduleId:string}, userId:number, imageId:number, prompt:string, seconds:number|undefined, chapter: { version: number; blocks: BookShotChapter["blocks"] }, assets?: ImageAsset[]) {
  const cut = inspectBookPictureCut(prompt, chapter.blocks, scope.moduleId);
  let pictureCut: BookPictureCutPlan | undefined;
  if (cut) {
    if (seconds === undefined) return { status: "blocked", videoIssue: "请先确认视频总时长，再预览双图切换。" } as const;
    const planned = planBookPictureCut({ ...scope, userId, imageId, cut, prompt, durationSec: seconds,
      assets: assets ?? await getStoryImageAssets(scope.storyId, userId) });
    if ("issue" in planned) return { status: "blocked", videoIssue: planned.issue } as const;
    pictureCut = planned.plan;
  }
  const video = pictureCut ? { durationSec: seconds!, renderMode: undefined, motion: "low" as const, estimatedCny: 0 } : bookVideoQuote(prompt,seconds);
  if (seconds===undefined) return {status: "ready" as const,...video,aspectRatio:undefined,quoteFingerprint:undefined,pictureCut};
  const material=await getStoryMaterialState(scope.storyId,userId);
  if (!material) throw new TRPCError({code:"NOT_FOUND",message:"无法读取本片画幅。"});
  const aspectRatio=resolveVideoExportAspectRatio(material);
  const quoteFingerprint=createHash("sha256").update(JSON.stringify([userId,scope.storyId,scope.chapterId,scope.moduleId,chapter.version,
    imageId,prompt.trim(),seconds,video.renderMode,video.motion,video.estimatedCny,aspectRatio,
    ...(pictureCut ? [bookPictureCutModel, pictureCut] : [])])).digest("hex");
  return {status: "ready" as const,...video,aspectRatio,quoteFingerprint,pictureCut};
}
import { shotPictureHistory } from "../services/bookModuleImageRecovery";

export const bookMediaRouter = router({
  pictureHistory: protectedProcedure.input(target.extend({moduleId:z.string().min(1).max(240),accountId:z.number().int().positive()})).query(({ctx,input})=>{
    if (input.accountId !== ctx.user.id) throw new TRPCError({code:"NOT_FOUND"});
    return shotPictureHistory({...input,userId:ctx.user.id});
  }),
  feedbackHistory: protectedProcedure.input(z.object({storyId:z.number().int().positive()})).query(async ({ctx,input})=>{
    if (!await getStoryById(input.storyId,ctx.user.id)) throw new TRPCError({code:"NOT_FOUND"});
    const images=await getStoryGeneratedImages(input.storyId,ctx.user.id);
    const messages=images.flatMap(image=>{
      if (image.userId!==ctx.user.id || image.generationType!=="inpaint" || image.shotNo!=null || !image.prompt) return [];
      const content=historicalBookImageFeedback(image.prompt);
      return content ? [{id:"book-image-history:"+image.id,role:"user" as const,content,timestamp:new Date(image.createdAt).getTime()}] : [];
    });
    return {storyId:input.storyId,accountId:ctx.user.id,messages};
  }),
  compositionHistory: protectedProcedure.input(z.object({storyId:z.number().int().positive()})).query(({ctx,input})=>listBookImageCompositions({...input,userId:ctx.user.id})),
  composition: protectedProcedure.input(compositionTarget).query(({ ctx, input }) => readBookImageComposition({ ...input, userId: ctx.user.id })),
  refreshComposition: protectedProcedure.input(compositionTarget).mutation(({ ctx, input }) => refreshBookImageComposition({ ...input, userId: ctx.user.id })),
  generateComposition: protectedProcedure.input(compositionTarget.extend({
    sources: z.array(z.object({ id: z.string().min(1).max(100), text: z.string().max(30000) })).min(1).max(200),
    instruction: z.string().trim().max(4000), previousTaskId: z.string().uuid().nullable(),
    estimatedCny: z.number().positive(), accepted: z.literal(true),
  })).mutation(({ ctx, input }) => generateBookImageComposition({ ...input, userId: ctx.user.id })),
  translate: protectedProcedure.input(target.extend({ targetLanguage: z.enum(["en", "zh"]), expectedText: z.string().min(1).max(200000) })).mutation(async ({ctx,input}) => {
    const result = await translateBookModule({...input,userId:ctx.user.id});
    const card = await insertMemoryCard(ctx.user.id,{id:randomUUID(),title:input.targetLanguage === "en" ? "英文译文" : "中文译文",content:result.text,kind:"thought",origin:"assistant",sourceStoryId:input.storyId});
    return {...result,cardId:card.id};
  }),
  wholeSoundSource: protectedProcedure.input(target.extend({ wholeBook: wholeBookSoundSchema })).query(async ({ ctx, input }) => {
    const source = await resolveBookModuleSource({ ...input, userId: ctx.user.id });
    return { text: source.source, fingerprint: source.fingerprint, segments: narrationSegments(source.source) };
  }),
  quoteNarration: protectedProcedure.input(target.extend({
    shotSpeech:z.literal(true).optional(),
    wholeBook: wholeBookSoundSchema.optional(),
    moduleIds:z.array(z.string().min(1).max(100)).min(2).max(50).optional(),
    voiceGender: z.enum(["female", "male"]).default("female"),
  })).mutation(({ctx,input})=>quoteStoryNarration({storyId:input.storyId,userId:ctx.user.id,voiceGender:input.voiceGender,subtitleCueId:input.wholeBook ? `whole-book:${input.storyId}:${input.wholeBook.kind}:${input.wholeBook.segment ?? 0}` : videoIdentity(input.chapterId,input.moduleId),bookTarget:{chapterId:input.chapterId,moduleId:input.moduleId,...(input.shotSpeech ? {shotSpeech:true} : {}),...(input.wholeBook ? { wholeBook: input.wholeBook } : {}),...(input.moduleIds ? {moduleIds:input.moduleIds} : {})}})),
  describe: protectedProcedure.input(target.extend({moduleIds:z.array(z.string().min(1).max(100)).min(2).max(50).optional()})).mutation(async ({ctx,input}) => {
    const source = await resolveBookModuleSource({...input,userId:ctx.user.id});
    const text = await describeBookModule(source);
    const card = await insertMemoryCard(ctx.user.id,{id:randomUUID(),title:"图片生成的文字",content:text,kind:"thought",origin:"assistant",sourceStoryId:input.storyId});
    return {text, fingerprint:source.fingerprint,cardId:card.id};
  }),
  resolve: protectedProcedure.input(target.extend({durationSec:durationInput,videoPrompt:z.string().max(2000).optional()})).query(async ({ ctx, input }) => {
    const chapter = await getChapter(input.chapterId, ctx.user.id);
    if (!chapter || chapter.storyId !== input.storyId)
      throw new TRPCError({ code: "NOT_FOUND" });
    const index =
      chapter.blocks.writingStyle?.findIndex(
        block => block.id === input.moduleId
      ) ?? -1;
    const media =
      index < 0
        ? null
        : readBookImage(writingModuleTexts(chapter.blocks.body,chapter.blocks.writingStyle)[index] ?? "");
    const assets = await getStoryImageAssets(input.storyId, ctx.user.id);
    const asset =
      media &&
      assets.find(
        item => item.imageUrl === media.url && item.availability !== "missing"
      );
    if (!asset) return { image: null, videoCost: null };
    const story = await getStoryById(input.storyId, ctx.user.id);
    const brief = storyboardEmotionBrief(bookModuleEmotion(story?.body, input.chapterId, [input.moduleId]));
    const motionCues = brief?.at(-1)?.beats.flatMap(beat =>
      beat.suggestions.video ? [{ text: beat.text, motion: beat.suggestions.video }] : []);

    const video = await videoTerms(input,ctx.user.id,asset.id,input.videoPrompt ?? "",input.durationSec,chapter,assets);
    const quote = video.status === "ready" ? video : undefined;
    return {
      image: { id: asset.id, url: asset.imageUrl, noteOwnerId: ctx.user.id,
        editNote: asset.storyId === input.storyId && asset.userId === ctx.user.id && asset.generationType === "initial" &&
          asset.rawShotNo == null && asset.prompt && asset.prompt.length <= 2000 ? asset.prompt : null },
      ...(motionCues?.length ? { motionCues } : {}),
      videoCost: quote?.estimatedCny ?? null,
      videoIssue: video.status === "blocked" ? video.videoIssue : undefined,
      videoCutPreview: quote?.pictureCut && { atSec: quote.pictureCut.atSec, secondImageId: quote.pictureCut.secondImage.id },
      videoDurationSec: quote?.durationSec, videoQuoteFingerprint:quote?.quoteFingerprint, videoAspectRatio:quote?.aspectRatio,
    };
  }),
  latestVideo: protectedProcedure
    .input(target.extend({ imageId: z.number().int().positive(), pictureCutQuote: z.string().length(64).optional() }))
    .query(async ({ ctx, input }) => {
      if (!(await bookMediaTargetIsCurrent({ ...input, userId: ctx.user.id })))
        return null;
      return (
        (await getStoryVideoTakes(input.storyId, ctx.user.id)).find(
          take =>
            take.stableShotId ===
              videoIdentity(input.chapterId, input.moduleId) &&
            take.sourceImageId === input.imageId &&
            (input.pictureCutQuote ? take.model === bookPictureCutModel &&
              (take.parameterSnapshot as { quoteFingerprint?: string } | null)?.quoteFingerprint === input.pictureCutQuote :
              take.model !== bookPictureCutModel)
        ) ?? null
      );
    }),
  video: protectedProcedure
    .input(
      target.extend({
        imageId: z.number().int().positive(),
        prompt: z.string().trim().min(1).max(2000),
        durationSec: durationInput,
        quoteFingerprint:z.string().length(64).optional(),
        pictureCutPreview: z.literal(true).optional(),
        operationToken: z.string().min(8).max(128),
        estimatedCny: z.number().nonnegative(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (!(await bookMediaTargetIsCurrent({ ...input, userId: ctx.user.id })))
        throw new TRPCError({
          code: "CONFLICT",
          message: "这张图片已变化，请重新点选",
        });
      const chapter = await getChapter(input.chapterId,ctx.user.id);
      if (chapter?.storyId!==input.storyId) throw new TRPCError({code:"NOT_FOUND"});
      const terms = await videoTerms(input,ctx.user.id,input.imageId,input.prompt,input.durationSec,chapter);
      if (terms.status === "blocked") throw new TRPCError({code:"PRECONDITION_FAILED",message:terms.videoIssue});
      const {durationSec,renderMode,motion,estimatedCny:cost,aspectRatio,quoteFingerprint,pictureCut} = terms;
      if (Boolean(pictureCut) !== Boolean(input.pictureCutPreview))
        throw new TRPCError({code:"PRECONDITION_FAILED",message:"请先核对双图切换预览。"});
      if (quoteFingerprint!==input.quoteFingerprint)
        throw new TRPCError({code:"CONFLICT",message:"本镜要求或报价已变化，请重新确认。"});
      if (Math.abs(cost - input.estimatedCny) > 0.001)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "视频费用已变化，请重新确认",
        });
      if (pictureCut && quoteFingerprint) {
        return createLocalMotionVideoTake({ storyId: input.storyId, userId: ctx.user.id,
          stableShotId: videoIdentity(input.chapterId, input.moduleId), sourceImage: pictureCut.firstImage, promptCompilationId: null,
          prompt: input.prompt, durationSec, aspectRatio, rerenderRequestId: input.operationToken,
          decision: { strategy: "local-transform", reason: "按已放入分镜的两张原图和切点剪接", localMotion: null },
          pictureCut: { ...pictureCut, quoteFingerprint } });
      }
      return startShotVideoJob(
        {
          storyId: input.storyId,
          shotNo: 1,
          stableShotId: videoIdentity(input.chapterId, input.moduleId),
          bookTarget: { chapterId: input.chapterId, moduleId: input.moduleId },
          imageId: input.imageId,
          prompt: input.prompt,
          durationSec,
          aspectRatio,
          renderMode,
          motion,
          directorPromptApproved: true,
          rerenderRequestId: input.operationToken,
        },
        ctx.user.id
      );
    }),
});
