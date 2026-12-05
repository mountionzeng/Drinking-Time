import {expect,it} from "vitest";
import {previousPaletteRequest,precedingBookFrames} from "./bookPreviousPalette";
import type {PictureShot} from "./ShotPictureVersions";
const request={count:3,exact:false};
it("routes deictic colour requests locally and leaves action, redraw and region edits to their own flows",()=>{
  for(const text of ["这张图挺好，但是他需要和前面的几张图保持一样的颜色","根据前面几张图的颜色把这张图的颜色给调对就好了",
    "人物和构图不变，把这张图的色调和前几张统一","不用AI，按前几张调色"]) expect(previousPaletteRequest(text)).toEqual(request);
  expect(previousPaletteRequest("按前两张调色")).toEqual({count:2,exact:true});
  for(const text of ["前几张的颜色和这张一样吗","不要把这张图调到跟前几张的颜色一样","把前面三张调成这张的颜色",
    "跟前几张一样的颜色，再加一个人","把人物换掉，颜色跟前几张一致","只让旗子的颜色和前几张一致","颜色要跟前几张一样，然后他们走进屋里"]) expect(previousPaletteRequest(text)).toBeUndefined();
});

it("uses the actual placed original and preceding displayed pictures in reading order, including after insertion",()=>{
  const make=(chapterId:number, moduleId:string,ids:number[]):PictureShot => ({
    chapterId,moduleId,title:"",revision:3,pageUrl:"",currentUrl:"",hasVideo:false,picture:"",timelineVersion:undefined,videoShotId:undefined,durationFrames:30,
    choices:ids.map(id=>({id,name:"#"+id,url:"/"+id,status:"page",sourceModuleIds:["slot-"+id]})),
    placements:ids.map(id=>({imageId:id,url:"/"+id,blockId:"block-"+id,name:"",atFrame:undefined,authoredAtFrame:undefined})),
    plan:ids.map((id,i)=>({number:i+1,moduleId:"slot-"+id,url:"/"+id,adopted:true,hasCandidates:true}))});
  const rows=[make(1,"other",[90]),make(2,"first",[11,12]),make(2,"middle",[13]),make(2,"last",[14,15])];
  rows[3].choices.unshift({...rows[3].choices[0],id:300,url:"/300",status:"candidate"});
  const reply={role:"assistant" as const,id:"book-action:1:inserted:2:block-14:abc",content:"图片已插入稿件。",timestamp:10};
  expect(precedingBookFrames(rows,{},request,reply)).toMatchObject({target:{id:14},refs:[11,12,13]});
  expect(precedingBookFrames(rows,{imageId:15},request,reply)).toMatchObject({target:{id:15},refs:[12,13,14]});
  expect(()=>precedingBookFrames(rows,{chapterId:2,blockId:"block-14",imageUrl:"/300"},request)).toThrow("已经变化");
  expect(()=>precedingBookFrames(rows,{imageId:12},{count:3,exact:true})).toThrow("1 张");
});
