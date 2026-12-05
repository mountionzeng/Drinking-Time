import { expect, it, vi } from "vitest";
import { bookShotPictures } from "./bookShotPictures";

const photo = (id: number, status = "pending") => ({id, imageUrl: "/picture/" + id, status, availability: "available"});
const task = {id:"receipt", requestId:"first",status:"succeeded",provider:"midjourney",chapterId:2,moduleId:"paragraph",candidates:[{imageId:2,imageUrl:"/picture/2"}]};
const chatEdit = (id:number, parent:number) => ({
  requestId:String(id), shotIdentity:"book-chat:"+id, status:"succeeded",
  meta:{detached:true,parentImageId:parent}, result:{status:"ok",candidates:[{imageId:id}]},
});
let edits: ReturnType<typeof chatEdit>[] = [];
vi.mock("../repositories/stories", () => ({
  getStoryById: (story: number, user: number) => user === 1 && story === 5 && {body: {
    shots:[{stableShotId:"linked", publishingVideo:{draftShotId:"book-shot-2-shotA"}}],
    bookModuleImageTasks:[task],
    storyboardImageTasks: edits,
  }},
}));
vi.mock("../repositories/chapters", () => ({listChapters: () => [{
  id:2, blocks:{body:"开场\n一艘船\n下一镜",writingStyle:[
    {id:"shotA",format:"shot",lineCount:1},{id:"paragraph",parentId:"shotA",format:"text",lineCount:1},
    {id:"shotB",format:"shot",lineCount:1},
  ]},
}]}));
vi.mock("../repositories/imageGenerationTasks", () => ({getImageTaskStore: async () => ({
  listBookResults: () => [{chapterId:2, moduleId:"removed-text", shotModuleId:"shotB", candidates:[{imageId:3}, {imageId:4}]}],
})}));
vi.mock("./storyMaterials", () => ({getStoryMaterialState: () => ({
  timeline:{version:0,items:[]},
  shots:[{stableShotId:"linked",imageVersions:[photo(1)],currentImage:photo(1)}],
  warehouseImages:[photo(1),photo(2),photo(3),photo(4,"rejected"),{...photo(5),parentImageId:2},
    {...photo(6),parentImageId:5},{...photo(7),parentImageId:3}],
  keyframeFamilies:[{rootId:1,stableShotId:"linked",code:"0201",label:"测试镜",versions:[1,2],latestImageId:2}],
})}));

it("keeps the applied frame, legacy paragraph results and table results on their own shots",async () => {
  const shots = await bookShotPictures({userId:1,storyId:5});
  expect(shots.map(s=>s.choices.map(i=>[i.id,i.status]))).toEqual([
    [[1,"current"],[2,"candidate"]], [[3,"candidate"]],
  ]);
  expect(shots[0].choices.map(image => image.name)).toEqual(["0201 · V01", "0201 · V02"]);
  expect(shots[0].choices.map(image => image.sourceModuleIds)).toEqual([undefined, ["paragraph"]]);
  await expect(bookShotPictures({userId:2,storyId:5})).rejects.toThrow();
  await expect(bookShotPictures({userId:1,storyId:6})).rejects.toThrow();
});

it("lists completed book edits next to their base, including later edits, without adopting them",async()=>{
  edits=[chatEdit(6,5),chatEdit(5,2),chatEdit(7,2)];
  try {
    const shots=await bookShotPictures({userId:1,storyId:5});
    const revised=shots[0].choices.filter(c=>c.id>=5);
    expect(revised.map(c=>[c.id,c.status,c.sourceModuleIds])).toEqual([
      [5,"candidate",["paragraph"]],[6,"candidate",["paragraph"]],
    ]);
    expect(shots[0].currentUrl).toBe("/picture/1");
    expect(shots[1].choices.map(c=>c.id)).toEqual([3]);
  } finally { edits=[]; }
});
