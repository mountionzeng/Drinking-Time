/** 对话改镜头字段（免费）：把「第 N 镜的 情绪/景别/时长/运镜/转场/台词 改成 X」识别成一次或多次字段修改。 */

export type ShotFieldEdit = {
  shotNo: number;
  field: string;
  value: string | number;
};

/** 镜头字段白名单 → 中文别名。 */
const FIELD_ALIASES: Array<[string, string[]]> = [
  ["emotion", ["情绪", "情感"]],
  ["emotionCharge", ["强度", "情绪强度"]],
  ["beat", ["节拍"]],
  ["shotType", ["景别", "镜头类型", "镜头语言"]],
  ["cameraMove", ["运镜", "镜头运动", "移动"]],
  ["cameraAngle", ["机位", "角度", "机位角度"]],
  ["cameraHeight", ["机位高度", "高度"]],
  ["lens", ["镜头焦段", "焦段"]],
  ["transitionIn", ["入场转场", "入转场"]],
  ["transitionOut", ["出场转场", "出转场", "转场"]],
  ["durationMs", ["时长", "秒数"]],
  ["dialogue", ["台词", "对白"]],
  ["subject", ["主体", "画面主体"]],
  ["action", ["动作", "画面动作"]],
  ["location", ["场景", "地点"]],
  ["timeLight", ["时间与光", "光线", "时间"]],
  ["sound", ["声音", "音效", "配乐"]],
  ["mood", ["氛围"]],
  ["videoPrompt", ["视频提示词", "提示词"]],
];

const SHOT = /第\s*([0-9一二三四五六七八九十百]+)\s*镜/;

function fieldOf(text: string): string | null {
  for (const [field, aliases] of FIELD_ALIASES) {
    if (aliases.some(alias => new RegExp(alias).test(text))) return field;
  }
  return null;
}

function fieldAliasOf(field: string): string[] {
  const row = FIELD_ALIASES.find(([f]) => f === field);
  return row ? row[1] : [field];
}

function numOf(shotNo: string): number | null {
  const n = Number(shotNo);
  if (Number.isSafeInteger(n) && n > 0) return n;
  const digits = "零一二三四五六七八九十百";
  if (/^[一二三四五六七八九十百]+$/.test(shotNo)) {
    if (/百/.test(shotNo)) {
      const [h, rest] = shotNo.split("百");
      return (digits.indexOf(h || "一") || 1) * 100 + (rest ? digits.indexOf(rest) : 0);
    }
    if (/十/.test(shotNo)) {
      const [tens, ones] = shotNo.split("十");
      return (tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0);
    }
    return digits.indexOf(shotNo);
  }
  return null;
}

/** 单段（一个字段）解析；拆好的段在这里转成字段修改。 */
function parseOne(text: string, shotNo: number): ShotFieldEdit | null {
  // 时长：「时长改成 9 秒」/「改成 9 秒」
  const seconds = /(?:时长|秒数)?\s*(?:改成|改为|调整为|调成)?\s*(\d+(?:\.\d+)?)\s*秒/.exec(text);
  if (seconds) return { shotNo, field: "durationMs", value: Math.round(Number(seconds[1]) * 1000) };

  const field = fieldOf(text);
  if (!field) {
    const beatGuess = /(?:转折|收束|开场|起势)/u.exec(text);
    if (beatGuess) return { shotNo, field: "beat", value: beatGuess[0] };
    return null;
  }
  const after = text
    .replace(SHOT, "")
    .replace(new RegExp(fieldAliasOf(field).join("|")), "")
    .replace(/^(?:把|将|给|请|让)?\s*(?:的|，|,)?\s*/, "")
    .replace(/^(?:变成|改成|改为|调整为|调成|设成|设为|用|加|换|要|是)?\s*/, "")
    .replace(/^[，,。；;\s]+/, "");
  const target = after.replace(/^(?:一个|一条|一场|一段|一种|一次|个|条|场|段|张|座|位)/, "").replace(/[。！!？?]+$/, "").trim();
  if (!target) return null;
  return { shotNo, field, value: target };
}

/**
 * 把「第 N 镜的 情绪 改成 X，景别 改成 Y」识别成多条字段修改。
 * 逗号/分号/以及"而且/并且/同时"拆开，每段独立解析；不是这类句子返回空数组。
 */
export function parseShotFieldEdits(text: string): ShotFieldEdit[] {
  const value = text.trim();
  if (!value || value.length > 200) return [];
  const shot = SHOT.exec(value);
  if (!shot) return [];
  const shotNo = numOf(shot[1]);
  if (!shotNo) return [];
  // 明确要改图/生成视频/时间线速度与拉长的不算纯字段修改。
  if (/改图|精修|生成视频|渲染视频|图片\s*#|素材|仓库|放慢|变慢|减速|加快|变快|加速|倍速|拉长|延长|缩短/u.test(value)) return [];

  const pieces = value
    .replace(SHOT, "")
    .split(/[，,；;。！!？?\n]+|(?=而且|并且|同时|另外|还有)/u)
    .map(piece => piece.trim().replace(/^(?:把|将|给|请|让)/, "").trim())
    .filter(Boolean);

  const edits: ShotFieldEdit[] = [];
  for (const piece of pieces) {
    const edit = parseOne(piece, shotNo);
    if (edit) edits.push(edit);
  }
  // 去重（同一字段同一镜只留最后一个）。
  const seen = new Set<string>();
  const unique: ShotFieldEdit[] = [];
  for (let i = edits.length - 1; i >= 0; i--) {
    const key = `${edits[i].shotNo}:${edits[i].field}`;
    if (!seen.has(key)) { seen.add(key); unique.unshift(edits[i]); }
  }
  return unique;
}

/** 单字段兼容旧签名。 */
export function parseShotFieldEdit(text: string): ShotFieldEdit | null {
  return parseShotFieldEdits(text)[0] ?? null;
}
