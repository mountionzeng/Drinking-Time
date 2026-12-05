import { expect, it } from "vitest";
import { matchBookFrameReferences } from "./bookPictureRelations";

const url = (id:number) => "https://images.example/"+id+".jpg";
const adopted = (id:number, text:string) => ({url:url(id),text,title:"已采用的画面"});
const example:Parameters<typeof matchBookFrameReferences>[0] = {
  frame:"墙下接应的人伸出手。",
  paragraphOpening:"绳子贴着砖面往下走。",
  precedingText:["北城角的垛口。"],
  adopted:[adopted(1,"北城墙下，搬运工在等候。"),adopted(2,"北城角的垛口，管理员举起了旗子。")],
  assets:[1,2,3,4,5].map(id=>({id,imageUrl:url(id),availability:"available",status:"selected"})),
  roster:[{name:"搬运工",role:"",oneLiner:"粗布上衣",outfitReference:{imageId:3,offset:0}},
    {name:"管理员",role:"",oneLiner:"青布帽",outfitReference:{imageId:4,offset:0}}],
  cast:[],fixedCast:false,excludedNames:[],
};
const match = (overrides:Partial<typeof example>={}) => matchBookFrameReferences({...example,...overrides});
const uses = (overrides:Partial<typeof example>={}) => match(overrides).matches.map(p=>[p.autoUse,p.imageId]);

it("matches the adopted wall and only the actor visible on this side, including on old split frames",()=>{
  expect(uses()).toEqual([["scene",1],["outfit",3]]);
  expect(uses({adopted:[...example.adopted,adopted(5,"南城墙下，管理员静候。")]})).toEqual([["scene",1],["outfit",3]]);
  expect(match().direction).toContain("北城角的墙下");
  expect(match().direction).toContain("绳股纹理");
  expect(uses({frame:example.paragraphOpening!})).toEqual([["scene",1]]);
  expect(uses({frame:"墙头接应的人伸出手。"})).toContainEqual(["outfit",4]);
  for(const override of [{fixedCast:true},{excludedNames:["搬运工"]},{frame:"北城墙空无一人。",cast:["搬运工"]},
    {adopted:[adopted(1,"北城墙下，搬运工和管理员并肩等候。")]}])
    expect(uses(override).some(([kind])=>kind==="outfit")).toBe(false);
});

it("keeps an explicit new setting, clothing change and the current state of a prop",()=>{
  expect(uses({frame:"屋里，一杯茶。"})).toEqual([]);
  for(const frame of ["墙下，绳子盘在地上。","墙下的绳子已收走。"])
    expect(match({frame}).direction).not.toContain("垂下");
  expect(match({frame:"绳子松了，墙下接应的人抬头。"}).direction).toContain("弧线");
  expect(uses({frame:"搬运工换上雨衣。",cast:["搬运工"]})).not.toContainEqual(["outfit",3]);
});

it("can use an earlier adopted costume when no separate outfit photo exists or the author changed it",()=>{
  const prior=[...example.adopted,adopted(5,"搬运工换上蓝色工装。")];
  expect(uses({adopted:prior})).toContainEqual(["outfit",5]);
  const unbound=example.roster.map(p=>({...p,outfitReference:null}));
  expect(uses({roster:unbound,adopted:[...example.adopted,adopted(5,"搬运工穿着灰布上衣。")]})).toContainEqual(["outfit",5]);
  expect(uses({roster:unbound,adopted:[...example.adopted,adopted(5,"搬运工和管理员都穿着上衣。")]})).toEqual([["scene",1]]);
  expect(uses({roster:unbound,adopted:prior,assets:example.assets.map(p=>p.id===5?{...p,status:"rejected"}:p)})).toEqual([["scene",1]]);
});
