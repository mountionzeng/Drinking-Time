import type { CreationEditorShot } from "@/features/creationEditor/types";
import {
  overlappingBaseShotIds,
  shotExplicitImageIds,
} from "@/features/creationEditor/warehouseShotMedia";
import type { StoryMaterialState } from "@shared/storyMaterial";
import { extractExplicitTargetShotNo } from "./sceneVisualHook";

export type InferredEditTargetShot = {
  stableShotId: string;
  shotNo: number;
  selectionImageId?: number;
  reason: string;
};

/**
 * Resolves which shot a chat image-edit request belongs to.
 * When referenced images belong to a specific shot (including a V1 base shot
 * overlaid by an active V2 upper-layer shot), promote/route cleanly to that
 * shot rather than drifting or leaving the output orphaned.
 */
export function inferImageEditTargetShot(input: {
  refImageIds: readonly number[];
  shots: readonly CreationEditorShot[];
  materialState?: StoryMaterialState | null;
  activeStableShotId?: string | null;
  activeSelectionImageId?: number | null;
  warehouseStableShotId?: string | null;
  instruction?: string;
}): InferredEditTargetShot | null {
  const {
    refImageIds,
    shots,
    materialState,
    activeStableShotId,
    activeSelectionImageId,
    warehouseStableShotId,
    instruction,
  } = input;

  const shotById = new Map<string, CreationEditorShot>();
  for (const shot of shots) {
    const id = shot.stableShotId ?? shot.shotIdentity;
    if (id) shotById.set(id, shot);
  }

  // 1. Explicit warehouse selection wins immediately.
  if (warehouseStableShotId && shotById.has(warehouseStableShotId)) {
    const shot = shotById.get(warehouseStableShotId)!;
    return {
      stableShotId: warehouseStableShotId,
      shotNo: shot.shotNo,
      reason: "来自仓库所选镜头",
    };
  }

  const items = materialState?.timeline?.items ?? [];

  // Map V1 base shot -> covering V2+ upper-layer shot(s)
  const v2CoveringBase = new Map<string, string[]>();
  const coLocatedBasesByV2 = new Map<string, Set<string>>();
  for (const item of items) {
    if ((item.visualLayer ?? 0) < 1) continue;
    const baseIds = overlappingBaseShotIds(items, item.stableShotId);
    if (!baseIds.length) continue;
    coLocatedBasesByV2.set(item.stableShotId, new Set(baseIds));
    for (const baseId of baseIds) {
      const list = v2CoveringBase.get(baseId) ?? [];
      list.push(item.stableShotId);
      v2CoveringBase.set(baseId, list);
    }
  }

  // Build imageId -> owning/associated shot IDs
  const ownersByImageId = new Map<number, Set<string>>();
  const addOwner = (imageId: number | null | undefined, stableShotId: string) => {
    if (!imageId || imageId <= 0 || !shotById.has(stableShotId)) return;
    const set = ownersByImageId.get(imageId) ?? new Set<string>();
    set.add(stableShotId);
    ownersByImageId.set(imageId, set);
  };

  for (const shot of shots) {
    const id = shot.stableShotId ?? shot.shotIdentity;
    if (!id) continue;
    for (const img of shot.imageVersions ?? []) addOwner(img.id, id);
    if (shot.imageId) addOwner(shot.imageId, id);
    for (const imgId of shotExplicitImageIds(shot)) addOwner(imgId, id);
    for (const take of shot.videoTakes ?? []) addOwner(take.sourceImageId, id);
  }

  for (const ms of materialState?.shots ?? []) {
    for (const img of ms.imageVersions ?? []) addOwner(img.id, ms.stableShotId);
    for (const img of ms.relatedImages ?? []) addOwner(img.id, ms.stableShotId);
    addOwner(ms.currentImage?.id, ms.stableShotId);
    for (const take of ms.videoTakes ?? []) addOwner(take.sourceImageId, ms.stableShotId);
  }

  for (const img of materialState?.warehouseImages ?? []) {
    if (img.shotIdentity) addOwner(img.id, img.shotIdentity);
    for (const libId of img.libraryShotIds ?? []) addOwner(img.id, libId);
  }

  const refMatchesTarget = (imageId: number, targetShotId: string): boolean => {
    const owners = ownersByImageId.get(imageId);
    if (!owners || owners.size === 0) return true; // unowned / neutral
    if (owners.has(targetShotId)) return true;
    const coLocated = coLocatedBasesByV2.get(targetShotId);
    if (coLocated) {
      for (const baseId of coLocated) {
        if (owners.has(baseId)) return true;
      }
    }
    return false;
  };

  // 1.5 Explicit target shot named in instruction ("放在第一个镜头里面") takes priority.
  if (instruction) {
    const explicitShotNo = extractExplicitTargetShotNo(instruction);
    if (explicitShotNo != null) {
      const explicitShot = shots.find(
        shot => shot.shotNo === explicitShotNo && Boolean(shot.stableShotId ?? shot.shotIdentity)
      );
      if (explicitShot) {
        return {
          stableShotId: (explicitShot.stableShotId ?? explicitShot.shotIdentity)!,
          shotNo: explicitShot.shotNo,
          reason: `明确指定第 ${String(explicitShot.shotNo).padStart(2, "0")} 镜`,
        };
      }
    }
  }

  // 2. If user currently selected a shot and all referenced images belong to it (or its co-located V1 base), keep it.
  if (activeStableShotId && shotById.has(activeStableShotId)) {
    const shot = shotById.get(activeStableShotId)!;
    const allCompatible =
      refImageIds.length === 0 ||
      refImageIds.every(id => refMatchesTarget(id, activeStableShotId));
    if (allCompatible) {
      return {
        stableShotId: activeStableShotId,
        shotNo: shot.shotNo,
        ...(activeSelectionImageId != null
          ? { selectionImageId: activeSelectionImageId }
          : {}),
        reason: "当前选中镜头（参考图一致）",
      };
    }
  }

  // 3. Otherwise infer directly from referenced images, promoting covered V1 base shots to their active V2 overlay.
  const voteCounts = new Map<string, number>();
  for (const imgId of refImageIds) {
    const owners = ownersByImageId.get(imgId);
    if (!owners) continue;
    const effective = new Set<string>();
    for (const ownerId of owners) {
      const coveringV2s = v2CoveringBase.get(ownerId);
      if (coveringV2s?.length) {
        for (const v2Id of coveringV2s) {
          if (shotById.has(v2Id)) effective.add(v2Id);
        }
      } else {
        effective.add(ownerId);
      }
    }
    for (const candidateId of effective) {
      voteCounts.set(candidateId, (voteCounts.get(candidateId) ?? 0) + 1);
    }
  }

  if (voteCounts.size > 0) {
    const ranked = [...voteCounts.entries()].sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const shotA = shotById.get(a[0])?.shotNo ?? 9999;
      const shotB = shotById.get(b[0])?.shotNo ?? 9999;
      return shotA - shotB;
    });
    const bestId = ranked[0][0];
    const bestShot = shotById.get(bestId)!;
    return {
      stableShotId: bestId,
      shotNo: bestShot.shotNo,
      reason: `参考图均属于第 ${String(bestShot.shotNo).padStart(2, "0")} 镜`,
    };
  }

  // 4. Fallback to active shot if present.
  if (activeStableShotId && shotById.has(activeStableShotId)) {
    const shot = shotById.get(activeStableShotId)!;
    return {
      stableShotId: activeStableShotId,
      shotNo: shot.shotNo,
      ...(activeSelectionImageId != null
        ? { selectionImageId: activeSelectionImageId }
        : {}),
      reason: "当前选中镜头",
    };
  }

  return null;
}
