import { resolveVideoExportAspectRatio } from "../services/videoExport";
import { quoteShotSound, placeShotSound } from "../services/bookShotSound";
import { shotSoundKind, shotSoundSettings } from "../../shared/bookShotSound";
import { getStoryMaterialState } from "../services/storyMaterials";
import { decideVideoRenderStrategy } from "../../shared/videoMotionPolicy";
import { wholeBookSoundSchema, narrationSegments } from "../../shared/bookSound";
import { translateBookModule } from "../services/bookModuleTranslation";
import { generateBookImageComposition, readBookImageComposition, readCompositionRetryBasis, refreshBookImageComposition, listBookImageCompositions } from '../services/bookImageComposition';
import { writingModuleTexts } from "../../shared/bookWritingStyle";
import { imageFailureDescription } from "../../shared/imageFailureDescription";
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
import { adoptedVideoContext, readBookAdoptedExamples } from "../services/bookAdoptedExamples";
import { quoteBookVideoRetry, submitBookVideoRetry } from "../services/bookVideoRetry";
import { getStoryImageAssets } from "../services/imageAssets";
import { getChapter, listChapters } from "../repositories/chapters";
import { manuscriptKindSchema } from "../../shared/bookWorkflow";
import { getStoryGeneratedImages } from "../repositories/images";
import { getImageTaskStore } from "../repositories/imageGenerationTasks";
import { moduleImageTasks } from "../repositories/bookModuleImageTasks";
import { jsonRecord } from "../repositories/storyValues";
import type { Task as StoryboardImageTask } from "../services/storyboardImageTask";
import { getStoryById } from "../repositories/stories";
import { bookModuleEmotion } from "../services/creationEmotion";
import { storyboardEmotionBrief } from "../../shared/creationEmotion";
import { bookImageEditHistory, historicalBookImageFeedback } from "../../shared/bookImageFeedback";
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
async function videoTerms(scope: {storyId:number; chapterId:number; moduleId:string; candidateClip?:true}, userId:number, imageId:number, prompt:string, seconds:number|undefined, chapter: { version: number; blocks: BookShotChapter["blocks"] }, assets?: ImageAsset[]) {
  const cut = !scope.candidateClip && inspectBookPictureCut(prompt, chapter.blocks, scope.moduleId);
  let pictureCut: BookPictureCutPlan | undefined;
  if (cut) {
    if (seconds === undefined) return { status: "blocked", videoIssue: "请先确认视频总时长，再预览双图切换。" } as const;
    const planned = planBookPictureCut({ ...scope, userId, imageId, cut, prompt, durationSec: seconds,
      assets: assets ?? await getStoryImageAssets(scope.storyId, userId) });
    if ("issue" in planned) return { status: "blocked", videoIssue: planned.issue } as const;
    pictureCut = planned.plan;
  }
  const video = pictureCut ? { durationSec: seconds!, renderMode: undefined, motion: "low" as const, estimatedCny: 0 } : bookVideoQuote(prompt,seconds);
  const storyLook=prompt && !pictureCut && video.estimatedCny>0 ? adoptedVideoContext(await readBookAdoptedExamples({...scope,userId,imageId},prompt,{assets}),imageId) : "";
  if (seconds===undefined) return {status: "ready" as const,...video,aspectRatio:undefined,quoteFingerprint:undefined,pictureCut,storyLook};
  const material=await getStoryMaterialState(scope.storyId,userId);
  if (!material) throw new TRPCError({code:"NOT_FOUND",message:"无法读取本片画幅。"});
  const aspectRatio=resolveVideoExportAspectRatio(material);
  const quoteFingerprint=createHash("sha256").update(JSON.stringify([userId,scope.storyId,scope.chapterId,scope.moduleId,chapter.version,
    imageId,prompt.trim(),seconds,video.renderMode,video.motion,video.estimatedCny,aspectRatio,
    ...(scope.candidateClip ? ["single-candidate"] : []), ...(pictureCut ? [bookPictureCutModel, pictureCut] : []),...(storyLook ? [storyLook] : [])])).digest("hex");
  return {status: "ready" as const,...video,aspectRatio,quoteFingerprint,pictureCut,storyLook};
}
import { shotPictureHistory } from "../services/bookModuleImageRecovery";

export const bookMediaRouter = router({
  quoteShotSound: protectedProcedure.input(target.extend({kind: shotSoundKind, edits: shotSoundSettings})).mutation(({ctx, input}) =>
    quoteShotSound({...input, userId: ctx.user.id})),
  placeShotSound: protectedProcedure.input(z.object({storyId: z.number().int().positive(), assetId: z.number().int().positive()}))
    .mutation(({ctx, input}) => placeShotSound({storyId: input.storyId, userId: ctx.user.id}, input.assetId)),
  quoteVideoRetry: protectedProcedure.input(z.object({ storyId: z.number().int().positive(), takeId: z.number().int().positive() }))
    .query(({ ctx, input }) => quoteBookVideoRetry(input, ctx.user.id)),
  submitVideoRetry: protectedProcedure.input(z.object({ storyId: z.number().int().positive(), takeId: z.number().int().positive(),
    fingerprint: z.string().length(64), estimatedCny: z.number().nonnegative(), accepted: z.literal(true) }))
    .mutation(async ({ ctx, input }) => ({ take: await submitBookVideoRetry(input, ctx.user.id) })),
  pictureHistory: protectedProcedure.input(target.extend({moduleId:z.string().min(1).max(240),accountId:z.number().int().positive()})).query(({ctx,input})=>{
    if (input.accountId !== ctx.user.id) throw new TRPCError({code:"NOT_FOUND"});
    return shotPictureHistory({...input,userId:ctx.user.id});
  }),
  imageEditHistory: protectedProcedure.input(z.object({
    storyId: z.number().int().positive(),
    imageId: z.number().int().positive(),
    accountId: z.number().int().positive(),
  })).query(async ({ ctx, input }) => {
    if (input.accountId !== ctx.user.id) throw new TRPCError({ code: "NOT_FOUND" });
    const story = await getStoryById(input.storyId, ctx.user.id);
    if (!story) throw new TRPCError({ code: "NOT_FOUND" });
    const images = (await getStoryGeneratedImages(input.storyId, ctx.user.id))
      .filter(image => image.storyId === input.storyId && image.userId === ctx.user.id);
    if (!images.some(image => image.id === input.imageId)) throw new TRPCError({ code: "NOT_FOUND" });
    const tasks = jsonRecord(story.body).storyboardImageTasks;
    const gradeNotes = new Map<number, string>();
    for (const task of Array.isArray(tasks) ? tasks : []) {
      const grade = task?.meta?.localGrade;
      if (!task?.meta?.detached || task.status !== "succeeded" || task.result?.status !== "ok" ||
          !grade || !Number.isSafeInteger(grade.sourceImageId)) continue;
      const detail=grade.mode==="luminance" ? `本地调色，整体明暗参考图片 #${grade.sourceImageId}。` :
        (grade.mode==="tone" || grade.mode==="ink") && Array.isArray(grade.referenceImageIds) ? `${grade.mode==="ink" ? "本地画风匹配" : "本地调色"}，原图 #${grade.targetImageId}，${grade.mode==="ink" ? "笔触和色调" : "色调"}参考 ${grade.referenceImageIds.map((id:number)=>"#"+id).join("、")}。` : undefined;
      if (!detail) continue;
      for (const candidate of task.result.candidates ?? []) {
        gradeNotes.set(candidate.imageId, detail);
      }
    }
    return bookImageEditHistory(images, input.imageId).map(edit => ({
      ...edit, instruction: edit.instruction ?? gradeNotes.get(edit.imageId) ?? null,
    }));
  }),
  feedbackHistory: protectedProcedure.input(z.object({storyId:z.number().int().positive(),manuscriptKind:manuscriptKindSchema.optional()})).query(async ({ctx,input})=>{
    const story = await getStoryById(input.storyId, ctx.user.id);
    if (!story) throw new TRPCError({code:"NOT_FOUND"});
    const [images, stored, chapters] = await Promise.all([
      getStoryGeneratedImages(input.storyId,ctx.user.id),
      getImageTaskStore().then(store => store.listBookResults(ctx.user.id, input.storyId)),
      input.manuscriptKind ? listChapters(input.storyId,ctx.user.id,input.manuscriptKind) : undefined,
    ]);
    const messages=images.flatMap(image=>{
      if (image.userId!==ctx.user.id || image.generationType!=="inpaint" || image.shotNo!=null || !image.prompt) return [];
      const content=historicalBookImageFeedback(image.prompt);
      return content ? [{id:"book-image-history:"+image.id,role:"user" as const,content,timestamp:new Date(image.createdAt).getTime()}] : [];
    });
    const archive = new Map(images.filter(image => image.storyId === input.storyId && image.userId === ctx.user.id &&
      image.imageUrl).map(image => [image.id, image]));
    const body = jsonRecord(story.body);
    const chatTasks: StoryboardImageTask[] = Array.isArray(body.storyboardImageTasks) ? body.storyboardImageTasks : [];
    const chapterIds = chapters && new Set(chapters.map(c=>c.id));
    const moduleTasks = moduleImageTasks(body).filter(t=>!chapterIds || chapterIds.has(t.chapterId));
    const failedFrames = moduleTasks.flatMap(task => {
      if (task.status !== "failed" || !task.creation || !task.createdAt) return [];
      const {description, adjustment} = task.creation;
      return [{id:"book-frame-failure:"+task.id,liveId:`book-render:${input.storyId}:${task.requestId}`,role:"assistant" as const,timestamp:task.createdAt,
        content:[`${task.provider === "midjourney" ? "Midjourney" : "GPT Image"} ${input.manuscriptKind==='text'?'正文插图生成失败':'分镜出图失败'}`, description,
          adjustment && "修改要求：" + adjustment, imageFailureDescription(task.error) ?? task.error].filter(Boolean).join("\n")}];
    });
    const groups = [
      ...moduleTasks.filter(task => task.status === "succeeded").map(task => task.candidates),
      ...stored.filter(t=>!chapterIds || t.chapterId!=null && chapterIds.has(t.chapterId)).map(task => task.candidates),
      ...chatTasks.flatMap(task => task?.status === "succeeded" && task.meta?.detached &&
        task.shotIdentity === "book-chat:" + task.requestId && task.result?.status === "ok"
        ? [task.result.candidates] : []),
      ...images.filter(image => image.parentImageId && archive.has(image.parentImageId) &&
        image.generationType === "inpaint" && image.shotNo == null && image.prompt &&
        historicalBookImageFeedback(image.prompt)).map(image => [{ imageId:image.id }]),
    ];
    const seen = new Set<number>();
    const results = groups.flatMap(group => {
      const rows = (group ?? []).flatMap(candidate => {
        const row = archive.get(candidate.imageId);
        if (!row || seen.has(row.id)) return [];
        seen.add(row.id);
        return [row];
      });
      return rows.length ? [{id: "book-result:" + rows.map(row => row.id).join("-"),
        timestamp: Math.max(...rows.map(row => new Date(row.createdAt).getTime())),
        images: rows.map(row => ({imageId: row.id, imageUrl: row.imageUrl}))}] : [];
    }).sort((a, b) => a.timestamp - b.timestamp);
    return {storyId:input.storyId,accountId:ctx.user.id,messages:[...messages,...failedFrames],results};
  }),
  compositionHistory: protectedProcedure.input(z.object({storyId:z.number().int().positive()})).query(({ctx,input})=>listBookImageCompositions({...input,userId:ctx.user.id})),
  composition: protectedProcedure.input(compositionTarget).query(({ ctx, input }) => readBookImageComposition({ ...input, userId: ctx.user.id })),
  compositionRetryBasis: protectedProcedure.input(z.object({storyId:z.number().int().positive(), id:z.string().uuid()}))
    .query(({ctx,input}) => readCompositionRetryBasis({...input,userId:ctx.user.id})),
  refreshComposition: protectedProcedure.input(compositionTarget.extend({taskId:z.string().uuid().optional()})).mutation(({ ctx, input }) => refreshBookImageComposition({ ...input, userId: ctx.user.id })),
  generateComposition: protectedProcedure.input(compositionTarget.extend({
    retryFromId:z.string().uuid().optional(), mjGateway:z.enum(['302','legnext']).optional(), withoutImages:z.boolean().optional(), expectedChapterVersion:z.number().int().positive().optional(),
    provider: z.enum(["gpt-image", "midjourney"]).default("gpt-image"),
    sources: z.array(z.object({ id: z.string().min(1).max(100), text: z.string().max(30000) })).min(1).max(200),
    articleContext: z.array(z.object({ id: z.string().min(1).max(100), text: z.string().max(30000) })).max(200).optional(),
    sceneMaxCny: z.number().positive().optional(),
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
  resolve: protectedProcedure.input(target.extend({durationSec:durationInput,videoPrompt:z.string().max(2000).optional(),candidateImageId:z.number().int().positive().optional()})).query(async ({ ctx, input }) => {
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
    const asset = input.candidateImageId ? assets.find(item => item.id === input.candidateImageId && item.userId === ctx.user.id &&
      item.storyId === input.storyId && item.availability !== "missing" && item.status !== "rejected") :
      media && assets.find(item => item.imageUrl === media.url && item.availability !== "missing");
    if (input.candidateImageId && (!asset || !await bookMediaTargetIsCurrent({...input,userId:ctx.user.id,imageId:asset.id,candidateClip:true})))
      throw new TRPCError({code:"CONFLICT",message:"所选成图或图位已变化，请重新选择。"});
    if (!asset) return { image: null, videoCost: null };
    const story = await getStoryById(input.storyId, ctx.user.id);
    const brief = storyboardEmotionBrief(bookModuleEmotion(story?.body, input.chapterId, [input.moduleId]));
    const motionCues = brief?.at(-1)?.beats.flatMap(beat =>
      beat.suggestions.video ? [{ text: beat.text, motion: beat.suggestions.video }] : []);

    const video = await videoTerms({...input, candidateClip:input.candidateImageId ? true : undefined},ctx.user.id,asset.id,input.videoPrompt ?? "",input.durationSec,chapter,assets);
    const quote = video.status === "ready" ? video : undefined;
    return {
      image: { id: asset.id, url: asset.imageUrl, noteOwnerId: ctx.user.id,
        editNote: asset.storyId === input.storyId && asset.userId === ctx.user.id && asset.generationType === "initial" &&
          asset.rawShotNo == null && asset.prompt && asset.prompt.length <= 2000 ? asset.prompt : null },
      ...(motionCues?.length ? { motionCues } : {}),
      videoCost: quote?.estimatedCny ?? null,
      ...(quote?.storyLook && {storyLook:quote.storyLook}),
      videoIssue: video.status === "blocked" ? video.videoIssue : undefined,
      videoCutPreview: quote?.pictureCut && { atSec: quote.pictureCut.atSec, secondImageId: quote.pictureCut.secondImage.id },
      videoDurationSec: quote?.durationSec, videoQuoteFingerprint:quote?.quoteFingerprint, videoAspectRatio:quote?.aspectRatio,
    };
  }),
  latestVideo: protectedProcedure
    .input(target.extend({ imageId: z.number().int().positive(), candidateClip:z.literal(true).optional(), candidateQuote:z.string().length(64).optional(), pictureCutQuote: z.string().length(64).optional(), localCutHistory: z.literal(true).optional() }))
    .query(async ({ ctx, input }) => {
      if (!(await bookMediaTargetIsCurrent({ ...input, userId: ctx.user.id })))
        return null;
      return (
        (await getStoryVideoTakes(input.storyId, ctx.user.id)).find(
          take =>
            take.stableShotId ===
              videoIdentity(input.chapterId, input.moduleId) &&
            take.sourceImageId === input.imageId && (!input.candidateClip || (take.parameterSnapshot as {rerenderRequestId?:string}|null)?.rerenderRequestId === "book-clip:" + input.candidateQuote) &&
            (input.localCutHistory ? take.model === bookPictureCutModel && take.status === "available" && Boolean(take.videoUrl) :
              input.pictureCutQuote ? take.model === bookPictureCutModel &&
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
        candidateClip: z.literal(true).optional(),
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
      if (input.candidateClip && (!input.durationSec || !quoteFingerprint || input.operationToken!=="book-clip:"+quoteFingerprint))
        throw new TRPCError({code:"PRECONDITION_FAILED",message:"请重新核对单图视频的时长和报价。"});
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
          bookTarget: { chapterId: input.chapterId, moduleId: input.moduleId, ...(input.candidateClip ? {candidateClip:true} : {}) },
          imageId: input.imageId,
          prompt: input.prompt,
          bookStoryLook:terms.storyLook,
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
