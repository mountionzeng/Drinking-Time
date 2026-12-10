import { expect, it } from "vitest";
import sharp from "sharp";
import { bookMjSketchTones, bookSupportSketch, bookSupportSketchSvg } from "./bookSupportSketch";

const receiving = {cargo:"药箱",instrument:"吊带",support:{handCount:2 as const,singleReceiver:true,focus:"load" as const}};
it("separates the batch, confirmed wall and adopted MJ paper from each other", async()=>{
  const scene={...receiving,cargo:"画轴",support:{...receiving.support,quantity:"第一批",backdrop:"墙面"}};
  const sketch=bookSupportSketch(scene,"1:1",{masonry:true})!;
  expect(sketch).toMatchObject({grouped:true,masonry:true,shape:"long"});
  expect(bookSupportSketch({...scene,support:{...scene.support,quantity:"一根"}},"1:1")?.grouped).toBeUndefined();
  expect(bookSupportSketch(scene,"1:1")?.masonry).toBeUndefined();
  const toned=bookMjSketchTones(sketch,"#362920 / #755847 / #dfbb99")!;
  const sample=async(plan:typeof sketch)=>sharp(Buffer.from(bookSupportSketchSvg(plan))).removeAlpha().raw().toBuffer();
  const [pixels,neutral]=await Promise.all([sample(toned),sample(sketch)]);
  const paper=(720*12+12)*3;
  expect([...pixels.subarray(paper,paper+3)]).toEqual([223,187,153]);
  expect([...neutral.subarray(paper,paper+3)]).toEqual([238,234,225]);
  expect(bookMjSketchTones(sketch,"invalid")).toBe(sketch);
});
it("draws only a grounded two-handed scene and respects a chosen composition or a change of action", () => {
  expect(bookSupportSketch(receiving,"1:1")).toMatchObject({focus:"load",shape:"box",ratio:"1:1"});
  expect(bookSupportSketch(undefined,"1:1")).toBeUndefined();
  expect(bookSupportSketch({...receiving,support:{...receiving.support,handCount:1}},"1:1")).toBeUndefined();
  expect(bookSupportSketch({...receiving,support:{...receiving.support,singleReceiver:false}},"1:1")).toBeUndefined();
  expect(bookSupportSketch(receiving,"1:1",{explicitLayout:true})).toBeUndefined();
  expect(bookSupportSketch(receiving,"1:1",{adjustment:"再加一人"})).toBeUndefined();
  expect(bookSupportSketch(receiving,"1:1",{adjustment:"只调亮一点"})).toBeDefined();
  expect(bookSupportSketch(receiving,"1:1",{framing:"俯拍"})).toBeUndefined();
  expect(bookSupportSketch({...receiving,instrument:"升降平台"},"1:1")).toBeUndefined();
  expect(bookSupportSketch({...receiving,instrument:"两条绳子"},"1:1")).toBeUndefined();
  expect(bookSupportSketch({...receiving,support:{...receiving.support,quantity:"两只"}},"1:1")).toBeUndefined();
  expect(bookSupportSketch({...receiving,instrument:"绳子"},"1:1",{source:"画面右侧的接应者"})).toMatchObject({mirror:true});
});
it("renders different crops for the hands insert and the receiving figure, at the written ratio",async()=>{
  for(const ratio of ["1:1","16:9","9:16"] as const){
    const a=bookSupportSketch(receiving,ratio)!;
    const b=bookSupportSketch({...receiving,support:{...receiving.support,focus:"hands"}},ratio)!;
    const outputs=await Promise.all([a,b].map(plan=>sharp(Buffer.from(bookSupportSketchSvg(plan))).png().toBuffer({resolveWithObject:true})));
    const [w,h]=ratio.split(":").map(Number);
    expect(outputs[0].info.width / outputs[0].info.height).toBeCloseTo(w/h,2);
    expect(outputs[0].data.equals(outputs[1].data)).toBe(false);
  }
});
