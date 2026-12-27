import { bindBookFrame, frameActionGuidance, frameSetting } from "../../shared/bookFrameBlocking";
import { storyCharactersForBook } from "../../shared/bookCharacters";
import { stillVisualDescription } from "../../shared/stillVisualDescription";
import { storyEmotion } from "./creationEmotion";
import type { RenderContext } from "./renderGate";
import { withMidjourneyNegativeTerms } from "./render/adapters/midjourney302";
import { withBookFrameParameters, type BookFrameParameters } from "../../shared/bookFrameParameters";

type StoryImage = NonNullable<RenderContext["storyImage"]>;
type PictureBasis = {
  exposure?:StoryImage["exposure"];
  aspectRatio: string;
  shotNo?: number;
  stableShotId?: string;
  confirmedCast?: string[];
  placementPicture?: string;
  sceneFacts?: string;
  continuityText?: string;
  matchUses?: string[];
  separatePicture?: boolean;
};

function canonicalPictureNames(text: string, body: StoryImage["body"]) {
  const names = new Map<string, string>();
  for (const person of storyCharactersForBook(body.characters)) {
    names.set(person.name, person.name);
    for (const alias of person.aliases ?? []) {
      if (!names.has(alias)) names.set(alias, person.name);
    }
  }
  if (![...names].some(([name, canonical]) => name !== canonical)) return text;
  const alternatives = [...names.keys()].sort((a, b) => b.length - a.length).map(name => {
    const literal = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return /^[a-z0-9]/i.test(name) ? `(?<![a-z0-9])${literal}(?![a-z0-9])` : literal;
  });
  return text.replace(new RegExp(alternatives.join("|"), "gu"), name => names.get(name) ?? name);
}

/** Both the read-only prompt link and the order use the same shot and story memory. */
export function bookPicturePromptContext(body: StoryImage["body"], memory: StoryImage["memory"],
  basis: PictureBasis, chapterId: number, description: string, reference?: string, useShotSource = false): RenderContext {
  const picture = canonicalPictureNames(stillVisualDescription(description), body);
  const setting = frameSetting(picture);
  const layout = bindBookFrame(picture) ?? (!setting && basis.placementPicture && bindBookFrame(canonicalPictureNames(basis.placementPicture, body)));
  const matchUses=basis.matchUses?.map(use=>`匹配的内容参考：${use}。`).join("\n");
  const source = [picture, basis.continuityText, matchUses, layout ? layout.prompt : frameActionGuidance(picture)].filter(Boolean).join("\n");
  const staging = setting ? "" : canonicalPictureNames([!basis.separatePicture && !layout && (basis.sceneFacts || memory.staging), reference].filter(Boolean).join("\n"), body);
  return {
    prompt: picture, outputPurpose: "story-frame",
    creationEmotion: storyEmotion(body, {chapterId: String(chapterId), shotId: basis.stableShotId || undefined}),
    storyImage: { body, memory: {...memory, staging: ""}, source, staging, exposure:basis.exposure, compact:true, descriptionFirst:true,
      shot:{shotNo:basis.shotNo, shotId:basis.stableShotId || undefined}, aspectRatio:basis.aspectRatio,
      confirmedCast:basis.confirmedCast, useShotSource },
  };
}

const MJ_POLLUTION_LINE_RE =
  /^(?:时间位置[：:]|整片意图与节奏[：:]|视觉情绪指引[：:]|对应$|对应台词[：:]|【(?:时间轴剧情与情绪|人-物空间关系与朝向|本镜画面|已确定画面的连续性|全片人物与场景默认继承|画面事实|影片|衔接背景)[^】]*】|机位重构[：:]|多图角色分工[：:]|前景交互与纵深分层[：:]|主体与构图覆写[：:]|Camera rebuild:|Multi-reference role lock:|Foreground depth layering:|COMPOSITION REBUILD|参考图片按图\d|只按上面这句话决定|Keep each gesture|Keep each object's own facing|Paint requested additions|Match local texture scale|Remove cutout halos|Source observations:|Inspect joins in the supplied images|Preserve intentional silhouettes|Use each reference only for its assigned role|One continuous full-bleed illustration\. Follow the supplied description|Keep established period architecture)/iu;

const MJ_META_REF_PHRASE_RE =
  /(?:(?:我希望(?:是|用|按)?|但是|不过|并且|而且|以及|同时|改成|改为|保留)?(?:的)?(?:细节(?:的刻画)?|刻画|颜色|配色|画风|材质|视角|构图|机位)(?:[和以及与、\s]*(?:细节(?:的刻画)?|刻画|颜色|配色|画风|材质|视角|构图|机位))*(?:参考|沿用|借用)(?:第[一二三四1-4]张图|图\s*\d+)|(?:我希望(?:是|用|按)?|改成|改为|参考|沿用|借用)(?:第[一二三四1-4]张图|图\s*\d+)的?(?:细节(?:的刻画)?|刻画|颜色|配色|画风|材质|视角|构图|机位)?|(?:第[一二三四1-4]张图|图\s*\d+)的?(?:细节(?:的刻画)?|刻画|颜色|配色|画风|材质|视角|构图|机位)|(?:图\s*\d+\s*){1,4})/gu;

const MJ_INLINE_POLLUTION_PATTERNS: RegExp[] = [
  /时间位置[：:][^\n。]*?(?:缓落|顶点|起势|平缓|推进|收束|[)）])\s*(?:对应\b)?/gu,
  /对应台词[：:][^。\n]*(?:。|$)/gu,
  /整片意图与节奏[：:][^。\n]*?(?:节奏|模式|风格)\s*/gu,
  /视觉情绪指引[：:][^。\n]*?(?:下镜|停顿|凝滞|沉淀|起伏|推进)\s*/gu,
  /(?:机位重构|多图角色分工|前景交互与纵深分层|前景交互与视角锁定|主体与构图覆写)[：:][^。]*。?/gu,
  /Camera rebuild:[^.]*\./giu,
  /Multi-reference role lock:[^.]*\./giu,
  /Foreground depth(?: & perspective)?(?: lock| layering):[^.]*\./giu,
  /COMPOSITION REBUILD[^.]*\./giu,
  /参考图片按[^\s。]*(?:至[^\s。]*)?的顺序提供，?仅使用描述中要求的内容。?/gu,
  /Source observations:[\s\S]*$/iu,
  /luma\([^)]*\)=[^\s]+/giu,
  /[（(][^）)]{0,40}(?:绝不|严禁|不要|禁止|无任何|拉长变形|满幅构图|比例真实|米白边框)[^）)]{0,40}[）)]/gu,
  /\d+(?:[.\-–]\d+)*\s*(?:mm|米)/giu,
];

/**
 * Strip editorial metadata, vision luma diagnostics, and instruction-model
 * directives from a Midjourney prompt so MJ v7 only sees crisp visual prose,
 * concrete shot content, inherited era/character/scene continuity, and art style.
 */
export function sanitizeMidjourneyVisualPrompt(input: {
  prompt: string;
  shotFallback?: string;
  worldContinuityVisual?: string;
  artEnglishPrompt?: string;
  artStyleFallback?: string;
}): string {
  const withoutFlags = input.prompt.replace(/\s+--no\s+[^-].*$/is, "").trim();
  const lines = withoutFlags
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);

  let dialogueFallback = "";
  const keptLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith("对应台词：")) {
      dialogueFallback = line.replace(/^对应台词[：:]\s*/u, "").trim();
      continue;
    }
    if (MJ_POLLUTION_LINE_RE.test(line)) continue;
    let stripped = line;
    for (const re of MJ_INLINE_POLLUTION_PATTERNS) {
      stripped = stripped.replace(re, " ");
    }
    stripped = stripped.replace(/\s+/g, " ").trim();
    if (stripped) keptLines.push(stripped);
  }

  // Strip pure cross-reference phrasing ("图1图2 我希望是第二张图的视角...") when checking
  // whether the remaining text actually names concrete visual subjects/actions.
  const visualCore = keptLines
    .map(line =>
      line
        .replace(MJ_META_REF_PHRASE_RE, " ")
        .replace(/^(?:但是|并且|而且|以及|同时|希望是|请|保留这个)[，,、\s]*/gu, "")
        .replace(/[，,、\s]+$/gu, "")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter(Boolean)
    .join(" ");

  const concreteCount = visualCore.replace(/[\s，,。；;、：:！!？?.-]/g, "").length;
  const fallbackSubject = (input.shotFallback || dialogueFallback).trim();
  const subjectText =
    concreteCount >= 10
      ? visualCore
      : [fallbackSubject, visualCore].filter(Boolean).join(" ").trim();

  const artText = (input.artEnglishPrompt || input.artStyleFallback || "").trim();
  const worldText = (input.worldContinuityVisual || "").trim();

  const parts: string[] = [];
  if (subjectText) parts.push(subjectText);
  if (worldText && !subjectText.includes(worldText.slice(0, 16))) {
    parts.push(worldText);
  }
  if (artText && !subjectText.includes(artText.slice(0, 24))) {
    parts.push(artText);
  }
  parts.push("Single full-bleed illustration filling the entire frame edge to edge.");

  const joined = parts.join(" ").replace(/\s+/g, " ").trim();
  return joined.length <= 1200 ? joined : joined.slice(0, 1197).trim();
}

export function bookMjFramePrompt(prompt: string, sourceImage: boolean, monochrome = false, artNegatives: readonly string[] = [], frameNegatives: readonly string[] = [], frameParameters?:BookFrameParameters, approvedArt?:string, adjustment?:string, extraNegatives: readonly string[] = []) {
  if (!sourceImage && approvedArt) {
    const art = approvedArt.replace(/https?:\/\/\S+|--[a-z][\w-]*(?:\s+(?!--)\S+)?/giu,"").trim();
    if (art && !prompt.includes(art)) {
      const flag = prompt.search(/(?:^|\s)--[a-z]/iu);
      const end = flag < 0 ? prompt.length : flag;
      prompt = prompt.slice(0,end) + "\n已确认的美术设定（本张原文明确改动的项目按本张）：\n" + art + prompt.slice(end);
    }
  }
  if (!sourceImage && adjustment && !prompt.includes(adjustment)) prompt = "本轮指定修改：" + adjustment + "\n" + prompt;
  const terms = sourceImage
    ? []
    : ["text", "lettering", "typography", "captions", "borders", "frames", "split screen", "diptych", "collage", ...frameNegatives, ...extraNegatives];
  if (sourceImage ? /黑白|灰阶|单色|\b(?:black.and.white|grayscale|monochrome)\b/iu.test(prompt) : monochrome)
    terms.push("color");
  // Only apply this medium constraint when the current shot inherits it from its art recipe.
  if (artNegatives.some(term => /^(?:摄影写实|写实摄影|照片写实|photography|photorealism|photorealistic)$/iu.test(term.trim())))
    terms.push("photography", "photorealism");
  const result=terms.length ? withMidjourneyNegativeTerms(prompt, terms) : prompt;
  return frameParameters && !sourceImage ? withBookFrameParameters(result,frameParameters) : result;
}
