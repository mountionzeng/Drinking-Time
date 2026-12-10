import { create } from "zustand";
import type { PictureShot } from "./ShotPictureVersions";
import { displayedBookFrame } from "./bookVideoFrames";
import { pictureSlot } from "../storyAgent/twoImageChat";

type Catalog = readonly PictureShot[];
export type BookPictureLocation = {chapterId:number; moduleId:string; shotId:string; shotNo:number; number:number};

function location(shots: Catalog, shotIndex: number, slot: NonNullable<PictureShot["plan"]>[number]) {
  const shot = shots[shotIndex];
  return {chapterId:shot.chapterId, moduleId:slot.moduleId, shotId:shot.moduleId, shotNo:shotIndex+1, number:slot.number};
}

export function locateBookImage(shots: Catalog, imageId?: number) {
  const match = imageId && pictureSlot(imageId, shots);
  if (!match) return;
  for (const [index, shot] of shots.entries()) {
    const slot = shot.chapterId === match.chapterId && shot.plan?.find(p => p.moduleId === match.moduleId);
    if (slot) return location(shots, index, slot);
  }
}

export function nextBookPicture(shots: Catalog, from: BookPictureLocation, unit: "picture" | "shot") {
  for (let i = from.shotNo - (unit === "picture" ? 1 : 0); i < shots.length; i++) {
    const shot = shots[i];
    const slot = [...(shot.plan ?? [])].sort((a,b) => a.number-b.number)
      .find(p => i+1 > from.shotNo || p.number > from.number);
    if (!slot) {
      if (i+1 > from.shotNo) return {shotNo:i+1, chapterId:shot.chapterId, shotId:shot.moduleId};
      continue;
    }
    const {displayed} = displayedBookFrame(shot, slot.partIds ?? [slot.moduleId], slot.url);
    return {shotNo:i+1, chapterId:shot.chapterId, shotId:shot.moduleId, at:location(shots,i,slot), image:displayed};
  }
}

export function nextBookPictureRequest(text: string) {
  const words = text.trim().replace(/^(?:(?:这|第一)张(?:图|图片)?(?:我(?:很)?)?(?:满意了?|不错|可以了?)|(?:我很|我)?满意了?|好(?:的)?)[，,。！!\s]+/u,"");
  const m = /^(?:(?:我想|请|帮我|我们|咱们|继续|接着|开始|做|制作|看|推进到|进入)\s*)*下(?:一|个)?(?:个)?(镜头|镜|张|幅)(?:图片|画面|图)?[吧。！!\s]*$/u.exec(words);
  return m ? (m[1].startsWith("镜") ? "shot" : "picture") : undefined;
}

export function bookPictureLabel(at: BookPictureLocation) {
  return `第 ${String(at.shotNo).padStart(2,"0")} 镜 · 第 ${at.number} 张`;
}

export const useBookPictureFocus = create<{at: (BookPictureLocation & {storyId:number;epoch:number;versionId?:string;reading?:string}) | null}>(() => ({at:null}));
