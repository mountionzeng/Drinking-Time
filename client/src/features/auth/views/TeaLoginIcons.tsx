/**
 * 纳音登录页「木 · 茶碗」主题的四个登录图标。
 * 语言和杯子里的茶碗（WuxingDrinkIcon 的 TeaBowl）一致：
 * 浅绿碗身 + 深茶绿线 + 一汪茶汤 + 一两片茶叶 + 一缕热气。
 * 每个图标只多一个自己的标志，其余保持留白。
 */
import type { ReactNode } from "react";

const LINE = "#33532B";
const BOWL = "#E5EFD3";
const TEA = "#A9C66B";
const LEAF = "#5D8A4A";
const STEAM = "#9DB890";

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

/** 一片茶叶，(x, y) 是叶柄，angle 控制朝向。 */
function Leaf({ x, y, angle = 0, size = 1 }: { x: number; y: number; angle?: number; size?: number }) {
  return (
    <path
      d="M0 0 q4 -7 11 -5 q-1 7 -11 5 z"
      transform={`translate(${x} ${y}) rotate(${angle}) scale(${size})`}
      fill={LEAF}
      strokeWidth="1"
    />
  );
}

/** 一缕热气。 */
function Steam({ x, y }: { x: number; y: number }) {
  return (
    <path
      d={`M${x} ${y} c-3 -4 3 -6 0 -10 c-2 -3 1 -5 1 -7`}
      stroke={STEAM}
      strokeWidth="1.4"
    />
  );
}

/** 微信：碗形的对话气泡，碗口一汪茶汤，漂两片茶叶，尾巴在右下。 */
export function TeaWechatIcon() {
  return (
    <Frame>
      <path
        d="M10 28 L54 28 C54 40 47 48 38 49 L46 57 L30 50 C17 48 10 40 10 28 Z"
        fill={BOWL}
      />
      <ellipse cx="32" cy="28" rx="22" ry="4" fill={TEA} strokeWidth="1.3" />
      <Leaf x={25} y={29} angle={-5} size={0.7} />
      <Leaf x={37} y={30} angle={180} size={0.55} />
      <Steam x={32} y={22} />
    </Frame>
  );
}

/** Google：一圈碗口，开口处横一片茶叶当 G 的那一横。 */
export function TeaGoogleIcon() {
  return (
    <Frame>
      <path
        d="M47 22 C43 16 37 14 31 15 C20 16 13 24 14 34 C15 44 23 51 33 50 C42 49 49 42 49 33 L33 33"
        strokeWidth="6"
        stroke={BOWL}
      />
      <path
        d="M47 22 C43 16 37 14 31 15 C20 16 13 24 14 34 C15 44 23 51 33 50 C42 49 49 42 49 33 L33 33"
        strokeWidth="2.2"
      />
      <path d="M33 33 L44 33" stroke={LEAF} strokeWidth="2.6" />
      <Leaf x={39} y={11} angle={-30} size={0.8} />
    </Frame>
  );
}

/** 邮箱：信封，封口一角冒出一片嫩芽，下面一汪茶汤色。 */
export function TeaEmailIcon() {
  return (
    <Frame>
      <path d="M10 26 L54 26 L54 49 C54 51 53 52 51 52 L13 52 C11 52 10 51 10 49 Z" fill={BOWL} />
      <path d="M10 27 L32 42 L54 27" />
      <path d="M46 26 q8 -4 6 -12 q-3 -3 -6 2" strokeWidth="1.2" />
      <Leaf x={52} y={15} angle={-40} size={0.7} />
      <ellipse cx="32" cy="46" rx="6" ry="1.8" fill={TEA} strokeWidth="1" />
    </Frame>
  );
}

/** 手机：圆角屏幕，顶上一汪茶汤，漂一片茶叶，冒一缕热气。 */
export function TeaPhoneIcon() {
  return (
    <Frame>
      <rect x="19" y="18" width="26" height="40" rx="6" fill={BOWL} />
      <path d="M19 27 L45 27" strokeWidth="1.2" />
      <path d="M20 26 C20 21 24 19 32 19 C40 19 44 21 44 26 Z" fill={TEA} strokeWidth="1" />
      <Leaf x={28} y={24} angle={-5} size={0.6} />
      <Steam x={32} y={16} />
      <circle cx="29" cy="46" r="2" fill="#F3F8EA" strokeWidth="1" />
      <circle cx="35" cy="39" r="1.4" fill="#F3F8EA" strokeWidth="1" />
    </Frame>
  );
}
