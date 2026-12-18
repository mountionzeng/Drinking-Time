/**
 * 生成剪辑页顶栏五个导航小图标（书 / 视频 / 回忆 / 仓库 / 邮箱），水彩加一点中国画的勾线。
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

/**
 * 一笔墨线：二次曲线 (x0,y0)→(cx,cy)→(x1,y1)，起笔按下去最粗，收笔提起来渐细，
 * 返回一个填充的多边形（不是等宽描边），所以有毛笔的轻重。w 是起笔处最大线宽。
 */
const L = (x0, y0, cx, cy, x1, y1, w) => {
  const n = 16;
  const left = [];
  const right = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
    const y = u * u * y0 + 2 * u * t * cy + t * t * y1;
    const dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx);
    const dy = 2 * u * (cy - y0) + 2 * t * (y1 - cy);
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    // 起笔很快压到最粗，之后一路渐细，笔尖收成一点
    const press = t < 0.1 ? 0.55 + (t / 0.1) * 0.45 : 1 - 0.86 * Math.pow((t - 0.1) / 0.9, 1.35);
    const half = (w * press) / 2;
    left.push([x + nx * half, y + ny * half]);
    right.push([x - nx * half, y - ny * half]);
  }
  const pts = [...left, ...right.reverse()].map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`);
  return `<path d="M${pts.join("L")}Z" fill="#000" stroke="none"/>`;
};

/**
 * 中国画的两种边：
 *   「勾」——浓墨的硬线，粗细有变化，中间带飞白（笔锋干了留下的缝）；
 *   「染」——颜色自己晕开的软边，不画线。
 * 每个图标只在两三条关键边上勾线（常见是左边和下边，再加山脊这类骨架线），
 * 其余的边留给水色。色块整体向右下错开一点，像勾线和上色不是一次对准的。
 * 手绘感仍来自滤镜：轮廓抖动、颜料深浅不均、边缘积色、外圈渗晕。
 */
const wrap = (seed, color, ink) => `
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
      <feColorMatrix in="rim" type="matrix" values="0.74 0 0 0 0  0 0.74 0 0 0  0 0 0.74 0 0  0 0 0 0.5 0" result="rimDark"/>
      <feGaussianBlur in="shape" stdDeviation="1.8" result="bleed"/>
      <feColorMatrix in="bleed" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0.36 0" result="bleedSoft"/>
      <feMerge>
        <feMergeNode in="bleedSoft"/>
        <feMergeNode in="washed"/>
        <feMergeNode in="rimDark"/>
      </feMerge>
    </filter>
    <filter id="ink" x="-12%" y="-12%" width="124%" height="124%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="2" seed="${seed + 5}" result="tremor"/>
      <feDisplacementMap in="SourceGraphic" in2="tremor" scale="1.7" xChannelSelector="R" yChannelSelector="G" result="line"/>
      <feTurbulence type="fractalNoise" baseFrequency="0.16" numOctaves="2" seed="${seed + 9}" result="bristle"/>
      <feColorMatrix in="bristle" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.4 0 0 0 -0.34" result="drybrush"/>
      <feComposite in="line" in2="drybrush" operator="in" result="broken"/>
      <feColorMatrix in="broken" type="matrix" values="0 0 0 0 0.2  0 0 0 0 0.27  0 0 0 0 0.23  0 0 0 0.92 0"/>
    </filter>
  </defs>
  <g filter="url(#wc)" transform="translate(1 0.8)">${color}</g>
  <g filter="url(#ink)" stroke="#000" fill="none">${ink}</g>
</svg>`;

/** 书：左边是书脊，浓墨一笔到底；下边一道淡一点的线；右边的书页和上边只靠颜色晕开。 */
const book = wrap(
  3,
  `
  <rect x="12" y="8" width="38" height="48" rx="5" fill="${SAGE}"/>
  <rect x="44" y="11" width="9" height="42" rx="3" fill="${CREAM}"/>
  <path d="M24 8h8v19l-4-3-4 3z" fill="${PEACH}"/>
`,
  `
  ${L(12, 13, 10.6, 33, 12.4, 52, 2.8)}
  ${L(14, 56.4, 30, 58, 47, 56.2, 1.6)}
  ${L(53.4, 15, 55, 32, 52.8, 49, 1.1)}
`
);

/** 视频：片板的上沿和下边勾线，左边细细一笔；右边不画，让蓝色自己晕出去。 */
const video = wrap(
  7,
  `
  <rect x="7" y="16" width="50" height="38" rx="7" fill="${BLUE}"/>
  <path d="M7 23a7 7 0 0 1 7-7h36a7 7 0 0 1 7 7v3H7z" fill="${SAGE}"/>
  <path d="M22 16l-5 10M33 16l-5 10M44 16l-5 10" stroke="${CREAM}" stroke-width="3.5"/>
  <path d="M28 33v14l12-7z" fill="${CREAM}"/>
`,
  `
  ${L(8, 16.8, 32, 14.2, 56, 16.4, 2.6)}
  ${L(8.4, 53.8, 32, 57.4, 55, 53.6, 2.1)}
  ${L(7.6, 24, 6.4, 38, 8.2, 50, 1.3)}
`
);

/** 回忆：山脊是整幅画的骨架，一笔浓墨勾出；相框只勾左边和下边。 */
const memory = wrap(
  13,
  `
  <rect x="9" y="10" width="46" height="44" rx="6" fill="${BUTTER}"/>
  <circle cx="40" cy="25" r="6" fill="${PEACH}"/>
  <path d="M9 46c8-12 14-12 22-3 5-6 11-7 24 1v2a6 6 0 0 1-6 6H15a6 6 0 0 1-6-6z" fill="${SAGE}"/>
`,
  `
  ${L(10, 45, 22, 32, 31, 42.5, 2.5)}
  ${L(31, 42.5, 42, 34, 55, 44, 2.1)}
  ${L(9.4, 15, 7.8, 32, 9.6, 49, 1.9)}
  ${L(13, 54.6, 32, 57, 51, 54.4, 1.6)}
`
);

/** 仓库：箱盖的上沿是最重的一笔，盖下的缝是一条细线，左边和下边各一笔。 */
const warehouse = wrap(
  19,
  `
  <rect x="9" y="25" width="46" height="31" rx="5" fill="${PEACH}"/>
  <rect x="6" y="12" width="52" height="16" rx="5" fill="${SAGE}"/>
  <rect x="25" y="35" width="14" height="6" rx="3" fill="${CREAM}"/>
`,
  `
  ${L(7.5, 12.4, 32, 9.2, 57, 12.6, 2.8)}
  ${L(9, 28.4, 32, 30.8, 55, 28.2, 1.2)}
  ${L(9.8, 30, 8.2, 43, 10, 54, 1.7)}
  ${L(12, 56.4, 32, 58.8, 51, 56.2, 2.1)}
`
);

/** 邮箱：封盖的 V 是浓墨的一笔，两头收尖；信封的左边和下边带一点淡线，上边和右边只有水色。 */
const mail = wrap(
  23,
  `
  <rect x="7" y="15" width="50" height="35" rx="6" fill="${SAGE_LIGHT}"/>
`,
  `
  ${L(9, 20.6, 22, 29, 32, 38, 3.2)}
  ${L(32, 38, 42, 29, 55, 20.4, 3.2)}
  ${L(7.6, 21, 6.4, 36, 8.2, 47, 1.4)}
  ${L(11, 50.4, 32, 52.8, 52, 50.2, 1.8)}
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
