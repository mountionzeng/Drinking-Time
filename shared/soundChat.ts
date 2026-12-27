import { discussesNewWork } from "./creativeConversation";
import { MAX_AUDIO_GAIN, type AudioTrackKind, type TimelineAudioState } from "./timelineAudioModel";

export type SoundChatCommand = {
  kind: AudioTrackKind;
  action: { type: "gain"; value: number; relative: boolean } | { type: "mute"; value: boolean } | { type: "fade"; edge: "in" | "out"; seconds: number };
};
export type SoundChatIntent =
  | { type: "edit"; commands: SoundChatCommand[] }
  | { type: "add-music-track"; label?: string }
  | { type: "flow-speech"; flowContinuous: boolean }
  | { type: "align-sfx-video" }
  | { type: "regenerate-music"; scope: "story" | "shot"; shotNo?: number; intent: string }
  | { type: "regenerate-narration"; voiceGender?: "male" | "female"; intent: string }
  | { type: "generate-sfx"; scope: "story" | "shot"; shotNo?: number; missingOnly: boolean; intent: string }
  | { type: "unsupported"; reply: string };
const targets: Array<[AudioTrackKind, RegExp]> = [
  ["music", /背景音乐|背景配乐|配乐|音乐|\bbgm\b|\bmusic\b/i],
  ["narration", /旁白|有声书|朗读|\bnarration\b|\bvoiceover\b/i],
  ["dialogue", /台词|对白|\bdialogue\b/i],
  ["ambience", /环境声|\bambience\b/i],
  ["sfx", /音效|声效|拟音|环境音|\bsfx\b/i],
];
export const SOUND_CHAT_HELP = "还未修改。现在可以直接说“背景音乐小一点”“旁白音量调到80%”“音乐淡出2秒”或“取消音乐静音”。换音乐、语速和字幕对齐需要对应的声音生成或对齐流程。";

function parseChineseShotNo(raw: string): number | undefined {
  if (/^\d+$/.test(raw)) return Number(raw);
  const digits = "零一二三四五六七八九";
  const normalized = raw.replace(/两/g, "二");
  if (!normalized.includes("十")) {
    const idx = digits.indexOf(normalized);
    return idx > 0 ? idx : undefined;
  }
  const [l, r] = normalized.split("十");
  const tens = l ? digits.indexOf(l) : 1;
  const ones = r ? digits.indexOf(r) : 0;
  return tens >= 0 && ones >= 0 ? tens * 10 + ones : undefined;
}

/** Deliberately bounded grammar: never execute a partial interpretation of a compound request. */
export function parseSoundChat(text: string): SoundChatIntent | null {
  if (discussesNewWork(text)) return null;
  const parts = text.trim().split(/[,，;；。\n]+|并且|然后|\band\b/i).map(s => s.trim()).filter(Boolean);
  if (!targets.some(([, re]) => re.test(text)) && !/声音|音频|字幕|人声|sound|audio/i.test(text)) return null;
  // Questions/discussion are left to normal conversation; explicit mixed or unsupported edits are not.
  if (/怎么|如何|能不能|可以吗|是否|\bhow\b|\bcan\b/i.test(text)) return null;
  // 识别「新增音乐轨 / 再加一个音乐剪辑栏 / 添加一条音乐轨」等免费加轨指令（不调用付费音乐生成）。
  const trimmed = text.trim();
  const hasMusicTarget = targets[0][1].test(trimmed);
  const hasOtherTrackTarget = targets.slice(1).some(([, re]) => re.test(trimmed));
  const asksAddMusicTrack =
    hasMusicTarget &&
    !hasOtherTrackTarget &&
    /(?:新增|加一个|再加一个|加一条|再加一条|添加一条|添加一个|新建|增加一条|增加一个|多加一条|多加一个|开一条|开一个).{0,8}(?:音乐轨|音乐剪辑栏|配乐轨|音乐栏|背景音乐轨)/u.test(trimmed);
  if (asksAddMusicTrack) {
    return { type: "add-music-track" };
  }
  // 识别免费「人声连贯 / 消除人声停顿 / 人声和字幕对齐」操作。
  const mentionsSpeech = /人声|旁白|配音|口播/.test(trimmed);
  const mentionsSubtitle = /字幕/.test(trimmed);
  const asksFlowSpeech =
    (mentionsSpeech &&
      /(?:连贯|连续|流畅|顺畅|消除.{0,4}(?:停顿|断点|空档|断层)|不要断断续续|别断断续续|不断续|去掉.{0,4}停顿|压缩.{0,4}停顿|接紧一点|紧凑一点)/.test(
        trimmed
      )) ||
    (mentionsSpeech && mentionsSubtitle && /对齐|绑定|同步|贴合/.test(trimmed));
  if (asksFlowSpeech) {
    const flowContinuous = /(?:连贯|连续|流畅|顺畅|停顿|断点|空档|断层|断断续续|不断续|接紧|紧凑)/.test(
      trimmed
    );
    return { type: "flow-speech", flowContinuous };
  }
  // 识别免费「音效和视频对齐 / 音效对齐画面」操作。
  if (
    /音效/.test(trimmed) &&
    /(?:视频|画面|镜头)/.test(trimmed) &&
    /(?:对齐|绑定|同步|挂靠)/.test(trimmed)
  ) {
    return { type: "align-sfx-video" };
  }
  // 识别「重新生成全片旁白 / 生成连贯有声书 / 重录旁白」等全片母带旁白需求（报价确认后才执行）。
  const hasNarrationTarget = targets[1][1].test(trimmed) || /配音/.test(trimmed);
  const hasMusicOrSfxTarget = targets[0][1].test(trimmed) || targets[4][1].test(trimmed);
  const asksNarrationRegen =
    hasNarrationTarget &&
    !hasMusicOrSfxTarget &&
    !/(?:音量|淡入|淡出|静音|小一点|大一点|太响|太小|不(?:要|用)(?:生成|重配|重录|配))/.test(
      trimmed
    ) &&
    /(?:重新生成|重配|重录|重新配|重新录|重新朗读|生成.{0,6}(?:全片|整片|连贯|平滑)?(?:旁白|有声书|配音|朗读))/.test(
      trimmed
    );
  if (asksNarrationRegen) {
    const voiceGender = /女声|女生/.test(trimmed)
      ? "female"
      : /男声|男生/.test(trimmed)
        ? "male"
        : undefined;
    return {
      type: "regenerate-narration",
      ...(voiceGender ? { voiceGender } : {}),
      intent: trimmed,
    };
  }
  // 识别「背景音乐太单调，换一版更有层次的 / 配乐重新生成」等换配乐需求（不混入旁白/音量编辑）。
  const asksMusicRedesign =
    hasMusicTarget &&
    !hasOtherTrackTarget &&
    !/(?:音量|淡入|淡出|静音|小一点|大一点|太响|太小|不(?:要|用)(?:生成|换|重做))/.test(trimmed) &&
    /(?:换一版|换一首|换个|换成|更换|重新生成|重做|重配|太单调|很单调|太单一|没层次|更有层次|加层次|更有起伏|换.{0,6}(?:背景音乐|配乐|音乐))/.test(trimmed);
  if (asksMusicRedesign) {
    const shotMatch = /第\s*([0-9一二两三四五六七八九十]+)\s*镜/.exec(trimmed);
    const shotNo = shotMatch ? parseChineseShotNo(shotMatch[1]) : undefined;
    return {
      type: "regenerate-music",
      scope: shotNo != null ? "shot" : "story",
      ...(shotNo != null ? { shotNo } : {}),
      intent: trimmed,
    };
  }
  const hasSfxTarget = targets[4][1].test(trimmed);
  const hasNonSfxTarget = targets.slice(0, 4).some(([, re]) => re.test(trimmed));
  const asksGenerateSfx =
    hasSfxTarget &&
    !hasNonSfxTarget &&
    !/(?:音量|淡入|淡出|静音|小一点|大一点|太响|太小|提示词|不(?:要|用)(?:生成|补|做|渲染))/.test(trimmed) &&
    /(?:生成|补(?:齐|一下|出来|上|一段|个)?|制作|渲染|重做|重配|没渲染|没有声音|缺.{0,4}(?:音效|声音))/.test(trimmed);
  if (asksGenerateSfx) {
    const shotMatch = /第\s*([0-9一二两三四五六七八九十]+)\s*镜/.exec(trimmed);
    const shotNo = shotMatch ? parseChineseShotNo(shotMatch[1]) : undefined;
    const scope =
      shotNo != null
        ? "shot"
        : /全片|全部|整片|所有|缺的|缺失|没有声音|没渲染/.test(trimmed)
          ? "story"
          : "shot";
    const missingOnly = /缺|没(?:有)?(?:声音|渲染|生成|配|加)|未(?:渲染|生成)|无声|漏/.test(trimmed) || scope === "story";
    return {
      type: "generate-sfx",
      scope,
      ...(shotNo != null ? { shotNo } : {}),
      missingOnly,
      intent: trimmed,
    };
  }
  // Mentioning a song in a story or a creative brief is common. Only claim an
  // unsupported edit when the user actually addresses the sound controls.
  const request = text.trim().replace(/^(?:请你?|麻烦|帮我|我想|我希望|我觉得|再|先|不要|别|把|将|让|给|这段|当前|这本书|整本书|全片|第\s*[\d一二三四五六七八九十]+镜|[，,\s])+/u, "");
  const editVerb = /^(?:添加|生成|重新生成|(?:重新)?制作|换|更换|调(?:整)?|改|重做|取消|同步|关闭|开启|mute|change|replace|generate)(?:一下|一段|一条|新的?|本书的|全片的|背景|\s)*/iu;
  const afterVerb = request.replace(editVerb, "");
  const asksForEdit = /^(?:声音|音频|字幕|语速)(?:再?[大小快慢]|调整|音量|对齐|淡入|淡出|静音)/u.test(request) || targets.some(([, term]) =>
    afterVerb !== request && afterVerb.search(term) === 0 ||
    request.search(term) === 0 && /^(?:和(?:旁白|音乐|台词)|与(?:旁白|音乐)|的?(?:音量|语速)|[再太大小轻重慢快换改调]|淡[入出]|静音|取消|对齐|同步|去掉|mute|fade|volume|slower|faster)/iu.test(request.replace(term, "").trim())
  );
  const unsupported = asksForEdit ? { type: "unsupported" as const, reply: SOUND_CHAT_HELP } : null;
  const commands: SoundChatCommand[] = [];
  for (const part of parts) {
    const matches = targets.filter(([, re]) => re.test(part));
    if (matches.length !== 1) return commands.length ? { type: "unsupported", reply: SOUND_CHAT_HELP } : unsupported;
    const kind = matches[0][0];
    const body = part.replace(matches[0][1], "").replace(/^(请|帮我|我觉得|把|将|再|让|整段|全部|全片|的|\s)+/g, "").trim();
    if (/^(取消静音|恢复声音|unmute)[!！]?$/i.test(body)) commands.push({ kind, action: { type: "mute", value: false } });
    else if (/^(静音|关闭|关掉|mute)[!！]?$/i.test(body)) commands.push({ kind, action: { type: "mute", value: true } });
    else if (/^(声音|音量)?(再)?(小|低|轻)(一点|一些|点|些)[!！]?$|^(太响了?|太大了?|有点大)$|^(quieter|softer|lower)(\s+volume)?$/i.test(body)) commands.push({ kind, action: { type: "gain", value: 0.8, relative: true } });
    else if (/^(声音|音量)?(再)?(大|高|响)(一点|一些|点|些)[!！]?$|^(太小了?|有点小|听不清)$|^(louder|higher)(\s+volume)?$/i.test(body)) commands.push({ kind, action: { type: "gain", value: 1.25, relative: true } });
    else {
      const gain = body.match(/^(?:的)?(?:声音|音量|volume)?\s*(?:调到|调成|改到|改成|设为|设置为|到|为|至|to|at|=)\s*(\d+(?:\.\d+)?)\s*[%％][!！]?$/i);
      const fade = body.match(/^(?:在)?(?:结尾|开头)?\s*(淡入|淡出|fade in|fade out)\s*(\d+(?:\.\d+)?)\s*(秒|s|seconds?)[!！]?$/i);
      if (gain && Number(gain[1]) <= MAX_AUDIO_GAIN * 100) commands.push({ kind, action: { type: "gain", value: Number(gain[1]) / 100, relative: false } });
      else if (fade && Number(fade[2]) <= 30) commands.push({ kind, action: { type: "fade", edge: /淡入|fade in/i.test(fade[1]) ? "in" : "out", seconds: Number(fade[2]) } });
      else return commands.length ? { type: "unsupported", reply: SOUND_CHAT_HELP } : unsupported;
    }
  }
  return commands.length ? { type: "edit", commands } : null;
}

export function applySoundChat(state: TimelineAudioState, commands: SoundChatCommand[]) {
  const next = structuredClone(state);
  for (const command of commands) {
    const track = next.tracks.find(t => t.kind === command.kind);
    if (!track?.clips.length) return { status: "error" as const, message: "这个声音轨还没有素材，未进行修改。" };
    const action = command.action;
    if (action.type === "mute") track.muted = action.value;
    if (action.type === "gain") {
      // Absolute values describe audible clip gain, not an extra multiplier on the old mix.
      for (const clip of track.clips) clip.gain = Math.min(MAX_AUDIO_GAIN, Math.max(0,
        action.relative ? clip.gain * track.defaultGain * action.value : action.value));
      track.defaultGain = 1;
    }
    if (action.type === "fade") for (const clip of track.clips) {
      const key = action.edge === "in" ? "fadeInFrames" : "fadeOutFrames";
      clip[key] = Math.min(clip.durationFrames, Math.round(action.seconds * 30));
    }
  }
  return { status: "ok" as const, state: next, changed: JSON.stringify(next) !== JSON.stringify(state) };
}
