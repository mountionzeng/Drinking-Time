import { keepsBookLoadPlacement, type BookLoadSupport } from "./bookHandoff";
import { isBookImageRatio, type BookImageRatio } from "./bookImageFrame";

export type BookSupportSketch = {
  version: 1;
  focus: BookLoadSupport["focus"];
  ratio: BookImageRatio;
  shape: "box" | "long" | "plain";
  mirror?: true;
  grouped?: true;
  masonry?: true;
  tones?: [string,string,string];
};

/** Use a pose thumbnail only when a single receiver and both hands were established
 * in this frame. Empty frames and explicitly chosen compositions keep their own staging. */
export function bookSupportSketch(
  receiving: {cargo:string; instrument:string; support?:BookLoadSupport} | undefined,
  ratio: string,
  round: {explicitLayout?:boolean; adjustment?:string | null; framing?:string; source?:string; masonry?:boolean} = {},
): BookSupportSketch | undefined {
  const support = receiving?.support;
  if (!receiving || !support?.singleReceiver || support.handCount !== 2 || !isBookImageRatio(ratio) ||
      round.explicitLayout || !keepsBookLoadPlacement(round.adjustment)) return;
  // This drawing has one flexible line. Other delivery mechanisms need a different composition.
  if (!/^(?:(?:一|1)(?:根|条|股))?(?:[麻粗细长吊缆尼龙棉布绒皮钢]*绳(?:子|索)?|吊带|吊索|缆索)$/u.test(receiving.instrument)) return;
  if (/俯拍|仰拍|背面拍|正面拍|鸟瞰/u.test(round.framing ?? "")) return;
  if (support.quantity && !/^(?:第.+批|[一1][^\d十百千]+)$/u.test(support.quantity)) return;
  const shape = /箱|盒|匣/u.test(receiving.cargo) ? "box"
    : /板|杆|管|棍|杖|枪|长条|画轴|卷轴/u.test(receiving.cargo) ? "long" : "plain";
  const mirror = /(?:右侧|右边|右方)(?:的)?(?:人|接应者)|(?:人|接应者)(?:站在|位于)画面右/u.test(round.source ?? "");
  return {version:1, focus:support.focus, ratio, shape, ...(mirror && {mirror:true as const}),
    ...(shape === "long" && /^(?:第.+批|一捆|1捆)$/u.test(support.quantity ?? "") && {grouped:true as const}),
    ...(round.masonry && support.backdrop?.includes("墙") && {masonry:true as const})};
}

/** MJ reads all image prompts visually. Use the adopted picture's measured values for
 * the drawing. Its full style reference keeps the accent, whose location is unknown here. */
export function bookMjSketchTones(sketch:BookSupportSketch | undefined, palette?:string):BookSupportSketch | undefined {
  const tones=palette?.split(/\s*\/\s*/u);
  if (!sketch || tones?.length!==3 || !tones.every(t=>/^#[a-f\d]{6}$/iu.test(t))) return sketch;
  return {...sketch,tones:[tones[0],tones[1],tones[2]]};
}

/** A single projected pose. Both open palms share the load's bottom edge at y=285.
 * Draw only mass and contact, leaving the item's identity and the costume to the story. */
export function bookSupportSketchSvg(sketch: BookSupportSketch): string {
  const [w,h] = sketch.ratio.split(":").map(Number);
  const width = Math.round(720 * w / Math.max(w,h));
  const height = Math.round(720 * h / Math.max(w,h));
  const hands = sketch.focus === "hands";
  const scale = Math.min(width / (hands ? 343 : 477), height / (hands ? 294 : 450));
  const originX = width / 2 - (hands ? 283 : 239) * scale;
  const originY = height * (hands ? 0.62 : 0.60) - 285 * scale;
  const top = sketch.shape === "box" ? 212 : sketch.shape === "long" ? 269 : 249;
  const left = sketch.shape === "long" ? 168 : 201;
  const right = sketch.shape === "long" ? 443 : 401;
  const palm = (x:number) => `<g transform="translate(${x} 285)" fill="#ded7ca" stroke="#55534e" stroke-width="2.4">
    <path d="M-15 21 Q-6 13 0 6 Q5 2 13 2 L21 0 Q32 -2 42 -1 Q46 -1 45 2 L32 7 L44 3 Q49 2 47 6 L32 13 Q24 19 9 21 L-8 31 Z"/>
    <path d="M4 12 Q14 8 21 9 M22 9 L34 5" fill="none" stroke-width="1.4"/>
  </g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="#eeeae1"/>
    ${sketch.masonry ? `<defs><pattern id="masonry" width="180" height="110" patternUnits="userSpaceOnUse">
      <path d="M0 0H180 M0 55H180 M55 0V55 M148 55V110" fill="none" stroke="#8d8f8a" stroke-width="2.5"/>
    </pattern></defs><rect width="100%" height="100%" fill="url(#masonry)" opacity=".45"/>` : ""}
    <g transform="${sketch.mirror ? "translate("+width+" 0) scale(-1 1) " : ""}translate(${originX} ${originY}) scale(${scale})" stroke-linejoin="round" stroke-linecap="round">
      ${hands ? `<path d="M-300 466 L317 293 L328 312 L-300 552 Z" fill="#8d8f8a" stroke="#555650" stroke-width="3"/>` : `<g fill="#8d8f8a" stroke="#555650" stroke-width="3">
        <path d="M122 209 Q151 206 166 234 L202 327 Q213 335 228 326 L317 293 L328 312 Q276 351 218 365 Q191 372 171 353 L128 284 Z"/>
        <path d="M111 206 L143 210 Q151 218 160 237 Q166 268 153 304 L161 402 L175 541 H58 L70 394 L53 293 Q41 251 68 231 Z"/>
      </g>`}
      ${hands ? "" : `<g fill="#c5c2b8" stroke="#575953" stroke-width="2.6">
        <path d="M92 201 L95 221 Q109 238 133 221 L133 193 Z"/>
        <path d="M80 163 Q82 135 106 130 Q135 124 149 149 L150 163 L156 174 L149 178 Q148 202 134 207 Q118 210 100 198 Q89 197 86 183 Z"/>
        <path d="M83 171 Q73 146 91 134 Q117 114 142 132 L149 147 Q132 147 121 155 L108 170 Q97 163 97 183 L89 185 Z" fill="#848681"/>
      </g>`}
      <path d="M302 -1500 L302 30 Q298 124 301 186 L300 ${top + 3}" fill="none" stroke="#595951" stroke-width="4"/>
      ${sketch.grouped ? `<g fill="#c5c2b8" stroke="#51534e" stroke-width="2.8" stroke-linejoin="round">
        <path d="M182 247 L423 243 L430 250 L423 258 L182 261 Z"/>
        <path d="M157 259 L434 254 L442 261 L435 268 L157 275 Z"/>
      </g>` : ""}
      <path d="M${left} ${top+5} L${right-12} ${top} L${right} ${top+6} L${right-5} 282 L${right-15} 285 L${left} 285 Z" fill="#b3b0a6" stroke="#51534e" stroke-width="3"/>
      <path d="M${left+4} ${top+7} L${right-15} ${top+4}" stroke="#d4d0c6" stroke-width="2"/>
      ${palm(326)}
      <path d="${hands ? "M-300 456 L214 294 L225 312 L-300 549 Z" : "M80 237 Q103 235 115 258 L132 326 Q137 337 151 332 L214 294 L225 312 Q190 351 142 368 Q111 380 96 348 L68 278 Q57 253 80 237 Z"}" fill="#a8aaa2" stroke="#555650" stroke-width="3"/>
      ${palm(223)}
    </g>
  </svg>`;
  if (!sketch.tones) return svg;
  const tones=sketch.tones.map(t=>[1,3,5].map(i=>parseInt(t.slice(i,i+2),16)));
  return svg.replace(/#[a-f\d]{6}/giu,hex=>{
    const level=parseInt(hex.slice(1,3),16);
    const pos=Math.max(0,Math.min(2,(level-81)/(238-81)*2));
    const i=Math.min(1,Math.floor(pos));
    return "#"+tones[i].map((v,c)=>Math.round(v+(tones[i+1][c]-v)*(pos-i)).toString(16).padStart(2,"0")).join("");
  });
}
