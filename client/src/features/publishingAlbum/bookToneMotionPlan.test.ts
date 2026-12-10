import { expect, it, vi } from "vitest";
import { bookVideoShotId } from "@shared/warehouseVideoSequence";
import { prepareBookToneMotion } from "./bookToneMotionPlan";

it("grades the located slot, keeps only a compatible opening, and won't place a late result in another book", async () => {
  const stableShotId=await bookVideoShotId(21,"shot");
  const choices=[{id:40,url:"/40",sourceModuleIds:["first"]},{id:41,url:"/41",sourceModuleIds:["last"]}];
  const shot={chapterId:21,moduleId:"shot",revision:4,choices,placements:[],plan:[
    {number:1,moduleId:"first",url:"/40"},{number:2,moduleId:"last",url:null}]};
  const original={id:70,stableShotId,status:"available",durationSec:11,
    parameterSnapshot:{bookCutSecond:5,selectedBookImageIds:[40,41]}};
  const place=vi.fn().mockResolvedValue({version:5});
  const transfer=vi.fn().mockResolvedValue({results:[{status:"ok",imageId:42,imageUrl:"/42"}]});
  const client={chapters:{shotPictures:{query:async()=>[shot]},editShotPlacement:{mutate:place}},
    warehouseVideoSequence:{planBookSelection:{query:async()=>({input:{segmentSeconds:5,bookCut:{durationSec:11}}})}},
    storyAgent:{storyVideoAssets:{query:async()=>[original,{...original,id:71,parameterSnapshot:{...original.parameterSnapshot,bookCutSecond:6}},
      {...original,id:72,parameterSnapshot:{...original.parameterSnapshot,selectedBookImageIds:[55,41]}}]},transferImageColor:{mutate:transfer}}};
  const utils={client} as unknown as Parameters<typeof prepareBookToneMotion>[0];
  const input={storyId:3,accountId:2,imageId:41,tone:"后段按开场调色",cards:new Map(),current:()=>true};
  vi.stubGlobal("window",new EventTarget());
  try {
    const result=await prepareBookToneMotion(utils,input);
    expect(result).toMatchObject({reference:40,target:41,result:42,base:70});
    expect(transfer).toHaveBeenCalledWith(expect.objectContaining({source:{imageId:40},targets:[{imageId:41}],matchTone:"continuity"}));
    expect(place).toHaveBeenCalledWith(expect.objectContaining({expectedVersion:4,action:{kind:"assign",number:2,shotNo:1,pictureModuleId:"last",imageId:42}}));
    const current=vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    expect(await prepareBookToneMotion(utils,{...input,current})).toBeUndefined();
    await expect(prepareBookToneMotion(utils,{...input,imageId:100})).rejects.toThrow("点选");
    expect(place).toHaveBeenCalledTimes(1);
    expect(transfer).toHaveBeenCalledTimes(2);
  } finally {vi.unstubAllGlobals();}
});
