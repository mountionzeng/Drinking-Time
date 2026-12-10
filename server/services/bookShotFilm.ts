import { createHash } from "node:crypto";
import sharp from "sharp";
import type { ShotFilmRequest } from "../../shared/bookShotFilm";
import { coverageDirections } from "../../shared/bookShotFilm";
import {
  bookVideoShotId,
  type WarehouseVideoSequenceInput,
} from "../../shared/warehouseVideoSequence";
import { getStoryVideoTakes } from "../repositories/videos";
import { bookShotPictures } from "./bookShotPictures";
import { getStoryImageAssets, materializeImageInput } from "./imageAssets";
import { createLocalMotionVideoTake } from "./localMotionVideo";

export async function planShotFilm(request: ShotFilmRequest, userId: number) {
  const { storyId, chapterId, shotNo, mode, instruction, imageIds } = request;
  const [catalog, library] = await Promise.all([
    bookShotPictures({ storyId, userId }, chapterId),
    getStoryImageAssets(storyId, userId),
  ]);
  const counts = new Map<number, number>();
  const matches = catalog.filter(shot => {
    const ordinal = (counts.get(shot.chapterId) ?? 0) + 1;
    counts.set(shot.chapterId, ordinal);
    return (
      (!chapterId || shot.chapterId === chapterId) &&
      (shot.sourceShotNo ?? ordinal) === shotNo &&
      (!imageIds.length ||
        imageIds.some(
          id =>
            shot.choices.some(i => i.id === id) ||
            shot.placements.some(i => i.imageId === id)
        ))
    );
  });
  if (matches.length !== 1)
    throw Error(
      "请在对应分镜稿打开此镜，并注明该镜图片编号，以便定位到唯一画面。"
    );
  const shot = matches[0],
    scope = shot.chapterId;
  if ((shot.plan?.length ?? 0) !== 1)
    throw Error(
      "这项处理需要选定一个图位。这一镜有多个画面，请在书稿中选定图片。"
    );
  const stableShotId = await bookVideoShotId(scope, shot.moduleId);
  const durationSec = shot.durationFrames ? shot.durationFrames / 30 : 0;
  if (
    !Number.isInteger(durationSec) ||
    durationSec < 2 ||
    durationSec > (mode === "color" ? 60 : 20)
  )
    throw Error("请核对本镜的分镜时长。");
  const assets = new Map(
    library
      .filter(
        i =>
          i.storyId === storyId &&
          i.userId === userId &&
          i.availability !== "missing" &&
          i.status !== "rejected"
      )
      .map(i => [i.id, i])
  );
  const available = shot.choices.filter(i => assets.has(i.id));
  const target = imageIds.length
    ? imageIds.at(-1)
    : (shot.placements[0]?.imageId ??
      (mode === "color"
        ? available
            .filter(i => assets.get(i.id)?.parentImageId)
            .sort((a, b) => b.id - a.id)[0]?.id
        : undefined));
  const img = assets.get(target ?? -1);
  if (
    !img ||
    ![...available, ...shot.placements.map(i => ({ id: i.imageId }))].some(
      i => i.id === img.id
    )
  )
    throw Error("请在对话中注明这一镜的目标图片编号。");
  const frame = { id: img.id, url: img.imageUrl };
  const slotShotIds = await Promise.all(
    (shot.plan ?? []).map(slot => bookVideoShotId(scope, slot.moduleId))
  );
  const common = {
    slotShotIds,
    title: shot.title,
    shotNo,
    chapterId: scope,
    moduleId: shot.moduleId,
    stableShotId,
    durationSec,
    picture:shot.picture, videoDirection:shot.videoDirection ?? "", chapterRevision:shot.revision,
  };
  if (mode === "coverage") {
    if (imageIds.length > 1)
      throw Error("同景特写使用一张场景原图，请指定一张。");
    const beats = coverageDirections(instruction, shot.picture ?? "");
    const input: WarehouseVideoSequenceInput = {
      storyId,
      stableShotId,
      imageIds: [img.id],
      segmentSeconds: Math.floor(durationSec / 2),
      prompt: instruction,
      motionProfile: "video.seedance-pro-fast",
      bookCut: {
        chapterId: scope,
        moduleId: shot.moduleId,
        durationSec,
        fromSelection: true,
        sameSceneShot: shotNo,
      },
    };
    return { ...common, mode: "coverage" as const, frame, input, beats };
  }
  const seen = new Set<number>([img.id]);
  let root = img;
  while (root.parentImageId) {
    const next = assets.get(root.parentImageId);
    if (!next || seen.has(next.id))
      throw Error("找不到完整的原照来源，请核对仓库两张图片。");
    seen.add(next.id);
    root = next;
  }
  const original = imageIds.length === 2 ? assets.get(imageIds[0]) : root;
  if (!original || original.id === img.id || !seen.has(original.id))
    throw Error("请按黑白原照、彩色修订的顺序选取同一张照片的两个版本。");
  const ids = [original.id, img.id];
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify([
        storyId,
        stableShotId,
        shot.revision,
        ids,
        original.imageUrl,
        img.imageUrl,
        durationSec,
        "original-luma-v1",
      ])
    )
    .digest("hex");
  return {
    ...common,
    mode: "color" as const,
    original: { id: original.id, url: original.imageUrl },
    frame,
    fingerprint,
  };
}

export async function shotFilmReceipt(
  request: ShotFilmRequest,
  userId: number,
  since: number
) {
  const plan = await planShotFilm(request, userId);
  const takes = await getStoryVideoTakes(request.storyId, userId);
  const keys = new Set([plan.stableShotId, ...plan.slotShotIds]);
  const relevant = takes.filter(
    t =>
      keys.has(t.stableShotId ?? "") &&
      !(t.parameterSnapshot as { sequenceParentTakeId?: number } | null)
        ?.sequenceParentTakeId
  );
  const take = relevant.find(t =>
    plan.mode === "color"
      ? (t.parameterSnapshot as { colorFingerprint?: string } | null)
          ?.colorFingerprint === plan.fingerprint ||
        (t.model === "ffmpeg-photo-color-v1" &&
          t.durationSec === plan.durationSec &&
          JSON.stringify(
            (t.parameterSnapshot as { sourceImageIds?: number[] } | null)
              ?.sourceImageIds
          ) === JSON.stringify([plan.original.id, plan.frame.id]))
      : t.prompt === request.instruction &&
        t.sourceImageId === plan.frame.id &&
        t.durationSec === plan.durationSec &&
        (t.parameterSnapshot as { bookCut?: { sameSceneShot?: number } } | null)
          ?.bookCut?.sameSceneShot === plan.shotNo
  );
  const nearby = since
    ? relevant.filter(
        t =>
          new Date(t.createdAt).getTime() >= since - 1000 &&
          new Date(t.createdAt).getTime() < since + 120000
      )
    : [];
  const view = (t: (typeof relevant)[number]) => ({
    id: t.id,
    sequence: (t.parameterSnapshot as {kind?:string} | null)?.kind === "warehouse-image-sequence",
    status: t.status,
    stableShotId: t.stableShotId ?? plan.stableShotId,
    videoUrl: t.videoUrl,
    errorMessage: t.errorMessage,
  });
  return {
    plan,
    take: take ? view(take) : null,
    otherTakes: take ? [] : nearby.map(view),
  };
}

export async function renderPhotoColor(
  request: ShotFilmRequest,
  userId: number,
  fingerprint: string
) {
  const plan = await planShotFilm(request, userId);
  if (plan.mode !== "color" || plan.fingerprint !== fingerprint)
    throw Error("画面或时长已变，请刷新后核对。");
  const inputs = await Promise.all(
    [plan.original, plan.frame].map(async image => {
      const data = await materializeImageInput(image.url, userId);
      const encoded = /^data:image\/[\w.+-]+;base64,(.+)$/su.exec(data)?.[1];
      if (!encoded) throw Error("请先将可读的原照和彩色稿保存到仓库。");
      const pixels = sharp(Buffer.from(encoded, "base64"));
      const { data: sample } = await pixels
        .clone()
        .resize(64, 64, { fit: "fill" })
        .toColourspace("srgb")
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return { meta: await pixels.metadata(), sample };
    })
  );
  const [start, end] = inputs;
  if (
    !start.meta.width ||
    !start.meta.height ||
    start.meta.width !== end.meta.width ||
    start.meta.height !== end.meta.height ||
    start.meta.width % 2 ||
    start.meta.height % 2
  )
    throw Error("两张照片需要相同的偶数像素画幅。");
  let chromaStart = 0,
    chromaEnd = 0;
  for (let i = 0; i < start.sample.length; i += 3) {
    const spread = (rgb: Buffer) =>
      Math.max(rgb[i], rgb[i + 1], rgb[i + 2]) -
      Math.min(rgb[i], rgb[i + 1], rgb[i + 2]);
    chromaStart += spread(start.sample);
    chromaEnd += spread(end.sample);
  }
  const count = start.sample.length / 3;
  if (chromaStart / count > 8 || (chromaEnd - chromaStart) / count < 3)
    throw Error("首图需要是黑白照片，颜色参考需要是它的彩色版本。");
  const result = await createLocalMotionVideoTake({
    storyId: request.storyId,
    userId,
    stableShotId: plan.stableShotId,
    sourceImage: { id: plan.original.id, imageUrl: plan.original.url },
    promptCompilationId: null,
    prompt: request.instruction,
    durationSec: plan.durationSec,
    aspectRatio:
      start.meta.width === start.meta.height
        ? "1:1"
        : start.meta.width + ":" + start.meta.height,
    decision: {
      strategy: "local-transform",
      reason: "沿用黑白原照的明暗和五官，逐渐加入彩色稿的色度。",
      localMotion: null,
    },
    colorReveal: { id: plan.frame.id, imageUrl: plan.frame.url, fingerprint },
  });
  if (result.status === "error") throw Error(result.error);
  return result.take;
}
