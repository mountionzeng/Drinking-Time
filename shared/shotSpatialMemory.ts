import { isExplicitSceneSwitchText, type SpatialAnchorSource } from "./shotSpatialAnchor";
import { requestsStaticSceneChange } from "./startEndFrameConsistency";

const CAMERA_ANGLE_ONLY = /拉远|推近|推进|拉进|俯视|仰拍|跟拍|摇到|换机位|换视角|另一机位|另一视角|平视|远景|全景|camera angle|wide shot|close[- ]?up/iu;

/** Only a same-scene camera change inherits the finalized static-object layout. */
export function sameSceneCameraAngleConstraint(
  instruction: string,
  memory: Pick<ShotSpatialMemoryEntry, "confirmedSceneImageId" | "staticSceneChange" | "worldStageMap"> | null
): string {
  if (!memory?.confirmedSceneImageId || !CAMERA_ANGLE_ONLY.test(instruction)) return "";
  if (isExplicitSceneSwitchText(instruction) || requestsStaticSceneChange(instruction)) return "";
  return `同场景换机位硬约束：以已定稿图 #${memory.confirmedSceneImageId} 为唯一场景基准${memory.staticSceneChange ? `（本镜定稿变化：${memory.staticSceneChange}）` : ""}，只改变拍摄距离与机位角度；${memory.worldStageMap ? `既有三维空间：${memory.worldStageMap}。` : ""}全部已登记的固定建筑、地平线/天空特征与地面道具/工事必须留在对应三维透视位置，严禁物件消失或凭空增删。`;
}

const SYSTEM_SCENE_WRAPPER = /^(?:Compose a NEW camera angle, shot scale|Edit strictly from the supplied reference image)/i;
const SYSTEM_SCENE_LINE = /^(?:图\s*[12]\s+(?:provides|is)|Attached reference images|MULTI-REFERENCE|CRITICAL:)|https?:\/\//iu;
const SYSTEM_SCENE_NOISE = /Compose a NEW camera angle|Edit strictly from|ONLY art style|DO NOT copy|Single continuous full-bleed film frame|no split-screen|color palette|costume\/character design|architectural world continuity|for visual continuity ONLY/iu;

export function cleanScenePromptDraft(input: unknown): string {
  if (typeof input !== "string") return "";
  const text = input.trim();
  if (!SYSTEM_SCENE_WRAPPER.test(text)) return text;
  return text.split(/\r?\n/u).map(line => line.trim())
    .filter(line => /\p{Script=Han}/u.test(line) && !SYSTEM_SCENE_LINE.test(line) && !SYSTEM_SCENE_NOISE.test(line))
    .filter(line => /[\p{Script=Han}]{2,}/u.test(line.replace(/图\s*[12]/gu, "")))
    .join("\n");
}

export function sceneRevisionFromAdoptedImage(image: { id: number; parentImageId?: number | null; prompt?: string | null }) {
  const prompt = cleanScenePromptDraft(image.prompt);
  return {
    confirmedSceneImageId: image.id,
    sceneParentImageId: image.parentImageId ?? null,
    staticSceneChange: requestsStaticSceneChange(prompt) ? prompt : undefined,
  };
}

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
  confirmedSceneImageId?: number | null;
  sceneParentImageId?: number | null;
  sceneRevision?: number;
  staticSceneChange?: string;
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
    ...(normalizeImageId(obj.confirmedSceneImageId) ? {
      confirmedSceneImageId: normalizeImageId(obj.confirmedSceneImageId),
      sceneParentImageId: normalizeImageId(obj.sceneParentImageId),
      sceneRevision: Math.max(0, Math.trunc(Number(obj.sceneRevision) || 0)),
      staticSceneChange: cleanText(obj.staticSceneChange, 360),
    } : {}),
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
    ...(patch.confirmedSceneImageId || existing?.confirmedSceneImageId ? {
      confirmedSceneImageId: patch.confirmedSceneImageId ?? existing?.confirmedSceneImageId,
      sceneParentImageId: patch.confirmedSceneImageId ? patch.sceneParentImageId ?? null : existing?.sceneParentImageId,
      sceneRevision: (existing?.sceneRevision ?? 0) + (patch.staticSceneChange && patch.confirmedSceneImageId !== existing?.confirmedSceneImageId ? 1 : 0),
      staticSceneChange: pickText(patch.staticSceneChange, existing?.staticSceneChange ?? "", 360),
    } : {}),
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
      current.staticSceneChange ? `本镜定稿地面与固定物变化：${current.staticSceneChange}。除非用户明确要求改物件，换机位仍保留已定稿的建筑、天空和地面物件，按同一三维坐标换透视。` : "",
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
