import { z } from "zod";
import { objectRegionSchema, objectTargetsSchema } from "./shotObjectTargets";
import { fromYuan, toYuan } from "./computeMoney";
import { findVisualAssetVersion, normalizeStoryVisualAssets } from "./visualAssets";

export const SPATIAL_RELATIONS_MARKER = "【人-物空间关系与朝向】";

export const UNIVERSAL_SPATIAL_ANALYSIS_CONTRACT = [
  "每次分析图像或规划画面时，必须明确核对并确认四项空间与动作关系：",
  "1) 人物-物体关联动作：明确谁对哪个物体/谁执行什么动作、手部接触或支撑关系；",
  "2) 朝向与视线：执行定向动作的主体须正面或侧身面向目标对象，严禁为迎合镜头而背对目标；",
  "3) 真实物理距离与高度落差：按建筑、地形与人体真实比例保持纵深与间距，严禁把高处俯视或远距画面压缩成两米贴脸；",
  "4) 主体人数与构图边界：明确区分单人特写与多人/群像动作，标明必须排除的旧动作或旧构图。",
].join("\n");

export const UNIVERSAL_SPATIAL_ANALYSIS_CONTRACT_EN =
  "On every image analysis or edit plan, explicitly verify and state four spatial/action facts: " +
  "(1) actor-object linked actions and physical hand/prop contact or support; " +
  "(2) actor facing direction and gaze aligned to the action target (never turn away from the target just to face the camera); " +
  "(3) authentic physical distance and elevation drop matching real architecture/terrain scale (never collapse height or separation to 2 meters); " +
  "(4) subject count and framing boundary (distinguish single close-up vs ensemble action, and state any old action or layout to exclude).";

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
    distance: detail.optional(),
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
      `关系：${r.subject} → ${r.relation} → ${r.object}${r.distance ? `（距离：${r.distance}）` : ""}${r.note ? `（${r.note}）` : ""}`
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
  /(?:朝|朝着|向|面向|面对|对着|冲着)([^\s，,。；;！!？?]{1,10}?)(?:方向|上方|那边)?(?:一边[^\s，,。；;]{1,4}[，,、]?\s*)?(?:大声|高声|抬头|仰头|用力)?(喊话|喊|呼喊|招手|挥手|举枪|射击|开火|瞄准|进攻|冲锋|靠近|走近|仰望|俯瞰|望去|看去|看向|看着|盯着|凝视|递给|递|送|交给|指向|指|推开|拉住|扶起|抱起|交谈|对话)/gu;

const OBJECT_CONTACT_RE =
  /(抬着担架|抬担架|扛着|握枪|举枪|托住|递给|接过|拿着|握着|举着|端着|提着|抱着|牵着|推着|扶着|骑着|靠着|倚着|打开|关上|绳(?:子|索)?[^，,。；;]{0,8}垂(?:下|落))/u;

export type FrameSpatialIntent = {
  recomposeRequired: boolean;
  forbidSingleForegroundHero: boolean;
  widerFraming: boolean;
  ensembleAction: boolean;
  perspectiveChange: boolean;
  highAngleDownward: boolean;
  closeUpRequested: boolean;
  hasDistanceScaleRule: boolean;
  overrideShotType?: string;
  exclusions: string[];
};

const WIDER_FRAMING_RE =
  /(?:拉(?:得|的)?更广|拉远|再广一点|广一点|全景|远景|广角|大场面|更宽广)/u;
const FORBID_SINGLE_HERO_RE =
  /(?:不要(?:显示|只拍|只画|画|留)?(?:一个|单|某一个)人|不要单人|别只画一个人|不是一个人)/u;
const ENSEMBLE_ACTION_RE =
  /(?:大家都在|所有人都在|众人|群像|一起战斗|都在战斗|都在打|全员|多[人名].{0,6}(?:战斗|进攻|射击|冲锋))/u;
const PERSPECTIVE_CHANGE_RE =
  /(?:改(?:成|为).{0,14}视角|换(?:成|个).{0,14}视角|以.{0,12}(?:向上|向下|俯视|仰视|背面|侧面|高处).{0,6}视角|从.{0,10}(?:往下|向下|往上|向上)(?:看|望|拍))/u;
const HIGH_ANGLE_DOWNWARD_RE =
  /(?:(?:城头|墙头|城垛|楼上|天台|屋顶|阳台|窗边|桥上|山顶|高台|悬崖|高处).{0,12}(?:向下|往下|俯视|俯拍|看下去)|(?:向下望|往下看|俯视|俯拍).{0,16}(?:城墙|城头|城垛|城下|士兵|战士|楼下|街面|街道|人群|路人|河面|桥下|山下|地面|下方|广场|院子|战场))/u;
const CITY_WALL_SCENE_RE = /(?:城头|城墙|城垛|城门)/u;
const CLOSE_UP_RE = /(?:特写|近景|近拍)/u;
const EXPLICIT_DISTANCE_RE =
  /(?:距离|隔着|不要太近|不可能这么近|保持距离|远一点|几[十百]米|高差|落差)/u;
const EXCLUSION_CLAUSE_RE =
  /(?:不要|不能|别画|别拍|去掉|移除)([^，,。；;！!？?\n]{2,24}?)(?=(?:[，,。；;！!？?\n]|要(?:显示|画|拍|表现|体现|保持)|而是|改[为成]|$))/gu;

export function analyzeFrameSpatialIntent(text: string): FrameSpatialIntent {
  const source = text.trim();
  if (!source) {
    return {
      recomposeRequired: false,
      forbidSingleForegroundHero: false,
      widerFraming: false,
      ensembleAction: false,
      perspectiveChange: false,
      highAngleDownward: false,
      closeUpRequested: false,
      hasDistanceScaleRule: false,
      exclusions: [],
    };
  }
  const widerFraming = WIDER_FRAMING_RE.test(source);
  const forbidSingleForegroundHero = FORBID_SINGLE_HERO_RE.test(source);
  const ensembleAction = ENSEMBLE_ACTION_RE.test(source);
  const perspectiveChange = PERSPECTIVE_CHANGE_RE.test(source);
  const highAngleDownward = HIGH_ANGLE_DOWNWARD_RE.test(source);
  const closeUpRequested = CLOSE_UP_RE.test(source);
  const explicitDistance = EXPLICIT_DISTANCE_RE.test(source);
  const hasDistanceScaleRule = highAngleDownward || explicitDistance;
  const recomposeRequired =
    widerFraming ||
    forbidSingleForegroundHero ||
    ensembleAction ||
    perspectiveChange ||
    highAngleDownward;
  const exclusions: string[] = [];
  for (const match of source.matchAll(EXCLUSION_CLAUSE_RE)) {
    const item = (match[1] ?? "").trim();
    if (!item || exclusions.includes(item)) continue;
    exclusions.push(item);
    if (exclusions.length >= 3) break;
  }
  const overrideShotType =
    widerFraming || ensembleAction || forbidSingleForegroundHero
      ? "全景/远景"
      : highAngleDownward && closeUpRequested
        ? "高处长焦俯拍（保留纵深与真实距离）"
        : highAngleDownward
          ? "高处俯视全景"
          : undefined;
  return {
    recomposeRequired,
    forbidSingleForegroundHero,
    widerFraming,
    ensembleAction,
    perspectiveChange,
    highAngleDownward,
    closeUpRequested,
    hasDistanceScaleRule,
    overrideShotType,
    exclusions,
  };
}

/**
 * 零成本本地抽取：从中文描述/台词中识别适用于任意故事题材的四维空间调度意图
 * （朝向 · 物理距离与高差比例 · 群像/动作重构 · 显式排除）。
 */
export function extractSpatialRelationsGuidance(text: string): {
  summaryLines: string[];
  promptDirectives: string[];
  hasDirectedAction: boolean;
  intent: FrameSpatialIntent;
} {
  const source = text.trim();
  const intent = analyzeFrameSpatialIntent(source);
  if (!source) {
    return { summaryLines: [], promptDirectives: [], hasDirectedAction: false, intent };
  }
  const summaryLines: string[] = [];
  const promptDirectives: string[] = [];
  const seenTargets = new Set<string>();
  let hasDirectedAction = false;

  const isEnsembleWide =
    intent.forbidSingleForegroundHero || intent.ensembleAction || intent.widerFraming;

  if (isEnsembleWide) {
    summaryLines.push(
      "主体与构图覆写：解除底图单人前景构图，拉远为宽广群像视野；多名人物同时呈现各自战斗动作，严禁单个放大前景主角占据画面。"
    );
    promptDirectives.push(
      "COMPOSITION REBUILD (OVERRIDES 图1 LAYOUT): Do NOT copy 图1's single oversized foreground figure or medium framing. Pull back into a wide ensemble view; scale all soldiers to full-body/mid-distant proportions actively fighting across the scene, with no dominant foreground hero."
    );
  }

  if (intent.highAngleDownward) {
    const isCityWallScene = CITY_WALL_SCENE_RE.test(source);
    if (isCityWallScene) {
      if (intent.closeUpRequested) {
        summaryLines.push(
          "高差与真实距离（俯视+特写解算）：城墙高 8–12 米，下方人物距城头至少 15–35 米；用长焦景深与前景极边缘重度虚化（或省略贴近人物的城垛）拉开纵深，严禁把下方人物画成贴在垛口 2 米内。"
        );
        promptDirectives.push(
          "Distance & elevation scale (CRITICAL): preserve authentic 8–12m wall height and 15–35m battle separation—NEVER place the lower actor 2 meters against the parapet like a low balcony. For a tight downward view, use telephoto compression, heavy foreground bokeh at the extreme edge, and atmospheric haze to show steep vertical drop and true distance."
        );
      } else {
        summaryLines.push(
          "高差与真实距离：保持高处与下方 8–12 米垂直落差与 15–35 米真实间距，下方人物按远近透视缩小，严禁压缩纵深贴脸。"
        );
        promptDirectives.push(
          "Distance & elevation scale: maintain authentic 8–12m vertical drop and 15–35m horizontal separation; scale lower figures down in steep downward perspective—never collapse depth."
        );
      }
    } else if (intent.closeUpRequested) {
      summaryLines.push(
        "高差与真实距离：保持高处机位与下方地面的真实多层建筑/地形高度落差与水平纵深，按近大远小比例缩放下方人物，严禁压缩纵深画成两米贴脸；如同时要求特写，用长焦景深与前景极边缘虚化拉开层次。"
      );
      promptDirectives.push(
        "Distance & elevation scale (CRITICAL): maintain authentic multi-story / terrain vertical drop and real horizontal separation—NEVER collapse depth or place lower subjects two meters away against the foreground edge. For a tight downward view, use telephoto compression, heavy foreground bokeh at the extreme edge, and natural depth haze."
      );
    } else {
      summaryLines.push(
        "高差与真实距离：保持高处机位与下方地面的真实多层建筑/地形高度落差与水平纵深，按近大远小比例缩放下方人物，严禁压缩纵深画成两米贴脸。"
      );
      promptDirectives.push(
        "Distance & elevation scale: maintain authentic multi-story / terrain vertical drop and real horizontal separation; scale lower figures down in steep downward perspective—never collapse depth."
      );
    }
  } else if (intent.hasDistanceScaleRule) {
    summaryLines.push(
      "物理距离与纵深：严格遵守原文指定的人-人及人-物间距，按真实人体与环境比例拉开前后景层次，禁止贴脸压缩距离。"
    );
    promptDirectives.push(
      "Physical distance constraint: strictly preserve the requested spatial separation between subjects and objects with authentic human-to-environment scale and depth planes—never crowd or compress distance."
    );
  } else if (intent.perspectiveChange && !isEnsembleWide) {
    summaryLines.push(
      "机位重构：按新视角重建三维空间与机位，底图仅延续画风、服装与建筑世界观，不照搬原机位构图。"
    );
    promptDirectives.push(
      "Camera rebuild: construct the requested camera vantage from scratch; inherit only art style, costumes, and location from 图1, not its original layout."
    );
  }

  if (intent.exclusions.length > 0) {
    summaryLines.push(`明确排除：${intent.exclusions.join("、")}。`);
    promptDirectives.push(`Exclusions (MUST NOT APPEAR): ${intent.exclusions.join("; ")}.`);
  }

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
    /(?:城墙下|墙下|墙脚|城下|楼下|桥下|山下|地面|街面)/.test(source) &&
    /(?:城头|墙头|城垛|楼上|屋顶|天台|阳台|桥上|山顶|高处|上方)/.test(source)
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
    intent,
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
