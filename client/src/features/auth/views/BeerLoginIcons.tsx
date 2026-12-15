/**
 * 纳音登录页「金 · 啤酒」主题的四个登录图标。
 * 语言和杯子里的啤酒杯（WuxingDrinkIcon 的 BeerMug）一致：
 * 金黄酒液 + 深金褐线 + 顶上一层泡沫 + 几颗气泡。
 * 每个图标只多一个自己的标志，其余保持留白。
 */
import type { ReactNode } from "react";

const LINE = "#7A5B1F";
const BEER = "#F2D86A";
const FOAM = "#FFF7D2";
const FOAM_EDGE = "#F6E29C";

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

/** 一团泡沫：三个相连的圆弧，盖在图标顶上。 */
function Foam({ x, y, w }: { x: number; y: number; w: number }) {
  // 三段弧线总宽 5r，所以 r = w / 5，泡沫刚好和下面的图标一样宽。
  const r = w / 5;
  return (
    <path
      d={`M${x} ${y} c0 -${r} ${r} -${r * 1.4} ${r * 1.3} -${r * 0.5} c${r * 0.3} -${r} ${r * 2.1} -${r} ${r * 2.4} 0 c${r * 0.4} -${r * 0.4} ${r * 1.3} 0 ${r * 1.3} ${r * 0.8} Z`}
      fill={FOAM_EDGE}
      strokeWidth="1.2"
    />
  );
}

/** 微信：圆圆的对话气泡剪影，没有泡沫也没有把手；两颗大气泡当“眼睛”，右下一个短短的尾巴。 */
export function BeerWechatIcon() {
  return (
    <Frame>
      <path
        d="M32 12 C44 12 53 20 53 30 C53 40 44 47 34 47 L43 56 L28 48 C18 46 11 39 11 30 C11 20 20 12 32 12 Z"
        fill={BEER}
      />
      <circle cx="25" cy="30" r="2.6" fill={FOAM} strokeWidth="1.1" />
      <circle cx="38" cy="30" r="2.6" fill={FOAM} strokeWidth="1.1" />
      <path d="M20 21 C23 18 28 17 32 17" stroke={FOAM} strokeWidth="1.6" />
    </Frame>
  );
}

/** Google：一圈金色杯口，右侧开口处横一道把手当 G 的那一横，上面冒一点泡沫。 */
export function BeerGoogleIcon() {
  return (
    <Frame>
      <path
        d="M47 22 C43 16 37 14 31 15 C20 16 13 24 14 34 C15 44 23 51 33 50 C42 49 49 42 49 33 L33 33"
        strokeWidth="6"
        stroke={BEER}
      />
      <path
        d="M47 22 C43 16 37 14 31 15 C20 16 13 24 14 34 C15 44 23 51 33 50 C42 49 49 42 49 33 L33 33"
        strokeWidth="2.2"
      />
      <path d="M33 33 L43 33" stroke={FOAM_EDGE} strokeWidth="2.6" />
      <circle cx="24" cy="26" r="1.4" fill={FOAM} strokeWidth="1" />
      <circle cx="30" cy="42" r="1" fill={FOAM} strokeWidth="1" />
    </Frame>
  );
}

/** 邮箱：信封往下挪一点，顶上盖一整团大泡沫，边缘有两处往信封上溢。 */
const ENVELOPE_FOAM: Array<[number, number, number]> = [
  [14, 30, 5],
  [21, 24, 7],
  [31, 20, 8.5],
  [42, 23, 7.5],
  [50, 29, 5.5],
  [27, 28, 6],
  [38, 28, 6.5],
  [16, 35, 2.8],
  [48, 35, 2.4],
];
const ENVELOPE_FOAM_FILL = "#FFF3C4";

export function BeerEmailIcon() {
  return (
    <Frame>
      <path d="M10 33 L54 33 L54 54 C54 56 53 57 51 57 L13 57 C11 57 10 56 10 54 Z" fill={BEER} />
      <path d="M10 34 L32 48 L54 34" />
      <g fill={ENVELOPE_FOAM_FILL} strokeWidth="1.3">
        {ENVELOPE_FOAM.map(([cx, cy, r]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />
        ))}
      </g>
      <g fill={ENVELOPE_FOAM_FILL} stroke="none">
        {ENVELOPE_FOAM.map(([cx, cy, r]) => (
          <circle key={`f-${cx}-${cy}`} cx={cx} cy={cy} r={r - 0.7} />
        ))}
      </g>
      <circle cx="31" cy="53" r="1.4" fill={FOAM} strokeWidth="1" />
      <circle cx="34" cy="10" r="1.2" strokeWidth="1" />
      <circle cx="22" cy="14" r="1" strokeWidth="0.9" />
    </Frame>
  );
}

/** 手机：圆角屏幕，顶上一层泡沫，里面气泡往上冒。 */
export function BeerPhoneIcon() {
  return (
    <Frame>
      <rect x="19" y="20" width="26" height="38" rx="6" fill={BEER} />
      <Foam x={19} y={22} w={26} />
      <circle cx="29" cy="47" r="2" fill={FOAM} strokeWidth="1" />
      <circle cx="35" cy="40" r="1.4" fill={FOAM} strokeWidth="1" />
      <circle cx="30" cy="33" r="1" fill={FOAM} strokeWidth="1" />
    </Frame>
  );
}
