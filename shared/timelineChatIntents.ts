/**
 * 聊天框自然语言剪辑意图解析（纯函数、无副作用）：
 * - A. 时间点承接 / 补旁白字幕 / 修画面空档（如「在93秒那里加一句承接，把两个名字放到最后」）
 * - B. 按镜号调节画面速度/节奏/时长（如「第8镜画面放慢一点，和旁白对齐」「第8镜0.75倍速」「第8镜拉长到12秒」）
 */

export type TimestampBridgeEditIntent = {
  targetSec: number;
  wantsBridge: boolean;
  namesAtEnd: boolean;
  wantsGapFix: boolean;
  explicitText: string | null;
  instruction: string;
};

export type ShotPaceEditMode =
  | "slower"
  | "faster"
  | "speed"
  | "duration"
  | "lengthen"
  | "shorten";

export type ShotPaceEditIntent = {
  shotNo: number | null;
  mode: ShotPaceEditMode;
  factor?: number;
  playbackRate?: number;
  durationSec?: number;
  alignsWithNarration: boolean;
  instruction: string;
};

export type GapFillIntent = {
  shotNo: number | null;
  targetSec: number | null;
  instruction: string;
};

const CHINESE_NUMERAL = "[0-9一二两三四五六七八九十百]+";

function parseChineseOrArabicNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : null;
  }
  const digits = "零一二三四五六七八九";
  const normalized = trimmed.replace(/两/g, "二");
  if (!/^[零一二三四五六七八九十百]+$/.test(normalized)) return null;
  if (normalized.includes("百")) {
    const [hundreds, rest] = normalized.split("百");
    const h = hundreds ? digits.indexOf(hundreds) : 1;
    const tail = rest ? (parseChineseOrArabicNumber(rest) ?? 0) : 0;
    return h >= 0 ? h * 100 + tail : null;
  }
  if (normalized.includes("十")) {
    const [tens, ones] = normalized.split("十");
    const t = tens ? digits.indexOf(tens) : 1;
    const o = ones ? digits.indexOf(ones) : 0;
    return t >= 0 && o >= 0 ? t * 10 + o : null;
  }
  const single = digits.indexOf(normalized);
  return single >= 0 ? single : null;
}

function extractTimestampSeconds(text: string): number | null {
  // 01:33.848 / 1:33
  const clockMatch = /(?:^|[^\d:])(\d{1,2}):(\d{2}(?:\.\d+)?)(?!\d)/.exec(text);
  if (clockMatch) {
    const mins = Number(clockMatch[1]);
    const secs = Number(clockMatch[2]);
    if (Number.isFinite(mins) && Number.isFinite(secs) && secs < 60) {
      return Number((mins * 60 + secs).toFixed(3));
    }
  }
  // 1分33秒 / 1分33.8秒
  const minSecMatch = /(\d+)\s*分\s*(\d+(?:\.\d+)?)\s*秒/.exec(text);
  if (minSecMatch) {
    const mins = Number(minSecMatch[1]);
    const secs = Number(minSecMatch[2]);
    if (Number.isFinite(mins) && Number.isFinite(secs)) {
      return Number((mins * 60 + secs).toFixed(3));
    }
  }
  // Exclude range / duration / fade / trim contexts like "3秒到6秒", "改成9秒", "淡出2秒"
  if (
    /淡[入出]\s*\d+(?:\.\d+)?\s*秒/.test(text) ||
    /(?:时长|秒数|改成|改为|调成|调到|拉长到|延长到|缩短到)\s*\d+(?:\.\d+)?\s*秒/.test(
      text
    ) ||
    /\d+(?:\.\d+)?\s*秒\s*(?:到|至|[-–—~])\s*(?:第\s*)?\d+(?:\.\d+)?\s*秒/.test(
      text
    )
  ) {
    return null;
  }
  // 在93秒 / 第93秒 / 93.848秒那里
  const secMatch = /(?:在|到|于|第)?\s*(\d+(?:\.\d+)?)\s*秒(?:那里|这里|处|左右|附近|位置)?/.exec(
    text
  );
  if (secMatch) {
    const value = Number(secMatch[1]);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  return null;
}

/**
 * 识别「按时间点补承接/改旁白字幕/修空档」聊天指令。
 */
export function parseTimestampBridgeEdit(
  rawText: string
): TimestampBridgeEditIntent | null {
  const instruction = rawText.trim();
  if (!instruction || instruction.length > 400) return null;
  // 纯配乐/调色/画面裁剪指令不进这里
  if (/背景音乐|配乐|调暗|调亮|改暗|改亮|放大|缩小|截取|裁剪/.test(instruction)) {
    return null;
  }
  const targetSec = extractTimestampSeconds(instruction);
  if (targetSec == null) return null;

  const wantsBridge =
    /(?:加|补|添|插|改|写).{0,10}(?:一句|承接|过渡|旁白|台词|字幕|衔接)/.test(
      instruction
    ) || /(?:承接|过渡旁白|因果)/.test(instruction);
  const namesAtEnd =
    /(?:名字|人名|主角).{0,10}(?:最后|结尾|后面)|(?:最后|结尾).{0,8}(?:出现|放|落).{0,8}(?:名字|人名)/.test(
      instruction
    );
  const wantsGapWord = /(?:空档|黑屏|空白|悬空|缺画面)/.test(instruction);
  const wantsGapFix = wantsGapWord || wantsBridge;

  if (!wantsBridge && !namesAtEnd && !wantsGapWord) {
    return null;
  }

  const quoted =
    /[「“"]([^」”"\n]{2,200})[」”"]/.exec(instruction)?.[1]?.trim() ?? null;

  return {
    targetSec,
    wantsBridge: wantsBridge || namesAtEnd,
    namesAtEnd,
    wantsGapFix,
    explicitText: quoted,
    instruction,
  };
}

/**
 * 识别「第 N 镜画面放慢/加快/调成 N 倍速/拉长到 N 秒」等自然语言镜头节奏/速度指令。
 * 无需先手动双击选中视频；同时避免误抓纯音频语速或非节奏字段修改。
 */
export function parseShotPaceEdit(rawText: string): ShotPaceEditIntent | null {
  const instruction = rawText.trim();
  if (!instruction || instruction.length > 240) return null;

  // 排除纯音频指令（没有镜头/画面/视频目标）
  const hasShotOrVisual =
    new RegExp(`第\\s*${CHINESE_NUMERAL}\\s*镜`, "u").test(instruction) ||
    /(?:镜头|画面|视频|这个镜|这一镜|当前镜)/.test(instruction);
  if (!hasShotOrVisual) return null;

  // 排除放大/缩小/裁剪/改图/配乐生成
  if (
    /(?:画面|构图|镜头).{0,6}(?:放大|缩小|缩放|裁剪|旋转|镜像)|改图|精修|生成视频|背景音乐|配乐/.test(
      instruction
    )
  ) {
    return null;
  }

  // 排除「让红茶杯随着旁白出现/入画」类物体入画对齐（留给 parseDialogueVisualSync）
  if (/(?:入画|出场|茶杯|图片\s*#)/.test(instruction)) {
    return null;
  }

  const shotMatch = new RegExp(`第\\s*(${CHINESE_NUMERAL})\\s*镜`, "u").exec(
    instruction
  );
  const shotNo = shotMatch ? parseChineseOrArabicNumber(shotMatch[1]) : null;
  const alignsWithNarration = /(?:和|跟|与)?\s*(?:旁白|台词|人声|字幕)\s*(?:对齐|同步)/.test(
    instruction
  );

  // 1. 显式倍速：「0.75倍速」「调成 0.5x」
  const explicitSpeed = /(?:播放速度|速度|倍速|调成|调到|放慢到|放慢至|加快到|加快至|改成|设为|用)?\s*(\d+(?:\.\d+)?)\s*(?:倍速|倍|x)/i.exec(
    instruction
  );
  if (explicitSpeed) {
    const rate = Number(explicitSpeed[1]);
    if (Number.isFinite(rate) && rate > 0) {
      return {
        shotNo,
        mode: "speed",
        playbackRate: Math.min(4, Math.max(0.25, rate)),
        alignsWithNarration,
        instruction,
      };
    }
  }

  // 2. 显式拉长/缩短到 N 秒：「拉长到12秒」「延长至11.5秒」「缩短到6秒」
  const explicitDuration = /(?:拉长|延长|加长|缩短|减短)(?:到|至|为|成)?\s*(\d+(?:\.\d+)?)\s*秒/.exec(
    instruction
  );
  if (explicitDuration) {
    const sec = Number(explicitDuration[1]);
    if (Number.isFinite(sec) && sec > 0) {
      return {
        shotNo,
        mode: "duration",
        durationSec: Math.min(30, Math.max(0.1, sec)),
        alignsWithNarration,
        instruction,
      };
    }
  }

  // 3. 相对放慢：「放慢一点」「慢一点」「变慢」「减速」「太快了」
  if (/(?:放慢|变慢|减速|慢一点|慢一些|慢点|太快了?|明显快了)/.test(instruction)) {
    return {
      shotNo,
      mode: "slower",
      factor: 0.75,
      alignsWithNarration,
      instruction,
    };
  }

  // 4. 相对加快：「加快一点」「变快」「加速」「快一点」「太慢了」
  if (/(?:加快|变快|加速|快一点|快一些|快点|太慢了?|明显慢了)/.test(instruction)) {
    return {
      shotNo,
      mode: "faster",
      factor: 1.25,
      alignsWithNarration,
      instruction,
    };
  }

  // 5. 相对拉长/缩短：「拉长一点」「延长一点」「缩短一点」
  if (/(?:拉长|延长|加长)(?:一点|一些|点|些)?/.test(instruction)) {
    return {
      shotNo,
      mode: "lengthen",
      factor: 4 / 3,
      alignsWithNarration,
      instruction,
    };
  }
  if (/(?:缩短|减短|短一点|短一些)/.test(instruction)) {
    return {
      shotNo,
      mode: "shorten",
      factor: 0.75,
      alignsWithNarration,
      instruction,
    };
  }

  return null;
}

/**
 * 识别自然语言「补齐时间线/画面空白」指令（如「补齐第8镜后面的空白」「把72.5秒处的空白补齐」「把时间线里的空白补齐」）。
 */
export function parseGapFillIntent(rawText: string): GapFillIntent | null {
  const instruction = rawText.trim();
  if (!instruction || instruction.length > 240) return null;
  if (/背景音乐|配乐|调暗|调亮|改暗|改亮|放大|缩小|裁剪/.test(instruction)) {
    return null;
  }
  const hasGapNoun = /(?:空白|空档|黑屏|缺口|缺画面|悬空)/.test(instruction);
  const hasFillVerb = /(?:补齐|补上|填补|填充|补一下|修补|修复|衔接|接上|补全)/.test(
    instruction
  );
  if (!hasGapNoun || !hasFillVerb) return null;

  const shotMatch = new RegExp(`第\\s*(${CHINESE_NUMERAL})\\s*镜`, "u").exec(
    instruction
  );
  const shotNo = shotMatch ? parseChineseOrArabicNumber(shotMatch[1]) : null;
  const targetSec = extractTimestampSeconds(instruction);

  return {
    shotNo,
    targetSec,
    instruction,
  };
}
