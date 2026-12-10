import sharp from "sharp";
import { decodeImage, type DecodedImage } from "./colorTransfer";

export const BOOK_TONE_ALGORITHM = "book-tone-lut-v1";
export const SHOT_CONTINUITY_ALGORITHM = "shot-continuity-curves-v1";

/** Channel curves for matching adjacent shots. Monotone slopes preserve ink lines and folds. */
function channelStops(image:DecodedImage, channel:number) {
  const counts=new Uint32Array(256);
  let count=0;
  for(let i=0;i<image.data.length;i+=image.channels) {
    if(image.channels===4 && !image.data[i+3]) continue;
    counts[image.data[i+channel]]++;
    count++;
  }
  if(!count) throw Error("没有可匹配的可见颜色。");
  let value=0, cumulative=counts[0];
  return [0,...[0.01,0.1,0.3,0.5,0.7,0.9,0.99].map(frac=>{
    const position=frac*(count-1);
    while(cumulative<=position && value<255) cumulative+=counts[++value];
    return value;
  }),255];
}

export async function matchShotContinuity(referenceBytes:Uint8Array,targetBytes:Uint8Array) {
  const [ref,target]=await Promise.all([decodeImage(referenceBytes),decodeImage(targetBytes)]);
  const output=Buffer.from(target.data);
  for(let channel=0;channel<3;channel++) {
    const from=channelStops(target,channel), to=channelStops(ref,channel);
    const curve=Uint8Array.from({length:256},(_,v)=>{
      if(v===0 || v===255) return v;
      let i=1;
      while(i<from.length-1 && from[i]<=v) i++;
      const amount=(v-from[i-1])/(from[i]-from[i-1]);
      return Math.round(0.15*v+0.85*(to[i-1]+amount*(to[i]-to[i-1])));
    });
    for(let i=channel;i<output.length;i+=target.channels) output[i]=curve[target.data[i]];
  }
  return sharp(output,{raw:{width:target.width,height:target.height,channels:target.channels}}).png().toBuffer();
}
const steps = 16;
const stride = steps + 1;

function color(r:number,g:number,b:number) {
  const max=Math.max(r,g,b), min=Math.min(r,g,b), d=max-min;
  const hue=d===0 ? 0 : Math.PI/3*(max===r ? (g-b)/d : max===g ? 2+(b-r)/d : 4+(r-g)/d);
  // Damp hue noise in near-black pixels.
  return {r,g,b,sat:d/(max+12),light:0.2126*r+0.7152*g+0.0722*b, x:Math.cos(hue),y:Math.sin(hue)};
}
type Sample = ReturnType<typeof color>;

function samples(image:DecodedImage) {
  const out:Sample[]=[];
  const count=image.width*image.height;
  for (let i=0; i<Math.min(count,2048); i++) {
    const offset=Math.floor((i+0.5)*count/Math.min(count,2048))*image.channels;
    if (image.channels===4 && image.data[offset+3]===0) continue;
    out.push(color(image.data[offset], image.data[offset+1], image.data[offset+2]));
  }
  if (!out.length) throw new Error("没有可匹配的可见颜色。");
  return out;
}

function rank(values:number[], value:number) {
  let lo=0,hi=values.length;
  while (lo<hi) {const mid=(lo+hi)>>>1; if(values[mid]<value) lo=mid+1; else hi=mid;}
  return lo/values.length;
}

function features(pixels:Sample[]) {
  const sat=pixels.map(p=>p.sat).sort((a,b)=>a-b);
  const light=pixels.map(p=>p.light).sort((a,b)=>a-b);
  const vivid = Math.max(0.08,sat[Math.floor(sat.length*0.95)]);
  return (c:Sample) => ({...c,s:rank(sat,c.sat),chroma:Math.min(1.15,c.sat/vivid),l:rank(light,c.light)});
}

/** Fit a smooth RGB lookup table to the reference palette, including dark saturated
 * surfaces. Texture, geometry and alpha come exclusively from the target. */
export async function matchBookImageTone(referenceBytes:Uint8Array,targetBytes:Uint8Array) {
  const [ref,target]=await Promise.all([decodeImage(referenceBytes),decodeImage(targetBytes)]);
  const reference=samples(ref), targetFeatures=features(samples(target));
  const palette=reference.map(features(reference));
  const lut=new Float64Array(stride**3*3);
  for (let r=0;r<stride;r++) for (let g=0;g<stride;g++) for (let b=0;b<stride;b++) {
    const p=targetFeatures(color(r*255/steps,g*255/steps,b*255/steps));
    const dest=((r*stride+g)*stride+b)*3;
    let sum=0;
    for (const q of palette) {
      const hueDistance=1-p.x*q.x-p.y*q.y;
      const highlight=Math.min(1,Math.max(0,(p.light-200)/40))*Math.max(0,1-2*p.sat);
      const distance=0.012+(1-highlight)*(1.5*(p.s-q.s)**2+4*(p.chroma-q.chroma)**2)+
        (1+12*highlight-0.94*Math.min(1,p.chroma)**2)*(p.l-q.l)**2+
        2*Math.min(p.sat,q.sat)*hueDistance;
      const weight=1/(distance**3);
      sum+=weight;
      lut[dest]+=weight*q.r; lut[dest+1]+=weight*q.g; lut[dest+2]+=weight*q.b;
    }
    for(let k=0;k<3;k++) lut[dest+k]=0.94*lut[dest+k]/sum+0.06*[p.r,p.g,p.b][k];
  }
  const output=Buffer.from(target.data);
  for (let off=0;off<output.length;off+=target.channels) {
    const x=target.data[off]*steps/255,y=target.data[off+1]*steps/255,z=target.data[off+2]*steps/255;
    const i=Math.min(steps-1,Math.floor(x)),j=Math.min(steps-1,Math.floor(y)),k=Math.min(steps-1,Math.floor(z));
    const dx=x-i,dy=y-j,dz=z-k;
    for(let c=0;c<3;c++) {
      let value=0;
      for(let a=0;a<2;a++) for(let b=0;b<2;b++) for(let d=0;d<2;d++)
        value+=(a?dx:1-dx)*(b?dy:1-dy)*(d?dz:1-dz)*lut[(((i+a)*stride+j+b)*stride+k+d)*3+c];
      output[off+c]=Math.round(value);
    }
  }
  return sharp(output,{raw:{width:target.width,height:target.height,channels:target.channels}}).png().toBuffer();
}
