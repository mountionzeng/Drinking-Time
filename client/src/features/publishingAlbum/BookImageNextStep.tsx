import { useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { useStorySpine, storySpineStore } from "@/features/storyAgent/spine/storySpine";
import { useUiText } from "@/features/uiLanguage/UiLanguage";

export type ReadyBookImage = {imageId?:number;imageUrl:string};
type Offer = {storyId:number;accountId:number|null;epoch:number;images:ReadyBookImage[]};
const visibleOffers = new Set<Offer>();

export function currentBookImageOffer(storyId:number) {
  const now = storySpineStore.getState();
  return [...visibleOffers].findLast(offer => offer.storyId === storyId && now.activeStoryId === storyId &&
    offer.accountId === now.accountId && offer.epoch === now.storyScopeEpoch);
}

export function bookImageNextReply(text:string) {
  const words=text.trim().replace(/^(?:这张(?:图|图片)?(?:不错|可以了?|很好)|(?:我很|我)?满意(?:了)?|好的?|OK)[，,。！!\s]+/iu,"").replace(/[吧。！!\s]+$/u,"");
  if (/^(?:请|我想|我要)?(?:只用|仅用|单用)这(?:一)?张(?:图片|图像|图|照片)?(?:来)?(?:做成|制作|生成|做)(?:一个|一段)?视频$/u.test(words)) return "single-video";
  if (/^(?:请|我想|我要|继续)?(?:做|制作|生成|渲染)(?:本镜|这一镜|这个镜头)(?:的)?视频$/u.test(words)) return "video";
  if (/^(?:make a video|make a video from this image|create a video|créer une vidéo)$/iu.test(words)) return "video";
  if (/^(?:keep editing|edit this image|continuer la retouche)$/iu.test(words)) return "edit";
  if (/^(?:(?:咱们|我们|那就|我想|我要|请|先|就|直接|继续|开始|可以|接着)\s*)*(?:(?:基于|用|把|拿)(?:这张|该张|它)(?:图片|照片|图像|图)?\s*)?(?:来|开始|继续)?(?:做成|制作|生成|做|转成|变成)(?:一个|一段|个|段)?(?:小|短)?视频$/u.test(words) || words==="视频") return "video";
  if (/^(?:(?:那就|我要|我想|先|还要|想|继续|再)\s*)*(?:修改|改一改|改一下|改改|改)(?:这张(?:图片|照片|图像|图)?|图|图片)?$/u.test(words)) return "edit";
}

export const bookImageQuestion = (count:number) => count === 1
  ? "满意这张可以说“放进文章”。也可以继续改，或用这张图做视频。"
  : "点图后可以说“放进文章”或“做视频”。也可以点选多张，在文字里说明要改哪张、参考哪几张。";

/** Register completed results only. Rerenders must not restore a previously selected source. */
export function BookImageNextStep({storyId,images}:{storyId:number;images:readonly ReadyBookImage[]}) {
  const ui=useUiText();
  const utils = trpc.useUtils();
  const accountId=useStorySpine(s=>s.accountId);
  const epoch=useStorySpine(s=>s.storyScopeEpoch);
  const key=JSON.stringify(images.map(({imageId,imageUrl})=>({imageId,imageUrl})));
  useEffect(()=>{
    const completed:ReadyBookImage[]=JSON.parse(key);
    if (!completed.length || storySpineStore.getState().activeStoryId!==storyId) return;
    const next={storyId,accountId,epoch,images:completed};
    visibleOffers.add(next);
    void utils.bookMedia.feedbackHistory.invalidate({storyId});
    return ()=>{ visibleOffers.delete(next); };
  },[storyId,accountId,epoch,key,utils]);
  if (!images.length) return null;
  return <p role="status" className="mt-1 text-xs">{ui(bookImageQuestion(images.length))}</p>;
}
