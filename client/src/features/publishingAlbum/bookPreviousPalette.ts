import { parseSmallNumber } from "@shared/colorTransferIntent";
import type { ChatMessage } from "../storyAgent/types";
import type { PictureShot } from "./ShotPictureVersions";
import { displayedBookFrame } from "./bookVideoFrames";
import { locateBookImage } from "./bookPictureNavigation";
import { pictureChosenEvent } from "./ShotPictureVersions";
import type { trpc } from "@/lib/trpc";

/** Recognize a whole-picture colour match before the image editor offers a redraw. */
export function previousPaletteRequest(text:string) {
  const words=text.replace(/\s+/gu,"");
  if (!/(?:颜色|色彩|配色|色调|冷暖|调色)/u.test(words) || /[？?]|(?:吗|么)[。！!]?$/u.test(words) ||
      /(?:能不能|是否|要不要|只讨论|(?:先别|先不要|不要|别|不用|不想|不需要)(?:再)?(?:调色|调颜色|改色|改这张|改图|把这张|跟前|和前|像前|参考前|统一|匹配))/u.test(words)) return;
  const previous=/(?:前面|之前|前边|上面|前|上)(?:的)?(几|[一二两三四五六七八九十\d]+)?[张幅](?:画面|图片|图像|照片|图)?/u.exec(words);
  if(!previous || !/(?:一致|一样|统一|相同|对齐|匹配|参考|参照|调成|调到|调对|按|根据|沿用|跟随|套用)/u.test(words)) return;
  // A colour match is only sufficient when every requested change concerns the overall palette.
  const parts="(?:人物|构图|背景|动作|位置|衣服|内容|线条|画面)";
  const kept=parts+"(?:(?:和|、|与)"+parts+")*";
  const changes=words.replace(new RegExp(kept+"(?:都)?(?:保持)?不(?:动|改|变)","gu"),"")
    .replace(new RegExp("(?:别|不用|不要|无需)(?:再)?(?:改动?|动|重画|重绘)"+kept,"gu"),"")
    .replace(/(?:不用|不要|无需|别)(?:AI|重画|重绘|重新生成)/giu,"");
  if(/(?:人物|衣服|天空|墙面|旗子|背景|局部|选区|区域|动作|姿势|构图|裁剪|加上|添加|增加|加一|去掉|删掉|移除|替换|重画|重绘|视频|镜头运动|走进|退出来|移到|然后.{1,8}(?:走|抬|进门|移动|生成))/u.test(changes) ||
    /(?:把|将)(?:前面|之前|前边|上面|前|上)(?:的)?(?:几|[一二两三四五六七八九十\d]+)?[张幅](?![^，。]{0,12}(?:用到|用在|套到|套在|应用到))/u.test(words) ||
    /(?:和|跟|像|参考|照着)(?:这张|这幅|当前)/u.test(words)) return;
  const explicit=previous[1] && previous[1]!=="几" ? parseSmallNumber(previous[1]) : undefined;
  return {count:explicit ?? (previous[0]==="上张" ? 1 : 3),exact:explicit!=null};
}

type Focus={imageId?:number;imageUrl?:string;chapterId?:number;blockId?:string};
export function precedingBookFrames(shots:PictureShot[],focus:Focus,request:{count:number;exact:boolean},receipt?:ChatMessage) {
  let {imageId,chapterId,blockId}=focus;
  if(!imageId && !focus.imageUrl && !blockId && receipt?.role==="assistant") {
    const saved=/^book-action:\d+:inserted:(\d+):([^:]+):/u.exec(receipt.id);
    if(saved) {chapterId=Number(saved[1]);blockId=saved[2];}
    else {
      const next=/^图片已插入稿件。接下来可以打开第\s*(\d+)\s*镜/u.exec(receipt.content);
      const prior=next && shots[Number(next[1])-2];
      if(prior && prior.placements.length===1) {chapterId=prior.chapterId;blockId=prior.placements[0].blockId;}
    }
  }
  const owner=blockId ? shots.find(s=>s.chapterId===chapterId && s.placements.some(p=>p.blockId===blockId)) : undefined;
  const location=owner?.placements.find(p=>p.blockId===blockId);
  if(location && focus.imageUrl && location.url!==focus.imageUrl) throw Error("这处画面已经变化，请重新点选原图。");
  if(location) imageId=location.imageId ?? undefined;
  if(!imageId && focus.imageUrl) imageId=shots.flatMap(s=>s.choices).find(c=>c.url===focus.imageUrl)?.id;
  const bound=location && owner?.plan?.filter(s=>s.url===location.url);
  const at=owner && bound?.length===1 ? {shotNo:shots.indexOf(owner)+1,number:bound[0].number,moduleId:bound[0].moduleId,chapterId:owner.chapterId,shotId:owner.moduleId} :
    locateBookImage(shots,imageId);
  if(!at || !imageId || (chapterId && chapterId!==at.chapterId)) throw Error("请点一下要调色的原图，再发这句话。");
  if(request.count<1 || request.count>8) throw Error("一次可以参考前面 1 到 8 张画面。");
  const shot=shots[at.shotNo-1],slot=shot.plan!.find(s=>s.moduleId===at.moduleId)!;
  const target=shot.choices.find(c=>c.id===imageId)!;
  const refs:number[]=[];
  for(let index=at.shotNo-1; index>=0 && refs.length<request.count;index--) {
    const previous=shots[index];
    if(previous.chapterId!==shot.chapterId) break;
    for(const s of [...previous.plan??[]].sort((a,b)=>b.number-a.number)) {
      if(index===at.shotNo-1 && s.number>=slot.number) continue;
      const pic=displayedBookFrame(previous,s.partIds??[s.moduleId],s.url).displayed;
      if(pic && pic.id!==imageId && !refs.includes(pic.id)) refs.push(pic.id);
      if(refs.length===request.count) break;
    }
  }
  if(!refs.length || request.exact && refs.length<request.count)
    throw Error(`这一幅之前有 ${refs.length} 张可用画面。请先选一张参考图，或调整参考张数。`);
  return {at,shot,slot,target,refs:refs.reverse()};
}

export async function matchPreviousBookColors(utils:ReturnType<typeof trpc.useUtils>,scope:{storyId:number;accountId:number},
  focus:Focus,request:NonNullable<ReturnType<typeof previousPaletteRequest>>,words:string,current:()=>boolean,receipt?:ChatMessage) {
  const shots=await utils.client.chapters.shotPictures.query(scope);
  const {at,shot,slot,target,refs}=precedingBookFrames(shots,focus,request,receipt);
  if(!current()) return;
  const transfer=await utils.client.storyAgent.transferImageColor.mutate({storyId:scope.storyId,requestId:crypto.randomUUID(),
    source:{imageId:refs[0]},referenceImageIds:refs,targets:[{imageId:target.id}],instruction:words.slice(0,500),bookCandidate:true,matchTone:"continuity"});
  const result=transfer.results[0];
  if(result?.status!=="ok") throw Error(result?.error ?? "调色未完成。");
  if(!current()) return;
  const placed=slot.url===target.url;
  if(placed && result.imageId!==target.id) {
    const {version}=await utils.client.chapters.editShotPlacement.mutate({...scope,chapterId:at.chapterId,moduleId:shot.moduleId,expectedVersion:shot.revision,
      action:{kind:"assign",keepFraming:true,shotNo:at.shotNo,number:slot.number,pictureModuleId:slot.moduleId,imageId:result.imageId}});
    window.dispatchEvent(new CustomEvent(pictureChosenEvent,{detail:{...scope,chapterId:at.chapterId,version}}));
  }
  return {result,refs,target,at,placed};
}
