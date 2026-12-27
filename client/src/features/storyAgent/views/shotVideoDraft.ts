import { formatComputeQuote } from "@shared/computeMoney";
import { estimateShotVideoCost, shotVideoPriceProfileForMode } from "@shared/shotDirector";
import { getVideoModelCapability } from "@shared/videoModelCapabilities";
import { extractImageFrameDescription } from "@shared/storyArcTimeline";
import { formatHumanFrameLabel, keyframesByImage } from "@shared/storyKeyframes";
import type { ImageAsset } from "@shared/imageAsset";
import type { ShotVideoCameraPlan } from "@shared/shotVideoCameraPlan";
import type { StoryMaterialState } from "@shared/storyMaterial";
import { displayShotCode } from "@shared/shotIdentity";
import { promptParts, referenceToken } from "./imageGenerationDraft";

export type ShotVideoRenderMode =
  | "wan-2.7"
  | "economy"
  | "kling-4.5-480p"
  | "kling-4.5-1080p";

export type ShotVideoSubmitPayload = {
  startImageId: number;
  endImageId: number | null;
  middleReferenceFrames: Array<{ imageId: number; imageUrl: string }>;
  /** Full deduplicated reference image order (`图1..图N`) for native multi-image R2V. */
  referenceImageIds?: number[];
  prompt: string;
  cameraPlan?: ShotVideoCameraPlan;
  durationSec: number;
  renderMode: ShotVideoRenderMode;
};

export function isShotVideoComposerRenderMode(
  value: unknown
): value is ShotVideoRenderMode {
  return (
    value === "wan-2.7" ||
    value === "economy" ||
    value === "kling-4.5-480p" ||
    value === "kling-4.5-1080p"
  );
}

export type ShotVideoAssetImage = {
  imageId: number;
  imageUrl: string;
  label: string;
  description: string;
  isCurrentShot: boolean;
};

export type ShotVideoTakeItem = {
  id: number;
  status: string;
  videoUrl?: string | null;
  durationSec?: number | null;
  prompt?: string | null;
  isAdopted?: boolean;
  createdAt?: string;
};

export type SavedShotVideoDraft = {
  version: 1;
  updatedAt: number;
  startImageId?: number | null;
  endImageId?: number | null;
  middleImageIds?: number[];
  referenceImageIds?: number[];
  userContent?: string;
  prompt?: string;
  cameraPlan?: ShotVideoCameraPlan;
  durationSec?: number;
  renderMode?: ShotVideoRenderMode;
};

export function videoComposerDraftStorageKey(
  storyId: number | null | undefined,
  stableShotId: string | null | undefined,
  fallbackLabel?: string
): string | null {
  if (!storyId || storyId <= 0) return null;
  const scope = stableShotId?.trim() || fallbackLabel?.trim() || "";
  if (!scope) return null;
  return `dt:video-composer-draft:${storyId}:${scope}`;
}

function defaultStorage(): Storage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function clampShotVideoDuration(
  sec: unknown,
  renderMode?: ShotVideoRenderMode
): number {
  const n = Number(sec);
  if (!Number.isFinite(n)) return 5;
  if (renderMode === "kling-4.5-480p" || renderMode === "kling-4.5-1080p") {
    const cap = getVideoModelCapability(renderMode);
    return Math.max(cap.minDurationSec, Math.min(cap.maxDurationSec, Math.round(n)));
  }
  return Math.max(2, Math.min(10, Math.round(n)));
}

export function loadShotVideoDraft(
  key: string | null,
  storage?: Pick<Storage, "getItem">
): SavedShotVideoDraft | null {
  if (!key) return null;
  const target = storage ?? defaultStorage();
  if (!target) return null;
  try {
    const raw = target.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedShotVideoDraft> | null;
    if (!parsed || parsed.version !== 1) return null;
    const startImageId =
      typeof parsed.startImageId === "number" && parsed.startImageId > 0
        ? parsed.startImageId
        : null;
    const endImageId =
      typeof parsed.endImageId === "number" && parsed.endImageId > 0
        ? parsed.endImageId
        : null;
    const middleImageIds = Array.isArray(parsed.middleImageIds)
      ? [
          ...new Set(
            parsed.middleImageIds.filter(
              (id): id is number => typeof id === "number" && id > 0
            )
          ),
        ].slice(0, 8)
      : [];
    const referenceImageIds = Array.isArray(parsed.referenceImageIds)
      ? [
          ...new Set(
            parsed.referenceImageIds.filter(
              (id): id is number => typeof id === "number" && id > 0
            )
          ),
        ].slice(0, 9)
      : [];
    const userContent =
      typeof parsed.userContent === "string" ? parsed.userContent : undefined;
    const prompt = typeof parsed.prompt === "string" ? parsed.prompt : undefined;
    const cameraPlan =
      parsed.cameraPlan &&
      typeof parsed.cameraPlan === "object" &&
      Array.isArray(parsed.cameraPlan.segments) &&
      parsed.cameraPlan.segments.length > 0
        ? parsed.cameraPlan
        : undefined;
    const hasContent =
      Boolean(startImageId) ||
      Boolean(endImageId) ||
      middleImageIds.length > 0 ||
      referenceImageIds.length > 0 ||
      Boolean(userContent && userContent.trim().length > 0) ||
      Boolean(prompt && prompt.trim().length > 0) ||
      Boolean(cameraPlan);
    if (!hasContent) return null;
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
      ...(startImageId !== null ? { startImageId } : {}),
      ...(endImageId !== null ? { endImageId } : {}),
      ...(middleImageIds.length ? { middleImageIds } : {}),
      ...(referenceImageIds.length ? { referenceImageIds } : {}),
      ...(userContent !== undefined ? { userContent } : {}),
      ...(prompt !== undefined ? { prompt } : {}),
      ...(cameraPlan ? { cameraPlan } : {}),
      ...(parsed.durationSec !== undefined
        ? {
            durationSec: clampShotVideoDuration(
              parsed.durationSec,
              isShotVideoComposerRenderMode(parsed.renderMode) ? parsed.renderMode : undefined
            ),
          }
        : {}),
      ...(isShotVideoComposerRenderMode(parsed.renderMode)
        ? { renderMode: parsed.renderMode }
        : {}),
    };
  } catch {
    return null;
  }
}

export function saveShotVideoDraft(
  key: string | null,
  draft: Omit<SavedShotVideoDraft, "version" | "updatedAt">,
  storage?: Pick<Storage, "setItem">
): SavedShotVideoDraft | null {
  if (!key) return null;
  const target = storage ?? defaultStorage();
  if (!target) return null;
  const startImageId =
    typeof draft.startImageId === "number" && draft.startImageId > 0
      ? draft.startImageId
      : null;
  const endImageId =
    typeof draft.endImageId === "number" && draft.endImageId > 0
      ? draft.endImageId
      : null;
  const middleImageIds = Array.isArray(draft.middleImageIds)
    ? [
        ...new Set(
          draft.middleImageIds.filter(
            (id): id is number => typeof id === "number" && id > 0
          )
        ),
      ].slice(0, 8)
    : [];
  const referenceImageIds = Array.isArray(draft.referenceImageIds)
    ? [
        ...new Set(
          draft.referenceImageIds.filter(
            (id): id is number => typeof id === "number" && id > 0
          )
        ),
      ].slice(0, 9)
    : [];
  const userContent =
    typeof draft.userContent === "string" ? draft.userContent : undefined;
  const prompt = typeof draft.prompt === "string" ? draft.prompt : undefined;
  const cameraPlan =
    draft.cameraPlan &&
    Array.isArray(draft.cameraPlan.segments) &&
    draft.cameraPlan.segments.length > 0
      ? draft.cameraPlan
      : undefined;
  const hasContent =
    Boolean(startImageId) ||
    Boolean(endImageId) ||
    middleImageIds.length > 0 ||
    referenceImageIds.length > 0 ||
    Boolean(userContent && userContent.trim().length > 0) ||
    Boolean(prompt && prompt.trim().length > 0) ||
    Boolean(cameraPlan);
  if (!hasContent) return null;
  const record: SavedShotVideoDraft = {
    version: 1,
    updatedAt: Date.now(),
    ...(startImageId !== null ? { startImageId } : {}),
    ...(endImageId !== null ? { endImageId } : {}),
    ...(middleImageIds.length ? { middleImageIds } : {}),
    ...(referenceImageIds.length ? { referenceImageIds } : {}),
    ...(userContent !== undefined ? { userContent } : {}),
    ...(prompt !== undefined ? { prompt } : {}),
    ...(cameraPlan ? { cameraPlan } : {}),
    ...(draft.durationSec !== undefined
      ? { durationSec: clampShotVideoDuration(draft.durationSec, draft.renderMode) }
      : {}),
    ...(draft.renderMode ? { renderMode: draft.renderMode } : {}),
  };
  try {
    target.setItem(key, JSON.stringify(record));
    return record;
  } catch {
    return null;
  }
}

export function collectShotVideoImages(
  material: StoryMaterialState,
  stableShotId: string | null | undefined,
  language = "zh-CN"
): ShotVideoAssetImage[] {
  const zh = language.toLowerCase().startsWith("zh");
  const families = keyframesByImage(material.keyframeFamilies);
  const shotCodes = new Map(
    material.shots.map(shot => [shot.stableShotId, displayShotCode(shot)])
  );
  const map = new Map<number, ImageAsset>();
  for (const img of [
    ...material.unassignedImages,
    ...material.shots.flatMap(shot => [
      ...shot.imageVersions,
      ...(shot.relatedImages ?? []),
      ...(shot.currentImage ? [shot.currentImage] : []),
    ]),
    ...(material.warehouseImages ?? []),
  ]) {
    if (
      img &&
      img.imageUrl &&
      img.availability !== "missing" &&
      (!img.storyId || img.storyId === material.storyId)
    ) {
      map.set(img.id, img);
    }
  }
  const targetShot = stableShotId
    ? material.shots.find(s => s.stableShotId === stableShotId)
    : undefined;
  const targetTimelineItem = stableShotId
    ? material.timeline?.items?.find(it => it.stableShotId === stableShotId)
    : undefined;
  const currentShotIds = new Set<number>([
    ...(targetShot?.imageVersions ?? []).map(i => i.id),
    ...(targetShot?.currentImage ? [targetShot.currentImage.id] : []),
    ...(typeof targetTimelineItem?.referencedImageId === "number" &&
    targetTimelineItem.referencedImageId > 0
      ? [targetTimelineItem.referencedImageId]
      : []),
    ...(targetTimelineItem?.imageClips ?? [])
      .map(c => c.imageId)
      .filter((id): id is number => typeof id === "number" && id > 0),
  ]);

  const isOwnedByShot = (img: ImageAsset): boolean => {
    if (!stableShotId) return false;
    if (currentShotIds.has(img.id)) return true;
    if (img.shotIdentity === stableShotId) return true;
    if (img.libraryShotIds?.includes(stableShotId)) return true;
    return false;
  };

  const labelFor = (img: ImageAsset): string => {
    const frame = families.get(img.id);
    if (frame) return formatHumanFrameLabel(frame, img.id, language);
    const ids = img.libraryShotIds ?? (img.shotIdentity ? [img.shotIdentity] : []);
    const codes = ids.flatMap(id => (shotCodes.has(id) ? [shotCodes.get(id)!] : []));
    const source = codes.length
      ? `${zh ? "镜头" : "Shot"} ${codes.join(" / ")}`
      : zh
        ? "仓库图片"
        : "Library image";
    return `${source} · #${img.id}`;
  };

  const items: ShotVideoAssetImage[] = Array.from(map.values()).map(img => ({
    imageId: img.id,
    imageUrl: img.imageUrl,
    label: labelFor(img),
    description: extractImageFrameDescription(img.prompt),
    isCurrentShot: isOwnedByShot(img),
  }));

  items.sort((a, b) => {
    if (a.isCurrentShot !== b.isCurrentShot) return a.isCurrentShot ? -1 : 1;
    return b.imageId - a.imageId;
  });
  return items;
}

export function collectShotVideoTakes(
  material: StoryMaterialState,
  stableShotId: string | null | undefined,
  secondaryStableShotId?: string | null
): ShotVideoTakeItem[] {
  const targetIds = new Set(
    [stableShotId, secondaryStableShotId].filter((id): id is string => Boolean(id?.trim()))
  );
  if (!targetIds.size) return [];
  const byId = new Map<number, ShotVideoTakeItem>();
  for (const shot of material.shots) {
    if (!targetIds.has(shot.stableShotId)) continue;
    const adoptedId = shot.currentVideo?.id ?? null;
    for (const take of shot.videoTakes ?? []) {
      const existing = byId.get(take.id);
      const isAdopted = Boolean(existing?.isAdopted) || adoptedId === take.id;
      byId.set(take.id, {
        id: take.id,
        status: take.status,
        videoUrl: take.videoUrl,
        durationSec: take.durationSec,
        prompt: take.prompt,
        isAdopted,
        createdAt: take.createdAt,
      });
    }
  }
  return Array.from(byId.values()).sort((a, b) => b.id - a.id);
}

export function estimateShotVideoComposerCost(input: {
  durationSec: number;
  renderMode: ShotVideoRenderMode;
}): { durationSec: number; estimatedCny: number; label: string } {
  const durationSec = clampShotVideoDuration(input.durationSec, input.renderMode);
  const priceProfile = shotVideoPriceProfileForMode(input.renderMode);
  const estimate = estimateShotVideoCost({
    durationSec,
    motion: "low",
    priceProfile,
  });
  return {
    durationSec,
    estimatedCny: estimate.estimatedCny,
    label: formatComputeQuote(estimate.estimatedCny),
  };
}

export function buildInitialVideoPromptDoc(input: {
  summary?: string;
  imageIds: readonly number[];
}): string {
  const summary = input.summary?.trim() ?? "";
  if (summary && promptParts(summary).some(part => part.key?.startsWith("image:"))) {
    return summary;
  }
  const uniqueIds = [
    ...new Set(input.imageIds.filter(id => Number.isFinite(id) && id > 0).map(Math.round)),
  ];
  const leadTokens = uniqueIds.map(id => referenceToken(`image:${id}`)).join(" ");
  if (leadTokens && summary) return `${leadTokens} ${summary}`;
  return leadTokens || summary;
}

export function extractVideoPromptReferences(
  doc: string,
  availableImageIds?: ReadonlySet<number>
): { imageIds: number[]; plainText: string } {
  const imageIds: number[] = [];
  const orderById = new Map<number, number>();
  const chunks: string[] = [];

  for (const part of promptParts(doc)) {
    if (part.key === undefined) {
      chunks.push(part.text);
      continue;
    }
    const match = /^image:(\d+)$/.exec(part.key);
    if (!match) continue;
    const id = Number(match[1]);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    if (availableImageIds && !availableImageIds.has(id)) continue;
    let order = orderById.get(id);
    if (order === undefined) {
      imageIds.push(id);
      order = imageIds.length;
      orderById.set(id, order);
    }
    chunks.push(`图${order}`);
  }

  return {
    imageIds,
    plainText: chunks
      .join("")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]{2,}/g, " ")
      .trim(),
  };
}

export function getVideoModelFrameLimitState(
  renderMode: ShotVideoRenderMode,
  refCount: number
): { maxFrames: number; exceeded: boolean; limitMessage: string | null } {
  const cap = getVideoModelCapability(renderMode);
  const maxFrames = cap.maxFramesPerCall;
  if (refCount > maxFrames) {
    return {
      maxFrames,
      exceeded: true,
      limitMessage: `已达到图像上限（${cap.label} 最多支持 ${maxFrames} 张参考图，当前已选 ${refCount} 张）`,
    };
  }
  return { maxFrames, exceeded: false, limitMessage: null };
}
