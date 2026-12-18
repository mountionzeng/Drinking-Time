/**
 * 生成剪辑页顶栏五个导航小图标（书 / 视频 / 回忆 / 仓库 / 邮箱）。
 * 造型只有一个主体加两三块颜色，缩到顶栏大小也一眼认得出；
 * 手绘感来自渲染时的水彩滤镜，不靠堆细节：
 *   1. 边缘轻微抖动（像手画的，不是尺子量出来的）
 *   2. 颜料深浅不均（纸纹上的湿润和干涸）
 *   3. 边缘积色（颜料干的时候向边缘聚拢，边缘略深）
 *   4. 外圈一层很淡的晕开（颜料渗进纸里）
 * 文件名沿用旧图（测试和页面都按这些路径引用），邮箱是新增的 nav-mail-watercolor.png。
 *
 * 用法：node scripts/make-nav-icons.mjs        依赖：sharp（项目已装）
 */
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../client/public/shiguang");

const SAGE = "#6f9a78";
const SAGE_DEEP = "#4d7459";
const SAGE_LIGHT = "#bcd5bd";
const PEACH = "#f2b99a";
const BLUE = "#a9c4d8";
const CREAM = "#f8f1e1";
const BUTTER = "#efdca4";

/** 每个图标用不同的 seed，五个图标的笔触各不相同。 */
const wrap = (seed, body) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <defs>
    <filter id="wc" x="-18%" y="-18%" width="136%" height="136%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="3" seed="${seed}" result="warp"/>
      <feDisplacementMap in="SourceGraphic" in2="warp" scale="3.4" xChannelSelector="R" yChannelSelector="G" result="shape"/>

      <feTurbulence type="fractalNoise" baseFrequency="0.11" numOctaves="3" seed="${seed + 11}" result="grain"/>
      <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.5 1.38" result="pigment"/>
      <feComposite in="shape" in2="pigment" operator="in" result="washed"/>

      <feMorphology in="shape" operator="erode" radius="0.9" result="inner"/>
      <feComposite in="shape" in2="inner" operator="out" result="rim"/>
      <feColorMatrix in="rim" type="matrix" values="0.74 0 0 0 0  0 0.74 0 0 0  0 0 0.74 0 0  0 0 0 0.62 0" result="rimDark"/>

      <feGaussianBlur in="shape" stdDeviation="1.7" result="bleed"/>
      <feColorMatrix in="bleed" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0.34 0" result="bleedSoft"/>

      <feMerge>
        <feMergeNode in="bleedSoft"/>
        <feMergeNode in="washed"/>
        <feMergeNode in="rimDark"/>
      </feMerge>
    </filter>
  </defs>
  <g filter="url(#wc)">${body}</g>
</svg>`;

/** 书：一本合上的绿皮书，右侧露出奶油色书页，顶上垂一条桃色书签。 */
const book = wrap(
  3,
  `
  <rect x="12" y="8" width="38" height="48" rx="5" fill="${SAGE}"/>
  <rect x="44" y="11" width="9" height="42" rx="3" fill="${CREAM}"/>
  <path d="M24 8h8v19l-4-3-4 3z" fill="${PEACH}"/>
`
);

/** 视频：一块圆角画面，中间一个奶油色播放三角，顶上一条斑马片板。 */
const video = wrap(
  7,
  `
  <rect x="7" y="16" width="50" height="38" rx="7" fill="${BLUE}"/>
  <path d="M7 23a7 7 0 0 1 7-7h36a7 7 0 0 1 7 7v3H7z" fill="${SAGE}"/>
  <path d="M22 16l-5 10M33 16l-5 10M44 16l-5 10" stroke="${CREAM}" stroke-width="3.5"/>
  <path d="M28 33v14l12-7z" fill="${CREAM}"/>
`
);

/** 回忆：一张相片，奶油色相纸里一轮桃色的太阳落在绿色的山上。 */
const memory = wrap(
  13,
  `
  <rect x="9" y="10" width="46" height="44" rx="6" fill="${BUTTER}"/>
  <circle cx="40" cy="25" r="6" fill="${PEACH}"/>
  <path d="M9 46c8-12 14-12 22-3 5-6 11-7 24 1v2a6 6 0 0 1-6 6H15a6 6 0 0 1-6-6z" fill="${SAGE}"/>
`
);

/** 仓库：一只木箱，深一点的箱盖压在桃色箱身上，中间一块奶油色的小把手。 */
const warehouse = wrap(
  19,
  `
  <rect x="9" y="25" width="46" height="31" rx="5" fill="${PEACH}"/>
  <rect x="6" y="12" width="52" height="16" rx="5" fill="${SAGE}"/>
  <rect x="25" y="35" width="14" height="6" rx="3" fill="${CREAM}"/>
`
);

/** 邮箱：一封浅绿的信，深绿的封盖线。 */
const mail = wrap(
  23,
  `
  <rect x="7" y="15" width="50" height="35" rx="6" fill="${SAGE_LIGHT}"/>
  <path d="M9 21l23 17 23-17" stroke="${SAGE_DEEP}" stroke-width="3.2"/>
`
);

const jobs = [
  ["nav-book-watercolor.webp", book, 320],
  ["nav-video-watercolor.png", video, 256],
  ["nav-memory-watercolor.png", memory, 256],
  ["nav-warehouse-watercolor.webp", warehouse, 320],
  ["nav-mail-watercolor.png", mail, 256],
];

for (const [file, svg, size] of jobs) {
  const img = sharp(Buffer.from(svg), { density: 72 * (size / 64) }).resize(size, size);
  const out = join(OUT, file);
  if (file.endsWith(".webp")) await img.webp({ quality: 92, alphaQuality: 100 }).toFile(out);
  else await img.png({ compressionLevel: 9 }).toFile(out);
  console.log("写出", file, `${size}x${size}`);
}
