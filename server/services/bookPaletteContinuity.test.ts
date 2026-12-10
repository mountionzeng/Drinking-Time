import sharp from "sharp";
import { expect,it } from "vitest";
import { readBookPalette,gradeToBookPalettes } from "./bookPaletteContinuity";

it("keeps one-level paper grain continuous when the midpoint and highlights are the same wash",async()=>{
  const values=[...Array(16).fill(28),...Array(42).fill(158),...Array(42).fill(159)];
  const bytes=await sharp(Buffer.from(values.flatMap(v=>[v,v,v])),{raw:{width:100,height:1,channels:3}}).png().toBuffer();
  const paper={tones:[[30,26,24],[94,86,78],[218,189,150]] as [number,number,number][],accent:undefined};
  const graded=await sharp(await gradeToBookPalettes([paper],bytes)).raw().toBuffer();
  for(let channel=0;channel<3;channel++){
    const middle=graded[16*3+channel], light=graded[58*3+channel];
    expect(Math.abs(light-middle)).toBeLessThanOrEqual(3);
    expect(middle).toBeGreaterThan(graded[channel]+65);
  }
  expect(graded[48]).toBeGreaterThan(graded[50]+10);
});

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
