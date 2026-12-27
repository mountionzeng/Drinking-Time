import { bookImageRatioRequest, bookRoundRatio, isBookImageRatio } from "./bookImageFrame";
import { creativeInstructionClauses } from "./creativeInstructions";

/**
 * 从本故事对话里抽出对后续创作有用的决定，并让下一镜默认继承，
 * 除非用户在这一镜改了口。不算力、不写库，只做纯函数整理。
 */

export type CreativeDecisionKind =
  | "artStyle"
  | "character"
  | "timeOfDay"
  | "lighting"
  | "aspectRatio"
  | "format";

export type CreativeDecision = {
  kind: CreativeDecisionKind;
  value: string;
  label: string;
  shotNo?: number;
  shotId?: string;
  sourceText: string;
};

export type StoryCreativeMemory = {
  decisions: CreativeDecision[];
};

export type ShotMemoryRef = {
  shotNo?: number | null;
  shotId?: string | null;
  cueCode?: string | null;
};

const KIND_TITLE: Record<CreativeDecisionKind, string> = {
  artStyle: "画风",
  character: "人物",
  timeOfDay: "时间",
  lighting: "光线",
  aspectRatio: "画幅",
  format: "制作格式",
};

function textOf(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(fields) : [];
}

/** 单次视频渲染/执行指令（含具体镜号或图片编号）不应污染后续镜头的创作记忆。 */
export function isSingleTakeExecutionTurn(text: string): boolean {
  const value = textOf(text);
  if (!value) return false;
  if (/(?:全片|整部|后续(?:镜头)?|所有镜头|默认)/u.test(value)) return false;
  return (
    /用第\s*\d+\s*镜.*(?:渲染|生成|制作|做成)视频/u.test(value) ||
    /(?:用|把|按|拿).{0,24}#\d+.{0,24}(?:渲染|生成|制作|做成)视频/u.test(value)
  );
}

const REUSABLE_LIGHTING_QUALITY_RE =
  /暖|冷|金|黄|蓝|青|红|橙|柔|硬|暗|亮|明|逆|侧|顶|背|散|漫|自然|戏剧|电影|窗|日|月|夕阳|黄昏|清晨|黎明|夜|烛|火|油灯|霓虹|高反差|低饱和|微弱|强烈|灰调|高调|低调/u;

/** 仅保留带有可复用光学/色调特征的光线决定，过滤“保持林间步道的光线”这类绑定旧场景的脏记忆。 */
export function isReusableLightingDecision(value: string): boolean {
  const trimmed = textOf(value);
  if (!trimmed) return false;
  if (/^(?:沿用|保持)/u.test(trimmed) && !REUSABLE_LIGHTING_QUALITY_RE.test(trimmed)) {
    return false;
  }
  return true;
}

/** 确认算力、闲聊口误等不应进入故事记忆，也不能冲掉已确认设定。 */
export function isNonCreativeUserTurn(text: string): boolean {
  const value = textOf(text);
  if (!value) return true;
  if (
    /^(阿巴巴|啊啊啊+|哈哈+|嘿嘿+|嗯+|好的?呀?|行|收到|继续|谢谢(?:你)?|ok(?:ay)?!?)$/i.test(
      value
    )
  )
    return true;
  if (
    /第\s*\d+\s*镜\s*·\s*确认生成/.test(value) ||
    /确认(?:生成|制作|下单|使用).{0,24}算力/.test(value) ||
    /^确认(?:生成|使用)?\s*\d+(?:\.\d+)?\s*算力/.test(value) ||
    /^(?:只看)?本轮报价$/.test(value)
  )
    return true;
  return false;
}

export function mentionedShotNo(text: string): number | undefined {
  let shotNo: number | undefined;
  const pattern = /第\s*0*(\d+)\s*镜/g;
  for (const match of text.matchAll(pattern)) {
    const value = Number(match[1]);
    if (Number.isInteger(value) && value > 0) shotNo = value;
  }
  return shotNo;
}

function clauseAfter(text: string, pattern: RegExp, max = 80): string {
  const match = pattern.exec(text);
  if (!match) return "";
  const captured = (match[1] ?? "").replace(/[。！？；;\n].*$/, "").trim();
  return captured.length > max ? captured.slice(0, max).trim() : captured;
}

function pushDecision(
  decisions: CreativeDecision[],
  draft: Omit<CreativeDecision, "label"> & { label?: string }
) {
  const value = textOf(draft.value);
  if (!value) return;
  const previous = decisions[decisions.length - 1];
  if (
    previous &&
    previous.kind === draft.kind &&
    previous.value === value &&
    previous.shotNo === draft.shotNo &&
    previous.shotId === draft.shotId
  )
    return;
  decisions.push({
    ...draft,
    value,
    label: draft.label ?? `${KIND_TITLE[draft.kind]} · ${value}`,
    sourceText: textOf(draft.sourceText),
  });
}

function decisionsFromUserText(
  text: string,
  shotNo?: number,
  scope: "history" | "round" = "history"
): CreativeDecision[] {
  const clauses = creativeInstructionClauses(text, scope);
  return clauses.flatMap((clause, index) => {
    // Preserve an immediately following pose as part of an explicit character description.
    const pose = clauses[index + 1];
    if (pose && text.includes(clause + "，" + pose) && /^(?:站在|坐在|身穿|穿着|手持|正在)/u.test(pose) &&
        /(?:人物|主角|角色)(?:设定)?(?:改成|换成|定为|是)/u.test(clause))
      clause += "，" + pose;
    return decisionsFromClause(clause, shotNo);
  });
}

function decisionsFromClause(
  text: string,
  shotNo?: number
): CreativeDecision[] {
  const decisions: CreativeDecision[] = [];
  const subject = text.replace(/^(?:(?:第\s*\d+\s*镜(?:头)?|这(?:一)?镜|本镜|全片|全书|之后|后续|以后|接下来|从现在起|我希望|我想|请|把|将|只|这次)\s*)+/u, "");
  const canvasRatio = bookImageRatioRequest(text)?.ratio ?? bookImageRatioRequest(subject)?.ratio;
  if (canvasRatio === "1:1")
    pushDecision(decisions, {
      kind: "aspectRatio",
      value: "1:1",
      label: "画幅 · 正方形（1:1）",
      shotNo,
      sourceText: text,
    });
  else if (canvasRatio === "9:16")
    pushDecision(decisions, {
      kind: "aspectRatio",
      value: "9:16",
      label: "画幅 · 竖幅（9:16）",
      shotNo,
      sourceText: text,
    });
  else if (canvasRatio === "16:9")
    pushDecision(decisions, {
      kind: "aspectRatio",
      value: "16:9",
      label: "画幅 · 横幅（16:9）",
      shotNo,
      sourceText: text,
    });
  else if (canvasRatio)
    pushDecision(decisions, { kind: "aspectRatio", value: canvasRatio, shotNo, sourceText: text });

  if (/竖屏短片|竖屏视频|(?:做|拍|一条).{0,12}竖屏|视频改成竖屏/.test(text))
    pushDecision(decisions, {
      kind: "format",
      value: "竖屏短片",
      shotNo,
      sourceText: text,
    });
  else if (/横屏短片|横屏视频/.test(text))
    pushDecision(decisions, {
      kind: "format",
      value: "横屏短片",
      shotNo,
      sourceText: text,
    });

  const time = text.match(
    /(?:时间(?:是|改成|改成了)?|希望时间是)?[「“"]?(清晨|黎明|早晨|早上|黄昏|傍晚|夜晚|夜里|正午|下午)[」”"]?/
  );
  if (time?.[1] && (/时间(?:是|为|改|定|用)|想要|希望|改成|改为|设定|沿用|保持|^要/u.test(text) || text === time[1]))
    pushDecision(decisions, {
      kind: "timeOfDay",
      value: time[1],
      shotNo,
      sourceText: text,
    });

  const lightingChange = clauseAfter(
    text,
    /(?:光线|灯光|照明)(?:改成|换成|调成|用|定为|确定为)[：:\s]*([^。！？，,\n]{1,40})/
  );
  const lightingPhrase = text.match(
    /((?:沿用|保持|采用|使用|用|改成|换成)[^。！？，,\n]{1,30}(?:光线|灯光))/
  )?.[1];
  const lighting =
    lightingChange || text.match(/(?:光线|灯光|照明)(?:再|稍微)?((?:调亮|调暗|提亮|压暗)(?:一点|一些)?)/u)?.[1] ||
    (lightingPhrase && !/报价|算力/.test(lightingPhrase) ? lightingPhrase.trim() : "");
  if (lighting && isReusableLightingDecision(lighting))
    pushDecision(decisions, {
      kind: "lighting",
      value: lighting,
      shotNo,
      sourceText: text,
    });

  const character = clauseAfter(subject, /^(?:人物|主角|角色)(?:设定)?(?:改成|换成|确定为|确认是|定为|是|不是[^。！？]{1,35}而是)[：:，,\s]*([^。！？\n]+)/);
  if (character)
    pushDecision(decisions, {
      kind: "character",
      value: character,
      shotNo,
      sourceText: text,
    });

  if (/保留(?:独立的)?全片画风参考/.test(text)) {
    if (!decisions.some(item => item.kind === "artStyle")) {
      pushDecision(decisions, {
        kind: "artStyle",
        value: "保留独立的全片画风参考",
        shotNo,
        sourceText: text,
      });
    }
  } else {
    const style = clauseAfter(
      subject,
      /^(?:画风参考|画风|美术风格)(?:改成|换成|确定为|定为|用|是)[：:\s]*([^。！？，,\n]{2,40})/
    );
    if (style)
      pushDecision(decisions, {
        kind: "artStyle",
        value: style,
        shotNo,
        sourceText: text,
      });
  }
  return decisions;
}

function recipeDecisions(recipe: Record<string, unknown>): CreativeDecision[] {
  const decisions: CreativeDecision[] = [];
  const system = fields(recipe.system);
  const ratio = system.aspectRatio ?? recipe.aspectRatio;
  if (isBookImageRatio(ratio))
    pushDecision(decisions, { kind: "aspectRatio", value: ratio, sourceText: ratio });
  const name = textOf(system.name) || (Array.isArray(recipe.style) ? textOf(recipe.style[0]) : "");
  const intent = textOf(system.intent);
  if (name)
    pushDecision(decisions, {
      kind: "artStyle",
      value: name,
      label: `画风 · ${name}`,
      sourceText: intent || name,
    });
  return decisions;
}

export function extractCreativeDecisions(input: {
  body?: unknown;
  turns?: readonly unknown[];
}): CreativeDecision[] {
  const body = fields(input.body);
  const decisions: CreativeDecision[] = [];
  const direction = fields(body.artDirection);
  const recipe = [fields(direction.recipe), ...rows(direction.recipeVersions)]
    .filter(recipe => fields(recipe.system).confirmedAt)
    .sort((a, b) => Number(b.version) - Number(a.version))[0] ?? (direction.phase === "locked" ? fields(direction.recipe) : {});
  const styleAt = Number(fields(recipe.system).confirmedAt ?? recipe.updatedAt ?? 0);
  const savedRecipe = recipeDecisions(recipe);
  let pendingRecipe = savedRecipe.length > 0 && styleAt > 0;
  if (!pendingRecipe) decisions.push(...savedRecipe);
  const characters = rows(body.characters).flatMap(character => {
    if (character.bookArchived) return [];
    const name = textOf(character.name);
    const description = textOf(character.description || character.oneLiner);
    const role = textOf(character.role);
    const identity = character.confirmedAt
      ? [...new Set([role, description].filter(Boolean))].join("，")
      : description || role;
    return name ? [[name, identity].filter(Boolean).join("，")] : [];
  });
  const confirmedCastAt = rows(body.characters).reduce((latest, person) => Math.max(latest, Number(person.confirmedAt) || 0), 0);
  const addCharacters = () =>
    pushDecision(decisions, { kind: "character", value: characters.join("；"), sourceText: characters.join("；") });
  let pendingCast = characters.length > 0 && confirmedCastAt > 0;
  if (characters.length && !pendingCast) addCharacters();
  const turns = [
    ...rows(body.messages),
    ...(input.turns ?? []).map(item => fields(item)),
  ];
  let activeShot: number | undefined;
  for (const turn of turns) {
    const role =
      turn.role ??
      ({ u: "user", s: "assistant", a: "assistant" } as Record<string, string>)[
        String(turn.who)
      ];
    const raw = turn.content ?? turn.text;
    if (typeof raw !== "string") continue;
    const text = textOf(raw);
    if (!text) continue;
    const mentioned = mentionedShotNo(text);
    if (role !== "user" || turn.ephemeral || turn.source === "inherited-story" || turn.source === "story-context-share") continue;
    if (isNonCreativeUserTurn(text) || isSingleTakeExecutionTurn(text)) continue;
    const stamp = turn.timestamp ?? turn.createdAt;
    const at = typeof stamp === "number" ? stamp : Date.parse(String(stamp));
    if (pendingRecipe && at > styleAt) { decisions.push(...savedRecipe); pendingRecipe = false; }
    if (pendingCast && at > confirmedCastAt) { addCharacters(); pendingCast = false; }
    if (mentioned) activeShot = mentioned;
    const shotNo = /(?:全片|整部|后续(?:镜头)?|所有镜头|默认)/u.test(text) ? undefined : mentioned ?? activeShot;
    for (const decision of decisionsFromUserText(text, shotNo)) {
      if (
        decision.kind === "artStyle" &&
        decision.value === "保留独立的全片画风参考" &&
        (savedRecipe.some(item => item.kind === "artStyle") || decisions.some(item => item.kind === "artStyle"))
      )
        continue;
      decisions.push(decision);
    }
  }
  if (pendingRecipe) decisions.push(...savedRecipe);
  if (pendingCast) addCharacters();
  const ratio = fields(body.bookImageFrames).default;
  if (isBookImageRatio(ratio))
    pushDecision(decisions, { kind: "aspectRatio", value: ratio, sourceText: ratio });
  return decisions;
}

export function sameShot(decision: CreativeDecision, shot: ShotMemoryRef): boolean {
  if (shot.shotId && decision.shotId && decision.shotId === shot.shotId)
    return true;
  if (
    shot.shotNo != null &&
    decision.shotNo != null &&
    Number(shot.shotNo) === decision.shotNo
  )
    return true;
  return false;
}

function isLaterShot(decision: CreativeDecision, shot: ShotMemoryRef): boolean {
  if (sameShot(decision, shot)) return false;
  if (shot.shotNo == null || decision.shotNo == null) return false;
  return decision.shotNo > Number(shot.shotNo);
}

/**
 * 当前镜头可沿用的设定：更早镜头或全片决定，再被本镜改口覆盖。
 * 只继承画风、人物、时间、光线、画幅和制作格式，不把上一镜的具体调度搬过来。
 */
export function inheritedDecisionsForShot(
  decisions: readonly CreativeDecision[],
  shot: ShotMemoryRef
): CreativeDecision[] {
  const chosen = new Map<CreativeDecisionKind, CreativeDecision>();
  for (const decision of decisions) {
    if (isLaterShot(decision, shot)) continue;
    if (decision.kind === "lighting" && !isReusableLightingDecision(decision.value)) continue;
    chosen.set(decision.kind, decision);
  }
  return [...chosen.values()];
}

export function formatInheritedDecisions(
  decisions: readonly CreativeDecision[]
): string {
  if (!decisions.length) return "";
  return decisions.map(decision => "- " + decision.label).join("\n");
}

export function formatInheritedDecisionsSection(
  decisions: readonly CreativeDecision[],
  title = "后续镜头默认继承（本镜改口除外）"
): string {
  const lines = formatInheritedDecisions(decisions);
  if (!lines) return "";
  return "## " + title + "\n\n" + lines;
}

export function inheritedAspectRatio(
  decisions: readonly CreativeDecision[]
): string | undefined {
  return decisions.find(decision => decision.kind === "aspectRatio")?.value;
}

export function imageCreativeDecisions(
  decisions: readonly CreativeDecision[],
  shot?: ShotMemoryRef,
  instruction?: string
) {
  const inherited = shot ? inheritedDecisionsForShot(decisions, shot) : filmInheritedDecisions(decisions);
  const local = shot ? decisions.filter(decision => sameShot(decision, shot)) : [];
  const round = instruction ? decisionsFromUserText(instruction, shot?.shotNo ?? undefined, "round") : [];
  return filmInheritedDecisions([...inherited, ...local, ...round]);
}

/** Infer default storyboard aspect ratio from story format/book frames before falling back to 16:9/3:4. */
export function inferStoryboardFallbackRatio(
  storyBody: Record<string, unknown>,
  isStoryboardTask: boolean
): string {
  const frames = storyBody.bookImageFrames;
  if (frames && typeof frames === "object" && !Array.isArray(frames)) {
    const counts = new Map<string, number>();
    for (const val of Object.values(frames as Record<string, unknown>)) {
      if (isBookImageRatio(val)) {
        counts.set(val, (counts.get(val) ?? 0) + 1);
      }
    }
    let bestRatio = "";
    let bestCount = 0;
    for (const [ratio, count] of counts.entries()) {
      if (count > bestCount) {
        bestRatio = ratio;
        bestCount = count;
      }
    }
    if (bestRatio) return bestRatio;
  }
  if (
    storyBody.bookWorkflow ||
    storyBody.videoWorkflow ||
    Array.isArray(storyBody.bookVideoRecords)
  ) {
    return "1:1";
  }
  return isStoryboardTask ? "16:9" : "3:4";
}

/** Derive a clean aspect ratio string from reference image dimensions (square tolerance ±4px). */
export function aspectRatioFromImageDimensions(
  size: { width?: number; height?: number } | null | undefined
): string | undefined {
  const w = Math.round(Number(size?.width ?? 0));
  const h = Math.round(Number(size?.height ?? 0));
  if (w <= 0 || h <= 0) return undefined;
  if (Math.abs(w - h) <= 4) return "1:1";
  let a = w;
  let b = h;
  while (b) [a, b] = [b, a % b];
  return `${w / a}:${h / a}`;
}

/** Per-round canvas changes outrank the saved per-shot and film settings. */
export function storyImageAspectRatio(input: {
  decisions: readonly CreativeDecision[];
  shot?: ShotMemoryRef;
  shotRatio?: unknown;
  instruction?: string;
  shotSource?: string;
  fallback: string;
}) {
  return bookRoundRatio(input.instruction)
    ?? (isBookImageRatio(input.shotRatio) ? input.shotRatio : undefined)
    ?? bookRoundRatio(input.shotSource)
    ?? inheritedAspectRatio(imageCreativeDecisions(input.decisions, input.shot))
    ?? input.fallback;
}

/** A remembered pose or action only belongs to the shot where it was requested. */
export function inheritedCharacterIdentity(value: string) {
  return value.split(/(?:[，,；;。]|骑马|奔向|挥手|朝向|望向|走向|坐在|站在|躺在|正在|身穿|wearing\b|standing\b|sitting\b|running\b|walking\b|looking\b)/iu, 1)[0].trim();
}

/** 把尚未写进本镜要求的继承项补进提示词，已有的本镜改口不再重复。 */
export function applyInheritedDecisionsToPrompt(
  prompt: string,
  inherited: readonly CreativeDecision[]
): string {
  const current = typeof prompt === "string" ? prompt.trim() : "";
  const additions = inherited.filter(decision => {
    const haystack = current.toLowerCase();
    return (
      !haystack.includes(decision.value.toLowerCase()) &&
      !haystack.includes(decision.label.replace(/^[^·]+·\s*/, "").toLowerCase())
    );
  });
  if (!additions.length) return current;
  const block = `继承自此前镜头（本镜改口除外）：${additions
    .map(decision => decision.label)
    .join("；")}`;
  return current ? `${current}\n${block}` : block;
}

export function storyCreativeMemoryFromBody(
  body: unknown,
  turns: readonly unknown[] = []
): StoryCreativeMemory {
  return { decisions: extractCreativeDecisions({ body, turns }) };
}

export function filmInheritedDecisions(
  decisions: readonly CreativeDecision[]
): CreativeDecision[] {
  const chosen = new Map<CreativeDecisionKind, CreativeDecision>();
  for (const decision of decisions) {
    if (decision.kind === "lighting" && !isReusableLightingDecision(decision.value)) continue;
    chosen.set(decision.kind, decision);
  }
  return [...chosen.values()];
}
