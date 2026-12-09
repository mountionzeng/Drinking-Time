/**
 * 登录菜单的四幅小插画，延续拾光现有的水彩美术：
 * 造型只用一两个基本形，颜色取鼠尾草绿、桃橙、淡蓝、米黄，
 * 边缘做轻微的水彩晕开，细线用暖褐色。纯 SVG，不依赖外部图片。
 */
import type { ReactNode } from "react";

const INK = "#8a7a62";
const SAGE = "#6f9a78";
const SAGE_DEEP = "#4d7459";
const SAGE_LIGHT = "#bcd5bd";
const PEACH = "#f2b99a";
const PEACH_LIGHT = "#f8dcc8";
const BLUE = "#a9c4d8";
const CREAM = "#f8f1e1";
const BUTTER = "#efdca4";

/** 每幅画一个滤镜 id，避免同页重复。水彩边：轻微扰动轮廓。 */
function Frame({ id, children }: { id: string; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      <defs>
        <filter id={`${id}-wc`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="2" seed="4" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" />
        </filter>
      </defs>
      <g filter={`url(#${id}-wc)`}>{children}</g>
    </svg>
  );
}

/** 一枝小叶：两片叶子长在一根细枝上，四幅画里都落一枝，作为统一的签名。 */
function Sprig({ x, y, flip = false }: { x: number; y: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})${flip ? " scale(-1 1)" : ""}`}>
      <path d="M0 0c3-2 6-3 9-6" stroke={INK} strokeWidth="1.1" />
      <path d="M5 -3.500c-.8-4 1-6.500 4.500-7.500 1 3.600-.6 6.400-4.500 7.500z" fill={SAGE} fillOpacity=".8" />
      <path d="M9 -6c3-1.500 6-.8 7.500 1.500-2.600 2-5.800 1.800-7.500-1.500z" fill={SAGE_LIGHT} />
    </g>
  );
}

/** 微信：一绿一桃两个对话气泡，叠在淡蓝晕染上。 */
export function WechatIllustration() {
  return (
    <Frame id="wx">
      <ellipse cx="31" cy="36" rx="25" ry="19" fill={BLUE} fillOpacity=".3" />
      <path d="M31 25h17a9 9 0 0 1 9 9v2a9 9 0 0 1-9 9h-1l1 6.500-8-6.500H31a9 9 0 0 1-9-9v-2a9 9 0 0 1 9-9z" fill={PEACH} />
      <path d="M17 11h15a10 10 0 0 1 10 10v2a10 10 0 0 1-10 10H21l-9 7 1.500-8A10 10 0 0 1 7 23v-2a10 10 0 0 1 10-10z" fill={SAGE} />
      <circle cx="18" cy="22" r="1.800" fill={CREAM} />
      <circle cx="25" cy="22" r="1.800" fill={CREAM} />
      <circle cx="32" cy="22" r="1.800" fill={CREAM} />
      <Sprig x={42} y={13} />
    </Frame>
  );
}

/** Google：一个由四种水彩色拼成的圆，中间是一枚 G。 */
export function GoogleIllustration() {
  return (
    <Frame id="gg">
      <circle cx="32" cy="33" r="26" fill={CREAM} fillOpacity=".8" />
      <path d="M32 33V9a24 24 0 0 1 24 24z" fill={BLUE} />
      <path d="M32 33h24a24 24 0 0 1-24 24z" fill={SAGE} fillOpacity=".85" />
      <path d="M32 33v24A24 24 0 0 1 8 33z" fill={PEACH} />
      <path d="M32 33H8A24 24 0 0 1 32 9z" fill={BUTTER} />
      <circle cx="32" cy="33" r="14" fill={CREAM} />
      <path d="M38.500 27.500a8.500 8.500 0 1 0 1.500 7H32.500" stroke={SAGE_DEEP} strokeWidth="3" />
      <Sprig x={44} y={12} />
    </Frame>
  );
}

/** 邮箱：一封米色的信，绿色封盖，桃色火漆压着小叶。 */
export function EmailIllustration() {
  return (
    <Frame id="em">
      <ellipse cx="32" cy="42" rx="25" ry="14" fill={BLUE} fillOpacity=".3" />
      <rect x="8" y="17" width="48" height="33" rx="4" fill={CREAM} stroke={INK} strokeWidth="1.200" strokeOpacity=".55" />
      <path d="M8.500 19.500 32 38l23.500-18.500a3 3 0 0 0-2-.8H10.500a3 3 0 0 0-2 .8z" fill={SAGE_LIGHT} />
      <path d="M9 20 32 38 55 20" stroke={SAGE_DEEP} strokeWidth="1.300" />
      <circle cx="32" cy="38" r="5.500" fill={PEACH} />
      <path d="M32 41c-2.500-1.700-2.800-4.600-1.200-6.200 2.300.1 3.800 2 3.500 4.500-.3.800-1 1.300-2.300 1.700z" fill={CREAM} fillOpacity=".9" />
      <Sprig x={46} y={15} />
    </Frame>
  );
}

/** 手机：绿框的手机立着，屏幕里一个桃色气泡，旁边两道信号。 */
export function PhoneIllustration() {
  return (
    <Frame id="ph">
      <ellipse cx="30" cy="34" rx="22" ry="24" fill={PEACH_LIGHT} fillOpacity=".7" />
      <rect x="19" y="8" width="26" height="48" rx="6" fill={CREAM} stroke={SAGE} strokeWidth="2.600" />
      <rect x="23" y="14" width="18" height="30" rx="2.500" fill={BLUE} fillOpacity=".4" />
      <rect x="25" y="19" width="14" height="8" rx="4" fill={PEACH} />
      <rect x="25" y="30" width="10" height="6" rx="3" fill={SAGE_LIGHT} />
      <path d="M29 50h6" stroke={SAGE} strokeWidth="1.600" />
      <path d="M50 22c2.600 2.600 2.600 6.400 0 9M54 17c4.800 4.800 4.800 12.200 0 17" stroke={SAGE} strokeWidth="1.600" strokeOpacity=".75" />
      <Sprig x={14} y={20} flip />
    </Frame>
  );
}
