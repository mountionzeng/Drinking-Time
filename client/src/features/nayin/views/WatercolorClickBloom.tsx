import { useEffect } from "react";

/**
 * 点击时在落点滴一滴墨：中心一点浓，向外洇开成不规则的毛边，随后淡掉。
 * 只做视觉：不拦截点击（pointer-events: none），不改变任何控件状态。
 * 墨色在松烟绿、赭褐、青灰、暗红之间轮换，都是偏深的墨色，叠在纸上用 multiply。
 */
const PIGMENTS = [
  "oklch(0.4 0.04 160 / 36%)",
  "oklch(0.42 0.045 60 / 34%)",
  "oklch(0.41 0.035 245 / 34%)",
  "oklch(0.43 0.045 20 / 32%)",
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
  // 墨滴外缘的毛边滤镜：用噪声把圆边扰成不规则的形状，再轻轻糊一点
  return (
    <svg aria-hidden="true" width="0" height="0" style={{ position: "absolute" }} focusable="false">
      <filter id="shiguang-ink-edge" x="-40%" y="-40%" width="180%" height="180%">
        <feTurbulence type="fractalNoise" baseFrequency="0.055" numOctaves="3" seed="7" result="noise" />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="22" xChannelSelector="R" yChannelSelector="G" />
        <feGaussianBlur stdDeviation="0.8" />
      </filter>
      <filter id="shiguang-ink-edge-small" x="-20%" y="-20%" width="140%" height="140%">
        <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="11" result="noise" />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="5" xChannelSelector="R" yChannelSelector="G" />
        <feGaussianBlur stdDeviation="0.5" />
      </filter>
    </svg>
  );
}
