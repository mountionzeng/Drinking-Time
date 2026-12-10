import sharp from "sharp";
import { creationRecord, ownedCreationStory } from "../repositories/textSourceLineage";
import { updateStoryBodyIfRevision } from "../repositories/stories";
import { getGeneratedImageById } from "../repositories/images";
import { listChapters } from "../repositories/chapters";
import { manuscriptRows } from "../repositories/bookWorkflow";
import { bookProductionChapters } from "../../shared/bookShotFormat";
import { readBookShotChapter } from "../../shared/bookShotDocument";
import { bookVideoShotId } from "../../shared/warehouseVideoSequence";
import { getStoryVideoAssets } from "./videoAssets";
import { bookShotPictures } from "./bookShotPictures";
import { readStoryImageBytes } from "./chatColorTransfer";
import { rgbToLab } from "./colorTransfer";

export async function measureBookExposure(bytes:Uint8Array):Promise<[number,number,number]> {
  const {data,info}=await sharp(bytes).rotate().resize({width:192,height:192,fit:"inside",withoutEnlargement:true})
    .toColourspace("srgb").ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const visible=rgbToLab(data,info.width,info.height,4).L.filter((_,i)=>data[i*4+3]>0).sort();
  if (!visible.length) throw Error("参考图没有可用的画面。");
  const percentile=(q:number)=>Math.round(visible[Math.floor(q*(visible.length-1))]);
  return [percentile(.1),percentile(.5),percentile(.9)];
}

type Scope={storyId:number;userId:number;chapterId:number;shotNo?:number;imageId?:number};
export async function exposureShotImage(input:Scope, allowVideoReference=false) {
  const chapters=await listChapters(input.storyId,input.userId,"all");
  const active=chapters.find(row=>row.id===input.chapterId && !row.blocks.manuscriptArchived);
  if (!active) throw Error("请打开要修改的分镜稿。");
  const ordered=bookProductionChapters(manuscriptRows(chapters,active.blocks.manuscriptKind ?? "storyboard"),active.id)
    .flatMap(ch=>readBookShotChapter(ch).shots);
  const firstNo=active.blocks.shotTextOrigin?.shotNo ?? 1;
  const catalog=await bookShotPictures(input);
  const matches=ordered.flatMap((s,i)=>{
    if (input.shotNo && input.shotNo!==i+firstNo) return [];
    const shot=catalog.find(row=>row.chapterId===s.chapterId && row.moduleId===s.moduleId);
    return shot && (!input.imageId || shot.choices.some(c=>c.id===input.imageId)) ? [{shot,shotNo:i+firstNo}] : [];
  });
  if (matches.length!==1) throw Error("请指定当前分镜稿里的镜号或图片编号。");
  const {shot,shotNo}=matches[0];
  const placed=shot.placements.map(p=>p.imageId).filter((id):id is number=>!!id);
  let imageId=input.imageId ?? (placed.length===1 ? placed[0] : undefined);
  if (!imageId && allowVideoReference) {
    const { body } = await ownedCreationStory(input);
    const key = shot.chapterId + ":" + shot.moduleId;
    const savedId = creationRecord(creationRecord(body.bookExposureReferences)[key]).imageId;
    imageId = shot.choices.find(choice => choice.id === savedId)?.id;
  }
  if (!imageId && allowVideoReference && !placed.length) {
    const stableShotId=await bookVideoShotId(shot.chapterId,shot.moduleId);
    const take=(await getStoryVideoAssets(input.storyId,input.userId)).find(t=>t.status==="available" && t.stableShotId===stableShotId && t.parameterSnapshot?.selectedBookImageIds);
    const ids=take?.parameterSnapshot?.selectedBookImageIds;
    if (Array.isArray(ids) && shot.choices.some(c=>c.id===ids[0])) imageId=Number(ids[0]);
  }
  imageId ??= shot.choices.length===1 ? shot.choices[0].id : undefined;
  if (!imageId) throw Error("这一镜有多张图，请点选要用的图或在消息里写图片 #编号。");
  return {shot,shotNo,imageId};
}

export async function confirmBookExposure(input:Scope) {
  const {shot,shotNo,imageId}=await exposureShotImage(input,true);
  const image=await getGeneratedImageById(imageId);
  if (!image || image.storyId!==input.storyId || image.userId!==input.userId)
    throw Error("请选择本故事这一镜中要沿用明暗的图。");
  const key=shot.chapterId+":"+shot.moduleId;
  const {body,revision}=await ownedCreationStory(input);
  const old=creationRecord(body.bookExposureReferences)[key];
  const levels=await measureBookExposure(await readStoryImageBytes(image));
  const value={imageId:image.id,levels};
  let current={body,revision};
  for(let i=0;i<5;i++){
    const refs=creationRecord(current.body.bookExposureReferences);
    if (JSON.stringify(refs[key])===JSON.stringify(value)) return {...value,shotNo};
    if (JSON.stringify(refs[key])!==JSON.stringify(old)) throw Error("这一镜的明暗已在别处更新，请核对最新参考。");
    if (await updateStoryBodyIfRevision({id:input.storyId,userId:input.userId,expectedRevision:current.revision,
      body:{...current.body,bookExposureReferences:{...refs,[key]:value},_revision:current.revision+1}})) return {...value,shotNo};
    current=await ownedCreationStory(input);
  }
  throw Error("书稿正在同步，请稍后再确认明暗。");
}
