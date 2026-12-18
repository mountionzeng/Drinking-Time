import { useEffect } from "react";

/**
 * 点击时在落点晕开一小团水彩，像颜料滴在湿纸上，随后淡掉。
 * 只做视觉：不拦截点击（pointer-events: none），不改变任何控件状态。
 * 颜色在绿、桃、蓝、粉之间轮换，和面板上的淡彩晕染同一套色。
 */
const PIGMENTS = [
  "oklch(0.74 0.11 153 / 85%)",
  "oklch(0.8 0.12 72 / 85%)",
  "oklch(0.76 0.09 215 / 85%)",
  "oklch(0.78 0.1 25 / 82%)",
];

const BLOOM_MS = 900;
const MAX_LIVE_BLOOMS = 6;

export function spawnBloom(x: number, y: number, pigment: string, doc: Document = document) {
  const live = doc.querySelectorAll(".shiguang-click-bloom");
  if (live.length >= MAX_LIVE_BLOOMS) live[0]?.remove();
  const el = doc.createElement("span");
  el.className = "shiguang-click-bloom";
  el.setAttribute("aria-hidden", "true");
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.setProperty("--bloom-pigment", pigment);
  // 每一滴的外形略有不同，不会像盖章
  el.style.setProperty("--bloom-turn", `${Math.round(Math.random() * 360)}deg`);
  el.style.setProperty("--bloom-skew", `${(0.82 + Math.random() * 0.36).toFixed(2)}`);
  doc.body.appendChild(el);
  const remove = () => el.remove();
  el.addEventListener("animationend", remove, { once: true });
  window.setTimeout(remove, BLOOM_MS + 200);
}

export default function WatercolorClickBloom() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    let i = Math.floor(Math.random() * PIGMENTS.length);
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      spawnBloom(event.clientX, event.clientY, PIGMENTS[i % PIGMENTS.length]);
      i += 1;
    };
    document.addEventListener("pointerdown", onDown, { capture: true, passive: true });
    return () => document.removeEventListener("pointerdown", onDown, { capture: true });
  }, []);
  return null;
}
