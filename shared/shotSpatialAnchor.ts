export type SpatialAnchorSource = "user" | "auto-widest" | "none";

export type EstablishingShotLike = {
  shotNo: number;
  stableShotId: string;
  currentImage?: { id: number; imageUrl?: string | null; prompt?: string | null } | null;
  imageVersions?: Array<{ id: number; imageUrl?: string | null; prompt?: string | null }>;
};

export type EstablishingAnchorCandidate = {
  imageId: number;
  imageUrl: string;
  shotNo: number;
  label: string;
};

export type ResolvedShotSpatialAnchor = {
  source: SpatialAnchorSource;
  imageIds: number[];
  anchorImageId: number | null;
  anchorImageUrl: string | null;
  anchorShotNo: number | null;
  label: string;
};

const SCENE_SWITCH_RE =
  /换(?:个|成)?(?:场景|背景|地点|年代)|另(?:一个|外一个)(?:场景|地方|年代)|全新场景|切换到(?:现代|室内|海边)|现代(?:都市|城市|街景|办公室|教室|卧室|咖啡馆|地铁|高铁|机场)|写字楼|赛博朋克|科幻太空|外太空/u;

const WIDE_ESTABLISHING_RE = /全景|远景|广角|大场面|群像|wide|establishing|ensemble/iu;
const TIGHT_OR_REVERSE_RE = /特写|近景|close[- ]?up|reverse[- ]angle|反打/iu;

export function isExplicitSceneSwitchText(text: string): boolean {
  return SCENE_SWITCH_RE.test(text);
}

/**
 * Select the widest confirmed establishing frame from earlier shots so spatial
 * layout, architecture, and opposing group positions inherit from the story's
 * widest anchor instead of being reinvented from scratch.
 */
export function selectWidestEstablishingAnchor(input: {
  shots: EstablishingShotLike[];
  currentShotNo: number;
  currentStableShotId: string;
  excludeImageIds?: number[];
}): EstablishingAnchorCandidate | null {
  const excluded = new Set((input.excludeImageIds ?? []).filter(id => id > 0));
  const earlierShots = input.shots
    .filter(
      shot =>
        shot.stableShotId !== input.currentStableShotId &&
        shot.shotNo < input.currentShotNo
    )
    .sort((a, b) => b.shotNo - a.shotNo);
  if (!earlierShots.length) return null;

  const hasRecentWithImages = earlierShots.some(
    shot =>
      shot.shotNo >= input.currentShotNo - 2 &&
      Boolean(
        shot.currentImage?.imageUrl ||
          shot.imageVersions?.some(v => Boolean(v?.imageUrl))
      )
  );
  const pool = hasRecentWithImages
    ? earlierShots.filter(shot => shot.shotNo >= input.currentShotNo - 2)
    : earlierShots;

  let best: { score: number; candidate: EstablishingAnchorCandidate } | null = null;
  for (const shot of pool) {
    const distance = input.currentShotNo - shot.shotNo;
    const distanceScore = distance === 1 ? 6 : distance === 2 ? 3 : 0;
    const seen = new Set<number>();
    const items: Array<{ id: number; imageUrl: string; prompt?: string | null; isCurrent: boolean }> = [];
    if (shot.currentImage?.id && shot.currentImage.imageUrl) {
      seen.add(shot.currentImage.id);
      items.push({
        id: shot.currentImage.id,
        imageUrl: shot.currentImage.imageUrl,
        prompt: shot.currentImage.prompt,
        isCurrent: true,
      });
    }
    for (const ver of shot.imageVersions ?? []) {
      if (!ver?.id || !ver.imageUrl || seen.has(ver.id)) continue;
      seen.add(ver.id);
      items.push({
        id: ver.id,
        imageUrl: ver.imageUrl,
        prompt: ver.prompt,
        isCurrent: false,
      });
    }
    for (const item of items) {
      if (excluded.has(item.id)) continue;
      const text = item.prompt ?? "";
      const score =
        distanceScore +
        (item.isCurrent ? 5 : 0) +
        (WIDE_ESTABLISHING_RE.test(text) ? 6 : 0) -
        (TIGHT_OR_REVERSE_RE.test(text) ? 3 : 0);
      if (
        !best ||
        score > best.score ||
        (score === best.score && item.id > best.candidate.imageId)
      ) {
        best = {
          score,
          candidate: {
            imageId: item.id,
            imageUrl: item.imageUrl,
            shotNo: shot.shotNo,
            label: `第 ${String(shot.shotNo).padStart(2, "0")} 镜最广定场图 #${item.id}`,
          },
        };
      }
    }
  }
  return best?.candidate ?? null;
}

function findImageUrlById(shots: EstablishingShotLike[], imageId: number): string | null {
  for (const shot of shots) {
    if (shot.currentImage?.id === imageId && shot.currentImage.imageUrl) {
      return shot.currentImage.imageUrl;
    }
    const matched = shot.imageVersions?.find(v => v.id === imageId && Boolean(v.imageUrl));
    if (matched?.imageUrl) return matched.imageUrl;
  }
  return null;
}

/**
 * Single authoritative two-tier spatial anchor resolver shared by server and client:
 * 1. If the user explicitly provided reference image(s), follow them strictly.
 * 2. Otherwise (unless switching to a brand-new scene), automatically inherit the
 *    widest confirmed establishing frame from earlier shots.
 */
export function resolveShotSpatialAnchor(input: {
  userReferenceImageIds?: number[];
  sceneOverridden?: boolean;
  instruction?: string;
  shots: EstablishingShotLike[];
  currentShotNo: number;
  currentStableShotId: string;
  confirmedSceneImageId?: number | null;
}): ResolvedShotSpatialAnchor {
  const userIds = Array.from(
    new Set(
      (input.userReferenceImageIds ?? []).filter(
        id => Number.isInteger(id) && id > 0
      )
    )
  );
  if (userIds.length > 0) {
    const primaryId = userIds[0]!;
    return {
      source: "user",
      imageIds: userIds,
      anchorImageId: primaryId,
      anchorImageUrl: findImageUrlById(input.shots, primaryId),
      anchorShotNo: null,
      label: `用户指定参考 ${userIds.map(id => `#${id}`).join("、")}`,
    };
  }

  if (input.sceneOverridden || isExplicitSceneSwitchText(input.instruction ?? "")) {
    return {
      source: "none",
      imageIds: [],
      anchorImageId: null,
      anchorImageUrl: null,
      anchorShotNo: null,
      label: "",
    };
  }

  const confirmedId = input.confirmedSceneImageId;
  const confirmedUrl = confirmedId ? findImageUrlById(input.shots, confirmedId) : null;
  if (confirmedId && confirmedUrl) return {
    source: "auto-widest", imageIds: [confirmedId], anchorImageId: confirmedId,
    anchorImageUrl: confirmedUrl, anchorShotNo: input.currentShotNo, label: `已定稿场景 #${confirmedId}`,
  };
  const widest = selectWidestEstablishingAnchor({
    shots: input.shots,
    currentShotNo: input.currentShotNo,
    currentStableShotId: input.currentStableShotId,
  });
  if (!widest) {
    return {
      source: "none",
      imageIds: [],
      anchorImageId: null,
      anchorImageUrl: null,
      anchorShotNo: null,
      label: "",
    };
  }

  return {
    source: "auto-widest",
    imageIds: [widest.imageId],
    anchorImageId: widest.imageId,
    anchorImageUrl: widest.imageUrl,
    anchorShotNo: widest.shotNo,
    label: widest.label,
  };
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function positiveId(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * Collect concise character portrait reference labels (e.g. `伪军 #2431`, `战士 #2515`)
 * so the frontend composer can transparently show which portraits will be auto-inherited.
 */
export function collectStoryPortraitLabels(body: unknown, limit = 6): string[] {
  const obj = recordOf(body);
  const byName = new Map<string, number>();

  const assets = recordOf(obj.visualAssets).assets;
  if (Array.isArray(assets)) {
    for (const raw of assets) {
      const asset = recordOf(raw);
      if (asset.kind !== "character") continue;
      const name = typeof asset.name === "string" ? asset.name.trim() : "";
      if (!name) continue;
      const versions = Array.isArray(asset.versions) ? asset.versions.map(recordOf) : [];
      const pickIdentityId = (v: Record<string, unknown> | undefined): number | undefined => {
        if (!v || !Array.isArray(v.references)) return undefined;
        const hit = v.references
          .map(recordOf)
          .find(r => r.role === "character-identity" && positiveId(r.imageId));
        return hit ? positiveId(hit.imageId) : undefined;
      };
      const portraitId =
        pickIdentityId(versions.find(v => typeof v.id === "string" && v.id && v.id === asset.portraitVersionId)) ??
        pickIdentityId(versions.findLast(v => v.status === "locked")) ??
        pickIdentityId(versions.findLast(v => pickIdentityId(v) !== undefined));
      if (portraitId && !byName.has(name)) {
        byName.set(name, portraitId);
      }
    }
  }

  if (Array.isArray(obj.characters)) {
    for (const raw of obj.characters) {
      const ch = recordOf(raw);
      const name = typeof ch.name === "string" ? ch.name.trim() : "";
      if (!name || byName.has(name)) continue;
      const outfitId = positiveId(recordOf(ch.outfitReference).imageId);
      const identityId = positiveId(ch.identityImageId);
      const id = outfitId ?? identityId;
      if (id) byName.set(name, id);
    }
  }

  return Array.from(byName.entries())
    .slice(0, limit)
    .map(([name, id]) => `${name} #${id}`);
}
