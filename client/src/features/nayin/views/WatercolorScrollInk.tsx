import { useEffect } from "react";

/**
 * 滚动条的墨迹方向：滚动时给被滚动的元素打上方向标记，CSS 据此把滚动条画成一笔
 * 「头在前进方向、尾巴拖在身后渐隐」的墨迹。向上滚 = 头在上、墨迹向下拖；向下滚反之。
 * 只写 data 属性，不碰布局。data-ink-live 表示正在滚（CSS 里让 --ink-k 从 0 渐变到 1，静止与滚动之间柔和过渡），
 * 停下后先撤 live、等淡出结束再撤方向。
 */
const IDLE_MS = 500; // 停下多久后墨迹开始淡回静止
const DIRECTION_HOLD_MS = 1000; // 淡回期间方向要保持不变，否则渐变会在淡出途中翻转

export function inkDirection(prev: number, next: number, axis: "y" | "x") {
  if (next === prev) return null;
  if (axis === "y") return next < prev ? "up" : "down";
  return next < prev ? "left" : "right";
}

export default function WatercolorScrollInk() {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const last = new WeakMap<Element, { top: number; left: number }>();
    const timers = new WeakMap<Element, number>();
    const holdTimers = new WeakMap<Element, number>();
    const onScroll = (event: Event) => {
      const el = event.target;
      if (!(el instanceof Element)) return;
      // 第一次见到这个元素时它是从 0 开始滚的，不能把当前位置当作"上一次"，否则第一下判不出方向
      const prev = last.get(el) ?? { top: 0, left: 0 };
      const y = inkDirection(prev.top, el.scrollTop, "y");
      const x = inkDirection(prev.left, el.scrollLeft, "x");
      last.set(el, { top: el.scrollTop, left: el.scrollLeft });
      if (y) el.setAttribute("data-ink-y", y);
      if (x) el.setAttribute("data-ink-x", x);
      el.setAttribute("data-ink-live", "");
      window.clearTimeout(timers.get(el));
      window.clearTimeout(holdTimers.get(el));
      timers.set(
        el,
        window.setTimeout(() => {
          el.removeAttribute("data-ink-live");
          holdTimers.set(
            el,
            window.setTimeout(() => {
              el.removeAttribute("data-ink-y");
              el.removeAttribute("data-ink-x");
            }, DIRECTION_HOLD_MS),
          );
        }, IDLE_MS),
      );
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);
  return null;
}
