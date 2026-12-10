import { expect, it } from "vitest";
import type { ImageAsset } from "@shared/imageAsset";
import type { BookShotChapter } from "@shared/bookShotDocument";
import { bookRenderSlot, bookWarehouseGroups, type BookWarehouse } from "./bookWarehouse";

const chapter = (id: number, title: string, description: string): BookShotChapter => ({
  id,
  blocks: {
    body: `${title}\n画面：${description}`,
    writingStyle: [
      { id: "shot", format: "shot", parentId: null, collapsed: false, lineCount: 1 },
      { id: "picture", format: "text", parentId: "shot", collapsed: false, lineCount: 1 },
    ],
  },
});
const photo = { id: 31, imageUrl: "/api/images/candidate.png" } as ImageAsset;
const material = { warehouseImages: [photo] };
const ui = (text: string, values?: (string | number)[]) => text.replace("{0}", String(values?.[0] ?? ""));
const live = chapter(21, "开场", "城墙下有人走过");
const pictures: BookWarehouse["livePictures"] = [{
  chapterId: 21,
  moduleId: "shot",
  title: "开场",
  revision: 4,
  videoShotId: undefined,
  timelineVersion: undefined,
  pageUrl: "",
  currentUrl: "",
  durationFrames: 120,
  placements: [],
  picture: "城墙下有人走过",
  hasVideo: false,
  choices: [{ id: 31, url: photo.imageUrl, name: "#31", status: "candidate", sourceModuleIds: ["picture"] }],
  plan: [{ number: 1, moduleId: "picture", url: undefined, adopted: false, hasCandidates: true }],
}];

it("reads current live references only after finding a unique matching book source", () => {
  const book: BookWarehouse = {
    edition: "v16", version: 16, trial: false, chapters: [chapter(1, "开场", "城墙下有人走过")],
    liveChapters: [live], livePictures: pictures, loading: false,
  };
  const [shot] = bookWarehouseGroups(book, material, ui);
  expect(shot.live?.chapterId).toBe(21);
  expect(bookRenderSlot(shot,{chapterId:21,moduleId:"picture"})?.number).toBe(1);
  expect(bookRenderSlot(shot,{chapterId:22,moduleId:"picture"})).toBeUndefined();
  expect(bookRenderSlot(shot,{chapterId:21,moduleId:"other"})).toBeUndefined();
  expect(shot.items.map(item => [item.id, item.role])).toEqual([[31, "第 1 张 · 分镜候选"]]);
  const [ambiguous] = bookWarehouseGroups({ ...book, liveChapters: [live, { ...live, id: 22 }] }, material, ui);
  expect(ambiguous.live).toBeUndefined();
  expect(ambiguous.items).toEqual([]);
});

it("never adds current candidates to a different picture which reused a shot module ID", () => {
  const [shot] = bookWarehouseGroups({
    edition: "v13", version: 13, trial: false, chapters: [chapter(1, "开场", "桌旁的人起身")],
    liveChapters: [live], livePictures: pictures, loading: false,
  }, material, ui);
  expect(shot.shotCode).toBe("01");
  expect(shot.live).toBeUndefined();
  expect(shot.items).toEqual([]);
});

it("identifies edits of the placed original separately from independent storyboard candidates",()=>{
  const edit={...photo,id:33,parentImageId:31,imageUrl:"/33.png",generationType:"inpaint" as const,assignment:"unassigned" as const};
  const other={...photo,id:32,imageUrl:"/32.png"};
  const row={...pictures[0],choices:[...pictures[0].choices,{...pictures[0].choices[0],id:32,url:other.imageUrl}],
    plan:[{...pictures[0].plan![0],url:edit.imageUrl,adopted:true}],placements:[{blockId:"place",imageId:33,url:edit.imageUrl,name:"#33",atFrame:undefined,authoredAtFrame:undefined}]};
  const [shot]=bookWarehouseGroups({edition:"working",trial:false,chapters:[live],liveChapters:[live],livePictures:[row],loading:false},
    {warehouseImages:[photo,other,edit,{...edit,id:34,imageUrl:"/34.png"}]},ui);
  expect(shot.items.map(i=>[i.id,i.role])).toEqual([[33,"第 1 张 · 已插入 · 改自 #31"],[31,"第 1 张 · 修改前"],
    [34,"第 1 张 · 改自 #31"],[32,"第 1 张 · 分镜候选"]]);
});
