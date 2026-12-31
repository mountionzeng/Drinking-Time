import { isWechatImportImage, readOwnedWechatImage } from "./wechatVideoImage";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { GeneratedImage, ImageSignal } from "../../drizzle/schema";
import {
  canonicalizeShotNo,
  isPublishingCoverShotNo,
  isStyleReferenceShotNo,
  type ImageAsset,
  type ImageAssetAvailability,
} from "../../shared/imageAsset";
import { normalizePublishingDraftState } from "../../shared/publishingDraft";
import {
  ensureShotIdentities,
  normalizeShotIdentity,
  shotIdentityFromShot,
} from "../../shared/shotIdentity";
import { resolveShotImageOwner } from "../../shared/shotImageOwnership";
import { VISUAL_ASSET_IMAGE_SHOT_NO } from "../../shared/visualAssets";
import { localImageDir } from "./imageGen";
import { imageChoiceSignals, manualImageChoice } from "../repositories/imageChoices";
import {
  getImageSignalsForImages,
  getProjectById,
  getProjectGeneratedImages,
  getProjectShots,
  getStoryById,
  getStoryGeneratedImages,
  getStoryShots,
} from "../db";

type AssetProjectionInput = {
  images: GeneratedImage[];
  signals: ImageSignal[];
  validShotNos: string[];
  validShotIdentities?: string[];
  shotIdentityByShotNo?: ReadonlyMap<string, string>;
  availabilityByImageId?: ReadonlyMap<number, ImageAssetAvailability>;
  /**
   * The active Storyboard group's formal cover is authoritative even when a
   * legacy image row still carries SH01 or another ordinary shot number.
   */
  publishingCoverAssetId?: number | null;
};

function compareCreatedAssets(left: ImageAsset, right: ImageAsset): number {
  const timeDiff = Date.parse(right.createdAt) - Date.parse(left.createdAt);
  return timeDiff || right.id - left.id;
}

function storyBodyShotRefs(story: { body: unknown }): Array<{
  shotNo: string;
  shotIdentity: string | null;
}> {
  const body =
    story.body && typeof story.body === "object"
      ? (story.body as Record<string, unknown>)
      : {};
  const shots = Array.isArray(body.shots) ? body.shots : [];
  return ensureShotIdentities(
    shots.filter((shot): shot is Record<string, unknown> =>
      Boolean(shot && typeof shot === "object")
    )
  )
    .map(shot => {
      const obj = shot as Record<string, unknown>;
      const shotNo = canonicalizeShotNo(
        (obj.shotNo ?? obj.shotKey) as string | number | null | undefined
      );
      if (!shotNo) return null;
      return {
        shotNo,
        shotIdentity: shotIdentityFromShot(obj),
      };
    })
    .filter((ref): ref is { shotNo: string; shotIdentity: string | null } =>
      Boolean(ref)
    );
}

export function projectImageAssets({
  images,
  signals,
  validShotNos,
  validShotIdentities = [],
  shotIdentityByShotNo = new Map(),
  availabilityByImageId = new Map(),
  publishingCoverAssetId = null,
}: AssetProjectionInput): ImageAsset[] {
  const validShots = new Set(
    validShotNos
      .map(shotNo => canonicalizeShotNo(shotNo))
      .filter((shotNo): shotNo is string => Boolean(shotNo))
  );
  const latestSignals = imageChoiceSignals(signals);
  const validIdentities = new Set(
    validShotIdentities
      .map(identity => normalizeShotIdentity(identity))
      .filter((identity): identity is string => Boolean(identity))
  );

  const assets = images.map((image): ImageAsset => {
    const signal = latestSignals.get(image.id);
    const isAuthoritativePublishingCover =
      publishingCoverAssetId != null && image.id === publishingCoverAssetId;
    const kind =
      image.shotNo === VISUAL_ASSET_IMAGE_SHOT_NO
        ? "visual_asset"
        : isAuthoritativePublishingCover || isPublishingCoverShotNo(image.shotNo)
        ? "publishing_cover"
        : isStyleReferenceShotNo(image.shotNo)
          ? "style_reference"
          : "story_frame";
    const canonicalShotNo = canonicalizeShotNo(image.shotNo);
    const storedShotIdentity = normalizeShotIdentity(image.shotIdentity);
    const genjiNumber = /^genji-s(\d+)$/.exec(storedShotIdentity ?? "")?.[1];
    const legacyNumber = genjiNumber !== undefined ? canonicalizeShotNo(Number(genjiNumber)) : canonicalShotNo;
    const owner = resolveShotImageOwner({
      shotIdentity: storedShotIdentity,
      liveShotIds: validIdentities,
      legacyShotId: legacyNumber ? shotIdentityByShotNo.get(legacyNumber) : null,
    });
    const shotIdentity = owner ?? storedShotIdentity;
    const isLegacyShotAssigned = Boolean(!storedShotIdentity && validIdentities.size === 0 && canonicalShotNo && validShots.has(canonicalShotNo));
    const assignment =
      kind === "visual_asset"
        ? "visual_asset"
        : kind === "publishing_cover"
        ? "publishing_cover"
        : kind === "style_reference"
          ? "style_reference"
          : owner || isLegacyShotAssigned
            ? "shot"
            : "unassigned";
    const status =
      signal && manualImageChoice(signal)
        ? "selected"
        : signal?.action === "swipe_left"
          ? "rejected"
          : "pending";

    return {
      id: image.id,
      projectId: image.projectId,
      storyId: image.storyId,
      userId: image.userId,
      rawShotNo: image.shotNo,
      canonicalShotNo,
      shotIdentity,
      imageKey: image.imageKey,
      imageUrl: image.imageUrl,
      prompt: image.prompt,
      promptCompilationId: image.promptCompilationId,
      promptFreshness: "legacy",
      generationType: image.generationType,
      parentImageId: image.parentImageId,
      isCurrent: image.isCurrent,
      maskKey: image.maskKey,
      createdAt: image.createdAt.toISOString(),
      kind,
      status,
      assignment,
      availability: availabilityByImageId.get(image.id) ?? "unknown",
      isPrimary: false,
      selectionSource: status === "selected" ? "explicit" : "none",
      selectedAt: status === "selected" && signal ? signal.createdAt.toISOString() : null,
    };
  });

  const shotGroups = new Map<string, ImageAsset[]>();
  for (const asset of assets) {
    if (asset.kind === "publishing_cover") continue;
    if (asset.assignment !== "shot") continue;
    const groupKey = asset.shotIdentity ?? asset.canonicalShotNo;
    if (!groupKey) continue;
    const group = shotGroups.get(groupKey) ?? [];
    group.push(asset);
    shotGroups.set(groupKey, group);
  }

  for (const group of Array.from(shotGroups.values())) {
    // 优先级 1：用户显式 swipe_right 选中的图片
    const explicitlySelected = group
      .filter(asset => asset.status === "selected")
      .sort((a, b) => {
        const left = latestSignals.get(a.id)!;
        const right = latestSignals.get(b.id)!;
        return right.createdAt.getTime() - left.createdAt.getTime() || right.id - left.id;
      });
    const primary = explicitlySelected[0];
    if (primary) {
      primary.isPrimary = true;
      continue;
    }

    // A legacy current row can coexist with newer pending candidates.
    const legacyPrimary = group
      .filter(asset => asset.isCurrent && !latestSignals.has(asset.id))
      .sort(compareCreatedAssets)[0];
    if (legacyPrimary) {
      legacyPrimary.isPrimary = true;
      legacyPrimary.selectionSource = "legacy";
      continue;
    }

    const autoPreview = group.find(asset =>
      asset.isCurrent && latestSignals.get(asset.id)?.action === "swipe_right");
    if (autoPreview) autoPreview.isPrimary = true;
    if (group.some(asset => latestSignals.has(asset.id))) continue;

    // Some old rows lost their current flag when a newer version was deleted.
    // With no signals at all, the newest surviving row is the least surprising
    // compatibility fallback.
    const fallbackPrimary = group
      .filter(asset => asset.status !== "rejected")
      .sort(compareCreatedAssets)[0];
    if (fallbackPrimary) {
      fallbackPrimary.isPrimary = true;
      fallbackPrimary.selectionSource = "legacy";
    }
  }

  return assets.sort(compareCreatedAssets);
}

function localFileName(imageUrl: string): string | null {
  const match = /^\/(?:api\/images|local-images)\/([^/?#]+)(?:[?#].*)?$/.exec(
    imageUrl
  );
  if (!match) return null;
  const fileName = decodeURIComponent(match[1]);
  return path.basename(fileName) === fileName ? fileName : null;
}

export function localImagePathForUrl(imageUrl: string): string | null {
  const fileName = localFileName(imageUrl);
  return fileName ? path.join(localImageDir(), fileName) : null;
}

export async function resolveImageAvailability(
  imageUrl: string
): Promise<ImageAssetAvailability> {
  if (imageUrl.startsWith("data:") || imageUrl.startsWith("blob:")) {
    return "available";
  }
  const localPath = localImagePathForUrl(imageUrl);
  if (!localPath) return "unknown";
  try {
    await access(localPath);
    return "available";
  } catch {
    // storeImageBytes intentionally returns a stable local URL without writing
    // image bytes during tests. Treat that virtual asset as unresolved instead
    // of missing so integration tests exercise assignment semantics without
    // polluting the repository's .webdev image directory.
    if (process.env.VITEST || process.env.NODE_ENV === "test") return "unknown";
    return "missing";
  }
}

export type MaterializeImageInputOptions = {
  maxUploadEdge?: number;
  jpegQuality?: number;
  compressThresholdBytes?: number;
};

async function encodeImageInputDataUrl(
  rawBytes: Uint8Array,
  mimeType: string,
  options?: MaterializeImageInputOptions
): Promise<string> {
  const threshold = options?.compressThresholdBytes ?? 350_000;
  if (options?.maxUploadEdge && rawBytes.byteLength > threshold) {
    try {
      const compressed = await sharp(Buffer.from(rawBytes), {
        limitInputPixels: 64_000_000,
      })
        .rotate()
        .resize(options.maxUploadEdge, options.maxUploadEdge, {
          fit: "inside",
          withoutEnlargement: true,
        })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: options.jpegQuality ?? 88 })
        .toBuffer();
      if (compressed.byteLength > 0 && compressed.byteLength < rawBytes.byteLength) {
        return `data:image/jpeg;base64,${compressed.toString("base64")}`;
      }
    } catch {
      // Fallback to original bytes when sharp cannot decode.
    }
  }
  return `data:${mimeType};base64,${Buffer.from(rawBytes).toString("base64")}`;
}

export async function materializeImageInput(
  imageUrl: string,
  userId?: number,
  options?: MaterializeImageInputOptions
): Promise<string> {
  if (isWechatImportImage(imageUrl)) {
    const bytes = userId ? await readOwnedWechatImage(imageUrl, userId) : null;
    if (!bytes) throw new Error("无权读取微信导入的图片或图片已失效");
    const extension = imageUrl.slice(imageUrl.lastIndexOf(".") + 1);
    const mimeType = `image/${extension === "jpg" ? "jpeg" : extension}`;
    return encodeImageInputDataUrl(bytes, mimeType, options);
  }
  const localPath = localImagePathForUrl(imageUrl);
  if (!localPath) return imageUrl;
  const bytes = await readFile(localPath);
  const extension = path.extname(localPath).toLowerCase();
  const mimeType =
    extension === ".jpg" || extension === ".jpeg"
      ? "image/jpeg"
      : extension === ".webp"
        ? "image/webp"
        : "image/png";
  return encodeImageInputDataUrl(bytes, mimeType, options);
}

export async function resolveAssetAvailability(
  images: GeneratedImage[]
): Promise<Map<number, ImageAssetAvailability>> {
  const entries = await Promise.all(
    images.map(
      async image =>
        [image.id, await resolveImageAvailability(image.imageUrl)] as const
    )
  );
  return new Map(entries);
}

export async function getProjectImageAssets(
  projectId: number,
  userId: number
): Promise<ImageAsset[]> {
  const project = await getProjectById(projectId, userId);
  if (!project) return [];
  const [images, shots] = await Promise.all([
    getProjectGeneratedImages(projectId, userId),
    getProjectShots(projectId),
  ]);
  const [signals, availabilityByImageId] = await Promise.all([
    getImageSignalsForImages(images.map(image => image.id)),
    resolveAssetAvailability(images),
  ]);
  return projectImageAssets({
    images,
    signals,
    validShotNos: shots.map(shot => shot.shotNo),
    availabilityByImageId,
  });
}

// 按当前故事取图片资产（故事为唯一单位）：每个故事的图片独立，故事间不共享。
// 显示层（Creation 镜头图片工作区 / 聊聊看到的图片）用这个；带 userId 验归属。
export async function getStoryImageAssets(
  storyId: number,
  userId: number
): Promise<ImageAsset[]> {
  const story = await getStoryById(storyId, userId);
  if (!story) return [];
  const [images, shots] = await Promise.all([
    getStoryGeneratedImages(storyId, userId),
    getStoryShots(storyId, userId),
  ]);
  const [signals, availabilityByImageId] = await Promise.all([
    getImageSignalsForImages(images.map(image => image.id)),
    resolveAssetAvailability(images),
  ]);
  const storyShotRefs = storyBodyShotRefs(story);
  const storyBody =
    story.body && typeof story.body === "object" && !Array.isArray(story.body)
      ? (story.body as Record<string, unknown>)
      : {};
  const publishing = normalizePublishingDraftState(storyBody.publishing);
  const activeStoryboardVersionId = publishing.activeVideoStoryboardGroupId
    ? publishing.activeVideoStoryboardVersionId
    : null;
  const activeStoryboardVersion = activeStoryboardVersionId
    ? publishing.versions?.find(
        version => version.versionId === activeStoryboardVersionId
      )
    : null;
  const publishingCoverAssetId = activeStoryboardVersion?.cover?.assetId ?? null;
  const shotIdentityByShotNo = new Map(
    storyShotRefs
      .filter(ref => ref.shotIdentity)
      .map(ref => [ref.shotNo, ref.shotIdentity as string])
  );
  return projectImageAssets({
    images,
    signals,
    validShotNos: Array.from(
      new Set([
        ...shots.map(shot => shot.shotNo),
        ...storyShotRefs.map(ref => ref.shotNo),
      ])
    ),
    validShotIdentities: storyShotRefs
      .map(ref => ref.shotIdentity)
      .filter((identity): identity is string => Boolean(identity)),
    shotIdentityByShotNo,
    publishingCoverAssetId,
    availabilityByImageId,
  });
}
