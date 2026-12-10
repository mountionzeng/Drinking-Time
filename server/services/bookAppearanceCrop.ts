import sharp from "sharp";
import { locateLocalObjects } from "./localFrameRegions";

export type BookAppearanceRole = "masonry" | "clothing" | { prop: string };

/** Only automatic matches whose declared job is surface appearance qualify.
 * An explicitly selected scene or character reference keeps its own provider role. */
export function handoffAppearanceRole(ref: { autoUse?: unknown; use: string }): BookAppearanceRole | undefined {
  if (ref.autoUse === "outfit") return "clothing";
  if (ref.autoUse === "scene" && /砖石|砖面|砖墙/u.test(ref.use)) return "masonry";
}

export async function bookAppearanceCrop(bytes: Buffer, role: BookAppearanceRole, scope: string) {
  const read = sharp(bytes, {limitInputPixels:80_000_000});
  const {width, height} = (await read.metadata()).autoOrient;
  if (typeof role === "object") {
    const [regions] = await locateLocalObjects(bytes, [role.prop], scope);
    // Multiple separated detections do not establish which instance is the recurring prop.
    if (regions.length !== 1) return;
    const [l, t, r, b] = regions[0];
    if (Math.min((r - l) * width, (b - t) * height) < 16) return;
    const pad = Math.max(8, Math.round(Math.min(width, height) * 0.04));
    const left = Math.max(0, Math.floor(l * width) - pad);
    const top = Math.max(0, Math.floor(t * height) - pad);
    const right = Math.min(width, Math.ceil(r * width) + pad);
    const bottom = Math.min(height, Math.ceil(b * height) + pad);
    return read.rotate().extract({ left, top, width: right - left, height: bottom - top }).png().toBuffer();
  }
  const prompts = role === "masonry" ? ["brick wall","person"] : ["clothing","face","hand"];
  const [regions,...excluded] = await locateLocalObjects(bytes, prompts, scope);
  // Work inside one detected surface. Keep people out of masonry and faces/hands out of fabric.
  for (const [l,t,r,b] of regions) {
    const largest = Math.min((r-l)*width*0.7,(b-t)*height*0.7,Math.min(width,height)*0.32);
    if (largest < 24) continue;
    for (const scale of [1, 0.5]) {
      const side = Math.max(24, Math.floor(largest * scale));
      for (const x of [0.5,0,1]) for (const y of [0.5,0,1]) {
        const left = Math.max(0,Math.round(l*width+((r-l)*width-side)*x));
        const top = Math.max(0,Math.round(t*height+((b-t)*height-side)*y));
        if (excluded.flat().some(([x1,y1,x2,y2]) => left < x2*width && left+side > x1*width && top < y2*height && top+side > y1*height)) continue;
        return read.rotate().extract({left,top,width:side,height:side}).resize({width:384,withoutEnlargement:true}).png().toBuffer();
      }
    }
  }
}
