export type ShotSpeedIntent = {
  shotNo: number;
  direction: "faster" | "slower" | "normal" | "exact";
  exactRate?: number;
};

/**
 * Parses natural Chinese chat messages about a shot's visual playback speed:
 * - "05的图像慢了一点" / "第5镜画面太慢了" / "05变快一点" -> faster
 * - "05的画面快了一点" / "第5镜太快了" / "05放慢一点" -> slower
 * - "05恢复正常速度" / "第5镜原速" -> normal (1.0x)
 * - "05调到1.2倍速" / "第5镜1.5倍" -> exact
 */
export function parseShotSpeedIntent(raw: string): ShotSpeedIntent | null {
  const text = raw.trim();
  if (!text) return null;

  const shotMatch =
    /(?:第\s*0*(\d{1,3})\s*镜|(?<![\d.])0*(\d{1,3})\s*(?:镜|号镜|的(?:图像|画面|视频|镜头)|恢复|原速|变快|变慢|加快|放慢|调到|快|慢|太快|太慢|偏快|偏慢|有点快|有点慢))/.exec(
      text
    );
  if (!shotMatch) return null;
  const shotNo = Number(shotMatch[1] ?? shotMatch[2]);
  if (!Number.isInteger(shotNo) || shotNo <= 0) return null;

  // Must mention speed / fast / slow
  const exactMatch = /(\d+(?:\.\d+)?)\s*倍(?:速)?/.exec(text);
  if (exactMatch) {
    const rate = Number(exactMatch[1]);
    if (Number.isFinite(rate) && rate >= 0.25 && rate <= 4) {
      return { shotNo, direction: "exact", exactRate: rate };
    }
  }

  if (/恢复原速|恢复正常速度|正常速度|原速/.test(text)) {
    return { shotNo, direction: "normal" };
  }
  if (/慢了一点|太慢|偏慢|有点慢|变快|加快|快一点/.test(text)) {
    return { shotNo, direction: "faster" };
  }
  if (/快了一点|太快|偏快|有点快|变慢|放慢|慢一点/.test(text)) {
    return { shotNo, direction: "slower" };
  }
  return null;
}

/**
 * Computes the next natural playbackRate for a clip given its current rate and user intent.
 * - If user says "慢了一点" (faster) and the clip was slowed down (< 0.95x), restore to 1.0x first!
 * - Otherwise bump by ~1.2x (clamped to [0.25, 4]).
 */
export function computeNextPlaybackRate(
  currentRate: number,
  intent: ShotSpeedIntent
): number {
  const safeCur = Number.isFinite(currentRate) && currentRate > 0 ? currentRate : 1;
  if (intent.direction === "exact" && intent.exactRate) {
    return clampRate(intent.exactRate);
  }
  if (intent.direction === "normal") {
    return 1;
  }
  if (intent.direction === "faster") {
    if (safeCur < 0.95) return 1;
    return clampRate(Math.round(safeCur * 1.2 * 100) / 100);
  }
  // slower
  if (safeCur > 1.05) return 1;
  return clampRate(Math.round((safeCur / 1.2) * 100) / 100);
}

function clampRate(rate: number): number {
  return Math.max(0.25, Math.min(4, Number(rate.toFixed(2))));
}
