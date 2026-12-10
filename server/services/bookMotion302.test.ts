import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ENV } from "../_core/env";
import { bookMotionModels, bookMotionCost, type BookMotionProfile } from "../../shared/bookMotionModels";
import { bookMotionPayload, refreshBookSegment, submitBookMotion302 } from "./bookMotion302";

const input={prompt:"镜头缓缓横移，演员转头。",sourceImage:"data:image/png;base64,abc",durationSec:4};
const savedKey=ENV.api302Key;
beforeEach(()=>{ENV.api302Key="test-key";});
afterEach(()=>{ENV.api302Key=savedKey;});

it.each(["video.seedance-pro-fast","video.wan-fast"] as const)("submits one %s trial, preserves the original image and saves no inline bytes",async id=>{
  const fetcher=vi.fn<typeof fetch>().mockResolvedValue(Response.json({code:200,data:{id:"original-01"}}));
  const result=await submitBookMotion302(id,input,fetcher);
  expect(result).toMatchObject({status:"ok",taskId:"original-01"});
  expect(fetcher).toHaveBeenCalledTimes(1);
  const body=String(fetcher.mock.calls[0][1]?.body);
  expect(body).toContain(input.sourceImage);
  expect(body).toContain(input.prompt);
  expect(JSON.stringify(result)).not.toContain(input.sourceImage);
});

it("quotes the emitted square resolution and four seconds per shot",()=>{
  expect(bookMotionPayload("video.seedance-pro-fast",input)).toMatchObject({resolution:"480p",ratio:"1:1",duration:4});
  expect(bookMotionPayload("video.wan-fast",input)).toMatchObject({resolution:"480p",num_frames:81,frames_per_second:20});
  expect(bookMotionCost("video.seedance-pro-fast",4)).toBe(0.16);
  expect(bookMotionCost("video.wan-fast",4)).toBe(0.34);
});

it.each([
  ["video.seedance-pro-fast",{status:"succeeded",content:{video_url:"https://file.302.ai/test.mp4"}}],
  ["video.wan-fast",{data:{status:"succeeded",output:"https://file.302.ai/test.mp4"}}],
] as const)("reads %s results from the frozen original route",async (profile,body)=>{
  const fetcher=vi.fn<typeof fetch>().mockResolvedValue(Response.json(body));
  const pollPath=bookMotionModels[profile as BookMotionProfile].pollPath;
  const result=await refreshBookSegment("original-01",{baseUrl:"https://api.302.ai",pollPath},fetcher);
  expect(result).toMatchObject({status:"available",videoUrl:"https://file.302.ai/test.mp4"});
  expect(fetcher).toHaveBeenCalledWith(new URL(pollPath.replace("{taskId}","original-01"),"https://api.302.ai"),expect.objectContaining({method:"GET"}));
});
