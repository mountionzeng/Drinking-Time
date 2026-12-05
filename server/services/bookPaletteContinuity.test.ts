import sharp from "sharp";
import { expect,it } from "vitest";
import { readBookPalette,gradeToBookPalettes } from "./bookPaletteContinuity";

it("maps the same source pixels in place, with equal weight for differently sized references",async()=>{
  const png=(pixels:number[][])=>sharp(Buffer.from(pixels.flat()),{raw:{width:pixels.length,height:1,channels:4}}).png().toBuffer();
  const refA=await readBookPalette(await png(Array.from({length:100},()=>[70,20,16,255])));
  const refB=await readBookPalette(await png([[110,40,30,255]]));
  const pixels=[[212,93,27,255],[21,19,18,255],[212,93,27,125],[235,211,152,255],[19,20,22,0]];
  const render=async(rows:number[][])=>{
    const {data,info}=await sharp(await gradeToBookPalettes([refA,refB],await png(rows))).raw().toBuffer({resolveWithObject:true});
    expect(info).toMatchObject({width:rows.length,height:1,channels:4});
    return rows.map((_,i)=>Array.from(data.subarray(i*4,i*4+4)));
  };
  const result=await render(pixels);
  expect(result[0]).toEqual([90,30,23,255]);
  expect(result[2]).toEqual([90,30,23,125]);
  expect(result[4]).toEqual(pixels[4]);
  expect(await render([...pixels].reverse())).toEqual([...result].reverse());
});
