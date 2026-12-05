import type { trpc } from "@/lib/trpc";
import type { PictureShot } from "./ShotPictureVersions";
import { bookVideoShotId } from "@shared/warehouseVideoSequence";
import { displayedBookFrame } from "./bookVideoFrames";
import { locateBookImage } from "./bookPictureNavigation";
import { bookToneEditReplyId, type BookVideoCard } from "./bookVideoChanges";
import { pictureChosenEvent } from "./ShotPictureVersions";

type Input = {
  storyId:number; accountId:number; imageId?:number; shotNo?:number; tone:string;
  cards:ReadonlyMap<string,BookVideoCard>; current():boolean;
};

export async function prepareBookToneMotion(utils: ReturnType<typeof trpc.useUtils>, input: Input) {
  const {storyId,accountId} = input;
  const shots = await utils.client.chapters.shotPictures.query({storyId,accountId});
  const at = locateBookImage(shots,input.imageId);
  const shotNo = input.shotNo ?? at?.shotNo;
  const shot = shotNo ? shots[shotNo-1] : undefined;
  if (!shot || !shotNo || shot.plan?.length!==2 || (input.imageId && !at) || (at && at.shotNo!==shotNo))
    throw Error("请点选要修改的双图镜头里的画面，再发送这句话。");
  const stableShotId = await bookVideoShotId(shot.chapterId,shot.moduleId);
  const card = [...input.cards.values()].reverse().find(item =>
    item.source.stableShotId===stableShotId || (!item.source.stableShotId &&
      item.source.imageIds.every(id=>shot.choices.some(choice=>choice.id===id))));
  const takes = await utils.client.storyAgent.storyVideoAssets.query({storyId});
  const candidates = takes.filter(t=>t.stableShotId===stableShotId && ["available","processing","submitted"].includes(t.status) &&
    Array.isArray(t.parameterSnapshot?.selectedBookImageIds) && t.parameterSnapshot.selectedBookImageIds.length===2)
    .sort((a,b)=>Number(b.isTimelineSelected)-Number(a.isTimelineSelected) || b.id-a.id);
  const movieIds = candidates[0]?.parameterSnapshot?.selectedBookImageIds;
  function frameId(slot: NonNullable<PictureShot["plan"]>[number]) {
    if (at?.number===slot.number && input.imageId) return input.imageId;
    const current = displayedBookFrame(shot,slot.partIds ?? [slot.moduleId],slot.url).displayed;
    if (slot.url || current) return current?.id;
    const id = card?.source.imageIds.find(id=>locateBookImage(shots,id)?.number===slot.number)
      ?? (Array.isArray(movieIds) ? Number(movieIds[slot.number-1]) : undefined);
    return id;
  }
  const slots = [...shot.plan].sort((a,b)=>a.number-b.number);
  const reference = frameId(slots[0]), target = frameId(slots[1]);
  if (!target || !reference || target===reference) throw Error("本镜还缺可用的开场图或后段图。");
  // Validate membership and the cut before creating even the free image.
  const plan = await utils.client.warehouseVideoSequence.planBookSelection.query({storyId,stableShotId,imageIds:[reference,target]});
  const take = candidates.find(t => {
    const meta = t.parameterSnapshot;
    return Array.isArray(meta?.selectedBookImageIds) && meta.selectedBookImageIds[0]===reference &&
      meta.bookCutSecond===plan.input.segmentSeconds && t.durationSec===plan.input.bookCut?.durationSec;
  });
  if (!input.current()) return;
  const previousTone=card?.tone;
  let graded = previousTone?.reference===reference && previousTone.result===target ? target : undefined;
  let imageUrl=graded && shot.choices.find(c=>c.id===graded)?.url;
  if (graded===undefined) {
    const transfer = await utils.client.storyAgent.transferImageColor.mutate({
      storyId, requestId:`book-tone-continuity-${reference}-${target}`, source:{imageId:reference}, targets:[{imageId:target}],
      instruction:input.tone.slice(0,500),bookCandidate:true,matchTone:"continuity",
    });
    const version = transfer.results[0];
    if (version?.status!=="ok") throw Error(version?.error ?? "后段图的调色未完成。");
    graded = version.imageId;
    imageUrl = version.imageUrl;
  }
  const result = graded;
  if (!input.current()) return;
  const targetSlot = slots[1];
  if (!shot.placements.some(p=>p.imageId===result && p.url===targetSlot.url)) {
    const {version}=await utils.client.chapters.editShotPlacement.mutate({accountId,storyId,chapterId:shot.chapterId,
      moduleId:shot.moduleId,expectedVersion:shot.revision,action:{kind:"assign",number:targetSlot.number,
        shotNo,pictureModuleId:targetSlot.moduleId,imageId:result}});
    window.dispatchEvent(new CustomEvent(pictureChosenEvent,{detail:{accountId,storyId,chapterId:shot.chapterId,version}}));
  }
  const base = take?.id;
  const root = card?.root ?? crypto.randomUUID();
  return {shotNo,reference,target,result,imageUrl,base,
    replyId:(userId:string)=>bookToneEditReplyId(root,stableShotId,reference,target,result,base,userId)};
}
