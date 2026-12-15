/**
 * 纳音登录页「水 · 椰子」主题的四个登录图标。
 * 语言和杯子里的椰子（WuxingPourReveal 的 CoconutSip）一致：
 * 淡蓝壳色 + 青灰线 + 一根吸管 + 几颗气泡 + 底下一道水纹。
 * 每个图标只多一个自己的标志，其余保持留白。
 */
import type { ReactNode } from "react";

const LINE = "#4A7A8A";
const SHELL = "#D8E8F0";
const STRAW = "#9AC5D6";
const FOAM = "#EAF2F6";

function Frame({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      fill="none"
      stroke={LINE}
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      {children}
    </svg>
  );
}

function Straw({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M0 0 L5 -13" />
      <path d="M0 0 L5 -13" stroke={STRAW} strokeWidth="0.9" />
      <path d="M5 -13 c1.500 -3 5 -2.500 4 .5" />
    </g>
  );
}

function Waves() {
  return <path d="M10 56 q5 -4 11 0 q5 -4 11 0 q5 -4 11 0 q5 -4 11 0" strokeWidth="1.2" />;
}

/** 微信：椰壳形的对话气泡，吸管插在上面，里面冒两颗气泡。 */
export function CoconutWechatIcon() {
  return (
    <Frame>
      <path
        d="M12 30 C12 18 22 12 32 13 C43 14 52 21 51 33 C50 44 41 49 32 48 L20 53 L22 46 C15 43 12 37 12 30 Z"
        fill={SHELL}
      />
      <Straw x={38} y={20} />
      <circle cx="24" cy="32" r="2" fill={FOAM} strokeWidth="1" />
      <circle cx="32" cy="36" r="1.400" fill={FOAM} strokeWidth="1" />
      <Waves />
    </Frame>
  );
}

/** Google：一圈椰壳，开口处横一根吸管当 G 的那一横。 */
export function CoconutGoogleIcon() {
  return (
    <Frame>
      <path
        d="M47 21 C43 15 37 12 31 13 C20 14 13 22 14 33 C15 43 23 50 33 49 C42 48 49 41 49 32 L33 32"
        fill="none"
        strokeWidth="3.4"
        stroke={SHELL}
      />
      <path d="M47 21 C43 15 37 12 31 13 C20 14 13 22 14 33 C15 43 23 50 33 49 C42 48 49 41 49 32 L33 32" />
      <path d="M33 32 L43 32" stroke={STRAW} strokeWidth="2.600" />
      <circle cx="27" cy="26" r="1.300" fill={FOAM} strokeWidth="1" />
      <Waves />
    </Frame>
  );
}

/** 邮箱：信封的封口是一道水纹，椰子吸管从信里探出来。 */
export function CoconutEmailIcon() {
  return (
    <Frame>
      <path d="M10 24 L54 24 L54 48 C54 50 53 51 51 51 L13 51 C11 51 10 50 10 48 Z" fill={SHELL} />
      <path d="M10 25 L32 40 L54 25" />
      <Straw x={22} y={25} />
      <circle cx="32" cy="46" r="1.600" fill={FOAM} strokeWidth="1" />
    </Frame>
  );
}

/** 手机：椰壳形的屏幕，顶上插吸管，里面气泡往上冒。 */
export function CoconutPhoneIcon() {
  return (
    <Frame>
      <rect x="19" y="17" width="26" height="40" rx="6" fill={SHELL} />
      <path d="M27 21 L35 21" strokeWidth="1.200" />
      <Straw x={39} y={20} />
      <circle cx="29" cy="44" r="2" fill={FOAM} strokeWidth="1" />
      <circle cx="35" cy="37" r="1.400" fill={FOAM} strokeWidth="1" />
      <circle cx="30" cy="30" r="1" fill={FOAM} strokeWidth="1" />
      <path d="M23 52 q3 -3 6 0 q3 -3 6 0 q3 -3 6 0" strokeWidth="1.200" />
    </Frame>
  );
}
