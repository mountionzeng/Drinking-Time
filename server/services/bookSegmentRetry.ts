import { access } from "node:fs/promises";
import path from "node:path";
import type { VideoTake } from "../../drizzle/schema";
import { reviewedSegmentModel } from "../../shared/bookMotionModels";
import { warehouseVideoSequenceInput, type WarehouseVideoSequenceInput } from "../../shared/warehouseVideoSequence";
import { getVideoTakeById } from "../repositories/videos";
import { jsonRecord } from "../repositories/storyValues";
import { localVideoDir } from "./videoMedia";

export type RetainedBookSegment = {takeId:number; parentId:number; index:number};
export type BookSegmentRetry = {
  parentId:number; failedId:number; failedPrompt:string; secondFailedPrompt?:string; retained?:RetainedBookSegment;
  useCurrentDirection?: boolean;
  seconds:number[]; checksums:string[]; root?:string; edit?:NonNullable<WarehouseVideoSequenceInput["bookCut"]>["edit"];
};

/** A replacement sequence may reference exactly one successful child of an older order. */
export function ownsBookSegment(parent:VideoTake,child:VideoTake,index:number) {
  if (child.userId !== parent.userId || child.storyId !== parent.storyId || child.stableShotId !== parent.stableShotId) return false;
  const owner = jsonRecord(child.parameterSnapshot).sequenceParentTakeId;
  if (owner === parent.id) return true;
  const retained = jsonRecord(jsonRecord(parent.parameterSnapshot).retainedSegment);
  return child.status === "available" && child.id === retained.takeId && index === retained.index && owner === retained.parentId;
}

export async function failedBookSegment(take:VideoTake,userId:number) {
  const parentId = jsonRecord(take.parameterSnapshot).sequenceParentTakeId;
  const parent = typeof parentId === "number" ? await getVideoTakeById(parentId,userId) : take;
  if (!parent || parent.userId!==userId || parent.storyId!==take.storyId || parent.stableShotId!==take.stableShotId || parent.status!=="failed")
    throw Error("请等整镜的分段回执全部返回，再核对补渲染。");
  const meta=jsonRecord(parent.parameterSnapshot);
  const cut=jsonRecord(meta.bookCut);
  const {childTakeIds,imageIds,segmentDurations,frameSnapshots}=meta;
  if (meta.kind!=="warehouse-image-sequence" || !cut.fromSelection || cut.onlySegment || meta.frameTransitions ||
      !Array.isArray(childTakeIds) || childTakeIds.length!==2 || new Set(childTakeIds).size!==2 ||
      !Array.isArray(imageIds) || imageIds.length!==2 || !Array.isArray(segmentDurations) || segmentDurations.length!==2 ||
      !Array.isArray(frameSnapshots) || frameSnapshots.length!==2)
    throw Error("这笔订单缺少完整的双图分段记录。");
  const children=await Promise.all(childTakeIds.map((id:number)=>getVideoTakeById(id,userId)));
  if (children.some((child,i)=>!child || !ownsBookSegment(parent,child,i) || child.sourceImageId!==imageIds[i] ||
      frameSnapshots[i]?.id!==imageIds[i] || !frameSnapshots[i]?.checksum))
    throw Error("原订单与分段来源无法对应。");
  const failures = children.filter((child): child is VideoTake => child?.status === "failed");
  const failed = failures[0];
  if (!failed || (take.id !== parent.id && !failures.some(child => child.id === take.id)) ||
      failures.some(child => !child.prompt.trim() || child.durationSec !== segmentDurations[children.indexOf(child)] ||
        !reviewedSegmentModel(child))) throw Error("原分段尚未确认生成失败，请先核对回执。");
  const profile=reviewedSegmentModel(failed);
  if (!profile || failures.some(child => reviewedSegmentModel(child) !== profile)) throw Error("这些分段需要分别核对备用模型。");
  const index = children.indexOf(failed);
  const kept = children[1-index];
  let retained: RetainedBookSegment | undefined;
  if (failures.length === 1) {
    if (kept?.status !== "available" || !kept.videoKey || path.basename(kept.videoKey) !== kept.videoKey)
      throw Error("请先核对另一段的原任务回执。");
    await access(path.join(localVideoDir(),kept.videoKey)).catch(()=>{throw Error("已完成分段的本地文件不可用。");});
    retained = {takeId:kept.id,parentId:Number(jsonRecord(kept.parameterSnapshot).sequenceParentTakeId),index:1-index};
  }
  const edit=warehouseVideoSequenceInput.shape.bookCut.unwrap().shape.edit.parse(cut.edit);
  const retry:BookSegmentRetry={parentId:parent.id,failedId:failed.id,failedPrompt:failed.prompt,edit,
    retained, ...(failures[1] && {secondFailedPrompt:failures[1].prompt}),
    seconds:segmentDurations,checksums:frameSnapshots.map(f=>f.checksum),
    root:typeof meta.bookPlanRoot==="string" ? meta.bookPlanRoot : undefined};
  return {parent,failed,profile,imageIds,part:retained ? (index===0 ? 1 : 2) as 1|2 : undefined,cut,retry};
}
