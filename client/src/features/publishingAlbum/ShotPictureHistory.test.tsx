import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ShotPictureHistory } from "./ShotPictureHistory";

vi.mock("@/lib/trpc",()=>({trpc:{
  bookMedia:{pictureHistory:{useQuery:()=>({data:[
    {id:"old",moduleId:"paragraph",round:1,candidates:[23],provider:"midjourney",status:"succeeded",references:[]},
    {id:"new",moduleId:"one",round:2,candidates:[24],provider:"midjourney",status:"succeeded",references:[]},
    {id:"other",moduleId:"two",round:3,candidates:[22],provider:"midjourney",status:"succeeded",references:[]},
  ]})}},
  chapters:{shotPictures:{useQuery:()=>({data:[{chapterId:3,moduleId:"shot",pageUrl:"/a.png",
    plan:[{moduleId:"one",partIds:["one","paragraph"],number:1,url:"/a.png"},{moduleId:"two",number:2,url:"/b.png"},{moduleId:"three",number:3,url:null}],
    choices:[{id:21,url:"/a.png",status:"current"},{id:22,url:"/b.png",status:"page"},
      {id:23,url:"/c.png",sourceModuleIds:["paragraph"]},{id:24,url:"/d.png",sourceModuleIds:["one"]}]}]})}},
}}));

it("shows the selected slot's still in the image dialog, including when the slot is empty",()=>{
  vi.stubGlobal("React",React);
  try {
    const dialog=(pictureModuleId:string)=>renderToStaticMarkup(<ShotPictureHistory storyId={1} accountId={2} chapterId={3}
      moduleId="shot" pictureModuleId={pictureModuleId} resultVersion="" onChoose={vi.fn()} disabled={false} initiallyOpen/>);
    expect(dialog("one")).toContain("第 1 张当前用图 · #21");
    expect(dialog("two")).toContain("第 2 张当前用图 · #22");
    expect(dialog("two")).not.toContain("当前用图 · #21");
    expect(dialog("three")).not.toContain("<figure");
    expect(dialog("three")).not.toContain("已采用");
  } finally { vi.unstubAllGlobals(); }
});

it("offers older and newer candidates in the compact picker for this picture only",()=>{
  vi.stubGlobal("React",React);
  try {
    const html=renderToStaticMarkup(<ShotPictureHistory currentOnly initiallyOpen storyId={1} chapterId={3} accountId={2}
      moduleId="shot" pictureModuleId="one" resultVersion="pending" disabled={false} onChoose={vi.fn()}/>);
    expect(html).toContain("选择候选图 · 3 张");
    expect(html).toContain("第 1 轮"); expect(html).toContain("第 2 轮");
    expect(html).toContain("#23"); expect(html).toContain("#24"); expect(html).not.toContain("#22");
  } finally { vi.unstubAllGlobals(); }
});
