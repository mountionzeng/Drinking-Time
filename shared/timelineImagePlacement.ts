import { STORY_TIMELINE_FPS, type StoryTimelineItem } from "./storyMaterial";
import {
  buildTimelineLayout,
  timelineRowVisualSpans,
  type TimelineLayoutRow,
} from "./timelineLayout";
import type { TimelineVisualGap } from "./timelineVisualGaps";

const CN_NUM = "[0-9一二两三四五六七八九十百]+";
const DEFAULT_STATIC_IMAGE_SHOT_FRAMES = 90; // 3.0s at 30fps

export type VideoImagePlacementTarget =
  | { kind: "between"; leftShotNo: number; rightShotNo: number }
  | { kind: "after"; shotNo: number }
  | { kind: "before"; shotNo: number }
  | { kind: "at_sec"; targetSec: number }
  | { kind: "into_gap"; shotNo?: number | null }
  | { kind: "at_context" };

export type VideoImageShotPlacementIntent = {
  imageId: number;
  placement: VideoImagePlacementTarget;
  instruction: string;
};

export type ResolvedVideoImageShotPlacement = {
  anchorStableShotId: string;
  timelineFrame: number;
  durationFrames: number;
  visualLayer: 0;
  rippleFollowingItems: boolean;
  dialogueSummary: string;
  filledExistingGap: boolean;
  label: string;
};

function parseCnOrArabic(raw: string): number | null {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  const digits = "零一二三四五六七八九";
  const norm = trimmed.replace(/两/g, "二");
  if (!/^[零一二三四五六七八九十百]+$/.test(norm)) return null;
  if (norm.includes("百")) {
    const [h, rest] = norm.split("百");
    const hv = h ? digits.indexOf(h) : 1;
    const rv = rest ? (parseCnOrArabic(rest) ?? 0) : 0;
    return hv >= 0 ? hv * 100 + rv : null;
  }
  if (norm.includes("十")) {
    const [t, o] = norm.split("十");
    const tv = t ? digits.indexOf(t) : 1;
    const ov = o ? digits.indexOf(o) : 0;
    return tv >= 0 && ov >= 0 ? tv * 10 + ov : null;
  }
  const single = digits.indexOf(norm);
  return single >= 0 ? single : null;
}

function stripTokens(raw: string): string {
  return raw
    .replace(/\[\[ref:image(?:%3A|:)\d+\]\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractInlineOrHashImageId(
  raw: string,
  refImageIds: readonly number[]
): number | null {
  if (refImageIds.length === 1 && refImageIds[0] > 0) return refImageIds[0];
  if (refImageIds.length > 1) return null;
  const hashMatch = /#\s*(\d+)/.exec(raw);
  if (hashMatch) {
    const id = Number(hashMatch[1]);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }
  return null;
}

/**
 * Recognizes video-editor chat commands asking to place a single referenced
 * image onto the timeline as its own standalone static-image shot, e.g.:
 * - "这张图放在02和03之间"
 * - "把 #2712 放到第2镜和第3镜中间"
 * - "放到08后面作为一个镜头"
 * - "插在03前面"
 * - "放到21.8秒"
 * - "放进后面的空白"
 */
export function parseVideoImageShotPlacementIntent(
  rawText: string,
  refImageIds: readonly number[]
): VideoImageShotPlacementIntent | null {
  const imageId = extractInlineOrHashImageId(rawText, refImageIds);
  if (!imageId) return null;
  const text = stripTokens(rawText);
  if (!text || text.length > 160) return null;

  // Exclude book/article placement, image editing, questions, and immediate video generation.
  if (
    /书稿|文章|正文|绘本|分镜稿|相册|画册/.test(text) ||
    /[？?]|要不要|能不能|可不可以|合适吗|好不好/.test(text) ||
    /重画|重绘|改一下|改成|修改|去掉|删掉|擦掉|调亮|调暗|配乐|旁白|字幕|(?:先|重新|再)?出(?:一|几|\d+)?张|出图|重新画|画一(?:张|幅)|生成(?:一|几|\d+)?张/.test(text) ||
    /做成视频|转成视频|变成视频|动起来|生成视频|制作后面的镜头|做后面的镜头/.test(text)
  ) {
    return null;
  }

  const hasPlacementVerb =
    /(?:放[到在进回]|插[到入进在]|摆[到在]|排[到在]|加[到入进]|添[加到])/.test(text) ||
    /作为(?:一个|个)?(?:单独的?)?镜头/.test(text);
  if (!hasPlacementVerb) return null;

  // 1. Between A and B: "放在02和03之间" / "放到第2镜和第3镜中间"
  const betweenRe = new RegExp(
    `(?:第\\s*)?(${CN_NUM})\\s*(?:镜|号)?\\s*(?:和|与|跟|到|至|、|[-–~])\\s*(?:第\\s*)?(${CN_NUM})\\s*(?:镜|号)?\\s*(?:之?间|中间)`,
    "u"
  );
  const betweenMatch = betweenRe.exec(text);
  if (betweenMatch) {
    const leftShotNo = parseCnOrArabic(betweenMatch[1]);
    const rightShotNo = parseCnOrArabic(betweenMatch[2]);
    if (leftShotNo != null && rightShotNo != null && leftShotNo > 0 && rightShotNo > 0) {
      return {
        imageId,
        placement: {
          kind: "between",
          leftShotNo: Math.min(leftShotNo, rightShotNo),
          rightShotNo: Math.max(leftShotNo, rightShotNo),
        },
        instruction: text,
      };
    }
  }

  // 2. Explicit timestamp: "放到21.8秒" / "放在 0:21 处"
  const clockMatch = /(?:^|[^\d:])(\d{1,2}):(\d{2}(?:\.\d+)?)(?!\d)/.exec(text);
  if (clockMatch) {
    const mins = Number(clockMatch[1]);
    const secs = Number(clockMatch[2]);
    if (Number.isFinite(mins) && Number.isFinite(secs) && secs < 60) {
      return {
        imageId,
        placement: { kind: "at_sec", targetSec: +(mins * 60 + secs).toFixed(3) },
        instruction: text,
      };
    }
  }
  const secMatch = /(\d+(?:\.\d+)?)\s*秒/.exec(text);
  if (secMatch) {
    const targetSec = Number(secMatch[1]);
    if (Number.isFinite(targetSec) && targetSec >= 0) {
      return {
        imageId,
        placement: { kind: "at_sec", targetSec },
        instruction: text,
      };
    }
  }

  // 3. Explicit shot after / before: "放到08后面" / "插在第3镜前面"
  const afterRe = new RegExp(`(?:第\\s*)?(${CN_NUM})\\s*(?:镜|号)?\\s*(?:后[面边]?|之后|末尾)`, "u");
  const afterMatch = afterRe.exec(text);
  if (afterMatch) {
    const shotNo = parseCnOrArabic(afterMatch[1]);
    if (shotNo != null && shotNo > 0) {
      return {
        imageId,
        placement: { kind: "after", shotNo },
        instruction: text,
      };
    }
  }
  const beforeRe = new RegExp(`(?:第\\s*)?(${CN_NUM})\\s*(?:镜|号)?\\s*(?:前[面边]?|之前)`, "u");
  const beforeMatch = beforeRe.exec(text);
  if (beforeMatch) {
    const shotNo = parseCnOrArabic(beforeMatch[1]);
    if (shotNo != null && shotNo > 0) {
      return {
        imageId,
        placement: { kind: "before", shotNo },
        instruction: text,
      };
    }
  }

  // 4. Into blank gap: "放进后面的空白" / "填进空白里" / "放到空白处"
  if (/空白|空档|缺口/.test(text)) {
    const shotMatch = new RegExp(`第\\s*(${CN_NUM})\\s*镜`, "u").exec(text);
    return {
      imageId,
      placement: {
        kind: "into_gap",
        shotNo: shotMatch ? parseCnOrArabic(shotMatch[1]) : null,
      },
      instruction: text,
    };
  }

  // 5. Contextual placement without shot number: "放上去单独作为一个镜头" / "放到这里当新镜头"
  if (
    /(?:放[上去这]|插[在到]这|加[到入]这|单独作为|作为(?:一个|个)?(?:单独的?)?(?:新)?镜头|当(?:一个|个)?(?:新)?镜头)/.test(
      text
    )
  ) {
    return {
      imageId,
      placement: { kind: "at_context" },
      instruction: text,
    };
  }

  return null;
}

export type InsertBlankShotBetweenIntent = {
  placement: VideoImagePlacementTarget;
  instruction: string;
};

/**
 * Recognizes no-image chat commands asking to insert a new blank/planned shot
 * between two shots or after/before a shot, e.g.:
 * - "在08和09之间再加一个镜头"
 * - "在02和03之间加一个镜头"
 * - "第8镜和第9镜中间插一个镜头"
 * - "在08后面加一个新镜头"
 */
export function parseInsertBlankShotBetweenIntent(
  rawText: string,
  refImageIds: readonly number[]
): InsertBlankShotBetweenIntent | null {
  if (refImageIds.length > 0 || /#\s*\d+/.test(rawText)) return null;
  const text = stripTokens(rawText);
  if (!text || text.length > 160) return null;
  if (
    /书稿|文章|正文|绘本|配乐|旁白|字幕|调亮|调暗/.test(text) ||
    /[？?]|要不要|能不能|合适吗|好不好/.test(text)
  ) {
    return null;
  }
  const wantsShot =
    /(?:加|插|补|添|新增|放)(?:入|进|上|一个|个|一段|段|新|一|再加)?(?:一个|个|一段|段)?(?:新)?(?:镜头|情头|画面|空白)/.test(
      text
    );
  if (!wantsShot) return null;

  const betweenRe = new RegExp(
    `(?:第\\s*)?(${CN_NUM})\\s*(?:镜|号)?\\s*(?:和|与|跟|到|至|、|[-–~])\\s*(?:第\\s*)?(${CN_NUM})\\s*(?:镜|号)?\\s*(?:之?间|中间)`,
    "u"
  );
  const betweenMatch = betweenRe.exec(text);
  if (betweenMatch) {
    const leftShotNo = parseCnOrArabic(betweenMatch[1]);
    const rightShotNo = parseCnOrArabic(betweenMatch[2]);
    if (leftShotNo != null && rightShotNo != null && leftShotNo > 0 && rightShotNo > 0) {
      return {
        placement: {
          kind: "between",
          leftShotNo: Math.min(leftShotNo, rightShotNo),
          rightShotNo: Math.max(leftShotNo, rightShotNo),
        },
        instruction: text,
      };
    }
  }
  const afterRe = new RegExp(`(?:第\\s*)?(${CN_NUM})\\s*(?:镜|号)?\\s*(?:后[面边]?|之后)`, "u");
  const afterMatch = afterRe.exec(text);
  if (afterMatch) {
    const shotNo = parseCnOrArabic(afterMatch[1]);
    if (shotNo != null && shotNo > 0) {
      return { placement: { kind: "after", shotNo }, instruction: text };
    }
  }
  const beforeRe = new RegExp(`(?:第\\s*)?(${CN_NUM})\\s*(?:镜|号)?\\s*(?:前[面边]?|之前)`, "u");
  const beforeMatch = beforeRe.exec(text);
  if (beforeMatch) {
    const shotNo = parseCnOrArabic(beforeMatch[1]);
    if (shotNo != null && shotNo > 0) {
      return { placement: { kind: "before", shotNo }, instruction: text };
    }
  }
  if (/空白|空档|缺口/.test(text)) {
    const shotMatch = new RegExp(`第\\s*(${CN_NUM})\\s*镜`, "u").exec(text);
    return {
      placement: {
        kind: "into_gap",
        shotNo: shotMatch ? parseCnOrArabic(shotMatch[1]) : null,
      },
      instruction: text,
    };
  }
  if (/(?:这个地方|这地方|这里|这儿|当前位置|播放头)/.test(text)) {
    return { placement: { kind: "at_context" }, instruction: text };
  }
  return null;
}

function visualRowBounds(row: TimelineLayoutRow): {
  startFrame: number;
  endFrame: number;
} {
  const spans = timelineRowVisualSpans(row);
  if (spans.length === 0) {
    return { startFrame: row.startFrame, endFrame: row.endFrame };
  }
  return {
    startFrame: Math.min(...spans.map(s => s.startFrame)),
    endFrame: Math.max(...spans.map(s => s.endFrame)),
  };
}

type ShotRef = {
  shotNo: number;
  stableShotId?: string | null;
  shotIdentity?: string | null;
};

function findRowByShotNo(
  rows: readonly TimelineLayoutRow[],
  shots: readonly ShotRef[],
  shotNo: number
): TimelineLayoutRow | null {
  const shot = shots.find(s => s.shotNo === shotNo);
  const id = shot?.stableShotId ?? shot?.shotIdentity ?? null;
  if (id) {
    const byId = rows.find(r => r.item.stableShotId === id);
    if (byId) return byId;
  }
  // Fallback to visual chronological order (1-based)
  const ordered = [...rows]
    .filter(r => r.item.included !== false)
    .sort((a, b) => a.startFrame - b.startFrame);
  return ordered[shotNo - 1] ?? null;
}

function pad(n: number): string {
  return String(Math.max(0, Math.round(n))).padStart(2, "0");
}

function findOverlappingGap(
  gaps: readonly TimelineVisualGap[],
  startFrame: number,
  endFrame: number
): TimelineVisualGap | null {
  return (
    gaps.find(g => g.endFrame > startFrame && g.startFrame < endFrame) ?? null
  );
}

/**
 * Resolves exact timeline coordinates for placing a standalone image shot.
 * Prefers filling an existing blank gap without shifting later audio/video;
 * only ripples following items when two adjacent shots touch with no gap.
 */
export function resolveVideoImageShotPlacement(input: {
  intent: VideoImageShotPlacementIntent;
  items: readonly StoryTimelineItem[];
  shots: readonly ShotRef[];
  gaps: readonly TimelineVisualGap[];
  playheadFrame?: number | null;
}): ResolvedVideoImageShotPlacement | null {
  const rows = buildTimelineLayout(input.items).filter(
    r => r.item.included !== false
  );
  if (!rows.length) return null;
  const orderedRows = [...rows].sort((a, b) => a.startFrame - b.startFrame);
  const { placement } = input.intent;

  if (placement.kind === "between") {
    const leftRow = findRowByShotNo(orderedRows, input.shots, placement.leftShotNo);
    const rightRow = findRowByShotNo(orderedRows, input.shots, placement.rightShotNo);
    if (!leftRow) return null;
    const leftBounds = visualRowBounds(leftRow);
    const rightBounds = rightRow ? visualRowBounds(rightRow) : null;
    if (rightBounds && rightBounds.startFrame > leftBounds.endFrame) {
      const gapFrames = rightBounds.startFrame - leftBounds.endFrame;
      if (gapFrames >= 15) {
        const matchedGap = findOverlappingGap(
          input.gaps,
          leftBounds.endFrame,
          rightBounds.startFrame
        );
        return {
          anchorStableShotId: leftRow.item.stableShotId,
          timelineFrame: leftBounds.endFrame,
          durationFrames: gapFrames,
          visualLayer: 0,
          rippleFollowingItems: false,
          dialogueSummary: matchedGap?.dialogueSummary ?? "",
          filledExistingGap: true,
          label: `第 ${pad(placement.leftShotNo)} 与 ${pad(placement.rightShotNo)} 镜之间空白`,
        };
      }
    }
    return {
      anchorStableShotId: leftRow.item.stableShotId,
      timelineFrame: leftBounds.endFrame,
      durationFrames: DEFAULT_STATIC_IMAGE_SHOT_FRAMES,
      visualLayer: 0,
      rippleFollowingItems: true,
      dialogueSummary: "",
      filledExistingGap: false,
      label: `第 ${pad(placement.leftShotNo)} 与 ${pad(placement.rightShotNo)} 镜之间`,
    };
  }

  if (placement.kind === "after") {
    const row = findRowByShotNo(orderedRows, input.shots, placement.shotNo);
    if (!row) return null;
    const rowBounds = visualRowBounds(row);
    const trailingGap = input.gaps.find(
      g =>
        g.kind !== "leading" &&
        (g.prevStableShotId === row.item.stableShotId ||
          Math.abs(g.startFrame - rowBounds.endFrame) <= 15)
    );
    if (trailingGap && trailingGap.durationFrames >= 15) {
      return {
        anchorStableShotId: row.item.stableShotId,
        timelineFrame: trailingGap.startFrame,
        durationFrames: trailingGap.durationFrames,
        visualLayer: 0,
        rippleFollowingItems: false,
        dialogueSummary: trailingGap.dialogueSummary,
        filledExistingGap: true,
        label: `第 ${pad(placement.shotNo)} 镜后方空白`,
      };
    }
    return {
      anchorStableShotId: row.item.stableShotId,
      timelineFrame: rowBounds.endFrame,
      durationFrames: DEFAULT_STATIC_IMAGE_SHOT_FRAMES,
      visualLayer: 0,
      rippleFollowingItems: rowBounds.endFrame < orderedRows[orderedRows.length - 1].endFrame,
      dialogueSummary: "",
      filledExistingGap: false,
      label: `第 ${pad(placement.shotNo)} 镜之后`,
    };
  }

  if (placement.kind === "before") {
    const row = findRowByShotNo(orderedRows, input.shots, placement.shotNo);
    if (!row) return null;
    const leadingGap = input.gaps.find(
      g =>
        g.nextStableShotId === row.item.stableShotId ||
        Math.abs(g.endFrame - row.startFrame) <= 15
    );
    const prevRow =
      [...orderedRows].reverse().find(r => r.endFrame <= row.startFrame) ??
      orderedRows[0];
    if (leadingGap && leadingGap.durationFrames >= 15) {
      return {
        anchorStableShotId: leadingGap.prevStableShotId ?? prevRow.item.stableShotId,
        timelineFrame: leadingGap.startFrame,
        durationFrames: leadingGap.durationFrames,
        visualLayer: 0,
        rippleFollowingItems: false,
        dialogueSummary: leadingGap.dialogueSummary,
        filledExistingGap: true,
        label: `第 ${pad(placement.shotNo)} 镜前方空白`,
      };
    }
    return {
      anchorStableShotId: prevRow.item.stableShotId,
      timelineFrame: row.startFrame,
      durationFrames: DEFAULT_STATIC_IMAGE_SHOT_FRAMES,
      visualLayer: 0,
      rippleFollowingItems: true,
      dialogueSummary: "",
      filledExistingGap: false,
      label: `第 ${pad(placement.shotNo)} 镜之前`,
    };
  }

  if (placement.kind === "at_sec") {
    const targetFrame = Math.max(0, Math.round(placement.targetSec * STORY_TIMELINE_FPS));
    const matchedGap = input.gaps.find(
      g => targetFrame >= g.startFrame - 15 && targetFrame <= g.endFrame + 15
    );
    const prevRow =
      [...orderedRows].reverse().find(r => r.startFrame <= targetFrame) ??
      orderedRows[0];
    if (matchedGap && matchedGap.durationFrames >= 15) {
      return {
        anchorStableShotId: matchedGap.prevStableShotId ?? prevRow.item.stableShotId,
        timelineFrame: matchedGap.startFrame,
        durationFrames: matchedGap.durationFrames,
        visualLayer: 0,
        rippleFollowingItems: false,
        dialogueSummary: matchedGap.dialogueSummary,
        filledExistingGap: true,
        label: `${matchedGap.startSec}s–${matchedGap.endSec}s 空白处`,
      };
    }
    return {
      anchorStableShotId: prevRow.item.stableShotId,
      timelineFrame: targetFrame,
      durationFrames: DEFAULT_STATIC_IMAGE_SHOT_FRAMES,
      visualLayer: 0,
      rippleFollowingItems: targetFrame < orderedRows[orderedRows.length - 1].endFrame,
      dialogueSummary: "",
      filledExistingGap: false,
      label: `${placement.targetSec}s 处`,
    };
  }

  // into_gap / at_context
  const byShot =
    placement.kind === "into_gap" && placement.shotNo
      ? findRowByShotNo(orderedRows, input.shots, placement.shotNo)
      : null;
  const playhead =
    typeof input.playheadFrame === "number" && input.playheadFrame >= 0
      ? Math.round(input.playheadFrame)
      : null;
  const targetGap =
    (byShot
      ? input.gaps.find(
          g =>
            g.kind !== "leading" &&
            (g.prevStableShotId === byShot.item.stableShotId ||
              Math.abs(g.startFrame - visualRowBounds(byShot).endFrame) <= 15)
        )
      : null) ??
    (playhead != null
      ? input.gaps.find(
          g => playhead >= g.startFrame - 15 && playhead <= g.endFrame + 15
        )
      : null) ??
    input.gaps.find(g => g.kind === "between") ??
    input.gaps[0];
  if (targetGap && targetGap.durationFrames >= 15) {
    return {
      anchorStableShotId:
        targetGap.prevStableShotId ?? orderedRows[0].item.stableShotId,
      timelineFrame: targetGap.startFrame,
      durationFrames: targetGap.durationFrames,
      visualLayer: 0,
      rippleFollowingItems: false,
      dialogueSummary: targetGap.dialogueSummary,
      filledExistingGap: true,
      label: `${targetGap.startSec}s–${targetGap.endSec}s 空白段`,
    };
  }
  if (placement.kind === "at_context") {
    const contextRow =
      (playhead != null
        ? [...orderedRows].reverse().find(r => r.startFrame <= playhead)
        : null) ?? orderedRows[orderedRows.length - 1];
    return {
      anchorStableShotId: contextRow.item.stableShotId,
      timelineFrame: contextRow.endFrame,
      durationFrames: DEFAULT_STATIC_IMAGE_SHOT_FRAMES,
      visualLayer: 0,
      rippleFollowingItems:
        contextRow.endFrame < orderedRows[orderedRows.length - 1].endFrame,
      dialogueSummary: "",
      filledExistingGap: false,
      label: "当前位置之后",
    };
  }
  return null;
}
