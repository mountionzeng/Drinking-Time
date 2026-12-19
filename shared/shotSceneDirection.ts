import { z } from "zod";
import { objectRegionSchema, objectTargetsSchema } from "./shotObjectTargets";
import { fromYuan, toYuan } from "./computeMoney";
import { findVisualAssetVersion, normalizeStoryVisualAssets } from "./visualAssets";

export const SPATIAL_RELATIONS_MARKER = "【人-物空间关系与朝向】";

const detail = z.string().trim().max(220);
export const sceneLayoutSchema = z.object({
  observed: z.string().max(600),
  picturePlan: z.array(z.string().trim().min(1).max(600)).min(1).max(9).optional().catch(undefined),
  picturePlanReason: z.string().trim().max(220).optional().catch(undefined),
  regions: z.array(objectRegionSchema).max(8).optional(),
  people: z.array(z.object({
    role: detail.min(1), count: detail, clothing: detail, position: detail,
    facing: detail.optional(),
    action: detail, target: detail, gaze: detail,
  })).max(20),
  objects: z.array(z.object({ name: detail.min(1), position: detail })).max(30),
  relations: z.array(z.object({
    subject: detail.min(1),
    relation: detail.min(1),
    object: detail.min(1),
    note: detail.optional(),
  })).max(20).optional(),
  orientationIssues: z.array(detail).max(12).optional(),
  omit: z.array(detail).max(12),
  uncertain: z.array(detail).max(12),
});
export type SceneLayout = z.infer<typeof sceneLayoutSchema>;
export const sceneAllowanceSchema = z.object({
  stableShotId: z.string().min(1).max(128), imageId: z.number().int().positive().optional(),
  localTargets: objectTargetsSchema.optional(),
  key: z.string().length(64), estimatedCny: z.number().finite().nonnegative(),
});
export type SceneAllowance = z.infer<typeof sceneAllowanceSchema>;
export const sceneRenderTotal = (imageCny: number, readingCny = 0) => toYuan(fromYuan(imageCny) + fromYuan(readingCny));

/** Only the intended arrangement is rendered. Observations and orientationIssues describe mistakes in the source. */
export function sceneLayoutText(layout: SceneLayout) {
  return [
    ...layout.people.map(p => [p.role, p.count, p.clothing, p.position,
      p.facing && `朝向：${p.facing}`, p.action,
      p.target && `动作对象：${p.target}`, p.gaze && `视线：${p.gaze}`].filter(Boolean).join("，")),
    ...layout.objects.map(o => [o.name, o.position].filter(Boolean).join("，")),
    ...(layout.relations ?? []).map(r =>
      `关系：${r.subject} → ${r.relation} → ${r.object}${r.note ? `（${r.note}）` : ""}`
    ),
    layout.omit.length ? "不入画：" + layout.omit.join("、") : "",
  ].filter(Boolean).join("\n");
}

export type ShotSceneRecord = {
  stableShotId: string;
  confirmed?: string;
  localSources?: Array<{ sourceKey: string; layout: SceneLayout }>;
  sources?: Array<{ sourceKey: string; requestKey: string; quoteKey: string; layout: SceneLayout }>;
  reading?: { key: string; attempt: string; startedAt: number; status: "reading" | "ready" | "failed"; layout?: SceneLayout; authFailed?: boolean; providerError?: "insufficient_quota" };
};
export function sceneRecords(body: Record<string, unknown>): ShotSceneRecord[] {
  return Array.isArray(body.shotSceneDirections) ? body.shotSceneDirections : [];
}
export function confirmedShotScene(body: Record<string, unknown>, shot: Record<string, unknown>) {
  const id = shot.stableShotId || shot.shotIdentity;
  return sceneRecords(body).find(row => row.stableShotId === id)?.confirmed ?? "";
}

export function latestShotSceneIssues(
  body: Record<string, unknown>,
  shot: Record<string, unknown>
): string[] {
  const id = shot.stableShotId || shot.shotIdentity;
  const row = sceneRecords(body).find(item => item.stableShotId === id);
  if (!row) return [];
  const fromReading =
    row.reading?.status === "ready" ? row.reading.layout?.orientationIssues : undefined;
  const fromSource = row.sources?.[row.sources.length - 1]?.layout?.orientationIssues;
  const issues = fromReading?.length ? fromReading : fromSource ?? [];
  return [...new Set(issues.map(item => item.trim()).filter(Boolean))].slice(0, 6);
}

const DIRECTED_ACTION_RE =
  /(?:朝|朝着|向|面向|面对|对着|冲着)([^\s，,。；;！!？?]{1,10}?)(?:方向|上方|那边)?(?:一边[^\s，,。；;]{1,4}[，,、]?\s*)?(?:大声|高声|抬头|仰头|用力)?(喊话|喊|呼喊|招手|挥手|举枪|射击|开火|瞄准|进攻|冲锋|靠近|仰望|望去|看去|递|送|指)/gu;

const OBJECT_CONTACT_RE =
  /(抬着担架|抬担架|扛着|握枪|举枪|托住|递给|接过|绳(?:子|索)?[^，,。；;]{0,8}垂(?:下|落))/u;

/**
 * 零成本本地抽取：从中文描述/台词中识别明确的人-物定向动作、高低仰俯关系与手持接触约束，
 * 用于防止模型把“朝城头喊话”画成背对城墙朝镜头喊。
 */
export function extractSpatialRelationsGuidance(text: string): {
  summaryLines: string[];
  promptDirectives: string[];
  hasDirectedAction: boolean;
} {
  const source = text.trim();
  if (!source) {
    return { summaryLines: [], promptDirectives: [], hasDirectedAction: false };
  }
  const summaryLines: string[] = [];
  const promptDirectives: string[] = [];
  const seenTargets = new Set<string>();
  let hasDirectedAction = false;

  for (const match of source.matchAll(DIRECTED_ACTION_RE)) {
    const rawTarget = (match[1] ?? "").trim().replace(/(?:上|里|边|处)$/, "");
    const verb = (match[2] ?? "").trim();
    if (!rawTarget || !verb) continue;
    const key = `${rawTarget}:${verb}`;
    if (seenTargets.has(key)) continue;
    seenTargets.add(key);
    hasDirectedAction = true;
    summaryLines.push(
      `定向动作「朝${rawTarget}${verb}」：主体须正面或侧身面向${rawTarget}（视线、躯干与手势指向${rawTarget}），严禁背对${rawTarget}朝镜头或空处。`
    );
    promptDirectives.push(
      `Spatial orientation constraint: the actor performing "${verb}" toward "${rawTarget}" MUST orient their face, torso, gaze, and active hand/weapon directly toward "${rawTarget}" (use three-quarter rear or side-profile framing when "${rawTarget}" is in the background or upper level); NEVER turn the actor's back to "${rawTarget}" just to face the camera.`
    );
  }

  if (
    /(?:城墙下|墙下|墙脚|城下|楼下|桥下)/.test(source) &&
    /(?:城头|墙头|城垛|楼上|桥上|高处|上方)/.test(source)
  ) {
    hasDirectedAction = true;
    const line =
      "高低空间关系：目标位于上方/后方时，下方执行动作的人物须抬头仰望并面向高处目标，禁止正脸背墙。";
    if (!summaryLines.includes(line)) summaryLines.push(line);
    promptDirectives.push(
      "Elevation constraint: when the target sits above/behind the foreground actor (e.g. parapet/wall top vs wall foot), frame the lower actor looking up and angled toward that upper target—never front-facing the camera with their back to it."
    );
  }

  if (/(?:背对|侧身|转身|仰头|抬头|俯视)/.test(source)) {
    const line = "朝向姿态锁定：严格保持原文指定的背对/侧身/抬头/俯视角度与方向。";
    if (!summaryLines.includes(line)) summaryLines.push(line);
  }

  if (OBJECT_CONTACT_RE.test(source)) {
    const line =
      "人-物接触与方向：保持道具与执行者双手物理接触，担架/枪械/绳索的朝向须与行进方向或目标物体一致。";
    if (!summaryLines.includes(line)) summaryLines.push(line);
    promptDirectives.push(
      "Prop-actor contact constraint: keep each held or carried object (stretcher, rifle, rope, etc.) physically supported by its actor's hands with barrel/axis/path aligned to the stated target or direction of movement."
    );
  }

  return {
    summaryLines: summaryLines.slice(0, 6),
    promptDirectives: promptDirectives.slice(0, 4),
    hasDirectedAction,
  };
}

export function formatSpatialRelationsBlock(input: {
  confirmedScene?: string | null;
  userSpatialNote?: string | null;
  sourceText?: string | null;
}): string {
  const manual = (input.userSpatialNote ?? "").trim() || (input.confirmedScene ?? "").trim();
  const auto = extractSpatialRelationsGuidance(
    [manual, input.sourceText ?? ""].filter(Boolean).join("\n")
  );
  const lines: string[] = [];
  if (manual) {
    lines.push(`已确认调度：${manual}`);
  }
  for (const line of auto.summaryLines) {
    if (!lines.includes(line)) lines.push(line);
  }
  for (const dir of auto.promptDirectives) {
    if (!lines.includes(dir)) lines.push(dir);
  }
  if (!lines.length) return "";
  return `${SPATIAL_RELATIONS_MARKER}\n${lines.join("\n")}`;
}
export function shotSceneFacts(body: Record<string, unknown>, shot: Record<string, unknown>) {
  const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
  const id = text(shot.stableShotId) || text(shot.shotIdentity);
  const confirmed = confirmedShotScene(body, shot);
  const aggregate = normalizeStoryVisualAssets(body.visualAssets, { legacyArtDirection: body.artDirection ?? {} });
  const binding = aggregate.bindings.find(b => b.stableShotId === id);
  const facts: string[] = [];
  for (const kind of ["character", "pet", "scene"] as const) {
    const ref = binding?.[kind];
    const item = ref && findVisualAssetVersion(aggregate, ref);
    if (!item || !["locked", "superseded"].includes(item.version.status)) continue;
    const f = item.version.fixedFacts;
    const values = Object.entries(f).filter(([key]) => key !== "kind").flatMap(([, value]) => Array.isArray(value) ? value : [value]).filter(Boolean);
    if (values.length) facts.push([item.asset.name, ...values].join("，"));
  }
  return [confirmed, ...facts, ...[shot.characterReference, shot.wardrobeReference, shot.hairReference,
    !confirmed && shot.performance, shot.sceneReference].map(text)].filter(Boolean).join("\n");
}
