import type { ImageAsset } from "@shared/imageAsset";
import { frameVersionName, keyframesByImage, type ShotKeyframe } from "@shared/storyKeyframes";
import type { StoryMaterialState, StoryTimelineItem } from "@shared/storyMaterial";
import type { ChatImageRevision } from "@shared/chatImageRevision";
import { displayShotCode } from "@shared/shotIdentity";
import { resolveShotImageOwner } from "@shared/shotImageOwnership";
import { shotConversationImages } from "@/features/storyAgent/shotConversation";
import type { CreationEditorShot } from "./types";
import type { StoryArtDirection, StoryArtRecipe } from "@shared/artDirection";
import type { VisualAssetVersion } from "@shared/visualAssets";

export type WarehouseAudio = {
  id: number;
  displayName: string;
  mediaKind: string;
  durationFrames: number;
  createdAt: string | Date;
  audioUrl: string;
  stableShotId?: string | null;
};
export type WarehouseMedia = {
  key: string;
  id: number;
  kind: "image" | "video" | "audio" | "asset";
  role: string;
  url: string | null;
  createdAt: number;
  version: string;
  durationSec?: number;
  originalName?: string;
  ready: boolean;
  renderState?: "rendering" | "failed" | "unknown";
  aspectRatio?: string;
  frame?: ShotKeyframe;
  assetVersion?: VisualAssetVersion;
  artRecipe?: StoryArtRecipe;
  stableShotId?: string | null;
};
export type WarehouseShotGroup = {
  id: string;
  shotCode?: string;
  subject?: string;
  items: WarehouseMedia[];
};
export const WHOLE_STORY_MEDIA = "warehouse:whole-story";
export const UNASSIGNED_MEDIA = "warehouse:unassigned";
const time = (value: string | number | Date | undefined) => {
  const result = value == null ? NaN : +new Date(value);
  return Number.isFinite(result) ? result : 0;
};
export function warehouseMediaOrder(a: WarehouseMedia, b: WarehouseMedia) {
  const aFailed = a.renderState === "failed" ? 1 : 0;
  const bFailed = b.renderState === "failed" ? 1 : 0;
  if (aFailed !== bFailed) return aFailed - bFailed;
  if (!a.createdAt || !b.createdAt) {
    if (a.createdAt) return -1;
    if (b.createdAt) return 1;
  }
  return (
    b.createdAt - a.createdAt || b.id - a.id || a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key)
  );
}
function imageRole(shot: CreationEditorShot, id: number) {
  try {
    const params = JSON.parse(shot.generationParams || "{}");
    const roles = params.storyboardFrameRoles ?? {};
    if ((roles.firstImageId ?? params.firstFrameImageId) === id) return "首帧";
    if ((roles.lastImageId ?? params.lastFrameImageId) === id) return "尾帧";
    if (
      (roles.referenceImageIds ?? params.referenceFrameImageIds ?? []).includes(
        id
      )
    )
      return "参考帧";
  } catch {
    /* Old assets may have no structured frame role. */
  }
  return "图片";
}

/** Explicit references survive legacy assets that predate stable shot ownership. */
export function shotExplicitImageIds(
  shot: Pick<
    CreationEditorShot,
    "publishingVideo" | "timelineItem" | "generationParams"
  >
): number[] {
  const ids = [...(shot.publishingVideo?.referenceImageIds ?? [])];
  for (const id of [
    shot.publishingVideo?.referenceImageId,
    shot.timelineItem?.referencedImageId,
  ])
    if (id) ids.push(id);
  ids.push(...(shot.timelineItem?.imageClips ?? []).map(clip => clip.imageId));
  try {
    const params = JSON.parse(shot.generationParams || "{}");
    const roles = params.storyboardFrameRoles ?? {};
    ids.push(
      ...[
        roles.firstImageId,
        roles.lastImageId,
        params.firstFrameImageId,
        params.lastFrameImageId,
        ...(Array.isArray(roles.referenceImageIds)
          ? roles.referenceImageIds
          : []),
        ...(Array.isArray(params.referenceFrameImageIds)
          ? params.referenceFrameImageIds
          : []),
      ]
    );
  } catch {
    /* Plain-text parameters carry no explicit references. */
  }
  return [...new Set(ids.filter(id => Number.isSafeInteger(id) && id > 0))];
}

/**
 * When a V2+ upper-layer shot overlays a V1 base shot at the same timeline span
 * substantially, return V1 candidates for contextual lookup, not ownership.
 */
export function overlappingBaseShotIds(
  items: readonly StoryTimelineItem[] | undefined,
  stableShotId: string
): string[] {
  if (!items?.length || !stableShotId) return [];
  const target = items.find(i => i.stableShotId === stableShotId);
  if (
    !target ||
    (target.visualLayer ?? 0) < 1 ||
    typeof target.timelineStartFrame !== "number"
  ) {
    return [];
  }
  const tStart = target.timelineStartFrame;
  const tDur =
    target.durationFrames ??
    Math.max(1, Math.round(((target.plannedDurationMs ?? 3000) / 1000) * 30));
  const tEnd = tStart + tDur;
  return items
    .filter(item => {
      if (
        item.stableShotId === stableShotId ||
        (item.visualLayer ?? 0) !== 0 ||
        typeof item.timelineStartFrame !== "number"
      ) {
        return false;
      }
      const bStart = item.timelineStartFrame;
      const bDur =
        item.durationFrames ??
        Math.max(1, Math.round(((item.plannedDurationMs ?? 3000) / 1000) * 30));
      return tDur > 0 && Math.min(tEnd, bStart + bDur) - Math.max(tStart, bStart) >= tDur / 2;
    })
    .map(item => item.stableShotId);
}

/** A read-only archive projection. Grouping never adopts, renames or copies assets. */
export function buildWarehouseShotGroups(input: {
  storyId: number;
  shots: readonly CreationEditorShot[];
  materialState?: StoryMaterialState | null;
  revisions?: readonly ChatImageRevision[];
  audio?: readonly WarehouseAudio[];
  artDirection?: StoryArtDirection;
}): WarehouseShotGroup[] {
  const state =
    input.materialState?.storyId === input.storyId ? input.materialState : null;
  const images = new Map<number, ImageAsset>();
  for (const image of [
    ...(state?.visualAssets?.images ?? []),
    ...(state?.shots.flatMap(s => [
      ...s.imageVersions,
      ...(s.relatedImages ?? []),
      ...(s.imageGenerationReferences ?? []),
      ...(s.imageGenerationReference ? [s.imageGenerationReference] : []),
    ]) ?? []),
    ...(state?.warehouseImages ?? state?.unassignedImages ?? []),
  ])
    if (image.storyId === input.storyId) images.set(image.id, image);
  const frames = keyframesByImage(state?.keyframeFamilies);
  const groups: WarehouseShotGroup[] = [];
  const usedImages = new Set<number>();
  const usedTakes = new Set<number>();
  const liveShotIds = new Set(input.shots.flatMap(shot => {
    const id = shot.stableShotId ?? shot.shotIdentity;
    return id ? [id] : [];
  }));
  const referencesByImage = new Map<number, Set<string>>();
  const addReference = (imageId: number, shotId: string) => {
    const ids = referencesByImage.get(imageId) ?? new Set<string>();
    ids.add(shotId);
    referencesByImage.set(imageId, ids);
  };
  for (const shot of input.shots) {
    const id = shot.stableShotId ?? shot.shotIdentity;
    if (!id) continue;
    const timelineItem = state?.timeline?.items.find(item => item.stableShotId === id) ?? shot.timelineItem;
    for (const imageId of shotExplicitImageIds({ ...shot, timelineItem })) addReference(imageId, id);
  }
  const asImage = (
    image: Pick<ImageAsset, "id" | "imageUrl"> & Partial<ImageAsset>,
    role: string,
    at?: number
  ): WarehouseMedia => ({
    key: `image:${image.id}`,
    id: image.id,
    kind: "image",
    role,
    url: image.imageUrl,
    createdAt: time(image.createdAt) || at || 0,
    version: "",
    ready: Boolean(image.imageUrl && image.availability !== "missing"),
    stableShotId: resolveShotImageOwner({ shotIdentity: image.shotIdentity, liveShotIds, referenceShotIds: referencesByImage.get(image.id) }),
  });
  const allTakes = new Map(
    [
      ...(state?.shots.flatMap(s => s.videoTakes) ?? []),
      ...(state?.unassignedVideoTakes ?? []),
      ...(state?.reusableVideoTakes ?? []),
    ]
      .filter(t => t.storyId === input.storyId)
      .map(t => [t.id, t])
  );
  const asVideo = (
    take: NonNullable<StoryMaterialState>["unassignedVideoTakes"][number]
  ): WarehouseMedia => ({
    key: `video:${take.id}`,
    id: take.id,
    kind: "video",
    role: "视频",
    url: take.videoUrl,
    createdAt: time(take.createdAt),
    version: "",
    durationSec: take.durationSec ?? undefined,
    aspectRatio: take.aspectRatio,
    renderState: ["submitted", "processing"].includes(take.status) ? "rendering" : take.status === "failed" ? "failed" : take.status === "timeout" ? "unknown" : undefined,
    ready: Boolean(
      take.videoUrl && ["available", "unfollowable"].includes(take.status)
    ),
  });
  for (const shot of input.shots) {
    const id = shot.stableShotId ?? shot.shotIdentity;
    if (!id) continue;
    const material = state?.shots.find(s => s.stableShotId === id);
    const revisions = (input.revisions ?? []).filter(
      r => r.stableShotId === id
    );
    const timelineItem = state?.timeline?.items.find(item => item.stableShotId === id);
    const timelineTakeIds = new Set([timelineItem?.primaryVideoEdit?.takeId, ...(timelineItem?.visualClips ?? []).map(clip => clip.takeId)]);
    const shotTakes = [...allTakes.values()].filter(
      take => take.stableShotId === id || timelineTakeIds.has(take.id)
    );
    const related = [
      ...(material?.imageVersions ?? []),
      ...(material?.relatedImages ?? []),
    ].map(i => i.id);
    const pinned: number[] = [];
    if (material?.currentImage?.id) {
      related.push(material.currentImage.id);
      pinned.push(material.currentImage.id);
    }
    for (const take of shotTakes) {
      if (take.sourceImageId && take.sourceImageId > 0) {
        related.push(take.sourceImageId);
        pinned.push(take.sourceImageId);
      }
    }
    const latestFamilyIds = (state?.keyframeFamilies ?? []).flatMap(f =>
      f.stableShotId === id && f.latestImageId != null ? [f.latestImageId] : []
    );
    related.push(...latestFamilyIds);
    const explicitShotIds = shotExplicitImageIds({ ...shot, timelineItem: timelineItem ?? shot.timelineItem });
    related.push(...explicitShotIds);
    pinned.push(...latestFamilyIds, ...explicitShotIds, ...(material?.transitionRelatedImageIds ?? []));
    related.push(...revisions.flatMap(r => r.candidates.map(c => c.imageId)));
    const pinnedSet = new Set(pinned);
    const items = new Map<string, WarehouseMedia>();
    for (const image of shotConversationImages(
      [...images.values()],
      id,
      related
    )) {
      const card = asImage(image, imageRole(shot, image.id));
      if (card.stableShotId && card.stableShotId !== id && !pinnedSet.has(image.id)) continue;
      usedImages.add(image.id);
      const frame = frames.get(image.id);
      if (frame && !pinnedSet.has(image.id) && (frame.stableShotId !== id || frame.latestImageId !== image.id)) continue;
      items.set(`image:${image.id}`, { ...card, frame });
    }
    for (const revision of revisions)
      for (const image of revision.candidates) {
        if (frames.has(image.imageId)) continue;
        const stored = images.get(image.imageId);
        if (stored && asImage(stored, "图片").stableShotId && !items.has(`image:${image.imageId}`)) continue;
        if (!items.has(`image:${image.imageId}`))
          items.set(
            `image:${image.imageId}`,
            asImage(
              { id: image.imageId, imageUrl: image.imageUrl },
              imageRole(shot, image.imageId),
              revision.createdAt
            )
          );
        usedImages.add(image.imageId);
      }
    for (const take of shotTakes) {
      items.set(`video:${take.id}`, asVideo(take));
      usedTakes.add(take.id);
    }
    groups.push({
      id,
      shotCode: displayShotCode(shot),
      subject: shot.subject,
      items: [...items.values()],
    });
  }
  const whole: WarehouseShotGroup = { id: WHOLE_STORY_MEDIA, items: [] };
  const unassigned: WarehouseShotGroup = { id: UNASSIGNED_MEDIA, items: [] };
  for (const image of images.values())
    if (!usedImages.has(image.id) && !frames.has(image.id))
      unassigned.items.push(asImage(image, "图片"));
  for (const take of allTakes.values())
    if (!usedTakes.has(take.id)) unassigned.items.push(asVideo(take));
  for (const asset of input.audio ?? []) {
    const group = asset.stableShotId
      ? (groups.find(g => g.id === asset.stableShotId) ?? unassigned)
      : whole;
    group.items.push({
      key: `audio:${asset.id}`,
      id: asset.id,
      kind: "audio",
      role:
        (
          {
            narration: "旁白",
            music: "音乐",
            sfx: "音效",
            ambience: "环境声",
          } as Record<string, string>
        )[asset.mediaKind] ?? "声音",
      url: asset.audioUrl,
      createdAt: time(asset.createdAt),
      version: "",
      originalName: asset.displayName,
      durationSec: asset.durationFrames / 30,
      ready: true,
    });
  }
  // Explicit bindings/references locate reusable assets; names and old shot numbers do not.
  for (const asset of state?.visualAssets?.assets ?? []) {
    const owners = groups.filter(group =>
      (state?.visualAssets?.bindings ?? []).some(binding => binding.stableShotId === group.id &&
        [binding.character, binding.pet, binding.scene, binding.style].some(ref => ref?.assetId === asset.id)) ||
      asset.versions.some(version => version.references.some(ref => group.items.some(item => item.key === `image:${ref.imageId}` || item.frame?.versions.includes(ref.imageId)))));
    const targets = owners.length ? owners : [asset.kind === "style" ? whole : unassigned];
    for (const version of asset.versions) {
      const preview = images.get(version.boardImageId ?? version.views.find(view => view.status === "pass")?.imageId ?? version.references[0]?.imageId ?? -1);
      const item: WarehouseMedia = { key: `asset:${asset.id}:${version.id}`, id: version.version, kind: "asset", role: asset.name,
        url: preview?.imageUrl ?? null, createdAt: time(version.createdAt), version: `V${String(version.version).padStart(2, "0")}`,
        originalName: asset.name, ready: true, assetVersion: version };
      targets.forEach(group => group.items.push(item));
    }
  }
  const recipes = new Map([...(input.artDirection?.recipeVersions ?? []), ...(input.artDirection?.recipe ? [input.artDirection.recipe] : [])]
    .filter(recipe => recipe.system).map(recipe => [recipe.version, recipe]));
  for (const recipe of recipes.values()) {
    const preview = images.get(recipe.system!.confirmedImageId ?? recipe.system!.referenceImageIds[0] ?? -1);
    whole.items.push({ key: `art-system:${recipe.version}`, id: recipe.version, kind: "asset", role: recipe.system!.name,
      url: preview?.imageUrl ?? null, createdAt: time(recipe.updatedAt), version: `V${String(recipe.version).padStart(2, "0")}`,
      originalName: recipe.system!.name, ready: true, artRecipe: recipe });
  }
  if (whole.items.length) groups.push(whole);
  if (unassigned.items.length) groups.push(unassigned);
  for (const group of groups) {
    // IDs, rather than adoption order, keep a version stable when the selected take changes.
    const versions = new Map<string, number>();
    for (const item of [...group.items].sort((a, b) => a.id - b.id)) {
      if (item.frame) { item.version = frameVersionName(item.frame, item.id); continue; }
      if (item.kind === "asset") continue; // Real asset/recipe versions must not be renumbered.
      const kind = item.kind === "audio" ? item.role : item.kind;
      const n = (versions.get(kind) ?? 0) + 1;
      versions.set(kind, n);
      item.version = `V${String(n).padStart(2, "0")}`;
    }
    group.items.sort(warehouseMediaOrder);
  }
  return groups;
}

/**
 * Dynamically formats an image's shot classification as `第X镜 · 第Y秒`
 * (or `Shot X · Ys` in English) based on the live shot number and timeline
 * start frame. Returns `undefined` when unclassified.
 */
export function formatWarehouseShotTimingLabel(input: {
  shot:
    | Pick<CreationEditorShot, "shotNo" | "stableShotId" | "shotIdentity">
    | null
    | undefined;
  timelineRows?: ReadonlyArray<{
    item: { stableShotId: string };
    startFrame: number;
    endFrame: number;
    visualSpans?: ReadonlyArray<{ startFrame: number; endFrame: number }>;
  }> | null;
  language?: string;
}): string | undefined {
  const { shot, timelineRows, language = "zh-CN" } = input;
  if (!shot || !Number.isFinite(shot.shotNo) || shot.shotNo <= 0) {
    return undefined;
  }
  const zh = language.toLowerCase().startsWith("zh");
  const stableId = shot.stableShotId ?? shot.shotIdentity ?? null;
  const row = stableId
    ? timelineRows?.find(entry => entry.item.stableShotId === stableId)
    : undefined;
  const startFrame = row?.startFrame;
  if (typeof startFrame === "number" && Number.isFinite(startFrame)) {
    const sec = Math.max(0, Math.round(startFrame / 30));
    return zh ? `第${shot.shotNo}镜 · 第${sec}秒` : `Shot ${shot.shotNo} · ${sec}s`;
  }
  return zh ? `第${shot.shotNo}镜` : `Shot ${shot.shotNo}`;
}

export const OPEN_SHOT_WAREHOUSE = "dt:open-shot-warehouse";
export function openShotWarehouse(storyId: number, groupId: string) {
  window.dispatchEvent(
    new CustomEvent(OPEN_SHOT_WAREHOUSE, { detail: { storyId, groupId } })
  );
}

export const SYNC_WAREHOUSE_SHOT = "dt:sync-warehouse-shot";
let latestSyncedWarehouseShot: {
  storyId: number;
  groupId: string | null;
  shotNo?: number | null;
} | null = null;

/** Read the currently active editing shot (e.g. from the chat Todo card) when Warehouse mounts. */
export function getSyncedWarehouseShot(storyId: number | null | undefined): string | null {
  if (!storyId || !latestSyncedWarehouseShot || latestSyncedWarehouseShot.storyId !== storyId) {
    return null;
  }
  return latestSyncedWarehouseShot.groupId;
}

export function getSyncedWarehouseShotDetail(
  storyId: number | null | undefined
): { groupId: string | null; shotNo?: number | null } | null {
  if (!storyId || !latestSyncedWarehouseShot || latestSyncedWarehouseShot.storyId !== storyId) {
    return null;
  }
  return {
    groupId: latestSyncedWarehouseShot.groupId,
    shotNo: latestSyncedWarehouseShot.shotNo,
  };
}

/** Quietly align the warehouse's active shot filter without forcing the drawer open. */
export function syncWarehouseShot(
  storyId: number,
  groupId: string | null,
  shotNo?: number | null
) {
  latestSyncedWarehouseShot = groupId || shotNo ? { storyId, groupId, shotNo } : null;
  window.dispatchEvent(
    new CustomEvent(SYNC_WAREHOUSE_SHOT, { detail: { storyId, groupId, shotNo } })
  );
}
