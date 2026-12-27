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

export const UNIVERSAL_DIRECTOR_MECHANICS_CONTRACT = [
  "每张关键帧都必须服务于当前情绪与剧情，并额外写清四项导演与定位要素：",
  "1) 人物身份与空间分区定位（characterPlacement）：先逐区标明画面不同位置（如高处/城头 vs 下方/前景）各自是谁、归属哪一方、分别穿哪套已确认衣着与帽型，严禁把一方服装混穿到另一方身上；",
  "2) 物理动作与人-物力学（actionMechanics）：按真实尺寸、重量、绑扎、抓握、承重与传递逻辑拆解物体如何移动、人物手部与重心如何承接（如多件器物成捆垂放、双手托底扶稳、自然承重），严禁拉长变形、漂浮悬空或无受力依据的摆拍；",
  "3) 焦距与景深语言（focalLength）：明确等效焦距与景深取舍（如 35–50mm 交代空间高差与环境压迫，50–85mm 中长焦浅景深聚焦表情、手部接触与情绪停顿）；",
  "4) 预留的镜头运动（cameraMotion）：明确该帧连成视频时摄影机如何随情绪起落运动（极缓推近、沿垂线缓慢下摇、水平跟移或收稳定格），让静态构图天然具备运动方向与情绪呼吸感。",
].join("\n");

export const UNIVERSAL_WORLD_SPACE_AND_AXIS_CONTRACT = [
  "动笔规划本镜所有关键帧或串联视频前，必须先确立全镜唯一的三维空间平面图（worldStageMap），严格遵守四条铁律：",
  "1) 先锁定同场景最广定场参考图（establishingAnchor）：分析人物与建筑空间位置前，必须优先检索并锚定前序/同场景已确认的最广视角定场图（如前一镜全景主图），直接沿用其中已确立的建筑走向、敌我/阵营方位与内外边界，严禁脱离既有定场图凭空重造新场景；",
  "2) 完整三维建筑/地形骨架与严格内外分区（worldStageMap）：严禁把城角、拐角或室内外交界处压缩成孤立单薄的一道直墙（例如城角须真实呈现两面厚重墙体 90° 交汇、宽阔墙顶马道及清晰的内外空间纵深），明确内侧/高处/阵营 A 与外侧/低处/阵营 B 的物理边界，跨帧与转场全程严禁内外颠倒或把一方人物翻到另一方背后；",
  "3) 按情绪与叙事目的推导镜头机位角度（cameraAngleIntent）：严禁为了展示全局而默认使用冷漠抽离的 45° 上帝俯视角；必须先明确当前情绪阶段、叙事目的与观众共情主体（如仰攻压迫/破冰震撼/仰望敬畏用低仰拍、平等对峙用平视、居高审视/动摇压迫才用俯拍），据此选定仰/平/俯机位与景别；",
  "4) 跨帧 180° 摄影轴线锁（180° Camera Axis Lock）：拟用 start_end 连成连续视频的关键帧必须保持摄影机始终处于同一侧轴线（严禁首尾帧 180° 翻转内外左右方位）；确需反打视角时必须改用 cut_on_action + single_start。",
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
  /(?:改(?:成|为).{0,14}视角|换(?:成|个).{0,14}视角|以.{0,12}(?:向上|向下|俯视|仰视|背面|侧面|高处).{0,6}视角|从.{0,10}(?:往下|向下|往上|向上)(?:看|望|拍)|(?:第[一二三四1-4]张图|图[1-4])的视角|保留(?:这个|原|当前)视角)/u;
const MULTI_REF_ROLE_RE =
  /(?:第[一二三四1-4]张图|图[1-4])[^。；;\n]{0,20}(?:视角|构图|机位|动作|姿势)[^。；;\n]{0,36}(?:参考|借用|沿用)[^。；;\n]{0,24}(?:第[一二三四1-4]张图|图[1-4])|(?:细节|刻画|颜色|配色|画风)[^。；;\n]{0,16}(?:参考|借用|沿用)[^。；;\n]{0,20}(?:第[一二三四1-4]张图|图[1-4])/u;
const FOREGROUND_INTERACTION_RE =
  /(?:最前方|前景|画面最前|门前|墙头|城头|墙角)[^，,。；;\n]{0,18}(?:飘过|飘扬|举起|举着|垂下|送下|伸出|托住|抬着|挡住|跨过)/u;
const KEEP_PERSPECTIVE_RE = /保留(?:这个|原|当前)视角/u;
const HIGH_ANGLE_DOWNWARD_RE =
  /(?:(?:城头|墙头|城垛|楼上|天台|屋顶|阳台|窗边|桥上|山顶|高台|悬崖|高处).{0,12}(?:向下|往下|俯视|俯拍|看下去)|(?:向下望|往下看|俯视|俯拍).{0,16}(?:城墙|城头|城垛|城下|士兵|战士|楼下|街面|街道|人群|路人|河面|桥下|山下|地面|下方|广场|院子|战场))/u;
const CITY_WALL_SCENE_RE = /(?:城头|城墙|城垛|城门)/u;
const CORNER_OR_MULTI_WALL_RE =
  /(?:城角|墙角|城头拐角|城墙拐角|直角转角|瓮城|角楼|L形城墙|两面城墙)/u;
const CLOSE_UP_RE = /(?:特写|近景|近拍)/u;
const EXPLICIT_DISTANCE_RE =
  /(?:距离|隔着|不要太近|不可能这么近|保持距离|远一点|几[十百]米|高差|落差)/u;
const FACE_NOT_DARK_RE =
  /(?:脸|面部|五官)[^，,。；;\n]{0,8}(?:不要|不能|别)[^，,。；;\n]{0,6}(?:黑|暗|阴影|看不清)|(?:不要|不能|别)[^，,。；;\n]{0,4}(?:黑脸|暗脸)/u;
const LEADING_CONNECTIVE_RE =
  /^(?:还有(?:就是)?|另外|而且|并且|但是|不过|其实|就是|注意|尤其|先|请|再|也|都|就|那|那么|这个)+/u;
const EXCLUSION_CLAUSE_RE =
  /([^，,。；;！!？?\n]{0,18}?)(不要|不能|别画|别拍|去掉|移除)([^，,。；;！!？?\n]{2,24}?)(?=(?:[，,。；;！!？?\n]|就只[有要留]|只(?:保留|[有要留需])|仅(?:保留|[有要留需])|保留|保持|换[为成]|但(?:是)?|而(?:是)?|改[为成]|要(?:显示|画|拍|表现|体现|保持)|$))/gu;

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
  const keepPerspective = KEEP_PERSPECTIVE_RE.test(source);
  const highAngleDownward = HIGH_ANGLE_DOWNWARD_RE.test(source);
  const closeUpRequested = CLOSE_UP_RE.test(source);
  const explicitDistance = EXPLICIT_DISTANCE_RE.test(source);
  const hasDistanceScaleRule = highAngleDownward || explicitDistance;
  const recomposeRequired =
    widerFraming ||
    forbidSingleForegroundHero ||
    ensembleAction ||
    (!keepPerspective && (highAngleDownward || perspectiveChange));
  const exclusions: string[] = [];
  for (const match of source.matchAll(EXCLUSION_CLAUSE_RE)) {
    const rawSubject = (match[1] ?? "").trim().replace(LEADING_CONNECTIVE_RE, "").trim();
    const negWord = (match[2] ?? "").trim();
    const rawTail = (match[3] ?? "").trim();
    if (!rawTail) continue;
    const isCopulaPredicate = /^是/.test(rawTail);
    const meaningfulSubject =
      rawSubject.length >= 2 && !/^(?:这里|那里|这个|那个|这样|那样|然后|同时)$/.test(rawSubject)
        ? rawSubject
        : "";
    const item =
      meaningfulSubject && (isCopulaPredicate || /(?:背景|脸|面部|五官|人物|墙|围墙|城墙|衣服|枪|武器|道具|画面|前景|后景)/.test(meaningfulSubject))
        ? `${meaningfulSubject}${negWord}${rawTail}`
        : rawTail;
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
    const hasCombatCue =
      intent.ensembleAction ||
      (intent.forbidSingleForegroundHero &&
        /(?:战斗|打|进攻|射击|冲锋|士兵|战士)/.test(source));
    if (hasCombatCue) {
      summaryLines.push(
        "主体与构图覆写：解除底图单人前景构图，拉远为宽广群像视野；多名人物同时呈现各自战斗动作，严禁单个放大前景主角占据画面。"
      );
      promptDirectives.push(
        "COMPOSITION REBUILD (OVERRIDES 图1 LAYOUT): Do NOT copy 图1's single oversized foreground figure or medium framing. Pull back into a wide ensemble view; scale all soldiers to full-body/mid-distant proportions actively fighting across the scene, with no dominant foreground hero."
      );
    } else {
      summaryLines.push(
        "构图拉远覆写：解除底图近景/中景构图，拉远为宽广全景视野，按用户描述展示环境与主体，不要编造额外战斗动作。"
      );
      promptDirectives.push(
        "COMPOSITION REBUILD (OVERRIDES 图1 LAYOUT): Do NOT copy 图1's tight medium framing. Pull back into a wide establishing shot showing only the requested environment, landscape, and subjects — do NOT invent combat or unrequested action."
      );
    }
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

  if (FACE_NOT_DARK_RE.test(source)) {
    summaryLines.push(
      "面部光线锁定：画面中所有人物（包括前景和后排人物）的脸部都必须有自然清晰的暖色受光与可读五官，严禁画成黑脸、暗影剪影脸或墨色糊脸。"
    );
    promptDirectives.push(
      "FACE LIGHTING OVERRIDE (HIGHEST PRIORITY): Every visible person — BOTH foreground AND all background figures — MUST have clearly lit, readable faces with natural warm skin tones and distinct facial features; NEVER render blackened, dark-shadowed, ink-smudged, or silhouetted faces (this overrides dark ink shadow defaults)."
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

  if (MULTI_REF_ROLE_RE.test(source)) {
    const line =
      "多图角色分工：严格沿用指定视角参考图的机位、透视与构图，仅从指定细节/颜色参考图借用笔触、材质刻画与配色，禁止把视角图改成另一张图的构图。";
    if (!summaryLines.includes(line)) summaryLines.push(line);
    promptDirectives.push(
      "Multi-reference role lock: keep the exact camera angle, perspective, and spatial layout from the designated perspective reference image; borrow ONLY linework detail, texture, and color palette from the designated style/detail reference image—never swap or blend the two layouts."
    );
  }

  if (FOREGROUND_INTERACTION_RE.test(source)) {
    const keepPerspective = KEEP_PERSPECTIVE_RE.test(source);
    const line = keepPerspective
      ? "前景交互与视角锁定：严格保留当前指定机位与透视，将前景元素（如飘过的白旗、举起/送下的道具）置于画面最前方真实景深层，不遮毁主体关系与空间比例。"
      : "前景交互与纵深分层：明确区分前景元素与中远景主体，保持各自真实物理尺度、遮挡关系与运动方向一致。";
    if (!summaryLines.includes(line)) summaryLines.push(line);
    promptDirectives.push(
      keepPerspective
        ? "Foreground depth & perspective lock: preserve the exact reference camera vantage and horizon; place the requested foreground element (e.g. waving white flag or lowered prop) naturally in the foreground plane with authentic physical scale, motion, and depth overlap."
        : "Foreground depth layering: keep foreground interactive elements cleanly separated from mid/background subjects with accurate physical scale, overlap, and contact."
    );
  }

  if (CORNER_OR_MULTI_WALL_RE.test(source)) {
    const line =
      "城角与内外双侧空间：必须真实呈现两面墙体呈 90° 交汇的立体城角、宽阔墙顶马道及清晰的城内/城外双侧空间，严禁画成孤立单薄的一道直墙，且全程保持同一侧摄影轴线不越轴。";
    if (!summaryLines.includes(line)) summaryLines.push(line);
    promptDirectives.push(
      "3D corner & two-sided architecture (CRITICAL): render two thick walls meeting at an authentic 90° corner with a wide parapet walkway and clearly separated inside (interior/defenders) vs outside (exterior ground/attackers) spaces—NEVER flatten a corner into a single thin straight wall or flip inside/outside orientation."
    );
  }

  return {
    summaryLines: summaryLines.slice(0, 7),
    promptDirectives: promptDirectives.slice(0, 5),
    hasDirectedAction,
    intent,
  };
}

export function resolveStoryboardImageWeight(input: {
  explicitWeight?: number;
  usesStoryboardFrames: boolean;
  isSceneStyleOnly: boolean;
  recomposeRequired: boolean;
}): number {
  if (input.explicitWeight !== undefined) return input.explicitWeight;
  if (input.recomposeRequired) return 0.5;
  return input.usesStoryboardFrames || input.isSceneStyleOnly ? 2 : 0.5;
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
