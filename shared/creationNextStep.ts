/** Local gap prompts that push a short-film workflow one step at a time.
 * No model calls and no billing or vendor orders live here. */
export type CreationGapItem = { id?: string; label: string };

export type CreationVideoGaps = {
  missingShots?: CreationGapItem[];
  missingShotAction?: CreationGapItem[];
  missingStartEndFrames?: CreationGapItem[];
  missingDuration?: CreationGapItem[];
};

export type ShotPictureRole = "first" | "last" | "picture";

export type MissingShotPicture = {
  shotId?: string;
  shotLabel: string;
  role: ShotPictureRole;
  label: string;
};

export type CompletedPicture = {
  shotId?: string;
  shotLabel: string;
  role?: ShotPictureRole;
  imageId?: number;
};

export type ShotPictureState = {
  shotId?: string;
  shotNo?: number;
  cueCode?: string | null;
  generationParams?: unknown;
  imageIds?: number[];
  completedImageId?: number;
};

export type CreationGapInput = {
  pursuingStoryFilm: boolean;
  missingImages: CreationGapItem[];
  /** When the list is only a count (book source), prefer this over inventing labels. */
  missingImageCount?: number;
  pendingPictureChoices?: CreationGapItem[];
  hasFilmPlan?: boolean;
  /** null means unknown; do not claim sound is ready. */
  missingMusic: number | null;
  videoGaps?: CreationVideoGaps;
  /** The picture that was just adopted or generated, if known. */
  completedPicture?: CompletedPicture;
  /** Other required pictures still missing on start-end (or similar) shots. */
  missingShotPictures?: MissingShotPicture[];
};

export type CreationNextStepOption = { id: string; label: string };

export type CreationNextStepPrompt = {
  question: string;
  options: CreationNextStepOption[];
};

export const CREATION_NEXT_STEP_OPTIONS = {
  fillMissingImages: "先补这几张缺图",
  reviewPictures: "先挑已有候选",
  outlineShots: "先梳理分镜",
  makeMusicFirst: "先做音乐",
  makeMusicNow: "先生成音乐",
  reviewVideoNeeds: "先看视频还需要什么",
  checkVideoNeeds: "核对视频需要的东西",
  keepEditing: "继续改这张",
  makeOtherPicture: "把另一张也做出来再看",
  decideMyself: "自己看着办",
} as const;

const quoted = /[“「『"][^”」』"]*[”」』"]/gu;
const filmNoun = "(?:短视频|视频|纪录片|短片|影片|电影|片子)";
const filmAction = "(?:制作|生成|创作|改编|整理|剪辑|做完|拍完|做|拍|剪|变)(?:成|出)?";
const filmPrefix = "(?:(?:我(?:们)?(?:想要|想|要|希望|准备|打算)(?:让?你)?|咱们(?:来)?|请你?|麻烦你?)?(?:帮我|给我)?)";
const filmQuantity = "(?:一?(?:个|部|支|条|段))?";
const filmObject = filmQuantity + "(?:关于[^，。！？\\n]{1,40}的|[0-9一二三四五六七八九十]+(?:分钟|秒)的?)?(?:纪念|动画|宣传|小)?" + filmNoun;
const filmRequest = new RegExp("^" + filmPrefix + "(?:直接|先)?(?:(?:把|将|用|根据|为)[^，。！？\\n]{1,80}?)?" + filmAction + filmObject, "u");
const filmWish = new RegExp("^(?:我想要|我需要|我想|我要|给我)" + filmObject, "u");
const englishStart = "(?:(?:please|help me|i (?:want|would like) to|let['’]s)\\s+)?";
const englishFilm = "(?:(?:a|an|one)\\s+)?(?:(?:short|animated|documentary)\\s+)?(?:video|film|movie)\\b";
const englishRequest = new RegExp("^" + englishStart + "(?:(?:make|create|generate|produce)\\s+" + englishFilm + "|turn\\s+.+?\\s+into\\s+" + englishFilm + ")", "iu");

function filmRequestText(message: string): string {
  return message.trim().replace(quoted, "…")
    .replace(/^(?:能不能|可不可以|可以|能)(?:请)?(?:你)?(.+?)(?:吗|嘛)?[？?]?$/u, "$1")
    .replace(/^(?:can|could|would) you (.+?)\??$/iu, "$1");
}

/** A request to make or finish a short film, including "想做完一个小短片". */
export function requestsStoryFilm(message: string): boolean {
  const text = filmRequestText(message);
  if (/^(?:如果|假如|要是|听说|据说)|[?？]|第\s*[\d零一二三四五六七八九十]+\s*镜|这(?:张图|一?帧|个镜头)|首尾帧|图生视频|\b(?:frame|shot|clip|thumbnail|subtitles?)\b/iu.test(text)) return false;
  if (englishRequest.test(text)) return !/\b(?:video|film|movie)\s+(?:tutorial|music|script|poster|captions?|subtitles?|cover|soundtrack)\b/iu.test(text);
  if (/(?:想|要|希望|准备|打算|帮我|给我).{0,16}做完.{0,16}(?:短视频|视频|纪录片|短片|影片|电影|片子)/u.test(text)
      && !/第\s*[\d零一二三四五六七八九十]+\s*镜/u.test(text)) return true;
  const clauses = text.split(/[，,。！!；;\n]/u);
  return clauses.some((clause, index) => {
    if (index && /(?:说|问|提到|表示)[：:\s]*$/u.test(clauses[index - 1])) return false;
    const words = clause.trim().replace(/^(?:这次|现在|那就|接下来)/u, "").trim();
    const matched = filmRequest.exec(words) ?? filmWish.exec(words);
    if (!matched) return false;
    return !/^(?:的)?(?:截图|封面|字幕|配乐|音乐|音轨|教程|脚本|软件|功能|格式|时候|过程|方法|工具)|^(?:需要什么|怎么|的人)/u.test(words.slice(matched[0].length));
  });
}

export function isCreationNextStepQuestion(text: string): boolean {
  return /先补这几张缺图|要先生成音乐|要不要核对视频需要的东西|还缺(?:首帧|尾帧|首帧和尾帧)|把(?:尾帧|首帧|另一张|缺的画面)也做出来再看|自己看着办/.test(text);
}

export function isCreationNextStepChoice(message: string): boolean {
  const text = message.trim();
  if (!text) return false;
  const labels = Object.values(CREATION_NEXT_STEP_OPTIONS);
  if (labels.some(label => text === label || text.startsWith(label))) return true;
  return /^(?:先补(?:这几张|这\s*\d+\s*张)?缺?图|先做音乐|先生成音乐|先看视频|核对视频|继续改这张|把(?:尾帧|首帧|另一张|缺的画面)也做出来再看|自己看着办)/u.test(text);
}

export function isCreationProgressMessage(message: string): boolean {
  return /(?:图(?:片)?(?:已经|已)?(?:补齐|补好|齐了|采用|生成成功)|音乐(?:已经|已)?(?:做好|生成|齐了|生成成功)|做完了|补好了|已采用)/u.test(message);
}

/** An explicit request to review the whole creation, distinct from a single media quote. */
export function asksForCreationGapReview(message: string): boolean {
  const text = message.trim();
  if (/第\s*[\d零一二三四五六七八九十]+\s*镜|首帧|尾帧|报价|费用|算力/u.test(text)) return false;
  const request = text.replace(/^(?:请你|请|帮我|你|咱们)\s*/u, "")
    .replace(/^(?:看看|看一下|检查|分析|核对)\s*/u, "")
    .replace(/^(?:(?:现在|目前|接下来|这个|这篇|这部|本片|当前)(?:的)?\s*)+/u, "")
    .replace(/^(?:故事|稿件|分镜|影片|短片|创作|片子)(?:里|中)?\s*/u, "");
  return /^(?:还缺什么|还要补什么|还需要补充什么|需要补充什么|哪里需要补充|(?:怎么|如何)继续(?:创作|做下去)?|下一步(?:做什么|怎么做))[？?。！!\s]*$/u.test(request);
}

const nonFilmPurpose = /linkedin|job_search|求职|简历/i;

export function conversationPursuesStoryFilm(input: {
  message?: string;
  history?: readonly { role: string; content: string }[];
  confirmedIntent?: { purpose?: string | null } | null;
  hasInProgressFilmTask?: boolean;
}): boolean {
  if (input.hasInProgressFilmTask) return true;
  if (input.message && requestsStoryFilm(input.message)) return true;
  const purpose = input.confirmedIntent?.purpose?.trim();
  if (purpose && /短片|短视频|视频|影片|片子|film|video/i.test(purpose) && !nonFilmPurpose.test(purpose)) return true;
  const turns = input.history ?? [];
  return turns.some(turn =>
    (turn.role === "user" && requestsStoryFilm(turn.content))
    || (turn.role === "assistant" && isCreationNextStepQuestion(turn.content))
  );
}

export function shouldAskCreationNextStep(input: {
  pursuingStoryFilm: boolean;
  source: "chat" | "production-receipt";
  message?: string;
}): boolean {
  const message = input.message?.trim() ?? "";
  if (message && isCreationNextStepChoice(message)) return false;
  if (input.source === "production-receipt") return true;
  if (!input.pursuingStoryFilm) return false;
  if (!message) return false;
  if (requestsStoryFilm(message) || isCreationProgressMessage(message) || asksForCreationGapReview(message)) return true;
  return false;
}

function parseParams(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value !== "string") return {};
  const text = value.trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function positiveImageId(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** Same recognition used by start-end video and the storyboard frame-role check. */
export function expectsStartEndPictures(generationParams: unknown): boolean {
  const params = parseParams(generationParams);
  const roles = params.storyboardFrameRoles && typeof params.storyboardFrameRoles === "object" && !Array.isArray(params.storyboardFrameRoles)
    ? params.storyboardFrameRoles as Record<string, unknown>
    : {};
  return (
    params.frameMode === "start_end"
    || params.providerIntent === "vidu-start-end"
    || Boolean(params.firstFrameFile)
    || Boolean(params.lastFrameFile)
    || positiveImageId(roles.firstImageId ?? params.firstFrameImageId) != null
    || positiveImageId(roles.lastImageId ?? params.lastFrameImageId) != null
  );
}

export function readShotFrameRoles(generationParams: unknown): {
  expectsStartEnd: boolean;
  firstImageId: number | null;
  lastImageId: number | null;
} {
  const params = parseParams(generationParams);
  const roles = params.storyboardFrameRoles && typeof params.storyboardFrameRoles === "object" && !Array.isArray(params.storyboardFrameRoles)
    ? params.storyboardFrameRoles as Record<string, unknown>
    : {};
  return {
    expectsStartEnd: expectsStartEndPictures(params),
    firstImageId: positiveImageId(roles.firstImageId ?? params.firstFrameImageId),
    lastImageId: positiveImageId(roles.lastImageId ?? params.lastFrameImageId),
  };
}

function formatShotPictureLabel(shot: Pick<ShotPictureState, "shotNo" | "cueCode" | "shotId">): string {
  const code = (shot.cueCode ?? "").trim() || (shot.shotNo != null ? String(shot.shotNo).padStart(2, "0") : "");
  return code ? `第 ${code} 镜` : "这一镜";
}

export function missingPicturesForShot(shot: ShotPictureState): MissingShotPicture[] {
  const roles = readShotFrameRoles(shot.generationParams);
  if (!roles.expectsStartEnd) return [];
  const shotLabel = formatShotPictureLabel(shot);
  const missing: MissingShotPicture[] = [];
  const firstMissing = roles.firstImageId == null;
  const lastMissing = roles.lastImageId == null;
  const sameImage = !firstMissing && !lastMissing && roles.firstImageId === roles.lastImageId;
  if (firstMissing) missing.push({ shotId: shot.shotId, shotLabel, role: "first", label: "首帧" });
  if (lastMissing) missing.push({ shotId: shot.shotId, shotLabel, role: "last", label: "尾帧" });
  else if (sameImage) {
    const otherRole: ShotPictureRole = shot.completedImageId === roles.firstImageId ? "last" : shot.completedImageId === roles.lastImageId ? "first" : "picture";
    missing.push({
      shotId: shot.shotId,
      shotLabel,
      role: otherRole,
      label: otherRole === "first" ? "首帧" : otherRole === "last" ? "尾帧" : "另一张画面",
    });
  }
  return missing;
}

export function parseCompletedPictureFromReceipt(
  receipt: string,
  shots: readonly ShotPictureState[] = []
): CompletedPicture | undefined {
  const adopted = receipt.match(/(?:第\s*)?([A-Za-z]*\d+)\s*镜?\s*已采用(?:图片|图)\s*#\s*(\d+)/);
  const generated = receipt.match(/(?:第\s*)?([A-Za-z]*\d+)\s*镜?\s*已生成/);
  const code = (adopted?.[1] ?? generated?.[1] ?? "").replace(/^0+/, "") || (adopted?.[1] ?? generated?.[1] ?? "");
  if (!code && !adopted && !generated) return undefined;
  const shot = shots.find(item => {
    const cue = (item.cueCode ?? "").trim();
    const padded = item.shotNo != null ? String(item.shotNo).padStart(2, "0") : "";
    const raw = item.shotNo != null ? String(item.shotNo) : "";
    const token = adopted?.[1] ?? generated?.[1] ?? "";
    return token === cue || token === padded || token === raw || token.replace(/^0+/, "") === raw;
  });
  const shotLabel = shot ? formatShotPictureLabel(shot) : (adopted?.[1] ?? generated?.[1] ? `第 ${adopted?.[1] ?? generated?.[1]} 镜` : "这一镜");
  const imageId = adopted ? Number(adopted[2]) : undefined;
  const roles = shot ? readShotFrameRoles(shot.generationParams) : null;
  let role: ShotPictureRole | undefined;
  if (roles && imageId != null) {
    if (roles.firstImageId === imageId && roles.lastImageId !== imageId) role = "first";
    else if (roles.lastImageId === imageId && roles.firstImageId !== imageId) role = "last";
  }
  return {
    shotId: shot?.shotId,
    shotLabel,
    role,
    imageId: Number.isFinite(imageId) ? imageId : undefined,
  };
}

function otherPicturesOnCompletedShot(input: CreationGapInput): MissingShotPicture[] {
  const completed = input.completedPicture;
  if (!completed) return [];
  return (input.missingShotPictures ?? []).filter(item =>
    (completed.shotId && item.shotId === completed.shotId)
    || item.shotLabel === completed.shotLabel
  );
}

function formatMissingPictureNeed(pictures: MissingShotPicture[]): string {
  if (pictures.some(item => item.role === "first") && pictures.some(item => item.role === "last")) return "首帧和尾帧";
  return pictures[0]?.label ?? "另一张画面";
}

function makeOtherPictureLabel(pictures: MissingShotPicture[]): string {
  if (pictures.length === 1 && pictures[0].role !== "picture") return `把${pictures[0].label}也做出来再看`;
  if (pictures.some(item => item.role === "first") && pictures.some(item => item.role === "last")) return "把缺的画面也做出来再看";
  return CREATION_NEXT_STEP_OPTIONS.makeOtherPicture;
}

function withDecideMyself(prompt: CreationNextStepPrompt): CreationNextStepPrompt {
  const options = prompt.options.some(option => option.id === "decideMyself")
    ? prompt.options
    : [...prompt.options, { id: "decideMyself", label: CREATION_NEXT_STEP_OPTIONS.decideMyself }];
  const clipped = options.slice(0, 3);
  const question = prompt.question.includes(CREATION_NEXT_STEP_OPTIONS.decideMyself)
    ? prompt.question
    : prompt.question.replace(/[？?]?$/, "") + "，还是自己看着办？";
  return { question, options: clipped };
}

function missingImageTotal(input: CreationGapInput): number {
  return Math.max(input.missingImages.length, input.missingImageCount ?? 0);
}

function formatMissingImages(input: CreationGapInput, max = 6): string {
  const labels = input.missingImages.map(item => item.label).filter(Boolean);
  if (labels.length) {
    if (labels.length <= max) return labels.join("、");
    return `${labels.slice(0, max).join("、")} 等 ${labels.length} 张`;
  }
  const count = missingImageTotal(input);
  return count > 0 ? `${count} 张` : "";
}

export function hasVideoMaterialGaps(gaps?: CreationVideoGaps): boolean {
  if (!gaps) return false;
  return Boolean(
    gaps.missingShots?.length
    || gaps.missingShotAction?.length
    || gaps.missingStartEndFrames?.length
    || gaps.missingDuration?.length
  );
}

export function creationNextStep(input: CreationGapInput): CreationNextStepPrompt | null {
  const otherPictures = otherPicturesOnCompletedShot(input);
  if (otherPictures.length) {
    const need = formatMissingPictureNeed(otherPictures);
    const makeLabel = makeOtherPictureLabel(otherPictures);
    return {
      question: `${otherPictures[0].shotLabel}还缺${need}。要继续改这张，${makeLabel}，还是自己看着办？`,
      options: [
        { id: "keepEditing", label: CREATION_NEXT_STEP_OPTIONS.keepEditing },
        { id: "makeOtherPicture", label: makeLabel },
        { id: "decideMyself", label: CREATION_NEXT_STEP_OPTIONS.decideMyself },
      ],
    };
  }

  if (!input.pursuingStoryFilm) {
    if (!input.completedPicture) return null;
    return {
      question: "要继续改这张，还是自己看着办？",
      options: [
        { id: "keepEditing", label: CREATION_NEXT_STEP_OPTIONS.keepEditing },
        { id: "decideMyself", label: CREATION_NEXT_STEP_OPTIONS.decideMyself },
      ],
    };
  }

  if (input.hasFilmPlan === false && !missingImageTotal(input)) {
    return withDecideMyself({
      question: "还没有分镜，要先梳理分镜，还是自己看着办？",
      options: [{ id: "outlineShots", label: CREATION_NEXT_STEP_OPTIONS.outlineShots }],
    });
  }

  if (input.pendingPictureChoices?.length) {
    const labels = input.pendingPictureChoices.slice(0, 6).map(item => item.label).join("、");
    const hasMissing = missingImageTotal(input) > 0;
    const next = hasMissing ? CREATION_NEXT_STEP_OPTIONS.fillMissingImages : CREATION_NEXT_STEP_OPTIONS.reviewVideoNeeds;
    const missing = formatMissingImages(input);
    const alternate = hasMissing && missing ? `${next}（${missing}）` : next;
    return withDecideMyself({
      question: `${labels}已有候选待选。要先挑已有候选，${alternate}，还是自己看着办？`,
      options: [
        { id: "reviewPictures", label: CREATION_NEXT_STEP_OPTIONS.reviewPictures },
        { id: hasMissing ? "fillMissingImages" : "reviewVideoNeeds", label: next },
      ],
    });
  }

  if (missingImageTotal(input) > 0) {
    const listed = formatMissingImages(input);
    const which = listed ? `先补这几张缺图（${listed}）` : "先补这几张缺图";
    return withDecideMyself({
      question: `${which}，先做音乐，还是自己看着办？`,
      options: [
        { id: "fillMissingImages", label: CREATION_NEXT_STEP_OPTIONS.fillMissingImages },
        { id: "makeMusicFirst", label: CREATION_NEXT_STEP_OPTIONS.makeMusicFirst },
      ],
    });
  }
  const soundReady = input.missingMusic === 0;
  if (!soundReady) {
    return withDecideMyself({
      question: "画面齐了，要先生成音乐，先看视频还需要什么，还是自己看着办？",
      options: [
        { id: "makeMusicNow", label: CREATION_NEXT_STEP_OPTIONS.makeMusicNow },
        { id: "reviewVideoNeeds", label: CREATION_NEXT_STEP_OPTIONS.reviewVideoNeeds },
      ],
    });
  }
  return withDecideMyself({
    question: "接下来要不要核对视频需要的东西，还是自己看着办？",
    options: [
      { id: "checkVideoNeeds", label: CREATION_NEXT_STEP_OPTIONS.checkVideoNeeds },
    ],
  });
}

export function appendCreationNextStep(reply: string, prompt: CreationNextStepPrompt | null): string {
  if (!prompt) return reply;
  if (reply.includes(prompt.question)) return reply;
  const body = reply.trim();
  return body ? `${body}\n\n${prompt.question}` : prompt.question;
}

export function applyCreationNextStepToReply(input: {
  reply: string;
  message: string;
  history?: readonly { role: string; content: string }[];
  confirmedIntent?: { purpose?: string | null } | null;
  hasInProgressFilmTask?: boolean;
  gaps: Omit<CreationGapInput, "pursuingStoryFilm">;
  source?: "chat" | "production-receipt";
  completedPicture?: CompletedPicture;
  shotPictures?: readonly ShotPictureState[];
}): { reply: string; nextStep: CreationNextStepPrompt | null; quoted: false; ordered: false } {
  const pursuingStoryFilm = conversationPursuesStoryFilm(input);
  const source = input.source ?? "chat";
  if (!shouldAskCreationNextStep({ pursuingStoryFilm, source, message: input.message })) {
    return { reply: input.reply, nextStep: null, quoted: false, ordered: false };
  }
  const completedPicture = input.completedPicture ?? input.gaps.completedPicture;
  const missingShotPictures = input.gaps.missingShotPictures ?? (
    input.shotPictures
      ? input.shotPictures.flatMap(shot => missingPicturesForShot({
          ...shot,
          completedImageId: completedPicture?.imageId,
        }))
      : []
  );
  const nextStep = creationNextStep({
    ...input.gaps,
    completedPicture,
    missingShotPictures,
    pursuingStoryFilm,
  });
  return {
    reply: appendCreationNextStep(input.reply, nextStep),
    nextStep,
    quoted: false,
    ordered: false,
  };
}

const SUCCESSFUL_PRODUCTION = /已采用|生成成功|已生成|已放入对应/;

export function isSuccessfulProductionReceipt(text: string): boolean {
  return SUCCESSFUL_PRODUCTION.test(text) && !/未生成成功|尚未生成|没有提交|已取消/.test(text);
}

export function applyCreationNextStepToReceipt(input: {
  receipt: string;
  history?: readonly { role: string; content: string }[];
  confirmedIntent?: { purpose?: string | null } | null;
  hasInProgressFilmTask?: boolean;
  gaps: Omit<CreationGapInput, "pursuingStoryFilm">;
  completedPicture?: CompletedPicture;
  shotPictures?: readonly ShotPictureState[];
}): { receipt: string; nextStep: CreationNextStepPrompt | null; quoted: false; ordered: false } {
  if (!isSuccessfulProductionReceipt(input.receipt)) {
    return { receipt: input.receipt, nextStep: null, quoted: false, ordered: false };
  }
  const completedPicture = input.completedPicture
    ?? input.gaps.completedPicture
    ?? parseCompletedPictureFromReceipt(input.receipt, input.shotPictures ?? []);
  const applied = applyCreationNextStepToReply({
    reply: input.receipt,
    message: input.receipt,
    history: input.history,
    confirmedIntent: input.confirmedIntent,
    hasInProgressFilmTask: input.hasInProgressFilmTask,
    gaps: { ...input.gaps, completedPicture },
    completedPicture,
    shotPictures: input.shotPictures,
    source: "production-receipt",
  });
  return { receipt: applied.reply, nextStep: applied.nextStep, quoted: false, ordered: false };
}
