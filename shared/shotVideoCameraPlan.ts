import { formatComputeQuote } from "./computeMoney";
import { estimateShotVideoCost, shotVideoPriceProfileForMode } from "./shotDirector";
import { getVideoModelCapability } from "./videoModelCapabilities";

export type ShotVideoSegmentMode = "start_end" | "single_start";
export type ShotVideoTransitionKind = "continuous" | "cut_on_action";

export type ShotVideoCameraSegment = {
  index: number;
  startImageId: number;
  endImageId: number | null;
  mode: ShotVideoSegmentMode;
  transitionFromPrev: ShotVideoTransitionKind | null;
  durationSec: number;
  vantagePoint: string;
  objectMotion: string;
  cameraMotion: string;
  prompt: string;
};

export type ShotVideoCameraPlan = {
  sharedSpaceSummary: string;
  cameraArcSummary: string;
  segments: ShotVideoCameraSegment[];
};

export function orderedShotVideoFrameIds(input: {
  startImageId: number;
  middleImageIds?: number[];
  endImageId?: number | null;
}): number[] {
  const out: number[] = [];
  const push = (id: number | null | undefined) => {
    if (typeof id === "number" && Number.isInteger(id) && id > 0 && !out.includes(id)) {
      out.push(id);
    }
  };
  push(input.startImageId);
  for (const mid of input.middleImageIds ?? []) push(mid);
  push(input.endImageId);
  return out;
}

function clampSegmentDuration(raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return Math.max(2, Math.min(8, Math.round(fallback)));
  return Math.max(2, Math.min(8, Math.round(n)));
}

function distributeDuration(totalDurationSec: number, count: number): number[] {
  const safeCount = Math.max(1, count);
  const targetTotal = Math.max(safeCount * 2, Math.min(safeCount * 8, Math.round(totalDurationSec)));
  const base = Math.floor(targetTotal / safeCount);
  const rem = targetTotal - base * safeCount;
  return Array.from({ length: safeCount }, (_, i) =>
    Math.max(2, Math.min(8, base + (i < rem ? 1 : 0)))
  );
}

function buildFallbackCameraPlan(
  orderedFrameIds: number[],
  totalDurationSec: number,
  fallbackPrompt?: string
): ShotVideoCameraPlan {
  const cleanPrompt = fallbackPrompt?.trim() || "";
  if (orderedFrameIds.length <= 1) {
    const startId = orderedFrameIds[0] ?? 0;
    const dur = Math.max(2, Math.min(8, Math.round(totalDurationSec || 5)));
    return {
      sharedSpaceSummary: `基于 #${startId} 构建的单一连续空间，保持人物位置、朝向与环境透视一致。`,
      cameraArcSummary: `从 #${startId} 起幅做单机位连贯运动。`,
      segments: [
        {
          index: 1,
          startImageId: startId,
          endImageId: null,
          mode: "single_start",
          transitionFromPrev: null,
          durationSec: dur,
          vantagePoint: "当前主视角",
          objectMotion: "画面主体按剧情与台词自然推进动作与神态变化。",
          cameraMotion: "克制推进或跟随主体视线，保持空间透视稳定。",
          prompt: (cleanPrompt || `从首帧 #${startId} 展开连贯表演与克制运镜。`).slice(0, 900),
        },
      ],
    };
  }

  if (orderedFrameIds.length === 2) {
    const [a, b] = orderedFrameIds;
    const dur = Math.max(2, Math.min(8, Math.round(totalDurationSec || 5)));
    return {
      sharedSpaceSummary: `#${a} 与 #${b} 处在同一重叠空间内，共享环境锚点与主体身份。`,
      cameraArcSummary: `从 #${a} 连续过渡到 #${b}，保持运动动势与空间方向衔接。`,
      segments: [
        {
          index: 1,
          startImageId: a,
          endImageId: b,
          mode: "start_end",
          transitionFromPrev: null,
          durationSec: dur,
          vantagePoint: "主视角 → 目标视角",
          objectMotion: "主体沿动作方向自然演进，保持人物朝向与道具关系一致。",
          cameraMotion: "摄影机沿同一空间轨迹平稳过渡至尾帧机位。",
          prompt: (cleanPrompt || `在同一空间内从 #${a} 连贯过渡到 #${b}。`).slice(0, 900),
        },
      ],
    };
  }

  // 3+ frames: pair the first two as a continuous move inside the shared space,
  // then cut on action to the remaining viewpoint(s) so EVERY frame genuinely enters the video model.
  const specs: Array<{ start: number; end: number | null; transition: ShotVideoTransitionKind | null }> = [];
  let cursor = 0;
  while (cursor < orderedFrameIds.length) {
    const remaining = orderedFrameIds.length - cursor;
    const transition: ShotVideoTransitionKind | null = specs.length === 0 ? null : "cut_on_action";
    if (remaining >= 2 && specs.length === 0) {
      specs.push({ start: orderedFrameIds[cursor]!, end: orderedFrameIds[cursor + 1]!, transition });
      cursor += 2;
    } else if (remaining >= 2) {
      specs.push({ start: orderedFrameIds[cursor]!, end: orderedFrameIds[cursor + 1]!, transition });
      cursor += 2;
    } else {
      specs.push({ start: orderedFrameIds[cursor]!, end: null, transition });
      cursor += 1;
    }
  }
  const durations = distributeDuration(totalDurationSec, specs.length);
  return {
    sharedSpaceSummary: `关键帧 ${orderedFrameIds.map(id => `#${id}`).join("、")} 共同呈现同一重叠场景的不同机位，共享环境结构与主体关系。`,
    cameraArcSummary: specs
      .map((s, i) =>
        s.end
          ? `${i === 0 ? "" : "动作切镜 → "}段${i + 1}：#${s.start} → #${s.end}`
          : `${i === 0 ? "" : "动作切镜 → "}段${i + 1}：#${s.start}`
      )
      .join("；"),
    segments: specs.map((s, i) => {
      const segPrompt = s.end
        ? `Continuous shot within the shared scene from #${s.start} to #${s.end}. Keep world-space subject positions, facings, and architectural anchors consistent while moving the camera smoothly between both viewpoints.${cleanPrompt ? ` Context: ${cleanPrompt.slice(0, 420)}` : ""}`
        : `Reverse-angle continuation inside the exact same shared scene starting from #${s.start}. Cut on action preserving ongoing movement, subject facing, and spatial distance.${cleanPrompt ? ` Context: ${cleanPrompt.slice(0, 420)}` : ""}`;
      return {
        index: i + 1,
        startImageId: s.start,
        endImageId: s.end,
        mode: s.end ? "start_end" : "single_start",
        transitionFromPrev: s.transition,
        durationSec: durations[i] ?? 4,
        vantagePoint: s.end ? `#${s.start} → #${s.end}` : `#${s.start} 视角`,
        objectMotion: "延续同一场景下主体的连贯动作与朝向，保持环境动态一致。",
        cameraMotion: s.end
          ? "同空间连续运镜，平稳推进或摇摄至尾帧机位。"
          : "动作高点切换至该机位，稳住景别与纵深并承接动作。",
        prompt: segPrompt.slice(0, 900),
      };
    }),
  };
}

export function normalizeShotVideoCameraPlan(
  raw: unknown,
  orderedFrameIds: number[],
  totalDurationSec: number,
  fallbackPrompt?: string
): ShotVideoCameraPlan {
  const uniqueIds = Array.from(
    new Set(orderedFrameIds.filter(id => Number.isInteger(id) && id > 0))
  );
  if (!uniqueIds.length) {
    return buildFallbackCameraPlan([], totalDurationSec, fallbackPrompt);
  }
  const obj = raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
  const rawSegments = Array.isArray(obj?.segments) ? obj.segments : [];
  if (!rawSegments.length) {
    return buildFallbackCameraPlan(uniqueIds, totalDurationSec, fallbackPrompt);
  }

  const allowed = new Set(uniqueIds);
  const defaultDurations = distributeDuration(totalDurationSec, Math.min(4, rawSegments.length));
  const normalized: ShotVideoCameraSegment[] = [];
  for (let i = 0; i < rawSegments.length && normalized.length < 4; i++) {
    const seg = rawSegments[i] && typeof rawSegments[i] === "object"
      ? (rawSegments[i] as Record<string, unknown>)
      : null;
    if (!seg) continue;
    const startId = Number(seg.startImageId);
    if (!Number.isInteger(startId) || !allowed.has(startId)) continue;
    const rawEnd = seg.endImageId === null || seg.endImageId === undefined ? null : Number(seg.endImageId);
    const endId =
      rawEnd !== null && Number.isInteger(rawEnd) && allowed.has(rawEnd) && rawEnd !== startId
        ? rawEnd
        : null;
    const mode: ShotVideoSegmentMode = endId !== null ? "start_end" : "single_start";
    const transitionFromPrev: ShotVideoTransitionKind | null =
      normalized.length === 0
        ? null
        : seg.transitionFromPrev === "continuous"
          ? "continuous"
          : "cut_on_action";
    const durationSec = clampSegmentDuration(
      seg.durationSec,
      defaultDurations[normalized.length] ?? 4
    );
    const str = (v: unknown, fallback: string, max = 300) => {
      const t = typeof v === "string" ? v.trim() : "";
      return (t || fallback).slice(0, max);
    };
    const prompt = str(
      seg.prompt,
      endId
        ? `Continuous move from #${startId} to #${endId} inside the shared scene.`
        : `Continuation inside the shared scene from #${startId}.`,
      900
    );
    normalized.push({
      index: normalized.length + 1,
      startImageId: startId,
      endImageId: endId,
      mode,
      transitionFromPrev,
      durationSec,
      vantagePoint: str(seg.vantagePoint, endId ? `#${startId} → #${endId}` : `#${startId} 视角`, 120),
      objectMotion: str(seg.objectMotion, "保持主体动作连贯并对齐朝向。", 300),
      cameraMotion: str(
        seg.cameraMotion,
        endId ? "同空间平稳运镜衔接两帧视角。" : "动作点切镜后稳住机位承接动作。",
        300
      ),
      prompt,
    });
  }

  // Verify every single selected frame ID is covered by at least one segment (never drop middle frames).
  const covered = new Set<number>();
  for (const seg of normalized) {
    covered.add(seg.startImageId);
    if (seg.endImageId != null) covered.add(seg.endImageId);
  }
  if (!normalized.length || uniqueIds.some(id => !covered.has(id))) {
    return buildFallbackCameraPlan(uniqueIds, totalDurationSec, fallbackPrompt);
  }

  const sharedSpaceSummary =
    typeof obj?.sharedSpaceSummary === "string" && obj.sharedSpaceSummary.trim()
      ? obj.sharedSpaceSummary.trim().slice(0, 400)
      : `关键帧 ${uniqueIds.map(id => `#${id}`).join("、")} 共同呈现同一重叠场景的不同机位。`;
  const cameraArcSummary =
    typeof obj?.cameraArcSummary === "string" && obj.cameraArcSummary.trim()
      ? obj.cameraArcSummary.trim().slice(0, 400)
      : normalized
          .map((s, idx) =>
            `${idx === 0 ? "" : s.transitionFromPrev === "continuous" ? " → " : " 切镜 → "}段${s.index}`
          )
          .join("");

  return {
    sharedSpaceSummary,
    cameraArcSummary,
    segments: normalized,
  };
}

export function cameraPlanMatchesFrames(
  plan: ShotVideoCameraPlan | null | undefined,
  orderedFrameIds: number[]
): boolean {
  if (!plan?.segments?.length || !orderedFrameIds.length) return false;
  const expected = new Set(orderedFrameIds);
  const used = new Set<number>();
  for (const seg of plan.segments) {
    if (!expected.has(seg.startImageId)) return false;
    used.add(seg.startImageId);
    if (seg.endImageId != null) {
      if (!expected.has(seg.endImageId)) return false;
      used.add(seg.endImageId);
    }
  }
  return orderedFrameIds.every(id => used.has(id));
}

export function estimateShotVideoCameraPlanCost(input: {
  segments: ReadonlyArray<{ durationSec: number }>;
  renderMode: "wan-2.7" | "economy" | "kling-4.5-480p" | "kling-4.5-1080p";
}): {
  segmentCosts: number[];
  totalDurationSec: number;
  totalEstimatedCny: number;
  label: string;
} {
  const priceProfile = shotVideoPriceProfileForMode(input.renderMode);
  const cap = getVideoModelCapability(input.renderMode);
  const maxSegSec = cap.maxDurationSec > 10 ? cap.maxDurationSec : 8;
  const segmentCosts: number[] = [];
  let totalDurationSec = 0;
  let totalEstimatedCny = 0;
  for (const seg of input.segments) {
    const durationSec = Math.max(
      cap.minDurationSec,
      Math.min(maxSegSec, Math.round(seg.durationSec))
    );
    const est = estimateShotVideoCost({
      durationSec,
      motion: "low",
      priceProfile,
    }).estimatedCny;
    segmentCosts.push(est);
    totalDurationSec += durationSec;
    totalEstimatedCny += est;
  }
  const roundedTotal = Math.round(totalEstimatedCny * 100) / 100;
  return {
    segmentCosts,
    totalDurationSec,
    totalEstimatedCny: roundedTotal,
    label: formatComputeQuote(roundedTotal),
  };
}
