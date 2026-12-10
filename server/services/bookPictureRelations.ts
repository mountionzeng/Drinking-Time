import type { ImageAsset } from "../../shared/imageAsset";
import { readBookShotChapter, shotDirections, shotMediaDirections } from "../../shared/bookShotDocument";
import { needsProviderImageCopy } from "../../shared/providerImageUrl";
import { characterSuggestions, type BookCharacter } from "../../shared/bookCharacters";
import { frameSetting } from "../../shared/bookFrameBlocking";
import type { BookFrameComposition } from "../../shared/bookFrameComposition";

type Shot = ReturnType<typeof readBookShotChapter>["shots"][number];

/** Read backwards from the selected picture in this edition. Only placed stills and explicit shot picks qualify. */
export function precedingBookPictures(previous: Shot[], firstShotNo: number, assets: ImageAsset[],
  linked: (moduleId:string, chapterId:number) => Record<string,unknown>[], excluded: Set<number>,
  exposure?: {imageId:number; shotNo:number}, currentShotId?:string) {
  const usable = assets.filter(a => !excluded.has(a.id) && a.availability !== "missing" && a.status !== "rejected" &&
    !/书页扫描|扫描页|文献扫描|扫描书页/u.test(a.prompt ?? ""));
  const byUrl = new Map(usable.map(a => [a.imageUrl,a]));
  const entry = (image:ImageAsset, shotNo:number, tone:boolean) => ({
    imageId:image.id, imageUrl:image.imageUrl, sourceTitle:`第 ${String(shotNo).padStart(2,"0")} 镜 · ${tone ? "已确认明暗" : "已采用画面"}`,
    use:tone ? "明暗层次" : "笔触、材质和色调", needsCopy:needsProviderImageCopy(image.imageUrl),
  });
  const frames = previous.flatMap((shot,i) => {
    let images = shot.images.flatMap(p => !p.videoUrl && byUrl.has(p.url) ? [byUrl.get(p.url)!] : []);
    if (!shot.images.length && shot.id !== currentShotId) {
      const ids = linked(shot.moduleId,shot.chapterId).map(s => s.stableShotId);
      images = usable.filter(a => a.isPrimary && a.selectionSource === "explicit" && a.shotIdentity && ids.includes(a.shotIdentity));
    }
    return images.map(image => entry(image,firstShotNo+i,image.id === exposure?.imageId));
  }).reverse();
  const tone = exposure && usable.find(a=>a.id === exposure.imageId);
  if (tone && exposure) frames.splice(Math.min(1,frames.length),0,entry(tone,exposure.shotNo,true));
  const seen = new Set<number>();
  return frames.filter(frame => { if (seen.has(frame.imageId)) return false; seen.add(frame.imageId); return true; }).slice(0,6);
}

// These are visual families, not evidence that two buildings or two people are identical.
const surfaces = [
  { words: /城墙|城楼|城门|城垛|城角|垛口|墙头|炮楼/u, label: "城墙的砖石和建筑外观" },
  { words: /树荫|树影|林荫|公园步道/u, label: "树木和步道的环境" },
  { words: /月台|站台|候车厅/u, label: "车站的建筑和材质" },
];

type AdoptedFrame = { text:string; url:string; title:string; sameScene?:boolean };
type ReferenceImage = Pick<ImageAsset, "id" | "imageUrl" | "availability" | "status">;
type Match = { kind:"content"; imageId:number; imageUrl:string; sourceTitle:string; use:string; needsCopy:boolean; autoUse:"scene"|"outfit"|"object" };
const wallEvidence=/城墙|城楼|城门|城垛|城角|垛口/u;
const wallDetail=/砖面|砖墙|墙头|墙下|墙脚|墙上|垛口/u;
const below=/墙下|墙脚|城下/u;
const above=/墙头|垛口|城垛上/u;
const objectNames: Readonly<Record<string, string>> = {
  绳子:"rope", 绳索:"rope", 麻绳:"rope", 粗绳:"rope", 吊带:"sling",
  步枪:"rifles", 木箱:"wooden crate", 药箱:"medical case",
};
export function bookObjectName(name: string) {
  return Object.hasOwn(objectNames, name) ? objectNames[name] : name;
}

const clothing = /衣|装束|制服|工装|军装|帽|袍|裙|围裙|外套|夹克|披风/u;
const changesClothes = (text:string) => clothing.test(text) && /换上|换穿|换成|改穿|改戴|脱下|换掉|脱去|不再穿/u.test(text);

/** Match only earlier adopted frames and outfit records from this story. */
export function matchBookFrameReferences(input:{
  frame:string; composition?:BookFrameComposition; paragraphOpening?:string; precedingText:string[]; adopted:AdoptedFrame[];
  assets:ReferenceImage[]; roster:BookCharacter[]; cast:string[]; fixedCast:boolean; excludedNames:string[];
}) {
  const {frame,paragraphOpening,adopted,roster}=input;
  const usable=input.assets.filter(a=>a.imageUrl && a.availability!=="missing" && a.status!=="rejected");
  const byUrl=new Map(usable.map(a=>[a.imageUrl,a]));
  const byId=new Map(usable.map(a=>[a.id,a]));
  const nearby=[...(input.composition?.evidence ?? []),paragraphOpening ?? "",...input.precedingText.slice().reverse()];
  const currentSpace=frameSetting(frame);
  const visibleContext=[frame,...(input.composition?.visible ?? [paragraphOpening ?? ""])].join(" ");
  const carryWall=!currentSpace && wallDetail.test(visibleContext) && nearby.some(text=>wallEvidence.test(text));
  const setting=surfaces.find(s=>s.words.test(frame)) ?? (carryWall ? surfaces[0] : undefined);
  const earlier=adopted.slice().reverse().filter(p=>byUrl.has(p.url));
  const wallLocation=(s:string)=>s.match(/(?:西北|东北|西南|东南|西|北|东|南)城(?:角|墙)/u)?.[0];
  const location=setting===surfaces[0] ? [frame,...nearby].map(wallLocation).find(Boolean) : undefined;
  const sameSetting=setting ? earlier.filter(p=>{
    if (!setting.words.test(p.text)) return false;
    if (!location) return true;
    const other=wallLocation(p.text);
    return !other || ![["东","西"],["南","北"]].some(([a,b])=>
      location.includes(a) && other.includes(b) || location.includes(b) && other.includes(a));
  }) : [];
  const matches:Match[]=[];
  const directions:string[]=[];
  const frameNegatives:string[]=[];
  function add(image:ReferenceImage,autoUse:Match["autoUse"],sourceTitle:string,use:string) {
    const existing=matches.find(m=>m.imageId===image.id);
    if (existing) {
      if (!existing.use.includes(use)) existing.use+="；"+use;
      return;
    }
    matches.push({kind:"content",autoUse,imageId:image.id,imageUrl:image.imageUrl,sourceTitle,use,needsCopy:needsProviderImageCopy(image.imageUrl)});
  }
  if (setting) {
    const wall=setting===surfaces[0];
    // A wall explicitly described at ground level is better evidence for its masonry than a flag at a parapet.
    const score=(p:AdoptedFrame)=>Number(Boolean(p.sameScene)) +
      (wall ? Number(/城墙/.test(p.text))+Number(below.test(frame) && below.test(p.text)) : 0);
    const source=sameSetting.slice().sort((a,b)=>score(b)-score(a))[0];
    if (source) add(byUrl.get(source.url)!,"scene",source.title,setting.label);
    if (wall && /砖/u.test([frame,paragraphOpening,source?.text].join(" "))) {
      if (location) directions.push("地点在"+location+(below.test(frame) ? "的墙下。" : "。"));
      directions.push("城砖外墙占据背景，沿用这段城墙的砖石形状与灰缝。");
    }
  } else if (!currentSpace) {
    const linked=earlier.find(p=>p.sameScene);
    if (linked) add(byUrl.get(linked.url)!,"scene",linked.title,"同一场景的空间和固定物体");
  }
  const rope=visibleContext.match(/麻绳|粗绳|绳索|绳子/u)?.[0];
  const ropeAction=/绳(?:子|索|身)?.{0,12}(?:垂下|垂落|往下|放下|下降|松了|松弛)/u;
  if (rope && setting===surfaces[0] && ropeAction.test(/绳/u.test(frame) ? frame : paragraphOpening ?? "") &&
      !/收起|收走|去掉|盘在|不入画|消失|无绳|没有.{0,3}绳/u.test(frame)) {
    directions.push("绳身沿墙面垂下，"+(/松了|松弛/u.test(frame) ? "松弛处弯成可见的弧线。" : "轮廓连续可见。")+"绳股纹理与墙面的明暗有清楚区分。");
    // A prop insert occupies its own frame. An adopted wide shot supplies masonry, not the street or its cast.
    const insert=/^(?:一根|一条)?(?:麻绳|粗绳|绳索|绳子)(?:紧?贴着?|沿着?|顺着?)(?:城墙|砖墙|砖面|墙面)(?:慢慢|缓缓)?(?:往下走|往下滑|下滑|垂落|垂下)[。.]?$/u;
    if (input.composition?.suspended) {
      if (!input.cast.length && insert.test(frame.trim())) frameNegatives.push("people","portraits");
    } else if (!input.composition?.receiving && !input.cast.length && insert.test(frame.trim())) {
      directions.unshift("物件特写。绳子是唯一主体，画面从上缘到下缘都能看见绳身。"+
        "Tight insert illustration of one hanging rope in the foreground. The twisted strands and their narrow cast shadow are clearly visible against a solid fortress brick wall. Only the rope and a small patch of masonry fill the frame.");
      frameNegatives.push("people","windows","streetlamps","pipes","electric wires");
    } else if (!input.composition?.receiving && below.test(frame)) {
      if (/伸出双手|托住/u.test(frame)) {
        directions.push("Ground-level view against the fortress wall. The receiver's outstretched hands and the descending rope are in the foreground.");
        if (/托住[^。；]{0,16}步枪/u.test(frame) && !/瞄准|开火|射击|举枪/u.test(frame)) {
          directions.push("定格在交接的一刻。接应者双掌朝上，从下方托住这一批物件，画面里能同时辨认绳身、物件和双手。"+
            "A single handoff, seen side-on: the group of delivered rifles is in the open space in front of the wall. The receiver's open hands support them from below. The brickwork is behind the objects.");
          frameNegatives.push("aiming","firing squad","military parade");
        }
      }
      if (/抬头/u.test(frame) && /松了|松弛/u.test(frame)) directions.push("At the foot of the fortress wall, the receiver looks upward alongside the slack rope. Its curved outline is visible next to the figure.");
    }
  }
  const suspended=input.composition?.suspended;
  const receiving=input.composition?.receiving;
  if (receiving) {
    const cargo=bookObjectName(receiving.cargo), line=bookObjectName(receiving.instrument);
    const support = receiving.support;
    if (support) {
      const subject = support.singleReceiver ? "Only one receiver in frame." : "";
      const hands = support.handCount === 2 && support.singleReceiver ? "Both palms of this one person"
        : support.handCount === 1 ? "One palm" : "The receiving hands";
      const verb = support.handCount === 1 ? "supports" : "support";
      const prop = `The ${line} descends from the top edge${receiving.atWallFoot ? " in front of the wall" : ""} to this same load of ${cargo}.`;
      const gesture = `${hands} ${verb} its weight from underneath.`;
      directions.unshift([subject, ...(support.focus === "hands" ? [gesture.replace("its weight", "the " + cargo), prop] : [prop, gesture])].filter(Boolean).join(" "));
      if (/^(?:第.+批|一捆|1捆)$/u.test(support.quantity ?? ""))
        directions.push("Several items overlap in the same load, with their outlines visible together.");
      if (receiving.atWallFoot && support.backdrop?.includes("墙"))
        directions.push("The wall is the background behind both the receiver and the load.");
      if (support.singleReceiver) frameNegatives.push("handshakes", "crowds", "lineups");
    } else {
      directions.unshift(`From the upper edge, the ${line} extends down to the suspended ${cargo}. The receiver's open palms are just touching the underside of that same load, fingers still open. Show both contact points in the same frame.`);
    }
    if (receiving.optionalPerson) directions.push("Frame the hanging object and open hands, with sleeves entering at the edge.");
    if (receiving.atWallFoot) {
      directions.push("At the foot of the wall, the wall top stays outside the frame.");
      frameNegatives.push("climbers", "falling figures");
    }
  }
  if (suspended) {
    const line=bookObjectName(suspended.instrument);
    const cargo=bookObjectName(suspended.cargo);
    directions.unshift(`Side close-up of the ${cargo} suspended midair. The ${line} enters from the upper edge and visibly meets the ${cargo}. Leave a clear gap beneath the load.`);
  }
  let cast=input.cast.filter(name=>!input.excludedNames.includes(name));
  const vacantClauses = new Set(input.composition?.vacantRegions?.map(region => region.evidence));
  const noPeople = frame.split(/[。！？；，,\n]/u).some(clause =>
    !vacantClauses.has(clause.trim()) && /空镜|空无一人|无人入画|画面中没有人/u.test(clause));
  const roleText = receiving ? receiving.receiver + " " + frame : frame;
  const side=below.test(roleText) ? below : above.test(roleText) ? above : undefined;
  if (!input.fixedCast && !noPeople && !cast.length && setting && side && /接应的人|接应者|等候的人|等待的人/u.test(roleText)) {
    for (const previous of sameSetting) {
      const clauses=previous.text.split(/[。！？；\n]/u).filter(s=>side.test(s));
      const people=characterSuggestions(clauses.join("。"),roster).filter(p=>roster.includes(p));
      if (!people.length) continue;
      if (people.length===1 && !input.excludedNames.includes(people[0].name)) cast=[people[0].name];
      break;
    }
  }
  if (noPeople) cast=[];
  const differentOutfits=new Set<string>();
  for (const name of cast) {
    const person=roster.find(p=>p.name===name);
    if (!person) continue;
    const currentChange=frame.split(/[。！？；\n]/u).some(s=>changesClothes(s) && (cast.length===1 || s.includes(name)));
    if (currentChange) { differentOutfits.add(name); continue; }
    const priorLooks=earlier.filter(p=>{
      if (!clothing.test(p.text)) return false;
      const people=characterSuggestions(p.text,roster);
      return people.length===1 && people[0].name===name;
    });
    const previous=priorLooks[0];
    const profile=person.outfitReference && byId.get(person.outfitReference.imageId);
    const newLook=priorLooks.some(p=>changesClothes(p.text));
    const usePrior=previous && (!profile || newLook);
    const outfit=usePrior ? byUrl.get(previous.url) : profile;
    if (newLook) differentOutfits.add(name);
    if (outfit) add(outfit,"outfit",usePrior ? previous.title+" · "+name+"装束" : name+"装束",
      "只取"+name+"的衣帽、剪裁和布料，面部与姿态按本张");
  }
  // An already illustrated prop can supply its appearance even when the new frame has a different setting.
  if (!matches.length && input.composition && !/另[一外]|换[了成过]|新的|不要沿用/u.test(frame)) {
    const carried=/(?:把|捧着|抱着|拿着|举着|托着)(?:那[本把张件只个]|同一[本把张件只个])?([^，。；]{2,12}?)(?=递给|交给|传给|[，。；]|$)/u.exec(frame)?.[1];
    const source=carried && earlier.find(p=>p.text.includes(carried));
    if(source) add(byUrl.get(source.url)!,"object",source.title+" · "+carried,"只取"+carried+"的外观，位置和动作按本张原文");
  }
  return {matches,cast,differentOutfits,frameNegatives,direction:directions.join("\n")};
}
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
const generic = /^(?:画面|出现|清楚|看到|一张|一个|一面|只有|人物|个人|只有|前景|背景|远处|近处|中间|左边|右边|画幅|光线|镜头|照片|黑白|位置|旁边|还是|那里|上方|下方|已经|一截|只剩|几乎|看见|参考|同一|全貌)$/u;
export function visualNouns(text: string) {
  return [...segmenter.segment(text)].filter(s => s.isWordLike && s.segment.length >= 2 && !generic.test(s.segment)).map(s => s.segment);
}

function relation(target: Shot, source: Shot, picture: string, other: string, imageUrl: string, names: string[]) {
  if (source.moduleId === target.moduleId) return { score: 5, use: "本镜已用图的主体和构图" };
  if (target.link?.sourceId === source.moduleId && target.link.reason === "同一场景")
    return { score: 4, use: "同一场景的空间和固定物体" };
  if (target.images.some(i => i.url === imageUrl)) return { score: 4, use: "同一张原图里本镜点名的主体" };
  const people = names.filter(name => picture.includes(name) && other.includes(name));
  if (people.length) return { score: 3, use: people.join("、") + "可辨认的相貌和装束" };
  for (const family of surfaces) {
    if (family.words.test(picture) && family.words.test(other)) return { score: 2, use: family.label };
  }
  const shared = visualNouns(other).filter(word => picture.includes(word));
  if (shared.length >= 2 || shared.some(word => word.length >= 3)) {
    const features = [...new Set(shared)].slice(0, 3);
    return { score: 1, use: "两镜都写到的" + features.join("、") + "的外观" };
  }
}

/** Only recommend manuscript images or the author's adopted take on a linked shot. */
export function relatedBookPictures(shots: Shot[], ownerId: string | undefined, assets: ImageAsset[],
  linkedShots: (id: string) => Record<string, unknown>[], filmImageId?: number | null, names: string[] = []) {
  const target = shots.find(s => s.moduleId === ownerId);
  if (!target) return [];
  const usable = assets.filter(a => a.id !== filmImageId && a.availability !== "missing" && a.status !== "rejected" &&
    !/书页扫描|扫描页|文献扫描|扫描书页/u.test(a.prompt ?? ""));
  const byUrl = new Map(usable.map(a => [a.imageUrl, a]));
  const visual = (shot: Shot) => shotMediaDirections(shotDirections(shot.notes), shot.title).picture;
  const picture = visual(target);
  const matches = shots.flatMap(source => {
    const page = source.images.flatMap(i => byUrl.get(i.url) ?? []);
    const ids = linkedShots(source.moduleId).map(s => s.stableShotId);
    const images = page.length ? page : usable.filter(a => a.isPrimary && a.selectionSource === "explicit" && a.shotIdentity && ids.includes(a.shotIdentity));
    const other = visual(source);
    return images.flatMap(image => {
      const match = relation(target, source, picture, other, image.imageUrl, names);
      return match ? [{ ...match, kind: "content" as const, imageId: image.id, imageUrl: image.imageUrl, sourceTitle: source.title,
        needsCopy: needsProviderImageCopy(image.imageUrl) }] : [];
    });
  }).sort((a,b) => b.score - a.score);
  const unique = new Set<number>();
  return matches.filter(m => { if (unique.has(m.imageId)) return false; unique.add(m.imageId); return true; }).slice(0, 3)
    .map(({ score, ...item }) => item);
}
