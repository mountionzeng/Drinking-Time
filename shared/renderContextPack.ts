/**
 * 渲染前信息包（问题二-B）
 *
 * 任何一次图片 / 视频 / 音乐 / 旁白 / 文字的渲染请求，都必须在发出去之前现取一份
 * 「同镜头其它媒介 + 前后镜头 + 全片位置 + 生效情绪」的快照，作为渲染依据。
 *
 * 规则：
 * - 每次渲染前现取，不缓存；调用方从当下的故事数据构造入参。
 * - 用户明确写的各媒介方向（mediumDirections）优先于推断出来的情绪方向。
 * - 只做只读汇总，不写故事、不改情绪数据、不新增事实。
 */
import { compileCreationEmotion, type CreationEmotionSnapshot } from "./creationEmotion";

export type RenderShotContext = {
  shotNo?: number;
  subject?: string;
  action?: string;
  shotType?: string;
  cameraMove?: string;
  location?: string;
  timeLight?: string;
  mood?: string;
  dialogue?: string;
  subtitle?: string;
  sound?: string;
  emotion?: string;
  beat?: string;
  emotionCharge?: string;
  emotionDelta?: string;
  transitionIn?: string;
  transitionOut?: string;
  existingPrompt?: string;
};

export type RenderNeighborContext = {
  shotNo?: number;
  subject?: string;
  action?: string;
  emotion?: string;
  mood?: string;
  transitionIn?: string;
  transitionOut?: string;
  /** 相邻镜头已挂的音乐/声音方向，用于衔接判断。 */
  music?: string;
  sound?: string;
};

export type RenderPosition = {
  /** 开头 / 发展 / 转折 / 结尾 */
  stage?: string;
  index?: number;
  total?: number;
};

export type RenderContextPackInput = {
  shot: RenderShotContext;
  previousShot?: RenderNeighborContext | null;
  nextShot?: RenderNeighborContext | null;
  position?: RenderPosition | null;
  /** 用户明确说过的各媒介方向，优先级最高。 */
  mediumDirections?: string[];
  /** 生效的情绪意图快照（resolveCreationEmotion 的结果）。 */
  creationEmotion?: CreationEmotionSnapshot;
  /** 同期时间轴全轨摘要（覆盖本镜秒段内的视频/字幕/旁白/音乐/音效）。 */
  timelineWindow?: string;
  /** 目标媒介，决定情绪转译方式。 */
  medium?: "image" | "video" | "music" | "narration" | "text";
};

export type RenderContextPack = {
  /** 台词与旁白文字（空串表示本镜没有） */
  dialogue: string;
  /** 声音与配乐方向 */
  sound: string;
  /** 画面描述 */
  picture: string;
  /** 前一镜摘要 */
  previousShot: string;
  /** 后一镜摘要 */
  nextShot: string;
  /** 情绪与强度 */
  emotion: string;
  /** 全片位置 */
  position: string;
  /** 同期时间轴全轨摘要 */
  timelineWindow: string;
  /** 逐行文本，便于各入口拼进自己的提示词 */
  lines: string[];
  /** 一次性文本块 */
  text: string;
};

function clean(value: unknown, max = 600): string {
  if (typeof value !== "string") return "";
  return value
    .trim()
    // 素材地址不是渲染依据，别把它带进供应商提示词。
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\/api\/[\w./-]+/gi, "")
    .replace(/\s+/g, " ")
    .replace(/\s*；\s*(?=；)/g, "；")
    .replace(/^[；;\s]+|[；;\s]+$/g, "")
    .slice(0, max);
}

function join(parts: Array<string | undefined | null>, sep = "；"): string {
  return parts.map(part => clean(part)).filter(Boolean).join(sep);
}

function shotLine(prefix: string, shot?: RenderNeighborContext | null): string {
  if (!shot) return "";
  const label = shot.shotNo == null ? "" : `第 ${shot.shotNo} 镜`;
  return join([
    `${prefix}${label}`,
    clean(shot.subject, 120),
    shot.emotion ? `情绪：${clean(shot.emotion, 60)}` : "",
    shot.mood ? `氛围：${clean(shot.mood, 60)}` : "",
    shot.action ? `动作：${clean(shot.action, 120)}` : "",
    shot.transitionIn ? `入点：${clean(shot.transitionIn, 80)}` : "",
    shot.transitionOut ? `出点：${clean(shot.transitionOut, 80)}` : "",
    shot.music ? `音乐：${clean(shot.music, 160)}` : "",
    shot.sound ? `声音：${clean(shot.sound, 160)}` : "",
  ]);
}

function positionLine(position?: RenderPosition | null): string {
  if (!position) return "";
  const where =
    position.index != null && position.total != null
      ? `第 ${position.index}/${position.total} 镜`
      : position.index != null
        ? `第 ${position.index} 镜`
        : "";
  return join([
    where,
    position.stage ? `阶段：${clean(position.stage, 40)}` : "",
  ]);
}

/**
 * 现取一份渲染前信息包。调用方在每次请求前调用，不要跨请求复用结果。
 */
export function buildRenderContextPack(
  input: RenderContextPackInput
): RenderContextPack {
  const shot = input.shot ?? {};
  const dialogue = join([shot.dialogue, shot.subtitle], "\n");
  const sound = join([
    shot.sound,
    input.medium === "music" ? "" : shot.mood ? `氛围：${clean(shot.mood, 60)}` : "",
    ...(input.mediumDirections ?? []).map(direction => clean(direction, 300)),
  ]);
  const picture = join([
    shot.subject ? `主体：${clean(shot.subject, 200)}` : "",
    shot.action ? `动作：${clean(shot.action, 200)}` : "",
    shot.location ? `场景：${clean(shot.location, 120)}` : "",
    shot.shotType ? `景别：${clean(shot.shotType, 60)}` : "",
    shot.cameraMove ? `运镜：${clean(shot.cameraMove, 120)}` : "",
    shot.timeLight ? `时间与光：${clean(shot.timeLight, 120)}` : "",
    shot.mood ? `氛围：${clean(shot.mood, 120)}` : "",
  ]);
  const emotion = join([
    shot.emotion ? `情绪：${clean(shot.emotion, 60)}` : "",
    shot.emotionCharge ? `强度：${clean(shot.emotionCharge, 40)}` : "",
    shot.emotionDelta ? `变化：${clean(shot.emotionDelta, 160)}` : "",
    shot.beat ? `节拍：${clean(shot.beat, 40)}` : "",
    input.creationEmotion
      ? compileCreationEmotion(
          input.creationEmotion,
          input.medium === "music"
            ? "music"
            : input.medium === "text" || input.medium === "narration"
              ? "text"
              : "art"
        )
      : "",
  ]);
  const position = positionLine(input.position);
  const previousShot = shotLine("前一镜 ", input.previousShot);
  const nextShot = shotLine("后一镜 ", input.nextShot);
  const timelineWindow = clean(input.timelineWindow, 800);

  const lines = [
    dialogue ? `台词与旁白：${dialogue}` : "",
    sound ? `声音与配乐方向：${sound}` : "",
    picture ? `画面描述：${picture}` : "",
    timelineWindow ? `同期时间轴信息：${timelineWindow}` : "",
    previousShot,
    nextShot,
    emotion ? `情绪与强度：${emotion}` : "",
    position ? `全片位置：${position}` : "",
  ].filter(Boolean);

  return {
    dialogue,
    sound,
    picture,
    previousShot,
    nextShot,
    emotion,
    position,
    timelineWindow,
    lines,
    text: lines.join("\n"),
  };
}

/**
 * 从故事 body 现取一份信息包入口参数：按 stableShotId（优先）或 shotNo 定位镜头，
 * 取同镜其它媒介、前后镜摘要与全片位置。找不到镜头时返回空包，不报错。
 */
export function renderContextFromStory(input: {
  body: unknown;
  stableShotId?: string | null;
  shotNo?: number | null;
  medium: "image" | "video" | "music" | "narration" | "text";
  creationEmotion?: CreationEmotionSnapshot;
  timelineWindow?: string;
  mediumDirections?: string[];
}): {
  pack: RenderContextPack;
  entry: {
    shotContext: RenderShotContext;
    previousShotContext: RenderNeighborContext | null;
    nextShotContext: RenderNeighborContext | null;
    position: RenderPosition | null;
  };
} {
  const record =
    input.body && typeof input.body === "object" && !Array.isArray(input.body)
      ? (input.body as Record<string, unknown>)
      : {};
  const shots = (Array.isArray(record.shots) ? record.shots : []).filter(
    (shot): shot is Record<string, unknown> =>
      Boolean(shot) && typeof shot === "object" && !Array.isArray(shot)
  );
  const index = shots.findIndex((shot, candidate) => {
    if (input.stableShotId) {
      const identity =
        clean(shot.stableShotId) || clean(shot.shotIdentity) || clean(shot.shotKey);
      if (identity) return identity === input.stableShotId;
    }
    const no = Number(shot.shotNo);
    if (Number.isFinite(no) && input.shotNo != null) return no === input.shotNo;
    return candidate + 1 === input.shotNo;
  });
  const extractScriptField = (raw: unknown, prefix: string): string => {
    if (typeof raw !== "string") return "";
    const lines = raw
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => new RegExp(`^${prefix}(?:描述)?(?:[｜|][^：:]*)?[：:]`, "u").test(line))
      .map(line => line.replace(new RegExp(`^${prefix}(?:描述)?(?:[｜|][^：:]*)?[：:]\\s*`, "u"), "").trim())
      .filter(Boolean);
    return lines.join("；");
  };
  const toShotContext = (shot: Record<string, unknown>): RenderShotContext => ({
    shotNo: Number(shot.shotNo) || undefined,
    subject:
      clean(shot.subject, 200) ||
      clean(shot.promptDraft, 260) ||
      clean(extractScriptField(shot.scriptText, "画面"), 260),
    action:
      clean(shot.action, 200) ||
      clean(shot.videoPrompt, 240) ||
      clean(shot.cameraMove, 200) ||
      clean(extractScriptField(shot.scriptText, "视频"), 240),
    shotType: clean(shot.shotType, 60),
    cameraMove: clean(shot.cameraMove, 160) || clean(shot.videoPrompt, 160),
    location: clean(shot.location, 120),
    timeLight: clean(shot.timeLight, 120),
    mood: clean(shot.mood, 120),
    dialogue: clean(shot.dialogue, 800),
    sound: clean(shot.sound, 300),
    emotion: clean(shot.emotion, 60),
    beat: clean(shot.beat, 40),
    emotionCharge: clean(shot.emotionCharge, 40),
    emotionDelta: clean(shot.emotionDelta, 160),
    transitionIn: clean(shot.transitionIn, 80),
    transitionOut: clean(shot.transitionOut, 80),
  });
  const toNeighbor = (shot?: Record<string, unknown>): RenderNeighborContext | null =>
    shot
      ? {
          shotNo: Number(shot.shotNo) || undefined,
          subject:
            clean(shot.subject, 160) ||
            clean(shot.promptDraft, 160) ||
            clean(extractScriptField(shot.scriptText, "画面"), 160),
          action:
            clean(shot.action, 120) ||
            clean(shot.videoPrompt, 140) ||
            clean(shot.cameraMove, 120),
          emotion: clean(shot.emotion, 60),
          mood: clean(shot.mood, 60),
          transitionIn: clean(shot.transitionIn, 80),
          transitionOut: clean(shot.transitionOut, 80),
          music: clean(shot.sound, 200),
        }
      : null;
  const shotContext = index >= 0 ? toShotContext(shots[index]!) : {};
  const previousShotContext = index > 0 ? toNeighbor(shots[index - 1]) : null;
  const nextShotContext =
    index >= 0 && index + 1 < shots.length ? toNeighbor(shots[index + 1]) : null;
  const position: RenderPosition | null =
    index >= 0
      ? {
          stage: clean(shots[index]!.beat, 40) || undefined,
          index: index + 1,
          total: shots.length,
        }
      : null;
  const pack = buildRenderContextPack({
    shot: shotContext,
    previousShot: previousShotContext,
    nextShot: nextShotContext,
    position,
    mediumDirections: input.mediumDirections,
    creationEmotion: input.creationEmotion,
    timelineWindow: input.timelineWindow,
    medium: input.medium,
  });
  return { pack, entry: { shotContext, previousShotContext, nextShotContext, position } };
}

/** 把信息包拼进任意提示词；空包返回空串，不产生噪音。 */
/**
 * 故事级文字草稿（没有单一目标镜头）用的信息包：只带生效的情绪意图，
 * 不带镜位、不带前后镜——故事级没有"当前镜"，编一个位置反而误导。
 * 没有情绪意图时返回空串，不产生噪音。
 */
export function storyLevelRenderContextText(input: {
  body: unknown;
  creationEmotion?: CreationEmotionSnapshot;
}): string {
  return renderContextPackText(
    renderContextFromStory({
      body: input.body,
      medium: "text",
      creationEmotion: input.creationEmotion,
    }).pack
  );
}

export function renderContextPackText(pack?: RenderContextPack | null): string {
  if (!pack || !pack.lines.length) return "";
  return `【渲染前信息包】\n${pack.text}`;
}
