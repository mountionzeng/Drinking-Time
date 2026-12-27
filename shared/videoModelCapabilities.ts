import type { ShotVideoRenderMode } from "./shotDirector";

export type VideoModelCapability = {
  renderMode: ShotVideoRenderMode;
  label: string;
  /** Maximum images one single provider API call accepts directly (1–2 via I2V/start-end; 3..N via native multi-image R2V). */
  maxFramesPerCall: number;
  minDurationSec: number;
  maxDurationSec: number;
  /** Hard total character ceiling including `VIDEO_ELEMENT_RULE`. */
  maxTotalPromptChars: number;
  /** Recommended authored prompt budget so prefixes and art/timeline cues fit cleanly. */
  authorPromptBudgetChars: number;
  supportsEndFrame: boolean;
};

export const VIDEO_MODEL_CAPABILITIES: Record<ShotVideoRenderMode, VideoModelCapability> = {
  economy: {
    renderMode: "economy",
    label: "Vidu Q2 经济模式",
    maxFramesPerCall: 7,
    minDurationSec: 2,
    maxDurationSec: 8,
    maxTotalPromptChars: 2000,
    authorPromptBudgetChars: 1100,
    supportsEndFrame: true,
  },
  "wan-2.7": {
    renderMode: "wan-2.7",
    label: "Wan 2.7 720p",
    maxFramesPerCall: 5,
    minDurationSec: 2,
    maxDurationSec: 10,
    maxTotalPromptChars: 2000,
    authorPromptBudgetChars: 1100,
    supportsEndFrame: true,
  },
  "kling-4.5-480p": {
    renderMode: "kling-4.5-480p",
    label: "Kling 4.5 · 480p 草稿",
    maxFramesPerCall: 9,
    minDurationSec: 3,
    maxDurationSec: 45,
    maxTotalPromptChars: 20000,
    authorPromptBudgetChars: 8000,
    supportsEndFrame: true,
  },
  "kling-4.5-1080p": {
    renderMode: "kling-4.5-1080p",
    label: "Kling 4.5 · 1080p",
    maxFramesPerCall: 9,
    minDurationSec: 3,
    maxDurationSec: 45,
    maxTotalPromptChars: 20000,
    authorPromptBudgetChars: 8000,
    supportsEndFrame: true,
  },
  existing: {
    renderMode: "existing",
    label: "MJ / 现有档",
    maxFramesPerCall: 1,
    minDurationSec: 5,
    maxDurationSec: 5,
    maxTotalPromptChars: 500,
    authorPromptBudgetChars: 320,
    supportsEndFrame: false,
  },
};

export function getVideoModelCapability(
  renderMode?: ShotVideoRenderMode | null
): VideoModelCapability {
  if (renderMode === "economy") return VIDEO_MODEL_CAPABILITIES.economy;
  if (renderMode === "wan-2.7") return VIDEO_MODEL_CAPABILITIES["wan-2.7"];
  if (renderMode === "kling-4.5-480p") return VIDEO_MODEL_CAPABILITIES["kling-4.5-480p"];
  if (renderMode === "kling-4.5-1080p") return VIDEO_MODEL_CAPABILITIES["kling-4.5-1080p"];
  return VIDEO_MODEL_CAPABILITIES.existing;
}

/**
 * Strips static image-editing / layout-override directives that make no sense
 * (or actively confuse and bloat) video generation models.
 */
export function stripImageGenOnlyDirectives(raw: string): string {
  if (!raw) return "";
  let text = raw;
  // Drop render context pack tail if attached
  const packIdx = text.indexOf("【渲染前信息包】");
  if (packIdx >= 0) text = text.slice(0, packIdx);
  // Drop raw per-frame image-edit chatter blocks
  text = text.replace(
    /【本镜用户画面描述与分帧意图】[\s\S]*?(?=\n\s*\n【|\n\s*【|$)/g,
    ""
  );
  // Drop image-edit layout override paragraphs/sentences
  text = text.replace(/COMPOSITION\s+REBUILD\s*\([^)]*\)\s*:\s*[^\n]*(?:\n|$)/gi, "\n");
  text = text.replace(/OVERRIDES?\s+图\d+\s+LAYOUT[^\n。.!]*[。.!]?/gi, "");
  text = text.replace(/主体与构图覆写[：:][^\n。.!]*[。.!]?/g, "");
  // Collapse excessive whitespace while preserving intentional paragraph breaks
  text = text
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text;
}

/**
 * Trims text cleanly at the nearest sentence or whitespace boundary within `maxChars`
 * so we never send broken mid-word fragments like `"fighti"` to a video model.
 */
export function trimPromptAtSentenceBoundary(text: string, maxChars: number): string {
  const clean = text.trim();
  if (maxChars <= 0) return "";
  if (clean.length <= maxChars) return clean;

  const slice = clean.slice(0, maxChars);
  const floor = Math.floor(maxChars * 0.6);

  // Prefer ending at a full sentence or clause boundary
  const sentenceMarks = ["。", "！", "？", ".", "!", "?", "\n", "；", ";"];
  let bestSentence = -1;
  for (const mark of sentenceMarks) {
    const idx = slice.lastIndexOf(mark);
    if (idx >= floor && idx > bestSentence) bestSentence = idx;
  }
  if (bestSentence >= floor) {
    return slice.slice(0, bestSentence + 1).trim();
  }

  // Otherwise fall back to the last comma / space boundary so words stay intact
  const softMarks = ["，", ",", "、", " "];
  let bestSoft = -1;
  for (const mark of softMarks) {
    const idx = slice.lastIndexOf(mark);
    if (idx >= floor && idx > bestSoft) bestSoft = idx;
  }
  if (bestSoft >= floor) {
    return slice.slice(0, bestSoft).trim();
  }

  return slice.trim();
}

/**
 * Rewrite inline image references (`图1`, `Image 1`) into the target provider's
 * native multi-image Reference-to-Video syntax.
 * - `kling`: `@Image1`, `@Image2`, ...
 * - `vidu`:  `@1`, `@2`, ...
 * - `wan`:   keep `图N` / `Image N` unchanged (native DashScope wan2.7-r2v syntax).
 * Indices outside `1..imageCount` or already preceded by `@` are left untouched.
 */
export function rewriteMultiRefPromptTokens(
  prompt: string,
  imageCount: number,
  style: "kling" | "vidu" | "wan"
): string {
  if (!prompt || style === "wan" || !Number.isFinite(imageCount) || imageCount < 1) {
    return prompt;
  }
  const maxIndex = Math.floor(imageCount);
  const formatToken = (index: number) =>
    style === "kling" ? `@Image${index}` : `@${index}`;

  const replaceIfValid = (match: string, rawIndex: string) => {
    const n = Number(rawIndex);
    if (!Number.isInteger(n) || n < 1 || n > maxIndex) return match;
    return formatToken(n);
  };

  return prompt
    .replace(/(?<!@)图(\d+)/g, replaceIfValid)
    .replace(/(?<!@)\bImage\s+(\d+)\b/gi, replaceIfValid);
}
