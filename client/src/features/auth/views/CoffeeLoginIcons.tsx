/**
 * 纳音登录页「土 · 咖啡」主题的四个登录图标。
 * 配色和杯子里的咖啡杯（WuxingDrinkIcon 的 CoffeeMug）一致：焦糖杯身 + 深咖啡褐线 + 奶泡白。
 * 四个图标造型各不相同，不再是同一个套路：
 *   微信 = 两只叠在一起的外带咖啡杯，杯套上两个圆点当“眼睛”，两只杯子的杯盖上都插吸管
 *   Google = G 里横着一支搅拌勺
 *   邮箱 = 一颗咖啡豆，豆缝是信封的翻盖
 *   手机 = 一台手机，屏幕是一杯冷萃（咖啡液面和冰块）
 */
import type { ReactNode } from "react";

const LINE = "#4A2E1B";
const MUG = "#C9A27E";
const COFFEE = "#3E2516";
const MILK = "#F0E6D6";
const GLASS = "#EADBC8";
const SPOON = "#D9C8AC";
const STRAW_GREEN = "#7FA37A";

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

/** 一只外带咖啡杯：平杯盖 + 梯形杯身，sleeve 是杯套颜色；withStraw 时杯盖上插一根吸管。 */
function TakeawayCup({ sleeve, withStraw = false }: { sleeve: string; withStraw?: boolean }) {
  return (
    <>
      <path d="M18 20 L46 20 L42 56 L22 56 Z" fill={MUG} />
      <path d="M19.300 32 L44.700 32 L43.300 46 L20.700 46 Z" fill={sleeve} strokeWidth="1.200" />
      <rect x="15" y="14" width="34" height="6.500" rx="3" fill={MILK} strokeWidth="1.400" />
      {withStraw ? (
        <>
          <path d="M34 15 L40 1" stroke={LINE} strokeWidth="4.200" />
          <path d="M34 15 L40 1" stroke={STRAW_GREEN} strokeWidth="2.200" />
        </>
      ) : null}
    </>
  );
}

/** 微信：两只叠在一起的外带咖啡杯（像微信两个叠着的气泡），前面那只杯套上两个圆点当“眼睛”，杯盖上插一根吸管。 */
export function CoffeeWechatIcon() {
  return (
    <Frame>
      <g transform="translate(25 12) rotate(14 20 34) scale(0.62)" opacity="0.9">
        <TakeawayCup sleeve={GLASS} withStraw />
      </g>
      <g transform="translate(-3 5)">
        <TakeawayCup sleeve={COFFEE} withStraw />
        <circle cx="28" cy="39" r="2" fill={MILK} stroke="none" />
        <circle cx="36" cy="39" r="2" fill={MILK} stroke="none" />
      </g>
    </Frame>
  );
}

/** Google：杯口的一圈 G，开口处横着一支搅拌勺，勺头落在圈里。 */
export function CoffeeGoogleIcon() {
  return (
    <Frame>
      <path
        d="M47 22 C43 16 37 14 31 15 C20 16 13 24 14 34 C15 44 23 51 33 50 C42 49 49 42 49 33"
        strokeWidth="6"
        stroke={MUG}
      />
      <path
        d="M47 22 C43 16 37 14 31 15 C20 16 13 24 14 34 C15 44 23 51 33 50 C42 49 49 42 49 33"
        strokeWidth="2.200"
      />
      <path d="M36 33 L55 33" stroke={LINE} strokeWidth="3.600" />
      <path d="M36 33 L55 33" stroke={SPOON} strokeWidth="1.600" />
      <ellipse cx="31" cy="33" rx="6" ry="3.800" fill={SPOON} strokeWidth="1.400" />
      <ellipse cx="31" cy="33" rx="3.400" ry="1.800" fill={COFFEE} strokeWidth="0.600" />
    </Frame>
  );
}

/** 邮箱：一颗咖啡豆，歪着放，豆缝是信封的翻盖（一个 V），翻盖尖上一点奶泡当封口。 */
export function CoffeeEmailIcon() {
  return (
    <Frame>
      <g transform="rotate(-14 32 34)">
        <ellipse cx="32" cy="34" rx="23" ry="17" fill={MUG} />
        <path d="M11 27 L32 42 L53 27" strokeWidth="1.800" />
        <path d="M15 23 C20 19 27 17.500 33 17.500" stroke={MILK} strokeWidth="1.400" />
        <circle cx="32" cy="43" r="1.800" fill={MILK} strokeWidth="1" />
      </g>
    </Frame>
  );
}

/** 手机：一台手机，屏幕就是一杯冷萃。上有听筒缝和摄像头，下有 Home 横条，屏幕下半是咖啡和冰块。 */
export function CoffeePhoneIcon() {
  return (
    <Frame>
      <rect x="17" y="5" width="30" height="54" rx="7" fill={MUG} />
      <rect x="21" y="12" width="22" height="38" rx="2.500" fill={GLASS} strokeWidth="1.200" />
      <path
        d="M21 29 L43 29 L43 47.500 C43 49 42 50 40.500 50 L23.500 50 C22 50 21 49 21 47.500 Z"
        fill={COFFEE}
        strokeWidth="1.200"
      />
      <path d="M21 29 C26 27 31 31 36 29 C39 28 41 29 43 29" stroke={MUG} strokeWidth="1.200" />
      <rect x="24" y="33" width="7" height="6.500" rx="1.600" fill={MILK} strokeWidth="1" transform="rotate(-9 27.500 36)" />
      <rect x="33" y="40" width="6.500" height="6" rx="1.500" fill={MILK} strokeWidth="1" transform="rotate(8 36 43)" />
      <path d="M28 8.500 L36 8.500" strokeWidth="1.400" />
      <circle cx="40" cy="8.500" r="1" fill={LINE} stroke="none" />
      <path d="M28 54.500 L36 54.500" strokeWidth="1.600" />
    </Frame>
  );
}
