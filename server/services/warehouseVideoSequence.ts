import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { VideoTake } from "../../drizzle/schema";
import {
  BOOK_TAIL_DISSOLVE_SECONDS,
  BOOK_TAIL_PUSH_SECONDS,
  bookVideoShotId,
  revisedBookBeat,
  warehouseVideoSequenceInput,
  warehouseSequencePairs,
  type WarehouseVideoSequenceInput,
} from "../../shared/warehouseVideoSequence";
import { estimateShotVideoCost } from "../../shared/shotDirector";
import { bookMotionCost, bookMotionModels } from "../../shared/bookMotionModels";
import { VIDU_SINGLE_MODEL } from "./render/adapters/viduSingle";
import { writingModuleTexts } from "../../shared/bookWritingStyle";
import { bookPictureSlots, shotOutputSource } from "../../shared/bookShotActions";
import { answeredSeconds, readProductionSeconds } from "../../shared/bookShotProduction";
import { estimateViduQ2TransitionCny } from "../../shared/videoRenderCost";
import { withVideoVisualFidelity } from "../../shared/videoMotionPolicy";
import { describeOrigin, needsObjectOrigin } from "../../shared/videoObjectOrigin";
import { fromYuan } from "../../shared/computeMoney";
import {
  getVideoTakeById,
  findVideoTakeByIdempotencyKey,
  createVideoTakeIdempotently,
  updateVideoTake,
} from "../repositories/videos";
import { getStoryById } from "../repositories/stories";
import { getChapter } from "../repositories/chapters";
import { getStoryImageAssets, materializeImageInput } from "./imageAssets";
import {
  mediaBillingEnabled,
  mediaOperationId,
  reserveMedia,
  recordMediaResult,
  recoverVideoReceipt,
} from "./mediaComputeBilling";
import { settleOperation } from "./computeLedger";
import { buildRenderSnapshot } from "./render/snapshot";
import { submitRender, renderRefusalReason } from "./render/submitRender";
import { uploadFileToVidu } from "./videoTransition302";
import { refreshStartEndShotVideoTake } from "./startEndShotVideoWorkflow";
import { localVideoDir } from "./videoMedia";
import { probeVideoFileMetadata } from "./videoConform";
import { ENV } from "../_core/env";
import { prepareFrameReviewVideo } from "./frameReviewVideo";
import { directionFromTimeline, readVideoTimelineCues } from "./videoTimelineCues";
import { inspectBookPictureCut, planBookPictureCut } from "./bookPictureCutPreview";
import { bookShotPictures } from "./bookShotPictures";
import { renderTransitionVideoFrame } from "./videoEndpointFrames";
import { isLocalUnlimitedCompute } from "./computeAccessPolicy";

const runFile = promisify(execFile);
const record = (value: unknown): Record<string, any> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const isWarehouseVideoSequence = (take: VideoTake) =>
  record(take.parameterSnapshot).kind === "warehouse-image-sequence";

export async function readFrame(url: string, userId: number) {
  const input = await materializeImageInput(url, userId);
  const match = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    input,
  );
  if (!match) throw new Error("请先把所选图片导入本地仓库，再生成连续视频。");
  const bytes = Buffer.from(match[1], "base64");
  if (!bytes.length || bytes.length > 15 * 1024 * 1024)
    throw new Error("图片为空或超过15MB");
  const meta = await sharp(bytes).metadata();
  if (
    !meta.width ||
    !meta.height ||
    meta.width !== meta.height ||
    meta.width > 4096
  )
    throw new Error(
      "当前连续视频支持方形图片；请先确认画幅，系统不会自动裁掉画面。",
    );
  const png = await sharp(bytes).rotate().png().toBuffer();
  if (png.length >= 10 * 1024 * 1024)
    throw new Error("图片转为PNG后超过10MB，请先缩小图片。");
  return { bytes, meta, png, sourceImage: input };
}

async function readPreviousTail(tail: { takeId: number; endSec: number }, userId: number) {
  const frame = await renderTransitionVideoFrame({
    takeId:tail.takeId, userId, rangeId:null, atSec:tail.endSec, preserveAspect:true, lastFrameBefore:true,
  });
  return { path:frame.path, checksum:createHash("sha256").update(await fs.readFile(frame.path)).digest("hex") };
}

function bookSelectionBeats(prompt: string, cutAt: number | undefined, resumeAt: number | undefined, pictures: readonly string[]) {
  const notes = cutAt === undefined
    ? [prompt, ""]
    : [prompt.slice(0, cutAt).replace(/(?:时|[，,]\s*再)$/u, ""), prompt.slice(resumeAt)];
  return notes.map((note, index) => {
    const direction = note.trim().replace(/^[，。；、：\s]+|[，。；、：\s]+$/gu, "");
    const clauses = direction.split(/[，。；\n]/u).map(clause => clause.trim()).filter(Boolean);
    const follow = /^跟([^拍随，。]{1,8})走([一二两三四五六七八九十\d]+步)$/u;
    const camera = clauses.filter(clause => /机位|相机|摄影机|镜头|固定|定住|定在|先停在|推近|慢推|轻推|前推|拉远|移到|摇到|横移|左移|右移|上移|下移|向左摇|向右摇|摇摄|跟拍|跟随|俯拍|仰拍|手持|肩扛|环绕/u.test(clause) || follow.test(clause))
      .map(clause => clause.replace(follow, "沿$1的行进方向同向跟拍，跟进$2"));
    const action = /抬头|低头|抬手|摆手|挥手|伸手|收手|回头|转头|转身|站起|起身|坐下|俯身|弯腰|看向|望向|目光|停步|赶上|冲向|奔跑|跑向|步行|走|迈|抬起|放下|扶住|说话|开口|(?:抬|搬|送|推|拉|跨)(?:进|入|出|过|向)|(?:进|出)(?:门|屋)|过了?门槛|转过|消失/u;
    const performance = clauses.filter(clause => !follow.test(clause) && action.test(clause));
    const followCue = clauses.map(clause => follow.exec(clause)).find(Boolean);
    const occlusion = clauses.find(clause => /遮住画面|挡住画面|遮住镜头|挡住镜头/u.test(clause));
    const pictureAction = (pictures[index] ?? "").split(/[，。；\n]/u).filter(clause => action.test(clause)).join("，");
    const endingIndex = clauses.findIndex(clause => /^(?:最后|直到)/u.test(clause));
    return {
      direction,
      camera: camera.join("，") || "建议固定首图机位，保持原取景方向和景别",
      performance: performance.join("，") || (followCue ? `建议让画面中带动${followCue[1]}的主体沿原方向走完${followCue[2]}` :
        /静止|姿势不变|一动不动|人物不动/u.test(direction) ? direction : pictureAction.slice(0,280) || "按本段运镜和首图中已有的人物动作推进"),
      ending: index === 0
        ? occlusion ? `${occlusion}时结束本段，在遮挡处剪切` : "在切点保留本段动作到达的位置和朝向"
        : endingIndex >= 0 ? clauses.slice(endingIndex).join("，") : followCue ? `在跟进${followCue[2]}后收住，保留${followCue[1]}的新位置` : "停在本段动作完成后的实际位置和朝向",
    };
  });
}

/** A selected revision can stand in for its original slot without changing the book. */
export async function planBookVideoSelection(storyId:number, imageIds:readonly number[], userId:number,
  options: {assets?:Awaited<ReturnType<typeof getStoryImageAssets>>; stableShotId?:string} = {}) {
  if (imageIds.length !== 2 || imageIds[0] === imageIds[1]) throw Error("请选择两张不同的分镜图。");
  const [catalog, library] = await Promise.all([
    bookShotPictures({storyId,userId}), options.assets ?? getStoryImageAssets(storyId,userId),
  ]);
  const images = new Map(library.filter(image => image.storyId === storyId && image.userId === userId &&
    image.availability !== "missing" && image.status !== "rejected").map(image=>[image.id,image]));
  const ancestors = imageIds.map(id => {
    const chain = new Set<number>();
    let image = images.get(id);
    while (image && !chain.has(image.id)) {
      chain.add(image.id);
      image = image.parentImageId == null ? undefined : images.get(image.parentImageId);
    }
    return chain;
  });
  const matches = catalog.flatMap((shot,index) => {
    if (shot.plan?.length !== 2) return [];
    const slots = [1,2].map(number=>shot.plan!.find(slot=>slot.number===number));
    const targets = slots.map(slot => new Set([
      ...shot.placements.filter(frame=>Boolean(slot?.url && frame.url===slot.url)).map(frame=>frame.imageId),
      ...shot.choices.filter(choice=>choice.sourceModuleIds?.some(id=>id===slot?.moduleId || slot?.partIds?.includes(id))).map(choice=>choice.id),
    ]));
    const order = targets.map(ids=>ancestors.flatMap((chain,index)=>[...chain].some(id=>ids.has(id)) ? [index] : []));
    return order.every(slot=>slot.length===1) && order[0][0]!==order[1][0]
      ? [{shot,index,ordered:order.map(([at])=>imageIds[at])}] : [];
  });
  const identified = await Promise.all(matches.map(async match => ({...match,
    stableShotId: await bookVideoShotId(match.shot.chapterId, match.shot.moduleId)})));
  const scoped = options.stableShotId ? identified.filter(m => m.stableShotId === options.stableShotId) : identified;
  if (scoped.length !== 1) throw Error("请选择同一镜的第一张和第二张。当前两张还不能唯一对应到书稿图位。");
  const {shot,index,ordered,stableShotId} = scoped[0];
  const chapter = await getChapter(shot.chapterId,userId);
  if (!chapter || chapter.storyId !== storyId || chapter.version !== shot.revision)
    throw Error("分镜已变化，请重新选择。");
  const texts = writingModuleTexts(chapter.blocks.body,chapter.blocks.writingStyle);
  const rows = (chapter.blocks.writingStyle ?? []).map((row,index)=>({...row,text:texts[index] ?? ""}));
  const prompt = shotOutputSource(rows,rows.findIndex(row=>row.id===shot.moduleId),"video")?.prompt.trim();
  const durationSec = readProductionSeconds(rows.filter(row=>row.parentId===shot.moduleId).map(row=>row.text));
  if (!durationSec || !Number.isInteger(durationSec) || durationSec < 2 || durationSec > 16 || !prompt || prompt.length > 700)
    throw Error("请先在分镜稿确认 2–16 秒总时长和完整运镜。");
  const explicit = /第\s*(\d+|[一二两三四五六七八九十])\s*秒[^。；\n]{0,90}(?:硬切|切到|切向|切入|切换)/u.exec(prompt);
  const segmentSeconds = explicit ? answeredSeconds(explicit[1]) : Math.floor(durationSec/2);
  if (!segmentSeconds || segmentSeconds > 8 || durationSec-segmentSeconds < 1 || durationSec-segmentSeconds > 8)
    throw Error("这两段各需 1–8 秒。请先核对书稿的切点。");
  const input:WarehouseVideoSequenceInput = {
    storyId,stableShotId,imageIds:ordered,segmentSeconds,prompt,
    bookCut:{chapterId:shot.chapterId,moduleId:shot.moduleId,durationSec,fromSelection:true},
  };
  const frames = ordered.map(id=>({imageId:id,url:images.get(id)!.imageUrl}));
  const writtenCut = explicit ?? /(?:硬切|切换|切)(?:到|向|至|入)?\s*第\s*[二2]\s*[张幅](?:图像|图片|画面|图)?/u.exec(prompt);
  const resumeAt = writtenCut ? writtenCut.index + writtenCut[0].length : undefined;
  const slots = bookPictureSlots(rows,shot.moduleId);
  const beats = bookSelectionBeats(prompt, explicit ? resumeAt : writtenCut?.index, resumeAt,
    [1,2].map(number => slots.find(slot => slot.number === number)?.prompt ?? ""));
  return {input,frames,beats,shotNo:index+1,title:shot.title,proposedTiming:!explicit,revision:chapter.version};
}

type BookRetainInput = Pick<WarehouseVideoSequenceInput,"storyId"|"stableShotId"|"bookCut"|"segmentSeconds"|"imageIds">;
async function retainedBookVideo(input:BookRetainInput,userId:number) {
  const cut=input.bookCut;
  if (!cut?.edit?.keepFromTakeId) return;
  const original=await getVideoTakeById(cut.edit.keepFromTakeId,userId);
  const meta=record(original?.parameterSnapshot);
  const ids=meta.bookImageIds ?? meta.imageIds;
  if (!cut.onlySegment || !original || original.storyId!==input.storyId || original.stableShotId!==input.stableShotId ||
      original.status!=="available" || !original.videoKey || path.basename(original.videoKey)!==original.videoKey ||
      meta.kind!=="warehouse-image-sequence" || meta.bookCut?.chapterId!==cut.chapterId || meta.bookCut?.moduleId!==cut.moduleId ||
      meta.segmentSeconds!==input.segmentSeconds || original.durationSec!==cut.durationSec ||
      !Array.isArray(ids) || ids.length!==2 || !input.imageIds || ids[2-cut.onlySegment]!==input.imageIds[2-cut.onlySegment])
    throw Error("原片与当前两张图或切点不一致，请核对要保留的片段。");
  const file=path.join(localVideoDir(),original.videoKey);
  await fs.access(file);
  return file;
}

async function prepareSequence(
  raw: WarehouseVideoSequenceInput,
  userId: number,
) {
  const input = warehouseVideoSequenceInput.parse(raw);
  const onlySegment = input.bookCut?.onlySegment;
  const edit = input.bookCut?.edit;
  if (edit && (!input.bookCut?.fromSelection || !edit.directions.some(Boolean) ||
      (onlySegment && !edit.directions[onlySegment-1]))) throw Error("请写明要修改的分段要求。");
  if (onlySegment && !input.bookCut?.fromSelection)
    throw Error("请选择已核对的书稿分段。");
  if ((input.motionProfile || input.cameraMoves) && !input.bookCut?.fromSelection)
    throw Error("请先核对书稿本镜的两张首图。");
  if (input.secondCues && needsObjectOrigin([input.prompt,...input.secondCues.flat()].join("\n")) && !input.objectOrigin)
    throw new Error("请先在首帧上圈出变形主体并核对局部预览，再查看报价。");
  if (input.objectOrigin && input.objectOrigin.imageId !== input.imageIds[0])
    throw new Error("变形主体的首帧已改变，请重新圈选。");
  if (input.secondCues && (input.review || input.secondCues.length !== input.imageIds.length - 1 ||
      input.secondCues[0].length !== input.segmentSeconds)) throw new Error("逐秒方案与关键帧或时长不一致，请重新确认");
  const story = await getStoryById(input.storyId, userId);
  if (!story) throw new Error("故事不存在或无权操作");
  const shots = record(story.body).shots;
  const shot =
    Array.isArray(shots) &&
    shots.find(
      (s) => (s.stableShotId ?? s.shotIdentity) === input.stableShotId,
    );
  if (!shot && !input.bookCut) throw new Error("目标镜头已不存在，请重新选择");
  const validateReview = async () => {
    if (!input.review) return;
    const plan = await prepareFrameReviewVideo({ ...input, userId, review: input.review });
    if (JSON.stringify(plan.images.map(image => image.id)) !== JSON.stringify(input.imageIds) || plan.segmentSeconds !== input.segmentSeconds)
      throw new Error("确认的关键帧或原时长已变化，请重新核对 / Reviewed frames or timing changed");
    return plan;
  };
  await validateReview();
  const assets = await getStoryImageAssets(input.storyId, userId);
  let bookDurations: [number, number] | undefined;
  let selectedBeats: ReturnType<typeof bookSelectionBeats> | undefined;
  let bookRevision: number | undefined;
  let previousTailChecksum: string | undefined;
  if (input.bookCut?.fromSelection) {
    const plan = await planBookVideoSelection(input.storyId,input.imageIds,userId,{assets,stableShotId:input.stableShotId});
    if (plan.input.stableShotId !== input.stableShotId || plan.input.prompt !== input.prompt ||
        plan.input.segmentSeconds !== input.segmentSeconds || JSON.stringify(plan.input.imageIds) !== JSON.stringify(input.imageIds) ||
        plan.input.bookCut?.chapterId !== input.bookCut.chapterId || plan.input.bookCut.moduleId !== input.bookCut.moduleId ||
        plan.input.bookCut.durationSec !== input.bookCut.durationSec ||
        input.bookCut.sourceTakeId || input.bookCut.revision || input.bookCut.previousTail ||
        input.review || input.objectOrigin || input.secondCues)
      throw Error("分镜图位、时长或运镜已变化，请重新准备视频方案。");
    bookRevision = plan.revision;
    selectedBeats = plan.beats.map((beat,index) => revisedBookBeat(
      input.cameraMoves ? {...beat,camera:input.cameraMoves[index]} : beat,edit?.directions[index]));
    await retainedBookVideo(input,userId);
    bookDurations = [input.segmentSeconds,input.bookCut.durationSec-input.segmentSeconds];
  } else if (input.bookCut) {
    const {chapterId,moduleId,durationSec,sourceTakeId} = input.bookCut;
    if (!sourceTakeId || durationSec > 10) throw Error("请先核对本镜原有切换预览。");
    const key = await bookVideoShotId(chapterId,moduleId);
    const chapter = await getChapter(chapterId,userId);
    if (input.stableShotId !== key || chapter?.storyId !== input.storyId || input.review || input.secondCues || input.objectOrigin)
      throw new Error("书稿视频方案已变化，请重新核对。");
    const source = await getVideoTakeById(sourceTakeId,userId);
    const snapshot = record(source?.parameterSnapshot);
    if (source?.storyId !== input.storyId || source.stableShotId !== key || source.status !== "available" ||
        source.durationSec !== durationSec || source.prompt !== input.prompt ||
        snapshot.kind !== "book-picture-cut-preview" || snapshot.atSec !== input.segmentSeconds ||
        JSON.stringify(snapshot.sourceImageIds) !== JSON.stringify(input.imageIds))
      throw new Error("模型方案必须来自本镜已有的本地切换预览。");
    bookRevision = chapter.version;
    const cut = inspectBookPictureCut(input.prompt,chapter.blocks,moduleId);
    if (!cut) throw new Error("当前运镜没有明确的双图切点。");
    const planned = planBookPictureCut({...input.bookCut,storyId:input.storyId,userId,assets,cut,imageId:input.imageIds[0],prompt:input.prompt});
    if ("issue" in planned) throw new Error(planned.issue);
    if (input.imageIds.length !== 2 || planned.plan.secondImage.id !== input.imageIds[1] || planned.plan.atSec !== input.segmentSeconds)
      throw new Error("画面或切点已变化，请重新核对。");
    const tail = input.bookCut.previousTail;
    if (tail) {
      const rows = (await bookShotPictures({ storyId:input.storyId, userId })).filter(row => row.chapterId === chapterId);
      const index = rows.findIndex(row => row.placements[0]?.blockId === moduleId);
      const confirmed = index > 0 ? rows[index - 1].confirmedVideo : undefined;
      if (!confirmed || confirmed.takeId !== tail.takeId || Number(confirmed.endSec?.toFixed(3)) !== tail.endSec)
        throw new Error("上一镜的确认视频或播放终点已变化，请重新核对衔接。");
      previousTailChecksum = (await readPreviousTail(tail, userId)).checksum;
    }
    bookDurations = [planned.plan.atSec, durationSec - planned.plan.atSec];
    if (bookDurations.some(seconds => seconds > 8)) throw new Error("单段模型视频最长为 8 秒。");
  }
  const revision = input.bookCut?.revision;
  if (revision && !input.bookCut?.previousTail) throw new Error("请先准备带上一镜尾帧的衔接方案。");
  // Bind to the full, verified book plan above, then buy only the selected beat.
  const offset = (onlySegment ?? 1) - 1;
  const imageIds = onlySegment ? [input.imageIds[offset]] : input.imageIds;
  const pairs = bookDurations ? imageIds.map(id => [id,id] as const) : warehouseSequencePairs(imageIds);
  const frames: Buffer[] = [];
  const images = await Promise.all(
    imageIds.map(async (id, index) => {
      const image = assets.find((a) => a.id === id);
      if (
        !image ||
        image.availability === "missing" ||
        image.status === "rejected"
      )
        throw new Error(`图片 #${id} 不可用，请重新选择`);
      const { bytes, meta, png } = await readFrame(image.imageUrl, userId);
      frames[index] = png;
      return {
        id,
        imageUrl: image.imageUrl,
        width: meta.width!,
        height: meta.height!,
        checksum: createHash("sha256").update(bytes).digest("hex"),
      };
    }),
  );
  const durations = onlySegment && bookDurations ? [bookDurations[offset]] :
    bookDurations ?? pairs.map((_, index) => input.secondCues?.[index].length ?? input.segmentSeconds);
  const singleFrameSegments = Boolean(revision || input.bookCut?.fromSelection);
  const segmentCosts = durations.map(durationSec => input.motionProfile ? bookMotionCost(input.motionProfile,durationSec) : singleFrameSegments
    ? estimateShotVideoCost({durationSec,motion:"low",priceProfile:"vidu-economy"}).estimatedCny
    : estimateViduQ2TransitionCny({
    durationSec,
    resolution: "720p",
    uploadCount: 2,
  }).estimatedCny);
  const segmentCny = segmentCosts[0];
  const timelineCues = bookDurations ? [] : await readVideoTimelineCues(input.storyId,userId,input.stableShotId,durations);
  const prompts = pairs.map((_, index) => revision ? withVideoVisualFidelity([
    `整镜第 ${index + 1} 段，${durations[index]} 秒。只执行${index === 0 ? "切换前" : "切换后"}的动作。固定参考图为本段起始画面，保留人物身份、光线、材质与场景。动作要连续可见，到最后保持动作改变后的状态。`,
    "原方案：" + input.prompt,
    "作者对本轮成片的修改要求，优先于原方案：" + revision.request,
    index === 0
      ? "只表现开场图中的主体，把作者指出缺失的表演做清楚。先推进和跨镜叠化在后期完成，不在模型内做跨镜转换。"
      : "直接从第二张图的构图开始。持续执行切换后的动作，动作向前发展，结尾保留移动后的新位置。硬切由后期完成。",
  ].join("\n")) : selectedBeats ? withVideoVisualFidelity([
    `生成这镜第 ${index + offset + 1} 段，共 ${durations[index]} 秒，只执行${index + offset === 0 ? "切点前" : "切点后"}对应段的动作。`,
    selectedBeats[index + offset].direction,
    `摄影机路径：${selectedBeats[index + offset].camera}。人物动作：${selectedBeats[index + offset].performance}。结束画面：${selectedBeats[index + offset].ending}。`,
    "按本段首图的轴线及人物相对位置起步。画面中已有的动作要看得见，交代动作启动、方向和落点。剪接负责两段之间的硬切。",
  ].join("\n")) : bookDurations ? withVideoVisualFidelity([
    `生成其中第 ${index + 1} 段，共 ${durations[index]} 秒。书稿的完整运镜如下，只执行${index === 0 ? "切换以前" : "切换以后"}的动作。`,
    input.prompt,
    ...(input.bookCut?.previousTail && index === 0 ? ["上一镜的真实尾帧与开场叠化由剪接完成。这里只表演本镜第一张里的动作。"] : []),
    "本段首尾都以这张图的构图、人物、灯光和色彩为依据。只在本段内运镜和表演。镜间硬切由剪接完成，不在模型内切换或变形。",
  ].join("\n")) :
    withVideoVisualFidelity(
      [input.objectOrigin && (index === 0 ? describeOrigin(input.objectOrigin, images[0].width, images[0].height) : "延续首段变形后的同一主体，原主体不重复出现。"),
        input.prompt, input.secondCues?.[index].map((cue, second) => `${second}–${second + 1}秒：${cue}`).join("\n"), directionFromTimeline(timelineCues[index]),
        `连续镜头第${index + 1}段，共${input.imageIds.length - 1}段。以两张输入图为准确起止画面，衔接平稳。`].filter(Boolean).join("\n"),
    ),
  );
  for (const prompt of prompts) {
    const refusal = singleFrameSegments
      ? renderRefusalReason(input.motionProfile ?? "video.vidu-q2-pro-fast",{input:{prompt,sourceImage:"inline",durationSec:durations[0]}})
      : renderRefusalReason("video.vidu-q2-turbo-start-end", {spec:{prompt}});
    if (refusal) throw new Error(refusal);
  }
  const reviewedPlan = await validateReview();
  const quote = {
    input,
    reviewedSource: reviewedPlan ? { takeId: reviewedPlan.sourceTakeId, durationSec: reviewedPlan.sourceDurationSec, review: reviewedPlan.review } : undefined,
    images,
    shotNo: shot ? Number(shot.shotNo) : null,
    previousTailChecksum,
    requiresBalance: mediaBillingEnabled() && !isLocalUnlimitedCompute(),
    segmentCny,
    segmentCosts,
    durations,
    totalCny: Number(segmentCosts.reduce((total, cost) => total + cost, 0).toFixed(2)),
    totalSeconds: durations.reduce((total, seconds) => total + seconds, 0),
    fingerprint: hash({
      input,
      images: images.map((i) => [i.id, i.checksum]),
      segmentCny,
      ...(input.secondCues ? { segmentCosts } : {}),
      ...(bookRevision !== undefined ? { bookRevision } : {}),
      ...(selectedBeats ? { selectedBeats } : {}),
      ...(previousTailChecksum ? { previousTailChecksum } : {}),
      ...(timelineCues.some(Boolean) ? {timelineCues} : {}),
      model: input.motionProfile ? bookMotionModels[input.motionProfile].model : singleFrameSegments ? VIDU_SINGLE_MODEL : "viduq2-turbo",
      version: 1,
    }),
  };
  return { quote, frames, prompts, timelineCues, pairs };
}

export async function quoteWarehouseVideoSequence(
  input: WarehouseVideoSequenceInput,
  userId: number,
) {
  return (await prepareSequence(input, userId)).quote;
}
export const sequenceKey = (userId: number, storyId: number, requestId: string) =>
  `warehouse-sequence:${hash([userId, storyId, requestId])}`;
export async function findWarehouseVideoSequence(
  storyId: number,
  requestId: string,
  userId: number,
) {
  return findVideoTakeByIdempotencyKey(
    storyId,
    userId,
    sequenceKey(userId, storyId, requestId),
  );
}

async function patch(
  take: VideoTake,
  fields: Parameters<typeof updateVideoTake>[2],
  metadata: Record<string, unknown> = {},
) {
  const result = await updateVideoTake(take.id, take.userId, {
    ...fields,
    parameterSnapshot: { ...record(take.parameterSnapshot), ...metadata },
  });
  if (!result) throw new Error("视频任务记录保存失败");
  return result;
}

const sendingRemaining = new Set<number>();

/** Continue only a segment the previous sequence recorded as never submitted. */
async function submitUnsentSegment(parent:VideoTake, userId:number, input:WarehouseVideoSequenceInput & {
  fingerprint:string; confirmedCny:number;
}, childId:number) {
  const metadata = record(parent.parameterSnapshot);
  if (!input.motionProfile || !Array.isArray(metadata.childTakeIds) || !metadata.childTakeIds.includes(childId))
    throw Error("未找到原方案中的分段。");
  if (sendingRemaining.has(childId)) return parent;
  sendingRemaining.add(childId);
  try {
    let child = await getVideoTakeById(childId,userId);
    if (!child || child.storyId !== parent.storyId || child.stableShotId !== parent.stableShotId ||
        record(child.parameterSnapshot).sequenceParentTakeId !== parent.id) throw Error("分段归属已变化。");
    if (child.status !== "failed" || record(child.parameterSnapshot).submissionState !== "not_submitted" || child.taskId) return parent;
    const {quote,frames,prompts} = await prepareSequence(input,userId);
    const index = metadata.childTakeIds.indexOf(childId);
    if (input.fingerprint !== quote.fingerprint || quote.totalCny !== input.confirmedCny ||
        quote.images[index]?.id !== child.sourceImageId || prompts[index] !== child.prompt)
      throw Error("分段图位、要求或报价已变化。");
    const key = child.idempotencyKey + ":remaining";
    const operationId = mediaBillingEnabled() ? mediaOperationId("video",userId,key) : null;
    if (operationId && (await reserveMedia({operationId,userId,storyId:parent.storyId,
      maxCostMinor:fromYuan(quote.segmentCosts[index]),requestHash:key})).outcome !== "reserved") return parent;
    child = await patch(child,{status:"submitted",errorMessage:null},{submissionState:"submitting",computeOperationId:operationId});
    const result = await submitRender(input.motionProfile,{input:{prompt:child.prompt,
      sourceImage:"data:image/png;base64,"+frames[index].toString("base64"),durationSec:quote.durations[index]}});
    if (result.status !== "ok" || !result.taskId) {
      const unknown = result.status === "ok" || result.submissionState !== "not_submitted";
      await patch(child,{status:unknown ? "unfollowable" : "failed",errorMessage:result.status==="ok" ? "回执缺少任务号" : result.message},
        {submissionState:unknown ? "unknown" : "not_submitted"});
      if (operationId) await settleOperation({operationId,outcome:{kind:unknown ? "submission_unknown" : "not_charged_failure"}});
      return parent;
    }
    if (operationId) await recordMediaResult(operationId,"302",{takeId:childId,taskId:result.taskId});
    await patch(child,{status:"processing",taskId:result.taskId},{submissionState:"accepted",submitUrl:result.submitUrl,submittedParameters:result.submittedParameters});
    return parent;
  } finally { sendingRemaining.delete(childId); }
}

/** One confirmed sequence, one durable parent. A repeated request only returns its receipt. */
export async function submitWarehouseVideoSequence(
  input: WarehouseVideoSequenceInput & {
    requestId: string;
    fingerprint: string;
    confirmedCny: number;
    onlyUnsentTakeId?: number;
    planRoot?: string;
  },
  userId: number,
) {
  const existing = await findWarehouseVideoSequence(
    input.storyId,
    input.requestId,
    userId,
  );
  if (existing) {
    if (record(existing.parameterSnapshot).fingerprint !== input.fingerprint)
      throw new Error("请求内容已改变，请查看原任务");
    if (input.onlyUnsentTakeId) return submitUnsentSegment(existing,userId,input,input.onlyUnsentTakeId);
    return existing;
  }
  if (input.onlyUnsentTakeId) throw Error("原方案不存在。");
  const { quote, frames, prompts, timelineCues, pairs } = await prepareSequence(input, userId);
  await runFile(process.env.FFMPEG_PATH ?? "ffmpeg", ["-version"], {
    timeout: 10000,
    maxBuffer: 1024 * 1024,
  });
  if (
    quote.fingerprint !== input.fingerprint ||
    Math.abs(quote.totalCny - input.confirmedCny) > 0.001
  )
    throw new Error("图片、顺序或报价已变化，请重新确认");
  if (input.planRoot && input.bookCut?.fromSelection) {
    const story=await getStoryById(input.storyId,userId);
    const history=record(story?.body).messages;
    const prefix="book-video-edit:"+input.planRoot+":";
    const latest=Array.isArray(history) && history.findLast(row=>row?.who==="s" && typeof row.id==="string" && row.id.startsWith(prefix));
    if ((latest?.id?.split(":").at(-1) ?? undefined)!==input.bookCut.edit?.turnId)
      throw Error("请刷新聊天，确认最新一条修改方案后再渲染。");
  }
  const key = sequenceKey(userId, input.storyId, input.requestId);
  const revised = Boolean(input.bookCut?.revision || input.bookCut?.fromSelection);
  const common = {
    storyId: input.storyId,
    userId,
    stableShotId: input.stableShotId,
    promptCompilationId: null,
    status: "submitted" as const,
    taskId: null,
    provider: "302",
    model: input.motionProfile ? bookMotionModels[input.motionProfile].model : revised ? VIDU_SINGLE_MODEL : "viduq2-turbo",
    subtitle: null,
    aspectRatio: "1:1",
    videoKey: null,
    videoUrl: null,
    errorMessage: null,
    extractionCapability: "unavailable" as const,
  };
  const parent = await createVideoTakeIdempotently({
    ...common,
    sourceImageId: quote.images[0].id,
    prompt: input.bookCut?.onlySegment ? prompts[0] : input.prompt,
    durationSec: input.bookCut?.edit?.keepFromTakeId ? input.bookCut.durationSec : quote.totalSeconds,
    idempotencyKey: key,
    parameterSnapshot: {
      kind: "warehouse-image-sequence",
      requestId: input.requestId,
      fingerprint: quote.fingerprint,
      stableShotId: input.stableShotId,
      reviewedSource: quote.reviewedSource,
      timelineCues,
      frameSnapshots: quote.images.map(({ id, width, height, checksum }) => ({
        id,
        width,
        height,
        checksum,
      })),
      imageIds: quote.images.map(image => image.id),
      ...(input.bookCut?.edit && {bookImageIds:input.imageIds}),
      ...(input.bookCut ? {bookCut:input.bookCut, segmentDurations:quote.durations} : {}),
      ...(quote.previousTailChecksum ? {previousTailChecksum:quote.previousTailChecksum} : {}),
      segmentSeconds: input.segmentSeconds,
      ...(input.secondCues ? { secondCues: input.secondCues, segmentDurations: quote.durations } : {}),
      ...(input.objectOrigin ? { objectOrigin: input.objectOrigin } : {}),
      estimatedCny: quote.totalCny,
      childTakeIds: [],
      submissionState: "submitting",
      appliedToTimeline: false,
    },
  });
  if (!parent.created) {
    if (record(parent.take.parameterSnapshot).fingerprint !== quote.fingerprint)
      throw new Error("同一次请求的内容已改变，请重新查看原任务");
    return parent.take;
  }
  let take = parent.take;
  const children: VideoTake[] = [];
  try {
    // Reserve all segments before uploads. Insufficient credit cannot start a partial purchase.
    for (const [index, pair] of pairs.entries()) {
      const childKey = `${key}:${index}`;
      const operationId = mediaBillingEnabled()
        ? mediaOperationId("video", userId, childKey)
        : null;
      const child = await createVideoTakeIdempotently({
        ...common,
        sourceImageId: pair[0],
        durationSec: quote.durations[index],
        prompt: prompts[index],
        idempotencyKey: childKey,
        parameterSnapshot: {
          kind: "shot-start-end",
          stableShotId: input.stableShotId,
          sequenceParentTakeId: take.id,
          firstFrameImageId: pair[0],
          ...(revised ? {} : {lastFrameImageId:pair[1]}),
          durationSec: quote.durations[index],
          resolution: input.motionProfile ? "480p" : "720p",
          movementAmplitude: "auto",
          submissionState: "not_started",
          estimatedCny: quote.segmentCosts[index],
          computeOperationId: operationId,
          renderProfile: buildRenderSnapshot(input.motionProfile ?? (revised ? "video.vidu-q2-pro-fast" : "video.vidu-q2-turbo-start-end"), {
            baseUrl: ENV.api302BaseUrl || "https://api.302.ai",
            quoteInput: {
              durationSec: quote.durations[index],
              ...(input.motionProfile ? {} : {resolution:"720p" as const}),
            },
          }),
        },
      });
      if (!child.created) throw new Error("分段任务已经存在，停止重复提交");
      children.push(child.take);
      take = await patch(take, {}, { childTakeIds: children.map((c) => c.id) });
      if (operationId) {
        const reservation = await reserveMedia({
          operationId,
          userId,
          storyId: input.storyId,
          maxCostMinor: fromYuan(quote.segmentCosts[index]),
          requestHash: childKey,
        });
        if (reservation.outcome !== "reserved")
          throw new Error("分段费用已预占，请核对原任务");
      }
    }
    for (let index = 0; index < children.length; index++) {
      let child = children[index];
      // Persist the uncertainty boundary before any upload/provider call.
      child = await patch(child, {}, { submissionState: "submitting" });
      children[index] = child;
      const submitted = await (async () => {
        if (revised) {
          const result = await submitRender(input.motionProfile ?? "video.vidu-q2-pro-fast", {input:{
            prompt:child.prompt,sourceImage:"data:image/png;base64," + frames[index].toString("base64"),durationSec:quote.durations[index],
          }});
          if (result.status !== "ok") {
            if (result.submissionState === "not_submitted")
              children[index] = await patch(child, {}, {submissionState:"not_started"});
            throw new Error(result.message);
          }
          if (!result.taskId) throw new Error("模型未返回明确的分段任务编号");
          return {...result,taskId:result.taskId,submittedParameters:{...result.submittedParameters,images:["[inline-image]"]}};
        }
        const urls: string[] = [];
        for (const bytes of input.bookCut ? [frames[index],frames[index]] : frames.slice(index, index + 2)) {
          urls.push(await uploadFileToVidu({ bytes, contentType: "image/png" }));
        }
        return submitRender("video.vidu-q2-turbo-start-end", {
          spec: {
            prompt: child.prompt,
            firstImageUrl: urls[0],
            lastImageUrl: urls[1],
            durationSec: quote.durations[index],
            resolution: "720p",
            movementAmplitude: "auto",
          },
        });
      })();
      // Keep the provider receipt in memory before any persistence can fail.
      children[index] = { ...child, taskId: submitted.taskId };
      child = await patch(
        children[index],
        { status: "processing", taskId: submitted.taskId },
        {
          submissionState: "accepted",
          submitUrl: submitted.submitUrl,
          submittedParameters: submitted.submittedParameters,
        },
      );
      children[index] = child;
      const operationId = record(child.parameterSnapshot).computeOperationId;
      if (operationId)
        await recordMediaResult(operationId, "302", {
          taskId: submitted.taskId,
          takeId: child.id,
        });
    }
    return await patch(
      take,
      { status: "processing" },
      { submissionState: "accepted" },
    );
  } catch (error) {
    for (const child of children) {
      const state = record(child.parameterSnapshot).submissionState;
      if (child.taskId) {
        // Best effort recovery if saving the receipt or ledger was interrupted.
        const operationId = record(child.parameterSnapshot).computeOperationId;
        if (operationId)
          await recordMediaResult(operationId, "302", {
            taskId: child.taskId,
            takeId: child.id,
          }).catch(() => undefined);
        await patch(
          child,
          { status: "processing", taskId: child.taskId },
          { submissionState: "accepted" },
        ).catch(() => undefined);
        continue;
      }
      const unknown = state === "submitting";
      const operationId = record(child.parameterSnapshot).computeOperationId;
      if (operationId)
        await settleOperation({
          operationId,
          outcome: {
            kind: unknown ? "submission_unknown" : "not_charged_failure",
          },
        }).catch(() => undefined);
      await patch(
        child,
        {
          status: unknown ? "unfollowable" : "failed",
          errorMessage: unknown ? "提交结果待核对，不自动重试" : "尚未提交",
        },
        { submissionState: unknown ? "unknown" : "not_submitted" },
      ).catch(() => undefined);
    }
    return await patch(
      take,
      {
        status: "unfollowable",
        errorMessage: `${error instanceof Error ? error.message : "生成未完成"}；已提交的分段保留，没有自动重试。`,
      },
      { submissionState: "incomplete" },
    );
  }
}

const assembling = new Map<
  number,
  Promise<{ status: "ok"; take: VideoTake }>
>();
const legacySegmentFailure = "部分分段未完成；已生成素材保留，请核对原任务。";

function hasLegacyVideoFailure(child: VideoTake) {
  return child.status === "failed" && child.errorMessage === "Vidu 视频生成失败" &&
    record(child.parameterSnapshot).generationState === "task_failed" && Boolean(child.taskId);
}

function segmentFailures(children: VideoTake[]) {
  return children.flatMap((child, index) => {
    if (child.status !== "failed" && child.status !== "unfollowable") return [];
    const frames = [child.sourceImageId, record(child.parameterSnapshot).lastFrameImageId]
      .filter(id => typeof id === "number" && id > 0);
    const source = frames.length ? `（${frames.map(id => "#" + id).join(" → ")}）` : "";
    return [`第 ${index + 1} 段${source}：${child.errorMessage || (child.status === "failed" ? "生成失败" : "状态待核对")}`];
  });
}
export async function refreshWarehouseVideoSequence(
  take: VideoTake,
  userId: number,
): Promise<{ status: "ok"; take: VideoTake }> {
  if (take.userId !== userId) throw new Error("无权读取视频");
  if (take.status === "available" || (take.status === "failed" && take.errorMessage !== legacySegmentFailure))
    return { status: "ok", take };
  const state = record(take.parameterSnapshot).submissionState;
  if (state === "submitting") {
    if (Date.now() - new Date(take.createdAt).getTime() < 10 * 60_000)
      return { status: "ok", take };
    take = await patch(
      take,
      {
        status: "unfollowable",
        errorMessage: "提交中断，已保存的分段可继续核对；不会自动重新购买。",
      },
      { submissionState: "incomplete" },
    );
  }
  if (assembling.has(take.id)) return assembling.get(take.id)!;
  const work = assemble(take, userId);
  assembling.set(take.id, work);
  try {
    return await work;
  } finally {
    assembling.delete(take.id);
  }
}
async function assemble(
  take: VideoTake,
  userId: number,
): Promise<{ status: "ok"; take: VideoTake }> {
  const snapshot = record(take.parameterSnapshot);
  const ids = Array.isArray(snapshot.childTakeIds)
    ? (snapshot.childTakeIds as number[])
    : [];
  const expected = Array.isArray(snapshot.imageIds)
    ? snapshot.bookCut ? snapshot.imageIds.length : snapshot.imageIds.length - 1 : -1;
  let complete =
    snapshot.submissionState === "accepted" &&
    Array.isArray(snapshot.imageIds) &&
    ids.length === expected;
  const children: VideoTake[] = [];
  for (const id of ids) {
    let child = await getVideoTakeById(id, userId);
    if (
      !child ||
      child.storyId !== take.storyId ||
      record(child.parameterSnapshot).sequenceParentTakeId !== take.id
    )
      throw new Error("分段记录不属于当前视频");
    child = await recoverVideoReceipt(child);
    const oldFailure = take.errorMessage === legacySegmentFailure && hasLegacyVideoFailure(child);
    const refreshed =
      child.status === "available" ||
      (child.status === "failed" && !oldFailure) ||
      (!child.taskId && child.status === "unfollowable")
        ? { status: "ok" as const, take: child }
        : await refreshStartEndShotVideoTake(child, userId);
    if (refreshed.status !== "ok") return { status: "ok", take };

    children.push(refreshed.take);
  }
  if (
    !complete &&
    Array.isArray(snapshot.imageIds) &&
    children.length === expected &&
    children.every((child) => Boolean(child.taskId))
  ) {
    take = await patch(
      take,
      { status: "processing", errorMessage: null },
      { submissionState: "accepted" },
    );
    complete = true;
  }
  if (!complete) return { status: "ok", take };
  // A temporary receipt lookup failure must leave the original eligible for another refresh.
  if (take.errorMessage === legacySegmentFailure && children.some(hasLegacyVideoFailure))
    return { status: "ok", take };
  const failures = segmentFailures(children);
  if (children.some(child => ["submitted", "processing"].includes(child.status))) {
    const pendingMessage = failures.length ? failures.join("\n") + "\n其余分段仍在处理中。" : null;
    if (take.status !== "processing" || take.errorMessage !== pendingMessage)
      take = await patch(take, {status: "processing", errorMessage: pendingMessage});
    return { status: "ok", take };
  }
  if (failures.length)
    return {
      status: "ok",
      take: await patch(take, {
        status: "failed",
        errorMessage: failures.join("\n"),
      }),
    };
  if (take.status === "failed") return { status: "ok", take };
  if (children.some((child) => child.status !== "available"))
    return { status: "ok", take };
  const output = path.join(localVideoDir(), `take-${take.id}.mp4`);
  const temporary = path.join(
    localVideoDir(),
    `take-${take.id}-${randomUUID()}.mp4`,
  );
  try {
    const paths = children.map((child) => {
      const key = child.videoKey;
      if (!key || path.basename(key) !== key) throw new Error("分段文件不可用");
      return path.join(localVideoDir(), key);
    });
    const retained = await retainedBookVideo({storyId:take.storyId,stableShotId:take.stableShotId,
      bookCut:snapshot.bookCut,segmentSeconds:snapshot.segmentSeconds,imageIds:snapshot.bookImageIds},userId);
    const originalSize = retained && await probeVideoFileMetadata(retained);
    await fs.mkdir(localVideoDir(), { recursive: true });
    const bookSeconds: number[] | null = snapshot.bookCut ? snapshot.segmentDurations : null;
    if (snapshot.bookCut && (!Array.isArray(bookSeconds) || bookSeconds.length !== children.length ||
      bookSeconds.some(seconds => !Number.isInteger(seconds) || seconds < 1 || seconds > 8))) {
      throw new Error("缺少确认的书稿切换时长");
    }
    const previousTail = snapshot.bookCut?.previousTail;
    const tail = previousTail && await readPreviousTail(previousTail, userId);
    if (tail && tail.checksum !== snapshot.previousTailChecksum) throw new Error("上一镜尾帧文件已变化");
    const openingSize = tail && await probeVideoFileMetadata(paths[0]);
    const pushSeconds = snapshot.bookCut?.revision?.pushBeforeDissolve ? BOOK_TAIL_PUSH_SECONDS : 0;
    const push = openingSize && pushSeconds
      ? `zoompan=z='1+0.06*min(on/(${pushSeconds}*30),1)':x='iw/2-iw/(2*zoom)':y='ih/2-ih/(2*zoom)':d=1:s=${openingSize.width}x${openingSize.height}:fps=30,` : "";
    const dissolve = openingSize ?
      `[${paths.length}:v]scale=${openingSize.width}:${openingSize.height}:force_original_aspect_ratio=decrease,pad=${openingSize.width}:${openingSize.height}:(ow-iw)/2:(oh-ih)/2,setsar=1,${push}format=yuva420p,fade=t=out:st=${pushSeconds}:d=${BOOK_TAIL_DISSOLVE_SECONDS}:alpha=1[tail];[v0][tail]overlay=repeatlast=0:eof_action=pass[vjoin];` : "";
    let filter =
      paths
        .map((_, i) => {
          const seconds = bookSeconds?.[i];
          const timed = seconds ? `,tpad=stop_mode=clone:stop_duration=${seconds},trim=duration=${seconds},setpts=PTS-STARTPTS` : "";
          return `[${i}:v]fps=30,setsar=1,setpts=PTS-STARTPTS${timed}[v${i}]`;
        })
        .join(";") +
      ";" +
      dissolve +
      paths.map((_, i) => tail && i === 0 ? "[vjoin]" : `[v${i}]`).join("") +
      `concat=n=${paths.length}:v=1:a=0[out]`;
    if (retained && originalSize) {
      const cut = snapshot.segmentSeconds;
      const total = snapshot.bookCut.durationSec;
      const second = snapshot.bookCut.onlySegment === 2;
      const span = second ? `start=0:end=${cut}` : `start=${cut}:end=${total}`;
      const seconds = second ? total-cut : cut;
      // Only the replacement is conformed. Sample the other span from the previously approved movie.
      filter = `[0:v]fps=30,scale=${originalSize.width}:${originalSize.height},setsar=1,tpad=stop_mode=clone:stop_duration=${seconds},trim=duration=${seconds},setpts=PTS-STARTPTS[new];`+
        `[1:v]fps=30,trim=${span},setsar=1,setpts=PTS-STARTPTS[old];`+
        (second ? "[old][new]" : "[new][old]")+"concat=n=2:v=1:a=0[out]";
    }
    await runFile(
      process.env.FFMPEG_PATH ?? "ffmpeg",
      [
        "-y",
        ...paths.flatMap((file) => ["-i", file]),
        ...(retained ? ["-i",retained] : []),
        ...(tail ? ["-loop", "1", "-framerate", "30", "-t", String(pushSeconds + BOOK_TAIL_DISSOLVE_SECONDS + 1 / 30), "-i", tail.path] : []),
        "-filter_complex",
        filter,
        "-map",
        "[out]",
        "-an",
        "-c:v",
        "libx264",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        temporary,
      ],
      { timeout: 180000, maxBuffer: 1024 * 1024 },
    );
    const meta = await probeVideoFileMetadata(temporary);
    const expected = retained ? snapshot.bookCut.durationSec : (bookSeconds?.reduce((total, seconds) => total + seconds, 0) ??
      children.reduce((n, c) => n + (c.durationSec ?? 0), 0));
    if (!meta.durationSec || Math.abs(meta.durationSec - expected) > 0.15)
      throw new Error("合成时长与分段不符");
    await fs.rename(temporary, output);
    return {
      status: "ok",
      take: await patch(
        take,
        {
          status: "available",
          videoKey: path.basename(output),
          videoUrl: `/api/videos/${path.basename(output)}`,
          durationSec: meta.durationSec,
          extractionCapability: "available",
          errorMessage: null,
        },
        {
          appliedToTimeline: false,
          sourceWidth: meta.width,
          sourceHeight: meta.height,
        },
      ),
    };
  } catch (error) {
    return {
      status: "ok",
      take: await patch(
        take,
        {
          status: "failed",
          errorMessage: `分段已保留，合成失败：${error instanceof Error ? error.message : "未知错误"}`,
        },
        { assemblyFailed: true },
      ),
    };
  } finally {
    await fs.rm(temporary, { force: true });
  }
}
