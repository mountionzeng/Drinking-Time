/**
 * 纳音登录页「火 · 茶壶」主题的四个登录图标。
 * 语言和杯子里的茶壶（WuxingDrinkIcon 的 Teapot）一致：
 * 陶红壳色 + 深红褐线 + 一缕热气 + 壶盖小圆钮。
 * 每个图标只多一个自己的标志，其余保持留白。
 */
import type { ReactNode } from "react";

const LINE = "#7A3128";
const CLAY = "#F0C9BC";
const KNOB = "#D6604A";
const STEAM = "#D98E7C";
const FOAM = "#FBEDE6";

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

/** 一缕热气，替代椰子的吸管。 */
function Steam({ x, y }: { x: number; y: number }) {
  return (
    <path
      d={`M${x} ${y} c-3 -4 3 -6 0 -10 c-2 -3 1 -5 1 -7`}
      stroke={STEAM}
      strokeWidth="1.4"
    />
  );
}

/** 壶盖上的小圆钮。 */
function Knob({ x, y }: { x: number; y: number }) {
  return <circle cx={x} cy={y} r="2" fill={KNOB} strokeWidth="1.2" />;
}

/** 微信：壶身形的对话气泡，左侧伸出壶嘴，顶上冒热气。 */
export function TeapotWechatIcon() {
  return (
    <Frame>
      <path
        d="M14 32 C14 22 22 18 32 18 C42 18 50 22 50 32 C50 42 43 47 34 47 L22 53 L24 46 C17 43 14 38 14 32 Z"
        fill={CLAY}
      />
      <path d="M14 27 C8 25 6 30 9 34 C11 34 13 33 14 31" fill={CLAY} />
      <Knob x={32} y={15} />
      <Steam x={42} y={14} />
      <circle cx="26" cy="33" r="1.8" fill={FOAM} strokeWidth="1" />
      <circle cx="33" cy="33" r="1.8" fill={FOAM} strokeWidth="1" />
      <circle cx="40" cy="33" r="1.8" fill={FOAM} strokeWidth="1" />
    </Frame>
  );
}

/** Google：一圈壶身，右侧开口处横一道壶嘴当 G 的那一横。 */
export function TeapotGoogleIcon() {
  return (
    <Frame>
      <path
        d="M47 22 C43 16 37 14 31 15 C20 16 13 24 14 34 C15 44 23 51 33 50 C42 49 49 42 49 33 L33 33"
        strokeWidth="6"
        stroke={CLAY}
      />
      <path d="M47 22 C43 16 37 14 31 15 C20 16 13 24 14 34 C15 44 23 51 33 50 C42 49 49 42 49 33 L33 33" strokeWidth="2.2" />
      <path d="M33 33 L44 33" stroke={KNOB} strokeWidth="2.6" />
      <Knob x={31} y={11} />
      <Steam x={43} y={10} />
    </Frame>
  );
}

/** 邮箱：信封封口上盖着壶盖，壶盖带小圆钮，信里冒热气。 */
export function TeapotEmailIcon() {
  return (
    <Frame>
      <path d="M10 26 L54 26 L54 49 C54 51 53 52 51 52 L13 52 C11 52 10 51 10 49 Z" fill={CLAY} />
      <path d="M10 27 L32 42 L54 27" />
      <path d="M24 26 C24 21 28 19 32 19 C36 19 40 21 40 26 Z" fill={FOAM} />
      <Knob x={32} y={16} />
      <Steam x={46} y={22} />
    </Frame>
  );
}

/** 手机：圆角屏幕带听筒缝，侧面伸出一个小壶嘴，顶上冒热气，里面几颗气泡。 */
export function TeapotPhoneIcon() {
  return (
    <Frame>
      <rect x="19" y="14" width="26" height="42" rx="7" fill={CLAY} />
      <path d="M19 30 C14 29 12 33 15 36 C17 36 18 35 19 34" fill={CLAY} />
      <path d="M27 19 L37 19" strokeWidth="1.2" />
      <Steam x={42} y={13} />
      <circle cx="29" cy="46" r="2" fill={FOAM} strokeWidth="1" />
      <circle cx="35" cy="39" r="1.4" fill={FOAM} strokeWidth="1" />
      <circle cx="30" cy="31" r="1" fill={FOAM} strokeWidth="1" />
    </Frame>
  );
}
