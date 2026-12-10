import sharp from "sharp";
import { decodeImage, type DecodedImage } from "./colorTransfer";

type RGB = [number, number, number];
const channels = [0,1,2] as const;
const light = ([r,g,b]:RGB) => 0.2126*r+0.7152*g+0.0722*b;
const saturation = (rgb:RGB) => (Math.max(...rgb)-Math.min(...rgb))/(Math.max(...rgb)+10);
const mean = (values:readonly RGB[]):RGB => channels.map(c=>values.reduce((sum,v)=>sum+v[c],0)/values.length) as RGB;
const quantile = (sorted:number[],p:number) => sorted[Math.floor((sorted.length-1)*p)];
const median = (colors:RGB[]):RGB => channels.map(c=>quantile(colors.map(v=>v[c]).sort((a,b)=>a-b),0.5)) as RGB;
const smooth = (value:number) => {const t=Math.max(0,Math.min(1,value));return t*t*(3-2*t);};
function hue(rgb:RGB) {
  const low=Math.min(...rgb), span=Math.max(1,Math.max(...rgb)-low);
  return rgb.map(v=>(v-low)/span) as RGB;
}
const hueDistance = (a:RGB,b:RGB) => Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

/** Sample every region of the picture with equal area, independent of its resolution. */
function palette(image:DecodedImage) {
  const pixels:RGB[]=[];
  const nx=Math.min(72,image.width), ny=Math.min(72,image.height);
  for(let y=0;y<ny;y++) for(let x=0;x<nx;x++) {
    const offset=(Math.floor((y+0.5)*image.height/ny)*image.width+Math.floor((x+0.5)*image.width/nx))*image.channels;
    if(image.channels===4 && !image.data[offset+3]) continue;
    pixels.push([image.data[offset],image.data[offset+1],image.data[offset+2]]);
  }
  if(!pixels.length) throw Error("图片没有可用于调色的像素。");
  const muted=pixels.filter(p=>saturation(p)<0.48);
  const body=muted.length ? muted : pixels;
  const levels=body.map(light).sort((a,b)=>a-b);
  const tones=[0.08,0.48,0.91].map((q,i)=>{
    const anchor=quantile(levels,q);
    const sum:RGB=[0,0,0]; let weight=0;
    for(const p of body) {
      const w=Math.exp(-(((light(p)-anchor)/(i===1 ? 23 : 14))**2));
      for(const c of channels) sum[c]+=w*p[c];
      weight+=w;
    }
    return sum.map(v=>v/weight) as RGB;
  });
  const cutoff=Math.max(0.5,quantile(pixels.map(saturation).sort((a,b)=>a-b),0.85));
  const vivid=pixels.filter(p=>saturation(p)>=cutoff && light(p)>10);
  // Apply a separate colour correction only when the chromatic pixels share a dominant hue.
  const center=vivid.length ? median(vivid) : undefined;
  const family=center && vivid.filter(p=>hueDistance(hue(p),hue(center))<0.55);
  return {tones,accent:family && family.length>=Math.max(1,vivid.length*0.55) ? median(family) : undefined};
}

export const BOOK_PALETTE_ALGORITHM="book-palette-continuity-v1";
export async function readBookPalette(bytes:Uint8Array) {
  return palette(await decodeImage(bytes));
}
export type BookPalette = Awaited<ReturnType<typeof readBookPalette>>;

/** Equal weight per reference. Smooth offsets preserve pen strokes within flat washes. */
export async function gradeToBookPalettes(references:BookPalette[], targetBytes:Uint8Array) {
  if(!references.length) throw Error("缺少前幅参考图。");
  const target=await decodeImage(targetBytes);
  const source=palette(target);
  const anchors=[0,...source.tones.map(light),255];
  const offsets:RGB[]=[[0,0,0],...source.tones.map((p,i)=>{
    const ref=mean(references.map(r=>r.tones[i]));
    return channels.map(c=>ref[c]-p[c]) as RGB;
  })];
  offsets.push(offsets[3]);
  // A flat wash can occupy two or even three quantiles. Mapping their sub-level
  // differences to separate reference colours turns compression noise into ink.
  // Bound each channel's correction to 1.5 levels per input luma level. Consistent
  // anchors retain the exact old transfer, including the original paper and accent.
  const stable = offsets.map((offset,i)=>channels.map(c=>{
    let lower=offset[c], upper=offset[c];
    for (const [j,other] of offsets.entries()) {
      const margin=1.5*Math.abs(anchors[i]-anchors[j]);
      lower=Math.max(lower,other[c]-margin);
      upper=Math.min(upper,other[c]+margin);
    }
    return (lower+upper)/2;
  }));
  const curves=Array.from({length:256},(_,v)=>{
    let i=1; while(i<4 && anchors[i]<=v)i++;
    const t=(v-anchors[i-1])/Math.max(1,anchors[i]-anchors[i-1]);
    return channels.map(c=>stable[i-1][c]+t*(stable[i][c]-stable[i-1][c]));
  });
  const rich=references.flatMap(ref=>ref.accent ? [ref.accent]:[]);
  const accent=source.accent, destination=rich.length ? mean(rich) : undefined;
  const sat=accent ? saturation(accent) : 1, sourceHue=accent && hue(accent);
  const output=Buffer.from(target.data);
  for(let i=0;i<output.length;i+=target.channels) {
    if(target.channels===4 && !output[i+3]) continue;
    const p:RGB=[output[i],output[i+1],output[i+2]];
    const offset=curves[Math.round(light(p))];
    const w=sourceHue && destination ? smooth((saturation(p)/sat-0.48)/0.36)*smooth(1-hueDistance(hue(p),sourceHue)) : 0;
    for(const c of channels) {
      const neutral=p[c]+offset[c];
      const vivid=accent && destination ? destination[c]+0.68*(p[c]-accent[c]) : neutral;
      output[i+c]=Math.round(Math.max(0,Math.min(255,neutral+w*(vivid-neutral))));
    }
  }
  return sharp(output,{raw:{width:target.width,height:target.height,channels:target.channels}}).png().toBuffer();
}
