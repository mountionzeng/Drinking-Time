/**
 * 故事正文的按句对照。纯函数，不依赖第三方 diff 库。
 *
 * 文字协作只需要回答两件事：哪几句被改了，改在哪几个字上。
 * 这里按中文句末标点和换行切句，用最长公共子序列对齐，再把相邻的增删
 * 按位置配成「修改前 / 修改后」两栏；单句内部用公共前缀/后缀找改动片段。
 */

export type StoryTextDiffRow = {
  kind: "same" | "changed";
  before: string;
  after: string;
  /** 半开区间 [start, end)，相对 before / after 自身。 */
  beforeChanged?: [number, number];
  afterChanged?: [number, number];
};

export type HighlightSegments = [string, string, string];

const SENTENCE_END = "。！？!?…；;";
const MAX_LCS_CELLS = 250_000;

/** 按句末标点和换行切句，保留标点；空白句丢弃。 */
export function splitStorySentences(text: string): string[] {
  const sentences: string[] = [];
  let current = "";
  for (const char of text) {
    if (char === "\n" || char === "\r") {
      if (current.trim()) sentences.push(current.trim());
      current = "";
      continue;
    }
    current += char;
    if (SENTENCE_END.includes(char)) {
      if (current.trim()) sentences.push(current.trim());
      current = "";
    }
  }
  if (current.trim()) sentences.push(current.trim());
  return sentences;
}

/** 同一句里改动的最小片段：公共前缀之后的正文，到公共后缀之前。 */
export function inlineChangeRange(before: string, after: string): {
  beforeChanged?: [number, number];
  afterChanged?: [number, number];
} {
  const limit = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < limit && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < limit - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  )
    suffix += 1;
  const beforeEnd = before.length - suffix;
  const afterEnd = after.length - suffix;
  return {
    ...(beforeEnd > prefix
      ? { beforeChanged: [prefix, beforeEnd] as [number, number] }
      : {}),
    ...(afterEnd > prefix
      ? { afterChanged: [prefix, afterEnd] as [number, number] }
      : {}),
  };
}

function matchedPairs(a: readonly string[], b: readonly string[]): [number, number][] {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1)
    for (let j = m - 1; j >= 0; j -= 1)
      table[i * width + j] = a[i] === b[j]
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

/**
 * 对照两段正文。返回按顺序排列的行：未变的句子合并成一行（kind=same），
 * 改动按位置左右配对（kind=changed），只有一侧时另一侧为空串。
 */
export function compareStoryText(before: string, after: string): StoryTextDiffRow[] {
  const a = splitStorySentences(before);
  const b = splitStorySentences(after);
  if (a.length * b.length > MAX_LCS_CELLS) {
    const unchanged = before === after;
    return [{
      kind: unchanged ? "same" : "changed",
      before: before.trim(),
      after: after.trim(),
      ...(unchanged ? {} : inlineChangeRange(before.trim(), after.trim())),
    }];
  }
  const pairs = matchedPairs(a, b);
  const rows: StoryTextDiffRow[] = [];
  let i = 0;
  let j = 0;
  const flush = (nextI: number, nextJ: number) => {
    const removed = a.slice(i, nextI);
    const added = b.slice(j, nextJ);
    const size = Math.max(removed.length, added.length);
    for (let k = 0; k < size; k += 1) {
      const left = removed[k] ?? "";
      const right = added[k] ?? "";
      rows.push({
        kind: "changed",
        before: left,
        after: right,
        ...(left && right ? inlineChangeRange(left, right) : {}),
        ...(!right && left ? { beforeChanged: [0, left.length] as [number, number] } : {}),
        ...(!left && right ? { afterChanged: [0, right.length] as [number, number] } : {}),
      });
    }
  };
  for (const [pi, pj] of pairs) {
    if (i < pi || j < pj) flush(pi, pj);
    const sentence = a[pi];
    const last = rows[rows.length - 1];
    if (last?.kind === "same") {
      last.before += sentence;
      last.after += sentence;
    } else {
      rows.push({ kind: "same", before: sentence, after: sentence });
    }
    i = pi + 1;
    j = pj + 1;
  }
  if (i < a.length || j < b.length) flush(a.length, b.length);
  return rows;
}

/** 把一段文字按高亮区间切成「前 / 高亮 / 后」三段。没有区间时中间段为空。 */
export function splitHighlight(
  text: string,
  range?: [number, number]
): HighlightSegments {
  if (!range || range[1] <= range[0]) return [text, "", ""];
  const [start, end] = range;
  return [text.slice(0, start), text.slice(start, end), text.slice(end)];
}

/** 有没有实质改动（忽略纯空白差异）。 */
export function storyTextChanged(before: string, after: string): boolean {
  return before.trim() !== after.trim();
}
