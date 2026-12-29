import type { TimelineTransitionKind } from "../../shared/storyMaterial";
import { STORY_TIMELINE_FPS } from "../../shared/storyMaterial";

/**
 * 转场接缝：导出时每个画面段先单独转码，再无损 concat。有转场的接缝取左段末尾
 * D/2 帧、右段开头 D/2 帧，另一侧停在边缘帧上，用 xfade 混出 D 帧；两个画面段
 * 各自裁掉被混合的那一半。拼接顺序是「段体、混合、段体、混合……」，总帧数与没有
 * 转场时完全一致，音轨和字幕的绝对时间因此不会移动。
 */
export type SeamPart = { file: string; frames: number };

export type SeamTransition = {
  leftPartIndex: number;
  rightPartIndex: number;
  kind: TimelineTransitionKind;
  durationFrames: number;
};

const XFADE: Record<Exclude<TimelineTransitionKind, "blink">, string> = {
  crossfade: "transition=fade",
  dipBlack: "transition=fadeblack",
  dipWhite: "transition=fadewhite",
  slide: "transition=slideleft",
};

// 上下眼睑向中线闭合再张开：progress 过半时换成右侧画面。亮度平面补 16、色度平面补 128，
// 即 limited range 的黑，与导出母版的色彩设定一致。
const BLINK =
  "transition=custom:expr='if(gt(abs(Y-H/2),H/2*abs(1-2*P)),if(eq(PLANE,0),16,128),if(gt(P,0.5),A,B))'";

// xfade 要求两路时间基一致；tpad/concat 之后各路的时间基不同，必须统一。
const NORMALIZE = "fps=30,settb=1/30,setpts=N/30/TB,format=yuv420p";

export function transitionXfade(kind: TimelineTransitionKind): string {
  return kind === "blink" ? BLINK : XFADE[kind];
}

/**
 * 输入 0 为左段，输入 1 为右段，输出恰好 durationFrames 帧的混合片段。
 * 每个中间标签只被消费一次（ffmpeg 不允许复用，复用会静默吃掉后半段画面）。
 * `finish` 追加在混合结果之后，用来统一色彩标记。
 */
export function buildTransitionMixGraph(input: {
  kind: TimelineTransitionKind;
  durationFrames: number;
  leftFrames: number;
  rightFrames: number;
  finish?: string;
}): string {
  const half = input.durationFrames / 2;
  if (!Number.isInteger(half) || half < 1) {
    throw new Error(`转场时长必须是偶数帧：${input.durationFrames}`);
  }
  if (input.leftFrames < half || input.rightFrames < half) {
    throw new Error("转场窗口超出相邻镜头，镜头时长不足");
  }
  const seconds = (input.durationFrames / STORY_TIMELINE_FPS).toFixed(6);
  return [
    `[0:v]trim=start_frame=${input.leftFrames - half},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop=${half},${NORMALIZE}[aw]`,
    `[1:v]split=2[b0][b1]`,
    `[b0]trim=end_frame=1,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop=${half - 1}[bfreeze]`,
    `[b1]trim=end_frame=${half},setpts=PTS-STARTPTS[bhead]`,
    `[bfreeze][bhead]concat=n=2:v=1:a=0,${NORMALIZE}[bw]`,
    `[aw][bw]xfade=${transitionXfade(input.kind)}:duration=${seconds}:offset=0${
      input.finish ? `,${input.finish}` : ""
    }[o]`,
  ].join(";");
}

/** 一个画面段被两侧转场吃掉之后剩下的帧区间 [startFrame, endFrame)。 */
export function seamBodyRange(
  frames: number,
  inbound: SeamTransition | undefined,
  outbound: SeamTransition | undefined
): { startFrame: number; endFrame: number } {
  return {
    startFrame: inbound ? inbound.durationFrames / 2 : 0,
    endFrame: frames - (outbound ? outbound.durationFrames / 2 : 0),
  };
}

/**
 * 保留放得进画面段的转场，按左右顺序返回。段太短放不下时宁可没有转场，
 * 也不能把后面所有镜头的绝对时间压回去；同一段两侧的窗口相加也不能超过段长。
 */
export function mergeTransitionSeams(
  parts: readonly SeamPart[],
  transitions: readonly SeamTransition[]
): SeamTransition[] {
  const kept: SeamTransition[] = [];
  const sorted = [...transitions].sort((a, b) => a.leftPartIndex - b.leftPartIndex);
  for (const join of sorted) {
    const left = parts[join.leftPartIndex];
    const right = parts[join.rightPartIndex];
    if (!left || !right || join.rightPartIndex !== join.leftPartIndex + 1) continue;
    const half = join.durationFrames / 2;
    const leftInbound = kept.find(entry => entry.rightPartIndex === join.leftPartIndex);
    const leftUsed = (leftInbound ? leftInbound.durationFrames / 2 : 0) + half;
    if (left.frames < leftUsed || right.frames < half) continue;
    kept.push(join);
  }
  return kept;
}
