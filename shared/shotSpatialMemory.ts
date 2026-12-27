import type { SpatialAnchorSource } from "./shotSpatialAnchor";

export type ShotSpatialMemoryEntry = {
  stableShotId: string;
  shotNo: number;
  anchorSource: SpatialAnchorSource;
  anchorImageId: number | null;
  anchorLabel: string;
  worldStageMap: string;
  characterPlacement: string;
  emotionBeat: string;
  narrativeGoal: string;
  cameraAngle: string;
  cameraAngleRationale: string;
  updatedAt: number;
};

export type ShotSpatialMemoryPatch = Partial<Omit<ShotSpatialMemoryEntry, "stableShotId" | "shotNo">> & {
  stableShotId: string;
  shotNo: number;
};

const MAX_SPATIAL_MEMORY_ENTRIES = 60;

function cleanText(value: unknown, max = 320): string {
  if (typeof value !== "string") return "";
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length <= max ? normalized : `${normalized.slice(0, max - 1).trim()}…`;
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalizeAnchorSource(value: unknown): SpatialAnchorSource {
  return value === "user" || value === "auto-widest" ? value : "none";
}

function normalizeImageId(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function normalizeEntry(raw: unknown): ShotSpatialMemoryEntry | null {
  const obj = recordOf(raw);
  const stableShotId = cleanText(obj.stableShotId, 128);
  const shotNo = Math.max(0, Math.round(Number(obj.shotNo) || 0));
  if (!stableShotId || shotNo <= 0) return null;
  return {
    stableShotId,
    shotNo,
    anchorSource: normalizeAnchorSource(obj.anchorSource),
    anchorImageId: normalizeImageId(obj.anchorImageId),
    anchorLabel: cleanText(obj.anchorLabel, 120),
    worldStageMap: cleanText(obj.worldStageMap, 400),
    characterPlacement: cleanText(obj.characterPlacement, 360),
    emotionBeat: cleanText(obj.emotionBeat, 120),
    narrativeGoal: cleanText(obj.narrativeGoal, 200),
    cameraAngle: cleanText(obj.cameraAngle, 120),
    cameraAngleRationale: cleanText(obj.cameraAngleRationale, 240),
    updatedAt: typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0,
  };
}

export function readShotSpatialMemoryList(body: unknown): ShotSpatialMemoryEntry[] {
  const rawList = recordOf(body).shotSpatialMemory;
  if (!Array.isArray(rawList)) return [];
  const entries = rawList
    .map(normalizeEntry)
    .filter((entry): entry is ShotSpatialMemoryEntry => Boolean(entry));
  entries.sort((a, b) => a.shotNo - b.shotNo || a.updatedAt - b.updatedAt);
  return entries;
}

export function upsertShotSpatialMemory(
  body: unknown,
  patch: ShotSpatialMemoryPatch,
  now = Date.now()
): ShotSpatialMemoryEntry[] {
  const stableShotId = cleanText(patch.stableShotId, 128);
  const shotNo = Math.max(0, Math.round(patch.shotNo || 0));
  if (!stableShotId || shotNo <= 0) return readShotSpatialMemoryList(body);

  const list = readShotSpatialMemoryList(body);
  const existing = list.find(item => item.stableShotId === stableShotId);
  const pickText = (next: string | undefined, prev: string, max: number) => {
    const cleaned = next !== undefined ? cleanText(next, max) : "";
    return cleaned || prev;
  };
  const nextAnchorSource =
    patch.anchorSource && patch.anchorSource !== "none"
      ? patch.anchorSource
      : existing?.anchorSource ?? "none";
  const nextEntry: ShotSpatialMemoryEntry = {
    stableShotId,
    shotNo,
    anchorSource: nextAnchorSource,
    anchorImageId:
      patch.anchorImageId !== undefined && normalizeImageId(patch.anchorImageId)
        ? normalizeImageId(patch.anchorImageId)
        : existing?.anchorImageId ?? null,
    anchorLabel: pickText(patch.anchorLabel, existing?.anchorLabel ?? "", 120),
    worldStageMap: pickText(patch.worldStageMap, existing?.worldStageMap ?? "", 400),
    characterPlacement: pickText(patch.characterPlacement, existing?.characterPlacement ?? "", 360),
    emotionBeat: pickText(patch.emotionBeat, existing?.emotionBeat ?? "", 120),
    narrativeGoal: pickText(patch.narrativeGoal, existing?.narrativeGoal ?? "", 200),
    cameraAngle: pickText(patch.cameraAngle, existing?.cameraAngle ?? "", 120),
    cameraAngleRationale: pickText(
      patch.cameraAngleRationale,
      existing?.cameraAngleRationale ?? "",
      240
    ),
    updatedAt: now,
  };

  const merged = [...list.filter(item => item.stableShotId !== stableShotId), nextEntry];
  merged.sort((a, b) => a.shotNo - b.shotNo || a.updatedAt - b.updatedAt);
  if (merged.length <= MAX_SPATIAL_MEMORY_ENTRIES) return merged;
  return merged
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_SPATIAL_MEMORY_ENTRIES)
    .sort((a, b) => a.shotNo - b.shotNo || a.updatedAt - b.updatedAt);
}

export function findShotSpatialMemory(
  body: unknown,
  ref: { stableShotId?: string | null; shotNo?: number | null }
): ShotSpatialMemoryEntry | null {
  const list = readShotSpatialMemoryList(body);
  if (!list.length) return null;
  if (ref.stableShotId) {
    const byId = list.find(item => item.stableShotId === ref.stableShotId);
    if (byId) return byId;
  }
  if (typeof ref.shotNo === "number" && ref.shotNo > 0) {
    return list.find(item => item.shotNo === Math.round(ref.shotNo!)) ?? null;
  }
  return null;
}

export function findInheritedWorldStageMemory(
  body: unknown,
  currentShotNo: number,
  currentStableShotId: string
): ShotSpatialMemoryEntry | null {
  const candidates = readShotSpatialMemoryList(body).filter(
    item =>
      item.stableShotId !== currentStableShotId &&
      item.shotNo < currentShotNo &&
      Boolean(item.worldStageMap || item.characterPlacement)
  );
  if (!candidates.length) return null;
  return candidates[candidates.length - 1] ?? null;
}

export function formatShotSpatialMemoryLine(entry: ShotSpatialMemoryEntry): string {
  const code = `第 ${String(entry.shotNo).padStart(2, "0")} 镜`;
  const parts = [
    entry.anchorLabel ? `定场：${entry.anchorLabel}` : "",
    entry.worldStageMap ? `空间：${entry.worldStageMap}` : "",
    entry.characterPlacement ? `站位：${entry.characterPlacement}` : "",
    entry.emotionBeat ? `情绪：${entry.emotionBeat}` : "",
    entry.narrativeGoal ? `叙事：${entry.narrativeGoal}` : "",
    entry.cameraAngle
      ? `机位：${entry.cameraAngle}${entry.cameraAngleRationale ? `（${entry.cameraAngleRationale}）` : ""}`
      : entry.cameraAngleRationale
        ? `机位依据：${entry.cameraAngleRationale}`
        : "",
  ].filter(Boolean);
  return parts.length ? `${code} · ${parts.join("；")}` : "";
}

export function formatShotSpatialMemoryPromptBlock(
  current: ShotSpatialMemoryEntry | null,
  inherited?: ShotSpatialMemoryEntry | null
): string {
  const lines: string[] = [];
  if (inherited) {
    const inheritedParts = [
      inherited.anchorLabel ? `前序定场图：${inherited.anchorLabel}` : "",
      inherited.worldStageMap ? `既有三维空间：${inherited.worldStageMap}` : "",
      inherited.characterPlacement ? `既有双方站位：${inherited.characterPlacement}` : "",
    ].filter(Boolean);
    if (inheritedParts.length) {
      lines.push(
        `承接前序第 ${String(inherited.shotNo).padStart(2, "0")} 镜记忆：${inheritedParts.join("；")}`
      );
    }
  }
  if (current) {
    const currentParts = [
      current.anchorLabel ? `定场依据：${current.anchorLabel}` : "",
      current.worldStageMap ? `本镜三维空间：${current.worldStageMap}` : "",
      current.characterPlacement ? `本镜人物站位：${current.characterPlacement}` : "",
      current.emotionBeat ? `情绪阶段：${current.emotionBeat}` : "",
      current.narrativeGoal ? `叙事目的：${current.narrativeGoal}` : "",
      current.cameraAngle
        ? `已确认机位角度：${current.cameraAngle}${current.cameraAngleRationale ? `（${current.cameraAngleRationale}）` : ""}`
        : current.cameraAngleRationale
          ? `机位推导依据：${current.cameraAngleRationale}`
          : "",
    ].filter(Boolean);
    if (currentParts.length) {
      lines.push(`本镜最新记忆：${currentParts.join("；")}`);
    }
  }
  if (!lines.length) return "";
  return `【镜头空间与情绪机位记忆】\n${lines.join("\n")}`;
}
