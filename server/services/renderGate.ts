import { pictureDirections } from "../../shared/stillVisualDescription";
import { bookExposureDirection, overridesBookExposure, type BookExposure } from "../../shared/bookExposure";
import { frameSetting, frameSpaceGuidance } from "../../shared/bookFrameBlocking";
import { extractSpatialRelationsGuidance } from "../../shared/shotSceneDirection";
import {
  formatStoryWorldContinuityBlock,
  resolveStoryWorldContinuity,
} from "./characterContinuity";
import { pictureSourcePages } from "../../shared/pictureSourcePages";
import { activeArtSystemRecipe, storyImageStyleOverride } from "../../shared/artSystem";
import { normalizeStoryArtDirection } from "../../shared/artDirection";
import {
  applyInheritedDecisionsToPrompt,
  imageCreativeDecisions,
  inheritedCharacterIdentity,
  sameShot,
  type ShotMemoryRef,
} from "../../shared/storyCreativeMemory";
import type { storyMemoryImageContext } from "../../shared/storyMemoryDocument";
import { withDeadline } from "./providerDeadline";
import { renderSourceDirection, SourceFrameReadError } from "./sourceFrameReading";
import { compileCreationEmotion, type CreationEmotionSnapshot } from "../../shared/creationEmotion";
/**
 * 全站静态图片唯一的美术提示词工程入口。
 *
 * 上游只负责提供故事/镜头事实、用户指令、参考图提取出的美术 DNA；这里统一决定
 * 如何把它们编译成最终美术提示词。imageGen 等 provider adapter 只负责传图、参数和
 * 模型级安全约束，不得再偷偷补写色调、服装或审美方向。
 */
import { getActiveStyles, styleToFragments } from "./styleLibrary";
import { colorDesignSummary, colorDesignFromSummary, type ColorDesign } from "../../shared/colorHarmony";
import { selectColorHarmonyDirection } from "./colorHarmonyDirection";
import { artRecipePrompt, type ArtRecipeDNA } from "../../shared/artDirection";
import type { SemanticArtSelection } from "../../shared/semanticArtDirection";
import {
  getRecentRejectionSignals,
  getRecentEditPreferences,
  getRecentChatCorrections,
} from "../db";
import { artRepositoryPromptBlocks, type CuratedArtDna } from "./artRepository";
import { selectSemanticArtDirection } from "./semanticArtDirectionCatalog";
import { normalizeSemanticArtEvidence } from "./semanticEvidenceNormalizer";
import {
  explicitEraFromText,
  temporalVisualPromptBlock,
} from "./temporalVisualContext";

export type ImageOutputPurpose =
  | "story-frame"
  | "book-illustration"
  | "publishing-cover"
  | "publishing-album"
  | "image-edit";
export type ImageReferencePolicy =
  | "none"
  | "style-only"
  | "preserve-identity"
  | "preserve-composition";

export type LockedVisualAssetPromptContract = {
  fingerprint: string;
  kinds: Array<"character" | "pet" | "scene" | "style">;
  promptContract: string;
};

/** 渲染上下文：prompt 只承载内容事实；美术与交互意图通过独立字段传入。 */
export type RenderContext = {
  storyImage?: {
    exposure?: BookExposure;
    body: Record<string, unknown>;
    memory: ReturnType<typeof storyMemoryImageContext>;
    shot?: ShotMemoryRef;
    source: string;
    staging?: string;
    instruction?: string;
    aspectRatio: string;
    compact: boolean;
    descriptionFirst?: boolean;
    pictureDescription?: string;
    useShotSource?: boolean;
    confirmedCast?: string[];
  };
  creationEmotion?: CreationEmotionSnapshot;
  emotionArtForm?: "texture";
  prompt: string;
  /** 用户意图（如「改暖一点」） */
  intent?: string;
  /** 情绪信号 */
  emotion?: string;
  /** 用户参考图 / 原图 URL（美术判断的主要参照之一） */
  referenceImages?: string[];
  sourceOwnerId?: number;
  /** 关联镜号 */
  shotNo?: string;
  /** 关联项目 */
  projectId?: number;
  /** 关联故事（用于查询拒绝信号） */
  storyId?: number;
  /** 当前故事已经确认的原创视觉配方。存在时优先于流派库。 */
  artDirection?: ArtRecipeDNA;
  /** Visual language recorded on the chosen manuscript illustration, when available. */
  referenceArtLanguage?: string;
  conciseBookIllustration?: boolean;
  /** 用户选择的风格索引（存在 story body 里）。 */
  styleIndex?: number;
  /** 本轮需要持续遵守的、用户可见且可编辑的要求。 */
  userInstructions?: string[];
  /** 不同用途只改变产品约束，不得各自再拥有一套美术提示词。 */
  outputPurpose?: ImageOutputPurpose;
  /** 参考图只供美术 DNA，或作为修改所依赖的构图基础。 */
  referencePolicy?: ImageReferencePolicy;
  /** 四图封面探索使用固定的“1 克制 + 2 大胆 + 1 意外”梯度。 */
  fourCandidateExploration?: boolean;
  /** 故事镜头的批量候选需在构图上分叉；不影响已有画面的精确修改。 */
  candidateCompositionExploration?: boolean;
  /** 未选择上一轮任何候选时，上一整轮视觉方案都视为已拒绝。 */
  discardPreviousRound?: boolean;
  /** 当前探索轮次，用于确定性切换媒介与视觉机制。 */
  explorationRound?: number;
  /** 当前/相邻故事板画面是本轮可见事实来源。 */
  storyboardReferenceTruth?: boolean;
  /** 上游已经复制正式采用封面的美术原文；网关不得再追加或改写美术方向。 */
  preservePrompt?: boolean;
  /**
   * 目标 provider 支持长提示词（gpt-image 等）。3500 字上限本来是 Midjourney 的
   * 限制，却被套在所有 provider 上：精确改图那条路会因此把用户要求截断到 1800 字，
   * 服装、质感这类写在后面的连续性规格整段丢掉，模型收到的是半句话。
   */
  longPrompt?: boolean;
  /**
   * 用户已经逐字写好这一镜要什么，并且有参考帧在手。
   *
   * 2026-08-19 SheSelf 0307：用户写了 400 字的镜头美术要求，编译出来是 2615 字，
   * 他的要求只占 14.1%。剩下 86% 里，【艺术跃迁】命令模型「做一个相机拍不到的
   * 视觉决定」，【艺术谱系】按关键词自动塞进一个流派，【手作完成度】和
   * 【私人策展库审美底线】各加一层材质与审美倾向——八轮重渲每次都被拉回
   * 「暗调、两个女人、油画感」这个平均值，四人红黑构图始终立不住。
   *
   * 这些生成性美术块是给「用户没说清楚」准备的。用户说清楚了的时候，它们就是噪声。
   * 置为 true 时只保留内容主权、用户要求、参考边界、故事板事实与两条硬约束。
   */
  authoredBrief?: boolean;
  /** Explicit reference-preservation exception approved by the user; not a new style preset. */
  strictReferenceFidelity?: boolean;
  /** Existing art director's scoped English edit, already quoted with image reading. */
  referenceEditPrompt?: string;
  /** Immutable user-confirmed asset facts; these outrank inferred art direction. */
  lockedVisualAssets?: LockedVisualAssetPromptContract;
  /** Skip vision Source observations and instruction-only spatial directives for Midjourney. */
  isMidjourney?: boolean;
  /** 测试/重放时固定“当下”的日期；运行时默认使用上海时区当天。 */
  currentDate?: string;
};

/** 用户明确选中的库风格是覆盖项；自动美术判断走语义词库选择器。 */
function pickStyle(ctx: RenderContext) {
  const styles = getActiveStyles();
  if (styles.length === 0) return null;
  if (ctx.styleIndex != null) {
    return styles[ctx.styleIndex % styles.length];
  }
  return null;
}

type TextArtSignals = {
  emotion: string;
  era: string | null;
  livedTextures: string[];
  narrativeDistance: string;
};

const COVER_RESTART_METHODS = [
  "让人物与巨大环境的尺度关系承担主题，以断裂地平线和不可能空间组织画面",
  "让颜料、纤维、土壤或木纹发生非现实变形，由材料行为承担主题",
  "把光、影、气流或重力变成有重量的空间结构，让人物在其中行动",
  "以地貌、天气与植物群落的变化表达主题，不使用居中的象征物静物",
  "以人物之间的距离、姿态和遮挡关系表达冲突，不依赖道具隐喻",
  "采用手工剪影、套色版画与粗糙边缘，以平面节奏取代摄影景深",
  "使用不带符号含义的抽象形体、色块边界和材料裂变构成叙事空间",
  "让室内与室外、近景与远景发生不可能的连续折叠，形成梦境式场所",
] as const;

type StoryFrameDirection = {
  composition: string;
  visualMethod: string;
};

const STORY_FRAME_DIRECTIONS: StoryFrameDirection[] = [
  {
    composition: "把视觉重心安置在三分线一侧，让另一侧的环境、动作痕迹或光的走向与之形成张力",
    visualMethod: "让局部材料、光或空气的变化参与叙事，而不是只把主体置于干净背景前",
  },
  {
    composition: "用近景遮挡建立前、中、远三层关系，从一个不完整的观看位置进入场景",
    visualMethod: "让边缘的纸面、笔触、雾气或反光保留观看的过程和手工判断",
  },
  {
    composition: "采用开阔环境远景，把人物或关键物件放小，借空间尺度表达它所处的关系",
    visualMethod: "让地面、墙面、天气或光照的节奏承担一部分情绪，而不依赖单一人物表情",
  },
  {
    composition: "以斜向路径、倾斜边界或跨画面的动作组织画面，让重心落在一个角落而非正中央",
    visualMethod: "让色面、材质方向或光的流向跟随这条路径，形成明确的视觉运动",
  },
  {
    composition: "从俯视或高处斜看的空间几何入手，把主体放在不对称的区域并保留可读的环境关系",
    visualMethod: "让平面、阴影和物件间距形成图案，而不是用统一景深把一切抹平",
  },
  {
    composition: "以裁切过的近距离观察取景，让关键动作、手势、物件或局部空间从画面边缘进入",
    visualMethod: "通过叠笔、擦除、未完成边缘或局部密度变化增强亲近感，不把画面处理成商品特写",
  },
  {
    composition: "设置两个相隔的视觉支点，用视线、光线、道路、桌面或空气中的节奏把它们连接起来",
    visualMethod: "让留白成为两者之间尚未说出的关系，而不是把所有信息压缩在中央主体上",
  },
  {
    composition: "让低处的前景与远处空间共同组织画面，主体偏置并嵌入环境，而非独立竖在画面中央",
    visualMethod: "让质地、色块边界或可见制作痕迹参与空间层次，避免一套通用电影滤镜",
  },
];

const EXPLICIT_COMPOSITION_PATTERN =
  /(?:构图|机位|视角|景别|居中|偏[左中右]|留白|裁切|对称|三分(?:法)?|俯拍|仰拍|鸟瞰|平视|远景|全景|中景|近景|特写|前景|后景|侧面|正面|顶部|画面(?:左|右|上|下)(?:侧|角|边)?|(?:左|右|上|下)边|diagonal|off[-\s]?center|close[-\s]?up|wide\s+shot|long\s+shot|overhead|bird'?s[-\s]?eye|low[-\s]?angle|eye[-\s]?level|framing|camera\s+angle|composition)/i;

function canAutoDirectStoryFrameComposition(ctx: RenderContext): boolean {
  if (ctx.outputPurpose !== "story-frame") return false;
  if (
    ctx.authoredBrief ||
    ctx.styleIndex != null ||
    ctx.artDirection ||
    ctx.userInstructions?.some(instruction => instruction.trim())
  ) {
    return false;
  }
  if (
    ctx.referencePolicy === "preserve-composition" ||
    ctx.storyboardReferenceTruth ||
    ctx.lockedVisualAssets?.kinds.includes("style") ||
    ctx.lockedVisualAssets?.kinds.includes("scene")
  ) {
    return false;
  }
  const directionText = [ctx.prompt, ctx.intent, ...(ctx.userInstructions ?? [])]
    .filter(Boolean)
    .join("\n");
  return !EXPLICIT_COMPOSITION_PATTERN.test(directionText);
}

function automaticStoryFrameDirection(ctx: RenderContext): string | null {
  if (!canAutoDirectStoryFrameComposition(ctx)) return null;
  const identity = [ctx.storyId ?? ctx.projectId ?? "unscoped-story", ctx.shotNo ?? ctx.prompt].join(":");
  const direction = STORY_FRAME_DIRECTIONS[stableIndex(identity, STORY_FRAME_DIRECTIONS.length)]!;
  return [
    "【自动构图导演】",
    "这是没有用户或既有画面指定构图的新故事镜头。不要退回画面中央孤立的竖直长条、对称站位或单一主体贴着干净背景的安全解法。",
    `本镜构图：${direction.composition}。`,
    `视觉手法：${direction.visualMethod}。`,
    "人物、年代、服装、色彩和具体媒介仍必须由故事事实、用户要求与已确认美术证据决定。",
  ].join("\n");
}

const STATIC_IMAGE_STYLIZATION_CONSTRAINT =
  "【风格化硬约束】最终画面必须是明显风格化、具有手工媒介痕迹的原创图像，不能被误认成相机照片、商品摄影、图库照片或光滑的 3D 渲染。使用可见笔触、纸面阻力、颜料厚薄、套色偏差、擦除或有判断的形体简化；不要摄影写实、产品布光、镜头虚化和塑料质感。";

const STATIC_IMAGE_TEXT_FREE_CONSTRAINT =
  "【静态图片无字硬约束】这是不可被故事、用户指令、参考图或风格规则覆盖的产品不变量：画面像素中禁止可读文字、伪文字、字母、数字、Logo、品牌标记、签名、水印、标题、字幕、标签、书脊字和界面字符。不要描绘钟表、日历、书页、报纸、招牌、包装、屏幕等通常承载字符的正面；故事确实需要时，只能显示无字背面、被完全遮挡或裁出画外的表面。任何需要的标题或文案只能由产品界面后期叠加，绝不能画进图片像素中。";

const AUTHORED_IMAGE_TEXT_FREE_CONSTRAINT =
  "【静态图片无字硬约束】画面像素中禁止可读文字、伪文字、字母、数字、Logo、品牌标记、签名、水印、标题、字幕、标签和界面字符。保留物体形状和界面布局，仅将文字区域留白；不要为了去字而删除用户要求的物体、屏幕或界面。所需文字保留在影片文字轨，由后期叠加。";

const TEXT_EMOTION_SIGNALS: Array<[RegExp, string]> = [
  [/怀旧|记忆|童年|过去/, "怀旧"],
  [/焦虑|窒息|压迫|慌张|不安/, "焦虑与不安"],
  [/愤怒|批判|反抗/, "愤怒与批判"],
  [/温柔|亲密|爱|安慰/, "温柔与亲密"],
  [/孤独|疏离|空虚/, "孤独与疏离"],
  [/释然|清醒|冷静|克制/, "清醒与克制"],
];
const NEGATED_EMOTION_PREFIX =
  /(?:不要|并非|不是|不想|不再|并不|没有|避免|拒绝|禁止|不|without|not|no)\s*[^，。！？\n]{0,18}$/i;

function inferUnnegatedEmotion(text: string): string | undefined {
  for (const [pattern, label] of TEXT_EMOTION_SIGNALS) {
    const match = pattern.exec(text);
    if (!match || match.index == null) continue;
    const prefix = text.slice(Math.max(0, match.index - 28), match.index);
    if (!NEGATED_EMOTION_PREFIX.test(prefix)) return label;
  }
  return undefined;
}

function inferTextArtSignals(ctx: RenderContext): TextArtSignals {
  const text = `${ctx.prompt}\n${ctx.emotion ?? ""}`;
  const era = explicitEraFromText(text);
  const livedTextures = [
    /厨房|卧室|客厅|家里|家庭|母亲|父亲/.test(text) ? "家庭内部" : "",
    /街道|城市|楼房|地铁|霓虹|商场/.test(text) ? "城市日常" : "",
    /村庄|田地|县城|集市|菜市场/.test(text) ? "地方生活" : "",
    /机器|工厂|工业|算法|信息流|屏幕|网络|工具/.test(text) ? "技术与系统" : "",
    /森林|山|河|海|植物|月亮|星空/.test(text) ? "自然世界" : "",
  ].filter(Boolean);
  const inferredEmotion = inferUnnegatedEmotion(text);
  return {
    emotion:
      ctx.emotion?.trim() || inferredEmotion || "未明示，不套固定情绪滤镜",
    era,
    livedTextures:
      livedTextures.length > 0 ? livedTextures : ["由具体人物关系与动作决定"],
    narrativeDistance: /(^|[，。！？\s])我|自己|我们/.test(text)
      ? "贴近当事人的主观经验"
      : "从人物行动与关系观察，不替人物总结",
  };
}

function stableIndex(value: string, length: number): number {
  let hash = 0;
  for (const char of value) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return length > 0 ? hash % length : 0;
}

function textArtSignalBlock(signals: TextArtSignals): string {
  return [
    "【文本美术信号】",
    `主情绪：${signals.emotion}`,
    signals.era
      ? `明确年代：${signals.era}。年代只约束有文字证据的服装、物件和制作语境。`
      : "明确年代：原文未明示。不得擅自套用复古、民国、未来或其他年代造型。",
    `生活质地：${signals.livedTextures.join("、")}`,
    `叙述距离：${signals.narrativeDistance}`,
  ].join("\n");
}

function semanticArtBlocks(selection: SemanticArtSelection): string[] {
  const directions = [
    selection.main?.providerFragments.length
      ? `主风格：${selection.main.providerFragments.join("；")}`
      : "",
    selection.auxiliary?.providerFragments.length
      ? `相容辅助效果：${selection.auxiliary.providerFragments.join("；")}`
      : "",
  ].filter(Boolean);
  if (directions.length === 0) return [];
  return [
    `【艺术谱系】${directions.join("。")}`,
    "【手作完成度】画面必须像真实创作者经手完成的物件，而不是光滑的 AI 渲染。只选择两三种真正服务内容的制作痕迹，例如底稿、纸纤维、颜料厚薄、干刷、擦除、压印或轻微套色偏差；保留有判断的边缘和局部未完成感。禁止塑料般 3D 光泽、无来源泛光、过度平滑渐变、统一锐化、磨皮与无意义的细节堆积。",
  ];
}

function cleanInstructions(ctx: RenderContext): string[] {
  const budget = ctx.longPrompt
    ? LONG_INSTRUCTION_BUDGET
    : MJ_INSTRUCTION_BUDGET;
  const normalized = [...(ctx.userInstructions ?? []), ctx.intent ?? ""]
    .map(value => value.trim())
    .filter(Boolean);
  const unique = normalized.filter(
    (value, index) => normalized.lastIndexOf(value) === index
  );
  const kept: string[] = [];
  let remaining = budget;
  for (let index = unique.length - 1; index >= 0; index -= 1) {
    const value = unique[index]!;
    const separatorLength = kept.length > 0 ? 1 : 0;
    if (value.length + separatorLength > remaining) {
      if (kept.length === 0) kept.unshift(value.slice(0, remaining));
      break;
    }
    kept.unshift(value);
    remaining -= value.length + separatorLength;
  }
  return kept;
}

function productConstraintBlock(ctx: RenderContext): string[] {
  const blocks: string[] = [];
  if (ctx.outputPurpose === "book-illustration") {
    blocks.push(ctx.prompt.trim()
      ? "【书稿插画】从正文选一个能看出人物处境或心情转折的瞬间。用原文里的动作、物件和人物距离安排画面重心，以线条、明暗和留白表现这个瞬间。一张图只画一个时刻，所有候选围绕同一件事。"
      : "【书稿插画】依照所选图片里的主体、物件和用户要求组织一幅完整画面，保留可辨认的造型和材质。");
    if (ctx.referenceImages?.length) blocks.push(ctx.referencePolicy === "preserve-composition"
      ? "第一张是上一版结果，其余是原始素材。按本轮要求修改，保留已确认的内容。"
      : "参考图按书稿顺序提供。承接与本段有关的造型、笔触、配色和纸面质感，人物的动作和场景取自正文。尊重作者明确指定的取舍。");
  }
  if (ctx.outputPurpose === "publishing-cover") {
    blocks.push(
      "【封面产品约束】生成无文字的完整单幅画面，不做海报排版。安全边距只用于防止裁掉关键细节，不要求主体居中；竖幅是画布比例，不代表主体必须竖直狭长。根据故事关系安排横向展开、偏置重心、环境尺度或局部裁切，需要叠字的位置由环境、材质或光线自然形成安静区域。用户或参考图已指定的构图优先。禁止可读文字、伪文字、数字、Logo、水印、界面、边框、分栏或装饰画框。所有可能承载字符的表面——钟面、日历、书页、报纸、招牌、包装、屏幕和界面——都必须避开；若它是已确认的故事事实，则只保留无字、被遮挡或不可读的材质表面。",
      "【封面概念转译】原始视觉联想不是已确认的故事事实，可以彻底推翻。除非它本身是故事事实，不要照搬钟表、沙漏、灯泡、棋子、道路、门、梯子、拼图、手机、发光大脑等库存隐喻；把抽象观点转译为空间、尺度、材料行为或人物关系。拒绝商品静物、广告样片、图库照片、励志海报和“一个物件居中放在干净背景上”的安全构图。"
    );
    if (ctx.discardPreviousRound) {
      const round = Math.max(2, ctx.explorationRound ?? 2);
      const base = stableIndex(
        String(ctx.storyId ?? "cover"),
        COVER_RESTART_METHODS.length
      );
      const method =
        COVER_RESTART_METHODS[
          (base + round - 1) % COVER_RESTART_METHODS.length
        ]!;
      blocks.push(
        `【整轮否决·第${round}轮】上一轮四张都没有被选中，视为上一轮的整套视觉方案被拒绝。本轮不得延续或微调上一轮；必须更换核心主体类别、主要物件、空间机制、构图骨架、媒介组合与色彩逻辑。不要把“换一波”做成同一物件的换色、换机位或换背景。本轮指定探索方法：${method}。`
      );
    }
  }
  if (ctx.outputPurpose === "publishing-album") {
    blocks.push(
      "【画册底图产品约束】生成无文字的完整单幅底图，不做海报、书页或字幕排版。构图必须为本页内容重新设计，只继承正式封面的风格、色板、光线、材质和情绪，不复制封面的主体位置或版式。为后续产品文字层保留由环境、光线、雾气、墙面、天空或低细节材质自然形成的安静空间；安静空间不能是空白卡片或人工文本框。禁止任何可读文字、伪文字、字母、数字、Logo、水印、签名、账号、界面、边框和分栏；钟面、日历、书页、报纸、招牌、包装和屏幕必须避开，或呈现为无字且不可读的纯材质。"
    );
  }
  if (ctx.referencePolicy === "style-only") {
    blocks.push(
      ctx.authoredBrief
        ? "【参考图边界】本镜明确出现的同一物体沿用参考图的造型、材质、线条与色调，保持视觉连续；本镜内容、构图和动作以当前要求为准。未在本镜出现的人物、物体、地点和文字不搬过来。"
        : "【参考图边界】只继承已提取并经用户确认的美术 DNA；不得复制参考图中的人物身份、物体、地点、情节或文本。内容事实始终以上游故事为准。"
    );
  } else if (ctx.referencePolicy === "preserve-identity") {
    blocks.push(
      "【人物参考边界】参考图控制同一人物的可辨认身份、面部结构、发型、服装轮廓与已存在的材质特征；新镜头可以改变动作、机位和构图。只锁定图中真实可见的信息，不凭空指定裙长、颜色或其他细节。"
    );
  } else if (ctx.referencePolicy === "preserve-composition") {
    blocks.push(
      "【修改边界】把选中的原图作为视觉起点，保留它最有价值的主体关系、构图骨架与视觉身份；只按用户明确要求改变相应部分。不得凭空锁定某种服装、颜色、光线或材质。"
    );
  }
  if (ctx.storyboardReferenceTruth) {
    blocks.push(
      "【故事板视觉事实】提供的当前画面与相邻画面是本轮可见事实来源。除非用户明确要求改变，保留画面中真实可见的人物身份、年龄、面部、发型、服装、地点、建筑、道具、配色、光线、材质与制作设计；不要根据通用规则补写裙长、冷暖色、配饰或其他未显示的信息，也不要让文字美术库覆盖画面证据。"
    );
  }
  if (ctx.candidateCompositionExploration && canAutoDirectStoryFrameComposition(ctx)) {
    blocks.push(
      "【候选构图分叉】如果本轮返回多个候选，它们必须在景别、视觉重心和空间层次上实质不同：至少探索一次环境尺度、一次偏置关系、一次前景遮挡或边缘进入、一次更亲近的局部观察。不得只对同一居中构图换色、换背景或微调姿势。所有候选仍须忠于同一故事事实与人物关系。"
    );
  }
  if (ctx.fourCandidateExploration) {
    blocks.push(
      "【四图探索梯度】同一内容生成四个真正不同的方向：一张克制但有艺术判断，两张采用更大胆的空间、尺度或材质表达，一张提供意料之外但仍准确的诗性方案。用户与已确认配方中已指定的媒介、色板与构图优先；只在尚未指定的维度探索。开放构图可分别尝试环境远景、横向关系、俯视和边缘近观；开放媒介可根据内容分别尝试彩铅、套色版画、水墨、撕纸拼贴或厚涂，而非统一水粉质感。每张只选一种主导媒介，分别形成完整单幅图，不能把候选拼成分栏。修改原图时保留构图骨架，只变化用户允许的部分。四张都必须忠于故事事实，不得只做同一构图的换色。"
    );
  }
  return blocks;
}

/** 编译最终提示词；所有静态图片入口必须直接或通过 renderViaGate 使用它。 */
export type CompiledImagePrompt = { prompt: string; colorDesign?: ColorDesign; aspectRatio?: string; artNegatives?: string[] };

const shotTime = /清晨|早晨|晨光|黎明|正午|下午|黄昏|傍晚|暮色|天色已暗|天黑|夜[晚里间色]|夜幕|\b(?:dawn|morning|noon|afternoon|dusk|night|twilight|sunset)\b/iu;
const shotLight = /日光|月光|天色|暮色|灯光|逆光|暖光|冷光|光线|阴影|树影|\b(?:light(?:ing)?|shadow|backlit)\b/iu;
const monochrome = /黑白|单色|灰度|\b(?:black.and.white|monochrome|grayscale)\b/iu;

function visualPhrases(text: string, limit: number) {
  return pictureDirections(text).picture
    .replace(/https?:\/\/[^\s、；，）]+|--[a-z][\w-]*(?:\s+(?!--)\S+)?/giu, "")
    .split(/(?<=[。！？.!?；;])\s*|\n+/u)
    .map(clause => clause.trim())
    .filter(clause => clause && !/^(?:#+|MEMORY\.md|以下|本轮画面要求|先检查|这一帧按|继承自此前|当前镜头决定|美术体系只|只绘制当前|明确要求|避免|不要|不得|不编造|keep the current|follow the|use each|do not|never |source observations|DIRECTOR INTENT|WHY THIS FRAME)/iu.test(clause))
    .join(" ")
    .replace(/([。！？；])\s+(?=\S)/gu, "$1")
    .slice(0, limit)
    .trim();
}

function compileStoryImage(ctx: RenderContext, budget: number): CompiledImagePrompt {
  const frame = ctx.storyImage!;
  const memory = frame.memory;
  const corrections = [...memory.corrections, frame.instruction ?? ""];
  const replacements = corrections.flatMap(line => [...line.matchAll(
    /(?:不是([^，,。；]{1,30})[，,]?\s*而是|(?:把|将)([^，,。；]{1,30}?)(?:改成|换成|改为|替换为))([^，,。；\n]{1,40})/gu
  )]).map(([, contrary, replaced, value]) => [(contrary ?? replaced).trim(), value.trim()] as const);
  const corrected = (text: string) => replacements.reduce((value, [before, after]) =>
    before && after ? value.replaceAll(before, after) : value, text);
  const original = corrected(frame.source || ctx.prompt);
  const currentPicture = corrected(frame.pictureDescription ?? (frame.descriptionFirst ? ctx.prompt : ""));
  const setting = frameSetting(currentPicture);
  const rawSpace = currentPicture && frameSpaceGuidance(currentPicture, setting);
  const spatialDirectives =
    !ctx.strictReferenceFidelity && !ctx.isMidjourney
      ? extractSpatialRelationsGuidance(
          [original, currentPicture, frame.instruction].filter(Boolean).join("\n")
        ).promptDirectives.join(" ")
      : "";
  const worldContinuityVisual = ctx.isMidjourney
    ? formatStoryWorldContinuityBlock(
        resolveStoryWorldContinuity({
          body: frame.body,
          shotNo: frame.shot?.shotNo ?? undefined,
          promptText: original,
          explicitInstruction: frame.instruction,
        }),
        "midjourney"
      )
    : "";
  const space = [rawSpace, spatialDirectives].filter(Boolean).join(" ");
  const applicable = memory.decisions.filter(decision => {
    if (decision.kind !== "lighting" && decision.kind !== "timeOfDay") return true;
    if (sameShot(decision, frame.shot ?? {})) return true;
    if (frame.exposure) {
      // Per-shot lighting must not travel past a newer exposure reference.
      return !decision.shotId && decision.shotNo == null && /全片|整部|全书|所有镜头/u.test(decision.sourceText);
    }
    return !setting || (!decision.shotId && decision.shotNo == null);
  });
  const decisions = imageCreativeDecisions(applicable, frame.shot, frame.instruction);
  const supplied = [frame.instruction, original].filter(Boolean).join("\n");
  const exposure=frame.exposure && !overridesBookExposure(supplied)
    ? bookExposureDirection(frame.exposure) : undefined;
  const mono = monochrome.test(supplied);
  const inherited = decisions.flatMap(decision => {
    let value = decision.value;
    if (decision.kind === "character" && frame.confirmedCast !== undefined) return [];
    if (decision.kind === "aspectRatio") return [];
    if (decision.kind === "timeOfDay" && shotTime.test(supplied) && !supplied.includes(value)) return [];
    if (decision.kind === "lighting") {
      if (shotTime.test(supplied) || shotLight.test(supplied) || mono) return [];
      value = value.replace(/^(?:沿用|保持|用)(?:已采用图的|已采用画面的)?/u, "");
    }
    if (decision.kind === "character" && !(decision.shotNo != null && decision.shotNo === frame.shot?.shotNo)) {
      if (decision.value === decision.sourceText) {
        const roster = Array.isArray(frame.body.characters) ? frame.body.characters as { name?: string; role?: string }[] : [];
        value = value.split("；").filter(character => {
          const name = character.split("，", 1)[0];
          const role = roster.find(entry => entry.name === name)?.role;
          return supplied.includes(name) || Boolean(role && roster.filter(entry => entry.role === role).length === 1 && supplied.includes(role));
        }).join("；");
      } else {
        value = inheritedCharacterIdentity(value);
        const identity = value.replace(/^(?:一名|一个|一位|一对|两名|两位)\s*/u, "");
        if (!identity || !supplied.includes(identity)) return [];
      }
      if (!value) return [];
    }
    if (decision.kind === "artStyle" && (mono || /^保留独立/u.test(value))) return [];
    if (decision.kind === "format") value = value.replace(/^(?:竖屏|横屏)(?=短片|视频)/u, "");
    return [{ ...decision, value, label: value }];
  });
  const storyRecipe = activeArtSystemRecipe(frame.body) ?? normalizeStoryArtDirection(frame.body.artDirection).recipe;
  const recipe = storyRecipe ?? ctx.artDirection;
  const overriddenStyle = storyImageStyleOverride(frame.body, memory.decisions, frame.shot, frame.instruction);
  const tone = /^(?:安静|平静|温柔|克制|紧张|冷峻|明快|庄重|忧郁|朴素|肃穆|atmospheric|quiet|somber|tense|playful|serene)$/iu.test(memory.tone) ? memory.tone : "";
  const applied = applyInheritedDecisionsToPrompt("", inherited)
    .replace(/^继承自此前镜头（本镜改口除外）：/u, "");
  const paletteText = recipe?.palette.join("；").replace(/原采用画面的|已采用画面的/gu, "") ?? "";
  // A swatch can specify a colour by naming the object it was sampled from.
  // The object itself belongs to the source image, not to the new setting.
  const palette = setting ? paletteText.replace(/(色)(?:的)?(建筑|城墙|外墙|屋顶|天空|街道|石墙)(?:块面)?/gu,
    (sample, color: string, object: string) => original.includes(object) ? sample : color) : paletteText;
  const shotPalette = frame.exposure || shotLight.test(supplied) || shotTime.test(supplied)
    ? palette.replace(/(?:^|(?<=[、；，]))[^、；，]{0,16}(?:光线|暖光|冷光|金光)(?:[、，]|$)/gu, "")
    : palette;
  const stylePhrases = recipe && !overriddenStyle ? [
    visualPhrases(recipe.style.join("；"), 170),
    !mono && visualPhrases(shotPalette, 135),
    !frame.exposure && !mono && !shotLight.test(supplied) && !shotTime.test(supplied) &&
      !inherited.some(item => item.kind === "lighting") && visualPhrases(recipe.light.join("；")
        .replace(/^沿用原片/u, "").replace(/[，,]不改变[^。；]*/gu, ""), 105),
    !setting && !space && !frame.useShotSource && !frame.staging && visualPhrases(recipe.composition.join("；"), 105),
    visualPhrases(recipe.material.join("；"), 135),
    !frame.exposure && !(setting && recipe.style.length && recipe.material.length) && !mono && !shotTime.test(supplied) && !shotLight.test(supplied) &&
      visualPhrases(storyRecipe?.system?.englishPrompt ?? "", 150),
  ] : [];
  const correctionPhrases = memory.corrections.slice().reverse().map(line =>
    visualPhrases(corrected(line.replace(/^.*?不是[^。；]{1,45}而是/u, ""))
      .replace(/^(?:请)?(?:纠正|更正)[：:\s]*/u, ""), 125));
  const staging = frame.useShotSource || setting ? "" : frame.staging || memory.staging;
  const emotion = ctx.creationEmotion?.layers.flatMap(layer =>
    layer.intent ? [layer.intent.mediumDirections.art || layer.intent.raw] : []).join("；");
  const essentials = [
    visualPhrases(applied, 220),
    worldContinuityVisual && !original.includes(worldContinuityVisual.slice(0, 16))
      ? worldContinuityVisual
      : "",
    ...stylePhrases,
    visualPhrases(emotion || tone, 130),
    ctx.lockedVisualAssets && visualPhrases(ctx.lockedVisualAssets.promptContract, 180),
    !frame.useShotSource && "单幅静帧，无字画面",
  ].filter(Boolean).join("\n");
  const instruction = visualPhrases(frame.instruction ?? "", 300);
  const correctionsText = [...new Set(correctionPhrases.filter(Boolean))].join(" ").slice(0, 240);
  const cast = frame.confirmedCast && visualPhrases(corrected(frame.confirmedCast.join("；")), 260);
  const authored = [instruction, exposure, cast, correctionsText].filter(Boolean).join("\n");
  const source = [space, visualPhrases(original, Math.max(300, budget - essentials.length - authored.length - (space || "").length - 5))].filter(Boolean).join("\n");
  const scene = visualPhrases(corrected(staging), Math.min(320, Math.max(0, budget - source.length - authored.length - essentials.length - 4)));
  return { aspectRatio: frame.aspectRatio, artNegatives: overriddenStyle ? undefined : recipe?.negative,
    prompt: [...new Set((frame.descriptionFirst ? [source, authored, scene, essentials] : [authored, source, scene, essentials]).filter(Boolean))].join("\n").slice(0, budget).trim() };
}

function withoutPreviousColorSection(prompt: string): string {
  let inColorSection = false;
  return prompt.split("\n").filter(line => {
    if (line.startsWith("【")) inColorSection = line.startsWith("【配色关系】");
    return !inColorSection;
  }).join("\n").replace(/配色方法〔[^〕]*〕/gu, summary => colorDesignFromSummary(summary) ? "" : summary).trim();
}

export async function compileImagePrompt(ctx: RenderContext, reservedChars = 0): Promise<CompiledImagePrompt> {
  if (ctx.strictReferenceFidelity && ctx.referenceImages?.length && ctx.userInstructions?.some(value => value.trim())) {
    if (ctx.referenceEditPrompt) {
      if (!/^[\x20-\x7E\r\n]+$/.test(ctx.referenceEditPrompt) || ctx.referenceEditPrompt.length > (promptMaxLengthFor(ctx) - reservedChars))
        throw new Error("美术修改提示词无效或过长，本次未提交图片任务。");
      return {prompt:ctx.referenceEditPrompt.replace(/\s+/g," ").trim()};
    }
    const prompt = [
      "【原图优先】参考图片定义最终视觉，严格保留用户指定的主体形状、比例、相对位置、构图、配色、线条和材质。只修改用户明确点名的部分，不重新设计，不擅自添加笔触、电影光效、景深或装饰。",
      "参考图中已有的界面、Logo和文字属于原图内容，按用户要求保留，不删除、不发明替代内容。多张参考分别保留用户点名的内容，不擅自混合成新风格。",
      ctx.lockedVisualAssets?.promptContract.trim(),
      "【本次用户原始要求】",
      ...ctx.userInstructions.map(value => value.trim()).filter(Boolean),
    ].filter(Boolean).join("\n");
    if (prompt.length > (promptMaxLengthFor(ctx) - reservedChars)) throw new Error("保留原图的要求过长，请缩短后再生成；本次未提交图片任务。");
    return { prompt };
  }
  if (ctx.storyImage?.compact) {
    return compileStoryImage(ctx, Math.min(MJ_INSTRUCTION_BUDGET, promptMaxLengthFor(ctx) - reservedChars));
  }
  if (ctx.storyImage) {
    const visual = compileStoryImage(ctx, MJ_INSTRUCTION_BUDGET).prompt;
    ctx = { ...ctx, prompt: [visual, ctx.prompt].filter(Boolean).join("\n") };
  }
  if (ctx.preservePrompt) {
    return { prompt: ctx.prompt.trim().slice(0, (promptMaxLengthFor(ctx) - reservedChars)) };
  }
  const additions: string[] = [];
  const instructions = cleanInstructions(ctx);
  const textSignals = inferTextArtSignals(ctx);

  if (ctx.lockedVisualAssets?.promptContract.trim()) {
    additions.push(ctx.lockedVisualAssets.promptContract.trim());
  }

  // 故事事实 = 谁、发生了什么、彼此的关系与含义；不包括原文没写的长相。
  // 早期版本把两者混为一谈，于是「我希望是两个女性」这类指定会被模型当成
  // 「篡改故事事实」而悄悄忽略——要求确实送到了，同一段提示词里却另有一句
  // 话准许它不听。外观空缺由用户填，是分工，不是冲突。
  additions.push(
    "【内容主权】严格保留上游提供的人物关系、事件、场景关系与核心含义：不得增删人物、改变他们之间的关系、或反转事情的走向与含义。注意：原文没有明确写出的外观——性别、年龄、发型、体型、衣着、配色、光线与氛围——不属于故事事实，而是留给美术决定的空缺。"
  );
  const localInstruction = (text: string) => /(?:亮面|暗面|重心).{0,12}(?:侧边|一侧|左|右)|别这么居中/u.test(text);
  for (const [heading, values] of [
    ["用户持续要求", instructions.filter(text => !localInstruction(text))],
    ["本镜头用户要求", instructions.filter(localInstruction)],
  ] as const) {
    if (!values.length) continue;
    additions.push(
      `【${heading}】${values.join("；")}。这些要求必须完整落实。这些是用户本人的美术指令，优先级高于你的默认想象：凡是原文未明写的外观，一律按用户所说执行，不得因为「可能改变故事事实」而打折扣或忽略。只有当某条要求与原文明确写出的事实直接冲突时才不执行它，并且照常完成其余要求。`
    );
  }
  additions.push(...productConstraintBlock(ctx));
  const emotionDirection = compileCreationEmotion(ctx.creationEmotion, "art", { artForm: ctx.emotionArtForm });
  if (emotionDirection) additions.push(emotionDirection);
  const protectedAdditions = additions.join("\n");
  const lockedStyle = ctx.lockedVisualAssets?.kinds.includes("style") === true;
  let dominant: ColorDesign | undefined = colorDesignFromSummary(ctx.prompt);
  let language = "";
  let essentialArt = "";
  const supplements: ColorDesign[] = [];
  let matchedDna: CuratedArtDna[] = [];
  const automaticBlocks: string[] = [];
  if (!ctx.authoredBrief && !lockedStyle) {
    const compositionDirection = automaticStoryFrameDirection(ctx);
    if (compositionDirection) automaticBlocks.push(compositionDirection);
    automaticBlocks.push(textArtSignalBlock(textSignals));
    const temporalBlock = temporalVisualPromptBlock({
      text: [ctx.prompt, ...instructions].filter(Boolean).join("\n"),
      currentDate: ctx.currentDate,
      preserveVisibleWardrobe:
        ctx.storyboardReferenceTruth === true ||
        ctx.referencePolicy === "preserve-identity" ||
        ctx.referencePolicy === "preserve-composition",
    });
    if (temporalBlock) automaticBlocks.push(temporalBlock);
    automaticBlocks.push(
      ...(await artRepositoryPromptBlocks(
        `${ctx.prompt}\n${ctx.emotion ?? ""}\n${instructions.join("\n")}`,
        undefined,
        matched => { matchedDna = matched; }
      ))
    );
  }

  if (ctx.authoredBrief || lockedStyle) {
    // 用户自己定了美术，不再叠加流派、谱系与跃迁指令。
  } else if (ctx.artDirection) {
    dominant = ctx.artDirection.colorDesign ?? dominant;
    language = artRecipePrompt(ctx.artDirection);
    const recipe = artRecipePrompt(ctx.artDirection);
    if (recipe) {
      additions.push("【故事视觉配方】", recipe);
      essentialArt = `【故事视觉配方】\n${recipe}`;
    }
  } else {
    const style = pickStyle(ctx);
    if (style) {
      dominant = style.colorDesign ?? dominant;
      const dna = styleToFragments(style)
        .map(f => `${f.tag}：${f.text}`)
        .join("；");
      if (dna) additions.push(`【美术流派·${style.name}】${dna}`);
      if (dna) essentialArt = `【美术流派·${style.name}】${dna}`;
      language = dna;
    } else {
      const selection = selectSemanticArtDirection({
        normalized: normalizeSemanticArtEvidence({
          explicitDirection: instructions.join("\n"),
          currentEmotion: ctx.emotion,
          storyText: ctx.prompt,
        }),
        purpose: ctx.outputPurpose === "book-illustration" ? "story-frame" : ctx.outputPurpose ?? "story-frame",
      });
      additions.push(...semanticArtBlocks(selection));
      if (!selection.main && ctx.outputPurpose === "book-illustration" && ctx.referenceArtLanguage) {
        essentialArt = `【参考图美术语言】${ctx.referenceArtLanguage}`;
        additions.push(essentialArt);
      }
      dominant = dominant ?? selection.main?.colorDesign;
      language = selection.main?.providerFragments.join("；") ?? ctx.referenceArtLanguage ?? "";
      if (selection.auxiliary?.colorDesign) supplements.push(selection.auxiliary.colorDesign);
    }
  }

  if (ctx.conciseBookIllustration && ctx.outputPurpose === "book-illustration") {
    const mood = ctx.creationEmotion?.layers.flatMap(layer => [layer.intent?.raw, layer.intent?.mediumDirections.art]).filter(Boolean).join("；") || textSignals.emotion;
    const technique = language.replace(/书法性轮廓/gu, "粗细有变化的墨线轮廓");
    const prompt = [
      ...instructions,
      ctx.prompt.trim(),
      "One illustrated moment. Show the gesture that reveals the change of feeling, with the objects used in that gesture. Make it the sharpest edge in the composition. Quiet surrounding shapes, plain unmarked surfaces.",
      mood, technique,
      ...matchedDna.slice(0,1).flatMap(dna => [...dna.material,...dna.light,...dna.composition].slice(0,3)),
      !technique ? "Choose a specific hand-worked illustration medium, palette and framing that make this emotional turn visible." : "",
      ctx.referencePolicy === "preserve-composition" ? "Retain the composition of the first reference." : "",
    ].filter(Boolean).join("\n");
    if (prompt.length > promptMaxLengthFor(ctx) - reservedChars) throw new Error("正文与美术要求过长，请选中要画的段落再生成");
    return { prompt };
  }

  let colorDesign: ColorDesign | undefined;
  let colorBlock = "";
  if (!ctx.authoredBrief && !lockedStyle) {
    const joint = selectColorHarmonyDirection({
      instructions: [...(ctx.userInstructions ?? []), ctx.intent ?? ""].join("\n"),
      story: ctx.prompt,
      emotion: ctx.emotion,
      dominant,
      language: [language, ...instructions].filter(Boolean).join("；"),
      supplements: [...supplements, ...matchedDna.flatMap(dna => dna.colorDesign ? [dna.colorDesign] : [])],
      paletteLocked: Boolean(ctx.artDirection?.palette.length) || /(?:红|蓝|绿|黄|紫|黑|白|橙|粉|棕|灰|暖|冷)色|红衣|blue|red|green/iu.test([ctx.prompt, ...instructions, language].join(" ")),
      referenceLocked: ctx.storyboardReferenceTruth || ctx.referencePolicy === "preserve-identity" || ctx.referencePolicy === "preserve-composition" || Boolean(ctx.referenceImages?.length && ctx.referencePolicy !== "style-only") || Boolean(ctx.lockedVisualAssets?.kinds.length),
    });
    colorDesign = joint.colorDesign;
    if (colorDesign) colorBlock = `【配色关系】${colorDesignSummary(colorDesign)}。只在允许改变的区域协调主次；不重染人物、服装或已确认物件，不增添新色板。`;
    if (joint.shotDirection) additions.push(`【本镜头明暗安排】${joint.shotDirection}`);
    additions.push(...automaticBlocks.filter(block => !block.startsWith("【自动构图导演】") || !EXPLICIT_COMPOSITION_PATTERN.test(language)).map(block => language && block.startsWith("【自动构图导演】")
      ? block.split("\n").filter(line => !line.startsWith("视觉手法：")).join("\n") : block));
  }

  // 矫正循环：读取用户最近拒绝的图片信号 + 聊天矫正，生成负面约束
  if (ctx.storyId || ctx.projectId) {
    const rejectedBlock = await buildRejectionBlock(ctx.storyId, ctx.projectId, ctx.shotNo);
    if (rejectedBlock) additions.push(rejectedBlock);
  }

  // 矫正循环：读取编辑器里的语义注解，把推断的创作偏好注入出图 prompt
  if (ctx.projectId && !ctx.authoredBrief) {
    const prefBlock = await buildEditPreferenceBlock(ctx.projectId);
    if (prefBlock) additions.push(prefBlock);
  }

  if (!ctx.authoredBrief && !lockedStyle)
    additions.push(
      "【艺术跃迁】避免把内容降格为普通摄影记录或通用“电影感”。至少做出一个相机无法直接拍到、但能让主题更准确的视觉决定：可以是非现实的空间关系、富有表现力的材质行为、象征性尺度、成为实体的光，或可读的情绪抽象。惊喜必须服务内容，不能靠无关奇观、固定暗色或固定配色制造“高级感”。",
      "艺术家与流派只能作为历史谱系、媒介和技法坐标：融合后形成新的视觉判断，不复刻任何单幅作品、标志性角色、签名或现成 IP，也不以在世艺术家的姓名下达直接模仿指令。"
    );
  const hardConstraints = [
    STATIC_IMAGE_STYLIZATION_CONSTRAINT,
    ctx.authoredBrief ? AUTHORED_IMAGE_TEXT_FREE_CONSTRAINT : STATIC_IMAGE_TEXT_FREE_CONSTRAINT,
  ].join("\n");
  const bodyBudget = Math.max(
    0,
    (promptMaxLengthFor(ctx) - reservedChars) - hardConstraints.length - 1
  );
  const sourceContent = colorBlock ? withoutPreviousColorSection(ctx.prompt) : ctx.prompt.trim();
  let body = [sourceContent, additions.join("\n")]
    .filter(Boolean)
    .join("\n");
  if (body.length > bodyBudget) {
    colorBlock = "";
    const reserved = [protectedAdditions, essentialArt].filter(Boolean).join("\n").slice(0, bodyBudget);
    const contentBudget = Math.max(0, bodyBudget - reserved.length - 1);
    body = [ctx.prompt.trim().slice(0, contentBudget), reserved].filter(Boolean).join("\n");
  }
  if (colorBlock && body.length + colorBlock.length + 1 <= bodyBudget) body += `\n${colorBlock}`;
  else colorDesign = undefined;
  if (emotionDirection && (!body.includes(emotionDirection) || !body.includes(sourceContent)))
    throw new Error("情绪与原画面要求超过当前模型提示词容量，请缩短本次要求；尚未提交出图。");
  return { prompt: [body, hardConstraints].filter(Boolean).join("\n"), ...(colorDesign ? { colorDesign } : {}) };
}

/** Backward-compatible string API using the same authoritative compilation. */
export async function engineerImagePrompt(ctx: RenderContext): Promise<string> {
  return (await compileImagePrompt(ctx)).prompt;
}

/**
 * 从最近的 swipe_left 信号 + 聊天矫正信号中提取负面约束，生成 prompt 块。
 * swipe_left：从被拒图片的 recipe DNA 统计高频元素。
 * chat_correction：从用户聊天中的视觉修正指令直接提取。
 */
async function buildRejectionBlock(
  storyId: number | undefined,
  projectId: number | undefined,
  shotNo: string | undefined
): Promise<string | null> {
  const parts: string[] = [];

  // 1. swipe_left 信号：被拒图片的 recipe DNA
  if (storyId) {
    try {
      const signals = await getRecentRejectionSignals(storyId, 10);
      if (signals.length > 0) {
        const rejectedDnas: ArtRecipeDNA[] = [];
        for (const sig of signals) {
          const meta = sig.metadata as Record<string, unknown> | null;
          const recipe = meta?.rejectedRecipe as
            | ArtRecipeDNA
            | null
            | undefined;
          if (recipe) rejectedDnas.push(recipe);
        }
        if (rejectedDnas.length > 0) {
          const threshold = Math.ceil(rejectedDnas.length / 2);
          const fields: (keyof ArtRecipeDNA)[] = [
            "style",
            "palette",
            "light",
            "composition",
            "material",
          ];
          const rejected: string[] = [];
          for (const field of fields) {
            const counts = new Map<string, number>();
            for (const dna of rejectedDnas) {
              const values = dna[field];
              if (!Array.isArray(values)) continue;
              for (const v of values) {
                counts.set(v, (counts.get(v) ?? 0) + 1);
              }
            }
            for (const [value, count] of Array.from(counts.entries())) {
              if (count >= threshold) rejected.push(value);
            }
          }
          if (rejected.length > 0) {
            parts.push(
              `不要使用以下被拒绝过的风格元素：${rejected.join("、")}`
            );
          }
        }
      }
    } catch {
      // 静默跳过
    }
  }

  // 2. chat_correction 信号：用户在聊天中的视觉修正指令
  if (projectId) {
    try {
      const corrections = await getRecentChatCorrections(projectId, 5, storyId);
      if (corrections.length > 0) {
        const texts: string[] = [];
        for (const sig of corrections) {
          const meta = sig.metadata as Record<string, unknown> | null;
          const scopeShot = meta?.shotNo;
          if (scopeShot != null && String(scopeShot).replace(/^SH0*/i, "").replace(/^0+/, "") !==
            String(shotNo ?? "").replace(/^SH0*/i, "").replace(/^0+/, "")) continue;
          const correction = meta?.correction;
          if (typeof correction === "string" && correction.trim()) {
            texts.push(correction.trim());
          }
        }
        if (texts.length > 0) {
          parts.push(`用户明确要求的视觉修正：${texts.join("；")}`);
        }
      }
    } catch {
      // 静默跳过
    }
  }

  if (parts.length === 0) return null;
  return `【用户拒绝过的风格】${parts.join("。")}`;
}

/**
 * 从编辑器的语义注解中提取用户创作偏好，生成正向引导 prompt 块。
 * 逻辑：读取项目最近的 semanticAnnotations，聚合 inferredPreferences，
 * 去重后作为「用户偏好」注入出图 prompt。
 */
async function buildEditPreferenceBlock(
  projectId: number
): Promise<string | null> {
  try {
    const annotations = await getRecentEditPreferences(projectId, 5);
    if (annotations.length === 0) return null;

    const allPrefs: string[] = [];
    for (const ann of annotations) {
      const raw = ann.inferredPreferences;
      if (!raw) continue;
      try {
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (Array.isArray(parsed)) {
          allPrefs.push(
            ...parsed
              .filter(
                (preference): preference is string =>
                  typeof preference === "string"
              )
              .map(preference => preference.trim().slice(0, 300))
              .filter(Boolean)
          );
        }
      } catch {
        // 单条历史注解损坏不应丢弃其他有效偏好。
      }
    }
    if (allPrefs.length === 0) return null;

    // 去重，保留出现次数最多的偏好
    const counts = new Map<string, number>();
    for (const p of allPrefs) {
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([pref]) => pref);

    if (sorted.length === 0) return null;
    return `【用户创作偏好】请参考以下偏好指导生成风格：${sorted.join("；")}`;
  } catch {
    // 查询失败不影响生成，静默跳过
    return null;
  }
}

/**
 * 出图网关：所有出图 / 重绘的唯一必经点。
 *
 * @param ctx    渲染上下文（至少含 prompt）
 * @param render 实际生成器调用，接收（可能被美术判断改写过的）prompt，返回该生成器自己的结果
 * @returns      render 的返回值原样透传（泛型 R，保留各生成器自己的返回形）
 */
const MJ_PROMPT_MAX_LENGTH = 3500;
/** gpt-image 接受的提示词远长于 MJ；这里留足余量，仍然防住无限增长。 */
const LONG_PROMPT_MAX_LENGTH = 12_000;
const MJ_INSTRUCTION_BUDGET = 1_800;
const LONG_INSTRUCTION_BUDGET = 6_000;

function promptMaxLengthFor(ctx: RenderContext): number {
  return ctx.longPrompt ? LONG_PROMPT_MAX_LENGTH : MJ_PROMPT_MAX_LENGTH;
}

function stillProviderText(value: string) {
  if (!/[页秒]/u.test(value)) return value;
  return value.split("\n").map(line => {
    const source = pictureSourcePages(line).text;
    if (!source.includes("秒")) return source;
    const cues = pictureDirections(source);
    return (cues.motion || cues.timing || cues.captionTiming || cues.speechTiming) ? cues.picture : source;
  }).join("\n").trim();
}

export async function renderViaGate<R>(
  ctx: RenderContext,
  render: (prompt: string, compiled: CompiledImagePrompt) => Promise<R>
): Promise<R> {
  if (!ctx.referenceImages?.length && (ctx.referencePolicy === "preserve-composition" || ctx.referencePolicy === "preserve-identity"))
    throw new SourceFrameReadError("缺少指定的原画面，请重新选择后生成。");
  if (ctx.outputPurpose === "story-frame") {
    const clean = stillProviderText(ctx.prompt);
    if (ctx.prompt.trim() && !clean.trim()) throw new Error("请补充这张图里能看到的人物、物体或场景。");
    ctx = { ...ctx, prompt: clean, userInstructions: ctx.userInstructions?.map(stillProviderText).filter(Boolean) };
  }
  let observations = "";
  if (!ctx.storyImage?.compact && !ctx.isMidjourney) {
    const read = renderSourceDirection(ctx.referenceImages ?? [], ctx.sourceOwnerId, ctx.outputPurpose === "book-illustration" ? "illustration" : "edit");
    if (!ctx.storyImage) observations = await read;
    else observations = await withDeadline(read, 3_000, "source observations timed out").catch(() => "");
  }
  // A signed-off visual director edit already incorporates the source analysis verbatim.
  const suffix = observations && !ctx.referenceEditPrompt && !ctx.conciseBookIllustration ? "\n" + observations : "";
  if (!ctx.storyImage && (suffix.length >= promptMaxLengthFor(ctx) || (ctx.preservePrompt && ctx.prompt.trim().length + suffix.length > promptMaxLengthFor(ctx))))
    throw Error("画面依据和要求超过当前模型容量，请精简要求后再生成。");
  const compiled = await compileImagePrompt(ctx, suffix.length);
  const assembled = compiled.prompt + suffix;
  const prompt = ctx.outputPurpose === "story-frame" ? stillProviderText(assembled) : assembled;
  return render(prompt, { ...compiled, prompt, ...(ctx.storyImage ? { aspectRatio: ctx.storyImage.aspectRatio } : {}) });
}
