import { useEffect } from "react";

/**
 * 滚动条的墨迹方向与浓淡。
 * - data-ink-y / data-ink-x：最近一次的滚动方向，CSS 据此决定墨迹的头朝哪边。
 * - --ink-k（0~1）：墨有多"活"。静止 0，滚动时涨到 1，停下后慢慢落回 0。
 *   这个值由这里逐帧推进并写在元素的 style 上：原生滚动条的伪元素不保证在 CSS 过渡期间
 *   每帧重绘，逐帧写值能保证每一帧都重新算渐变，切换才是连续的。
 * 只写属性和一个自定义属性，不碰布局。
 */
const IDLE_MS = 160; // 最后一次滚动事件之后多久算"停下"
const RISE_TAU_MS = 110; // 涨：时间常数短，墨很快跟上手
const FALL_TAU_MS = 380; // 落：时间常数长，墨慢慢收回去
const DONE = 0.004;

export function inkDirection(prev: number, next: number, axis: "y" | "x") {
  if (next === prev) return null;
  if (axis === "y") return next < prev ? "up" : "down";
  return next < prev ? "left" : "right";
}

/** 指数趋近：与帧率无关，dt 大时一步走得多。 */
export function approach(k: number, target: number, dtMs: number, tauMs: number) {
  return k + (target - k) * (1 - Math.exp(-dtMs / tauMs));
}

type InkState = { k: number; lastScrollAt: number; top: number; left: number };

export default function WatercolorScrollInk() {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const states = new Map<Element, InkState>();
    let raf = 0;
    let lastFrame = 0;

    const frame = (now: number) => {
      const dt = Math.min(64, lastFrame ? now - lastFrame : 16);
      lastFrame = now;
      states.forEach((st, el) => {
        const target = now - st.lastScrollAt < IDLE_MS ? 1 : 0;
        st.k = approach(st.k, target, dt, target > st.k ? RISE_TAU_MS : FALL_TAU_MS);
        if (target === 0 && st.k < DONE) {
          (el as HTMLElement).style.removeProperty("--ink-k");
          el.removeAttribute("data-ink-y");
          el.removeAttribute("data-ink-x");
          states.delete(el);
        } else {
          (el as HTMLElement).style.setProperty("--ink-k", st.k.toFixed(3));
        }
      });
      if (states.size > 0) raf = requestAnimationFrame(frame);
      else {
        raf = 0;
        lastFrame = 0;
      }
    };

    const onScroll = (event: Event) => {
      const el = event.target;
      if (!(el instanceof Element)) return;
      // 第一次见到这个元素时它是从 0 开始滚的，不能把当前位置当作"上一次"
      const st = states.get(el) ?? { k: 0, lastScrollAt: 0, top: 0, left: 0 };
      const y = inkDirection(st.top, el.scrollTop, "y");
      const x = inkDirection(st.left, el.scrollLeft, "x");
      st.top = el.scrollTop;
      st.left = el.scrollLeft;
      st.lastScrollAt = performance.now();
      if (y) el.setAttribute("data-ink-y", y);
      if (x) el.setAttribute("data-ink-x", x);
      states.set(el, st);
      if (!raf) raf = requestAnimationFrame(frame);
    };

    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
