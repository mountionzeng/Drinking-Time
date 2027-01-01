import {
  storyboardEmotionBrief,
} from "../../shared/creationEmotion";
import { STORY_TIMELINE_FPS } from "../../shared/storyMaterial";
import { formatTimelineSecond } from "../../shared/timelineAudioEditScope";
import {
  NEW_MUSIC_TRACK_TARGET,
  REPLACE_MUSIC_TRACK_TARGET,
  audioTrackId,
  normalizeAudioState,
} from "../../shared/timelineAudioModel";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import { invokeLLM } from "../_core/llm";
import {
  loadOwnedStory,
  loadOwnedStoryTimelineEnvelope,
} from "../persistence/storyVisualPersistence";
import {
  composeStorySceneAudioPrompt,
  readStorySceneAudioContext,
  type StorySceneAudioContext,
} from "./storyAudioGeneration";
import type { GeneratedStoryAudioKind } from "./storyAudio302";

export type SceneAudioScope = "clip" | "shot" | "from-shot" | "story";

export type SceneAudioEmotionBeat = {
  timeRange: string;
  stage: string;
  summary: string;
};

export type SceneAudioContextOverview = {
  storyTitle: string;
  artStyle: string;
  filmTone: string;
  scopeLabel: string;
  durationSec: number;
  existingMusicTrackCount: number;
  existingMusicClipCount: number;
  existingMusicSummary: string;
  dialogueExcerpt: string;
  emotionBeats: SceneAudioEmotionBeat[];
};

export type SceneAudioPlanSection = {
  timeRange: string;
  stage: string;
  arrangement: string;
};

export type SceneAudioPlanResult = {
  source: "llm" | "deterministic";
  filmToneSummary: string;
  currentLayerDiagnosis: string;
  scopeSummary: string;
  recommendedTrackTarget: string;
  sections: SceneAudioPlanSection[];
  planPrompt: string;
  avoid: string;
  compiledPromptPreview: string;
};

type PlanDeps = {
  invokeLlm?: typeof invokeLLM;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function cleanText(value: unknown, max = 300): string {
  if (typeof value !== "string") return "";
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length <= max
    ? normalized
    : `${normalized.slice(0, max - 1).trim()}…`;
}

function formatSec(frames: number): string {
  return `${Math.max(0, frames / STORY_TIMELINE_FPS).toFixed(1)}s`;
}

function extractArtStyle(body: Record<string, unknown>): string {
  const artSystem = asRecord(body.artSystem);
  const artDirection = asRecord(body.artDirection);
  return cleanText(
    artSystem.name ?? artDirection.style ?? artDirection.visualStyle ?? "",
    80
  );
}

function buildScopeLabel(context: StorySceneAudioContext, scope: SceneAudioScope): string {
  const start = `第 ${String(context.shotNo).padStart(2, "0")} 镜`;
  if (scope === "clip") {
    const startClock = formatTimelineSecond(context.startFrame, STORY_TIMELINE_FPS);
    const endClock = formatTimelineSecond(
      context.startFrame + Math.max(1, context.durationFrames),
      STORY_TIMELINE_FPS
    );
    return `局部点位/片段（${start} · ${startClock}–${endClock}）`;
  }
  if (context.shotNo === context.endShotNo) {
    return scope === "story" ? `全片（${start}）` : start;
  }
  const end = `第 ${String(context.endShotNo).padStart(2, "0")} 镜`;
  return scope === "story"
    ? `全片（${start}–${end}）`
    : `${start}–${end}`;
}

function buildEmotionBeats(context: StorySceneAudioContext): SceneAudioEmotionBeat[] {
  const beats: SceneAudioEmotionBeat[] = [];
  if (context.emotionSequence?.length) {
    for (const step of context.emotionSequence.slice(0, 6)) {
      const brief = storyboardEmotionBrief(step.emotion);
      const firstBeat = brief?.[0]?.beats?.[0];
      const summary = cleanText(
        firstBeat?.suggestions.music || firstBeat?.suggestions.sound || firstBeat?.stage || "",
        80
      );
      if (!summary) continue;
      beats.push({
        timeRange: `${formatSec(step.startFrame)}–${formatSec(step.startFrame + step.durationFrames)}`,
        stage: cleanText(firstBeat?.stage || "发展", 24),
        summary,
      });
    }
  }
  if (beats.length === 0 && context.creationEmotion) {
    const layers = storyboardEmotionBrief(context.creationEmotion) ?? [];
    for (const layer of layers) {
      for (const beat of layer.beats) {
        if (beats.length >= 6) break;
        const summary = cleanText(
          beat.suggestions.music || beat.suggestions.sound || beat.text || "",
          80
        );
        if (!summary) continue;
        const stageLabel =
          beat.stage === "opening"
            ? "开场"
            : beat.stage === "development"
              ? "推进"
              : beat.stage === "ending"
                ? "收尾"
                : "全段";
        const scopeLabel =
          layer.scope.kind === "story"
            ? "整片"
            : layer.scope.kind === "chapter"
              ? "本章"
              : "本镜";
        beats.push({
          timeRange: scopeLabel,
          stage: stageLabel,
          summary,
        });
      }
      if (beats.length >= 6) break;
    }
  }
  if (beats.length === 0 && context.emotionSummary) {
    beats.push({
      timeRange: `${formatSec(context.startFrame)}–${formatSec(context.startFrame + context.durationFrames)}`,
      stage: "本段",
      summary: cleanText(context.emotionSummary, 100),
    });
  }
  return beats;
}

function extractTimelineNarrationScript(
  extensions: Record<string, unknown> | undefined,
  startFrame: number,
  endFrame: number,
  scope: SceneAudioScope
): { lines: string[]; excerpt: string } {
  const subtitleState = normalizeSubtitleState(extensions?.subtitleTracks);
  const cues = subtitleState.tracks
    .flatMap(track => track.cues)
    .filter(cue => cue.text.trim().length > 0)
    .sort((a, b) => a.startFrame - b.startFrame);
  const inRange =
    scope === "story"
      ? cues
      : cues.filter(
          cue =>
            cue.startFrame < endFrame &&
            cue.startFrame + cue.durationFrames > startFrame
        );
  const selected = inRange.slice(0, 24);
  const lines = selected.map(
    cue =>
      `[${formatSec(cue.startFrame)}–${formatSec(cue.startFrame + cue.durationFrames)}] ${cleanText(cue.text, 120)}`
  );
  const excerpt = cleanText(
    selected.map(cue => cue.text.trim()).join(" "),
    220
  );
  return { lines, excerpt };
}

function buildOverviewFromRecords(input: {
  storyTitle: string;
  storyBody: unknown;
  extensions: Record<string, unknown> | undefined;
  context: StorySceneAudioContext;
  scope: SceneAudioScope;
}): SceneAudioContextOverview & { narrationLines: string[] } {
  const body = asRecord(input.storyBody);
  const audioState = normalizeAudioState(input.extensions?.audioTracks);
  const musicTracks = audioState.tracks.filter(track => track.kind === "music");
  const existingMusicTrackCount = musicTracks.length;
  const existingMusicClipCount = musicTracks.reduce(
    (sum, track) => sum + track.clips.length,
    0
  );
  const existingMusicSummary =
    existingMusicClipCount > 0
      ? `已有 ${existingMusicTrackCount} 条音乐轨、共 ${existingMusicClipCount} 段音乐（确认新方案后可直接替换当前轨，或叠加新轨）`
      : "当前暂无背景音乐，可直接放入主音乐轨";
  const emotionBeats = buildEmotionBeats(input.context);
  const script = extractTimelineNarrationScript(
    input.extensions,
    input.context.startFrame,
    input.context.startFrame + input.context.durationFrames,
    input.scope
  );
  const filmTone = cleanText(
    input.context.emotionSummary ||
      emotionBeats.map(beat => beat.summary).join("；") ||
      "克制叙事、贴合画面情绪",
    160
  );
  return {
    storyTitle: cleanText(input.storyTitle, 80) || "未命名作品",
    artStyle: extractArtStyle(body),
    filmTone,
    scopeLabel: buildScopeLabel(input.context, input.scope),
    durationSec: Number(
      Math.max(0.5, input.context.durationFrames / STORY_TIMELINE_FPS).toFixed(1)
    ),
    existingMusicTrackCount,
    existingMusicClipCount,
    existingMusicSummary,
    dialogueExcerpt: script.excerpt || cleanText(input.context.dialogue ?? "", 220),
    emotionBeats,
    narrationLines: script.lines,
  };
}

export async function getStorySceneAudioOverview(input: {
  storyId: number;
  userId: number;
  kind: GeneratedStoryAudioKind;
  targetFrame: number;
  scope: SceneAudioScope;
  windowDurationFrames?: number;
}): Promise<SceneAudioContextOverview> {
  const [story, timeline, context] = await Promise.all([
    loadOwnedStory({ storyId: input.storyId, userId: input.userId }),
    loadOwnedStoryTimelineEnvelope({
      storyId: input.storyId,
      userId: input.userId,
    }),
    readStorySceneAudioContext({
      kind: input.kind,
      storyId: input.storyId,
      userId: input.userId,
      targetFrame: input.targetFrame,
      scope: input.scope,
      windowDurationFrames: input.windowDurationFrames,
    }),
  ]);
  if (!story || !timeline) {
    throw new Error("故事或时间线不存在，无法读取影片调性");
  }
  const overview = buildOverviewFromRecords({
    storyTitle: story.title,
    storyBody: story.body,
    extensions: timeline.extensions,
    context,
    scope: input.scope,
  });
  const { narrationLines: _lines, ...publicOverview } = overview;
  return publicOverview;
}

export function buildDeterministicSceneAudioPlan(input: {
  kind: GeneratedStoryAudioKind;
  overview: SceneAudioContextOverview & { narrationLines?: string[] };
  context: StorySceneAudioContext;
  userIdea?: string;
  targetTrackId?: string;
}): SceneAudioPlanResult {
  const { kind, overview, context, userIdea } = input;
  const idea = cleanText(userIdea, 300);
  const startSec = context.startFrame / STORY_TIMELINE_FPS;
  const endSec = (context.startFrame + context.durationFrames) / STORY_TIMELINE_FPS;
  const span = Math.max(0.5, endSec - startSec);
  const isReplaceMode =
    kind === "music" &&
    overview.existingMusicClipCount > 0 &&
    (!input.targetTrackId ||
      input.targetTrackId === REPLACE_MUSIC_TRACK_TARGET ||
      input.targetTrackId.startsWith(`${REPLACE_MUSIC_TRACK_TARGET}:`));
  const recommendedTrackTarget =
    kind === "music"
      ? isReplaceMode
        ? REPLACE_MUSIC_TRACK_TARGET
        : input.targetTrackId ||
          (overview.existingMusicClipCount > 0 ? REPLACE_MUSIC_TRACK_TARGET : "music")
      : "";
  const scopeSummary = `${overview.scopeLabel} · ${startSec.toFixed(1)}–${endSec.toFixed(1)}s（${overview.durationSec.toFixed(1)}s）`;
  const filmToneSummary = [
    `《${overview.storyTitle}》`,
    overview.artStyle ? `${overview.artStyle}` : "",
    overview.filmTone,
  ]
    .filter(Boolean)
    .join(" · ");

  const currentLayerDiagnosis =
    kind === "music"
      ? isReplaceMode
        ? `将直接替换现有音乐轨（清空旧的 ${overview.existingMusicClipCount} 段配乐），按你提供的全片文字内容重新匹配完整风格与分段起伏，不再沿用旧配乐。`
        : overview.existingMusicClipCount > 0
          ? `${overview.existingMusicSummary}；本层定位为低频铺底与情绪起伏补充，让出中频人声位置，避免与现有 A2 主旋律抢频。`
          : "当前尚未铺设配乐，建议从主音乐轨建立克制的主题底色，留出旁白呼吸感。"
      : kind === "ambience"
        ? "作为稳定可循环的空间底噪，烘托环境距离感与时代质感，不抢主音乐与旁白。"
        : "围绕镜头内可见动作做精准短促的拟音落点，干净收尾不拖混响。";

  const buildNarrationActSections = (lines: readonly string[]): SceneAudioPlanSection[] => {
    const actCount = lines.length >= 8 ? 4 : lines.length >= 3 ? 3 : 2;
    const stages =
      actCount === 4
        ? [
            { stage: "开场铺垫", cue: "低音大提琴长音与稀疏冷调钢琴轻起，留出旁白空间" },
            { stage: "推进蓄势", cue: "克制低频脉动与低音弦乐顿音进入，随叙述节奏稳步推进" },
            { stage: "转折释放", cue: "节奏收束、和声转暖打开，中提琴轻托情绪转折" },
            { stage: "尾声收束", cue: "回到干净温柔的钢琴与薄暖弦乐，自然淡出收尾" },
          ]
        : actCount === 3
          ? [
              { stage: "开场铺垫", cue: "极薄低音长音与稀疏钢琴轻起，贴合开篇叙述" },
              { stage: "推进蓄势", cue: "叠加克制弦乐与低频脉动，托住中段冲突与转折" },
              { stage: "尾声收束", cue: "逐步收薄配器，和声放松并自然渐弱收尾" },
            ]
          : [
              { stage: "开场铺垫", cue: "极薄低音或钢琴轻起，留出旁白呼吸感" },
              { stage: "尾声收束", cue: "情绪温和展开后自然渐弱收尾" },
            ];
    const parsed = lines.map(line => {
      const m = line.match(/^\[([^\]]+)\]\s*(.*)$/);
      return { range: m?.[1] ?? "", text: cleanText(m?.[2] ?? line, 24) };
    });
    const out: SceneAudioPlanSection[] = [];
    for (let i = 0; i < actCount; i += 1) {
      const from = Math.floor((i * parsed.length) / actCount);
      const to = Math.max(from, Math.floor(((i + 1) * parsed.length) / actCount) - 1);
      const startRange = parsed[from]?.range.split("–")[0] ?? "";
      const endRange = parsed[to]?.range.split("–")[1] ?? startRange;
      const anchor = parsed[from]?.text ? `（“${parsed[from].text}…”）` : "";
      out.push({
        timeRange: startRange && endRange ? `${startRange}–${endRange}` : stages[i].stage,
        stage: stages[i].stage,
        arrangement: `${stages[i].cue}${anchor}`,
      });
    }
    return out;
  };

  const narrationLines = overview.narrationLines ?? [];
  const sections: SceneAudioPlanSection[] =
    kind === "music"
      ? narrationLines.length >= 2
        ? buildNarrationActSections(narrationLines)
        : overview.emotionBeats.length >= 2
          ? overview.emotionBeats.slice(0, 4).map(beat => ({
              timeRange: beat.timeRange,
              stage: beat.stage,
              arrangement: beat.summary,
            }))
          : [
              {
                timeRange: `${startSec.toFixed(1)}–${(startSec + span * 0.25).toFixed(1)}s`,
                stage: "起势",
                arrangement: "极薄低音或空气感铺垫轻起，贴合首帧画面",
              },
              {
                timeRange: `${(startSec + span * 0.25).toFixed(1)}–${(startSec + span * 0.78).toFixed(1)}s`,
                stage: "推进",
                arrangement:
                  overview.existingMusicClipCount > 0 && !isReplaceMode
                    ? "加入克制弦乐长音与轻微低频脉动，增强纵深与层次"
                    : "铺开克制的主题织体，随情绪与台词停顿起伏",
              },
              {
                timeRange: `${(startSec + span * 0.78).toFixed(1)}–${endSec.toFixed(1)}s`,
                stage: "收束",
                arrangement: "逐步减弱高频与鼓点，自然淡出衔接下一段",
              },
            ]
      : [
          {
            timeRange: `${startSec.toFixed(1)}–${endSec.toFixed(1)}s`,
            stage: kind === "ambience" ? "持续氛围" : "动作落点",
            arrangement: cleanText(context.soundSummary || context.actionSummary, 100),
          },
        ];

  const avoid =
    kind === "music"
      ? "人声吟唱、突兀炸响、抢夺 A1 旁白中频的厚重旋律、生硬截断结尾"
      : "人声、配乐旋律、过重混响与失真爆音";

  const planPrompt =
    kind === "music"
      ? [
          `结合《${overview.storyTitle}》${overview.artStyle ? `（${overview.artStyle}）` : ""}文字内容与整体调性：${overview.filmTone}。`,
          isReplaceMode
            ? "全新原创配乐替换现有音乐轨：根据故事文字的开场悬念、中段冲突推进与结尾释怀温暖，统一配器、速度与和声走向，让全段情绪自然过渡且始终留出旁白人声频段。"
            : overview.existingMusicClipCount > 0
              ? "作为叠加层次轨，重点补足低音弦乐长音铺底、轻盈节奏脉动与空间空气感，避开中频旁白频段。"
              : "建立克制有层次的电影配乐主底色，随情绪推进逐步展开并自然收束。",
          idea ? `创作补充要求：${idea}。` : "",
          overview.dialogueExcerpt ? "遇有旁白与对白时自动让位，不抢人声。" : "",
          `避免：${avoid}。`,
        ]
          .filter(Boolean)
          .join("")
      : [
          kind === "ambience" ? "可循环环境氛围：" : "精准动作音效：",
          idea || cleanText(context.soundSummary || context.actionSummary, 140),
          `；情绪契合《${overview.storyTitle}》${overview.filmTone}。`,
          `避免：${avoid}。`,
        ].join("");

  return {
    source: "deterministic",
    filmToneSummary,
    currentLayerDiagnosis,
    scopeSummary,
    recommendedTrackTarget,
    sections,
    planPrompt,
    avoid,
    compiledPromptPreview: composeStorySceneAudioPrompt({
      kind,
      context,
      intent: planPrompt,
    }),
  };
}

function normalizeValidTrackTarget(
  candidate: unknown,
  validTrackIds: readonly string[],
  fallback: string
): string {
  if (typeof candidate !== "string") return fallback;
  const trimmed = candidate.trim();
  if (
    trimmed === REPLACE_MUSIC_TRACK_TARGET ||
    trimmed === NEW_MUSIC_TRACK_TARGET ||
    validTrackIds.includes(trimmed)
  ) {
    return trimmed;
  }
  return fallback;
}

export async function planStorySceneAudio(
  input: {
    storyId: number;
    userId: number;
    kind: GeneratedStoryAudioKind;
    targetFrame: number;
    scope: SceneAudioScope;
    windowDurationFrames?: number;
    targetTrackId?: string;
    userIdea?: string;
  },
  deps: PlanDeps = {}
): Promise<SceneAudioPlanResult> {
  const [story, timeline, context] = await Promise.all([
    loadOwnedStory({ storyId: input.storyId, userId: input.userId }),
    loadOwnedStoryTimelineEnvelope({
      storyId: input.storyId,
      userId: input.userId,
    }),
    readStorySceneAudioContext({
      kind: input.kind,
      storyId: input.storyId,
      userId: input.userId,
      targetFrame: input.targetFrame,
      scope: input.scope,
      windowDurationFrames: input.windowDurationFrames,
    }),
  ]);
  if (!story || !timeline) {
    throw new Error("故事或时间线不存在，无法整理声音方案");
  }
  const overview = buildOverviewFromRecords({
    storyTitle: story.title,
    storyBody: story.body,
    extensions: timeline.extensions,
    context,
    scope: input.scope,
  });
  const fallback = buildDeterministicSceneAudioPlan({
    kind: input.kind,
    overview,
    context,
    userIdea: input.userIdea,
    targetTrackId: input.targetTrackId,
  });
  const validMusicTrackIds = normalizeAudioState(timeline.extensions?.audioTracks)
    .tracks.filter(track => track.kind === "music")
    .map(audioTrackId);

  const callLlm = deps.invokeLlm ?? invokeLLM;
  const kindText =
    input.kind === "music" ? "背景配乐" : input.kind === "ambience" ? "环境声" : "动作音效";
  const isReplaceMode =
    input.kind === "music" &&
    overview.existingMusicClipCount > 0 &&
    (!input.targetTrackId ||
      input.targetTrackId === REPLACE_MUSIC_TRACK_TARGET ||
      input.targetTrackId.startsWith(`${REPLACE_MUSIC_TRACK_TARGET}:`));
  const systemPrompt = isReplaceMode
    ? "你是资深电影配乐总监。用户不满意现有音乐轨，希望你完全根据提供的故事/旁白文字内容，自动匹配整段音乐应有的风格、配器、速度、情绪转折，并给出分段案例，确认后直接替换现有音乐轨（推荐轨道填 __replace_music__）。注意避开 A1 旁白中频，结尾自然收束。只输出合法 JSON。"
    : "你是资深电影声音与配乐指导。请先结合整部影片的调性、美术风格、剧情情绪起伏、旁白节奏以及现有音轨层次，为用户整理一份克制、具体、可直接编辑的声音生成方案。只输出合法 JSON。";
  const narrationBlock = overview.narrationLines.length
    ? `完整字幕/旁白文字（按时间顺序）：\n${overview.narrationLines.join("\n").slice(0, 1500)}`
    : overview.dialogueExcerpt
      ? `同期台词/旁白：${overview.dialogueExcerpt}`
      : "";
  const userPrompt = [
    `声音类型：${kindText}`,
    `目标模式：${isReplaceMode ? "全新风格直接替换现有音乐轨" : "新增或叠加声音"}`,
    `影片标题：《${overview.storyTitle}》`,
    overview.artStyle ? `美术风格：${overview.artStyle}` : "",
    `全片调性：${overview.filmTone}`,
    `本次范围：${fallback.scopeSummary}`,
    `现有配乐情况：${overview.existingMusicSummary}`,
    context.sceneSummary ? `画面场景：${cleanText(context.sceneSummary, 200)}` : "",
    context.actionSummary ? `画面动作：${cleanText(context.actionSummary, 200)}` : "",
    narrationBlock,
    overview.emotionBeats.length
      ? `情绪节点：${overview.emotionBeats.map(b => `${b.timeRange} [${b.stage}] ${b.summary}`).join("；")}`
      : "",
    context.previousShotMusic ? `前一镜音乐：${cleanText(context.previousShotMusic, 100)}` : "",
    context.nextShotMusic ? `后一镜音乐：${cleanText(context.nextShotMusic, 100)}` : "",
    input.userIdea?.trim() ? `用户补充要求/文字：${cleanText(input.userIdea, 400)}` : "用户未填额外说明，请直接根据上方文字内容匹配最合适的音乐风格与分段案例。",
    `可用目标轨 ID：${[REPLACE_MUSIC_TRACK_TARGET, NEW_MUSIC_TRACK_TARGET, ...validMusicTrackIds].join(" / ")}`,
    "",
    "请严格按 JSON Schema 输出。",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const response = await callLlm({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.35,
      maxTokens: 1200,
      responseFormat: {
        type: "json_schema",
        json_schema: {
          name: "scene_audio_plan",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: [
              "filmToneSummary",
              "currentLayerDiagnosis",
              "recommendedTrackTarget",
              "sections",
              "planPrompt",
              "avoid",
            ],
            properties: {
              filmToneSummary: { type: "string" },
              currentLayerDiagnosis: { type: "string" },
              recommendedTrackTarget: { type: "string" },
              sections: {
                type: "array",
                minItems: 1,
                maxItems: 5,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["timeRange", "stage", "arrangement"],
                  properties: {
                    timeRange: { type: "string" },
                    stage: { type: "string" },
                    arrangement: { type: "string" },
                  },
                },
              },
              planPrompt: { type: "string" },
              avoid: { type: "string" },
            },
          },
        },
      },
    });
    const content = response.choices?.[0]?.message?.content;
    const raw =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .map(part => ("text" in part && typeof part.text === "string" ? part.text : ""))
              .join("")
          : "";
    const parsed = JSON.parse(raw) as Partial<SceneAudioPlanResult>;
    const planPrompt = cleanText(parsed.planPrompt, 780);
    if (!planPrompt) return fallback;
    const sections = Array.isArray(parsed.sections)
      ? parsed.sections
          .map(item => ({
            timeRange: cleanText(item?.timeRange, 32) || "全段",
            stage: cleanText(item?.stage, 24) || "发展",
            arrangement: cleanText(item?.arrangement, 140),
          }))
          .filter(item => item.arrangement.length > 0)
          .slice(0, 5)
      : fallback.sections;
    const recommendedTrackTarget =
      input.kind === "music"
        ? normalizeValidTrackTarget(
            parsed.recommendedTrackTarget,
            validMusicTrackIds,
            fallback.recommendedTrackTarget
          )
        : "";
    return {
      source: "llm",
      filmToneSummary: cleanText(parsed.filmToneSummary, 200) || fallback.filmToneSummary,
      currentLayerDiagnosis:
        cleanText(parsed.currentLayerDiagnosis, 240) || fallback.currentLayerDiagnosis,
      scopeSummary: fallback.scopeSummary,
      recommendedTrackTarget,
      sections: sections.length > 0 ? sections : fallback.sections,
      planPrompt,
      avoid: cleanText(parsed.avoid, 180) || fallback.avoid,
      compiledPromptPreview: composeStorySceneAudioPrompt({
        kind: input.kind,
        context,
        intent: planPrompt,
      }),
    };
  } catch {
    return fallback;
  }
}
