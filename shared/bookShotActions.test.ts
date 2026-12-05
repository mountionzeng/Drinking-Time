import { expect, it } from "vitest";
import { requestsSilentTrack, resolveShotAction, shotActionHeading, shotOutputSource, shotOutputLabels } from "./bookShotActions";
import { stillVisualDescription } from "./stillVisualDescription";
import { shotDirections, shotMediaDirections } from "./bookShotDocument";
import { bookBeatContinuity, bookPictureCoverage, bookPictureAddRequest, bookPictureSplitRequest, extraBookPictureDescriptions, numberedBookPictureSources, suggestBookPictureSequence } from "./bookShotActions";

const row = (id: string, text: string, parentId: string | null = "shot") =>
  ({ id, text, parentId, format: parentId ? "text" : "shot" });
const shot = row("shot", "开场", null);

it("groups simultaneous details and separates later actions, reactions and outcomes",()=>{
  const plan=(s:string)=>suggestBookPictureSequence(s)?.descriptions;
  expect(plan("步道上，孩子先跑进阳光里。老人还在树荫下。孩子回头，把手递给他。两个人并肩走出画幅。")).toEqual([
    "步道上，孩子先跑进阳光里。老人还在树荫下。","孩子回头，把手递给他。","两个人并肩走出画幅。",
  ]);
  for (const text of ["五人站在碑前。最左的人穿着蓝衣。最右边是位老人。","女孩抬头看着窗外。男孩举起灯照着她。",
    "墙上写着“先把门打开。然后走进去。”。旁边是一盏灯。","只画一张图，同时表现人物转身。随后走出大门。"])
    expect(plan(text)).toHaveLength(1);
  expect(plan("他先推开门再走进去。")).toHaveLength(2);
});

it("recognises existing and reworded continuations, scoped to the originating picture and its current action",()=>{
  const slot={moduleId:"p2",number:2,prompt:"绳子贴着砖面往下走。墙下的人伸出双手，托住木箱。绳子松了，他抬头，还有下一批。"};
  const other={moduleId:"p3",number:3,prompt:"墙下的人伸出双手，托住木箱。"};
  const later={moduleId:"p4",number:4,prompt:"绳子松了，墙下的人抬头望向墙上，等着下一批。"};
  const stages=bookPictureCoverage([slot,other,later],"p2")!.frames;
  expect(stages.map(f=>f.number)).toEqual([2,3,4]);
  const revised={...other,prompt:"指尖刚碰上箱底。",pictureBeat:{sourceId:"p2",key:stages[1].key}};
  expect(bookPictureCoverage([slot,revised,later],"p2")!.frames.map(f=>f.number)).toEqual([2,3,4]);
  expect(bookBeatContinuity([slot,revised],"p3")).toContain(stages[0].text);
  expect(bookBeatContinuity([slot,other,later],"p4")).toContain(stages[0].text);
  expect(bookBeatContinuity([{...slot,moduleId:"other-source",number:1},slot,other],"p3")).toBeUndefined();
  expect(bookBeatContinuity([other,slot],"p3")).toBeUndefined();
  expect(bookBeatContinuity([{...slot,prompt:"空无一人。"},revised],"p3")).toBeUndefined();
  expect(bookPictureCoverage([slot,{...revised,pictureBeat:{...revised.pictureBeat,sourceId:"other"}},later],"p2")!.frames.map(f=>f.number)).toEqual([2,undefined,4]);
});

it("derives editable extra frames from later beats without inventing content or dropping the ending",()=>{
  const source="绳子往下走。墙下的人接住。绳子松了，他抬头。";
  expect(extraBookPictureDescriptions(source)).toEqual(["墙下的人接住。","绳子松了，他抬头。"]);
  expect(extraBookPictureDescriptions(source,1)).toEqual(["墙下的人接住。绳子松了，他抬头。"]);
  expect(extraBookPictureDescriptions(source,3)).toEqual(["墙下的人接住。","绳子松了，他抬头。",""]);
  expect(extraBookPictureDescriptions("一盏灯。")).toEqual([""]);
  expect(extraBookPictureDescriptions("门开了，然后他进屋")).toEqual(["然后他进屋"]);
  expect(()=>extraBookPictureDescriptions(source,9)).toThrow();
});

it("turns explicit split and add requests into independently renderable directions within one shot", () => {
  const split = bookPictureSplitRequest("这张图的结构不对，咱们可以分成两张图。一张讲的是城墙上的人物，一张讲的是城墙下的人和马。");
  expect(split).toEqual(["城墙上的人物", "城墙下的人和马"]);
  expect(bookPictureSplitRequest("这张图可以拆成三张图。")).toEqual(["", "", ""]);
  expect(bookPictureSplitRequest("裁掉图片的一半。")).toBeNull();
  expect(bookPictureAddRequest("在第 03 镜再加一张图，拍城墙下的人和马。")).toEqual({ shotNo: 3, description: "城墙下的人和马" });
  expect(bookPictureAddRequest("帮我给第 3 镜加图")).toEqual({ shotNo: 3, description: "" });
  expect(bookPictureAddRequest("03镜再加一幅图：画面里只留剪影。")).toEqual({ shotNo: 3, description: "画面里只留剪影" });
  expect(bookPictureAddRequest("不需要加一张图。")).toBeNull();
  expect(bookPictureAddRequest("增加图片的亮度。")).toBeNull();
  const parts = numberedBookPictureSources([shot, row("legacy", "画面：整面城墙"), row("top", "画面｜第 1 张：城墙上的人物"),
    row("below", "画面｜第 2 张：城墙下的人和马")], shot.id);
  expect(parts.map(part => [part.moduleId, part.owner.id, part.prompt])).toEqual([
    ["top", shot.id, "城墙上的人物"], ["below", shot.id, "城墙下的人和马"],
  ]);
  expect(numberedBookPictureSources([shot, row("first", "画面：整面城墙"), row("two", "画面｜第 2 张：马与骑士")], shot.id)
    .map(part => [part.number, part.moduleId])).toEqual([[1, "first"], [2, "two"]]);
});

it("suggests one image for a single static description and different pictures for an explicit cut", () => {
  expect(suggestBookPictureSequence("一只手向城下挥动。")?.descriptions).toHaveLength(1);
  expect(suggestBookPictureSequence("城垛后的人抬手。再切到墙脚的人和马。")?.descriptions)
    .toEqual(["城垛后的人抬手", "墙脚的人和马。"]);
});

it("keeps emotion, visuals, motion and both sound tracks separate in an old multiline module", () => {
  const text = "情绪走向：紧张到释怀\n画面描述：一张旧照片\n视频：固定机位\n现场音效：纸张摩擦\n音乐：不加配乐\n字幕：秋夜";
  const rows = [shot, row("mixed", text), row("next", "楼梯间", null), row("other", "音乐：架子鼓", "next")];
  for (const [kind, prompt] of [["image","一张旧照片"],["video","固定机位"],["sfx","纸张摩擦"],["music","不加配乐"],["subtitle","秋夜"]] as const) {
    expect(shotOutputSource(rows, 0, kind)).toMatchObject({ prompt, parts: [{ id: "mixed", text }] });
  }
  expect(shotActionHeading("情绪走向：安静")).toBeUndefined();
  expect(shotOutputSource([shot,row("wind","音效：风声")], 0,"music")?.prompt).toBe("");
  expect(requestsSilentTrack("music","不加配乐。")).toBe(true);
  expect(requestsSilentTrack("music","开头不加配乐，最后一秒进钢琴。")).toBe(false);
});

it("projects one still without changing its source", () => {
  const mixed = "画面提示词：第10秒，从合影直接切到城墙画面，缓缓推近。按全片时间试排，字幕在10.5—11秒淡入，11—15秒完整停留。配音后可调整。";
  const rows = [shot, row("p", mixed), row("sub", "屏幕文字：九月十八日"), row("s", "音效提示词：轻微风声")];
  expect(shotOutputSource([shot],0,"music")?.prompt).toBe("");
  expect(shotOutputSource([shot],0,"image")?.prompt).toBe("");
  expect(resolveShotAction(rows, 1)).toMatchObject({prompt:"城墙画面",parts:[{text:mixed}]});
  expect(shotOutputSource(rows, 0, "image")?.prompt).toBe("城墙画面");
  expect(shotOutputSource(rows, 0, "video")?.prompt).toContain("从合影直接切到城墙画面，缓缓推近");
  expect(shotOutputSource(rows, 0, "subtitle")?.prompt).toBe("九月十八日");
  expect(shotOutputSource(rows, 0, "music")?.prompt).not.toContain("风声");
  expect(stillVisualDescription("第5秒，缓慢推近。字幕淡入。")).toBe("");
  expect(stillVisualDescription("近景，孩子双手推开窗户。纸上写着“第10秒，缓缓推近”。")).toBe("近景，孩子双手推开窗户。纸上写着“第10秒，缓缓推近”。");
  expect(stillVisualDescription("画面提示词：纸船，运镜提示词：慢推。\n旁白\n天亮了。\n画面描述：船边有水草")).toBe("纸船\n船边有水草");
});

it("keeps the timing in the heading and takes only the lines to speak", () => {
  const rows = [shot, row("heading", "**旁白｜第 2 秒开口，第 7 秒前收住** \\"), row("one","早。"), row("two","出发吧。"), row("sfx","音效提示词：风声")];
  expect(resolveShotAction(rows,1)).toMatchObject({label:"旁白｜第 2 秒开口，第 7 秒前收住",prompt:"早。\n\n出发吧。",parts:[{id:"one"},{id:"two"}]});
});
it("preserves inline directions and stops at another shot or a dialogue block", () => {
  const rows = [shot,row("image","画面提示词：书页\n纸上有一行字。"),{...row("speech","出发吧。"),videoRole:"dialogue"},row("next","第二镜",null)];
  expect(resolveShotAction(rows,1)?.prompt).toBe("书页\n纸上有一行字。");
  expect(resolveShotAction([shot,row("m","运镜提示词"),row("x","别镜","other")],1)?.prompt).toBe("");
});
it("leaves source and timing headings alone and gives each actionable heading its own render hint", () => {
  for (const text of ["出处：第 268 页","参考素材：书页","时长：10 秒"]) expect(resolveShotAction([shot,row("a",text)],1)).toBeUndefined();
  for (const [heading,name,hint] of [["画面提示词","画面描述","渲染成图片"],["运镜提示词","视频","渲染成视频"],["音效提示词","音效","渲染成音效"],["背景音乐","音乐","渲染成音乐"],["屏幕文字","字幕","生成字幕"],["旁白","台词","生成配音"]]) {
    expect(shotOutputLabels[shotActionHeading(heading)!.output]).toEqual({name,hint});
  }
  expect(shotActionHeading("旁白｜第 2 秒开口")?.detail).toBe("｜第 2 秒开口");
  expect(requestsSilentTrack("narration","无旁白")).toBe(true);
  expect(shotActionHeading("视频：推近")?.output).toBe("video");
  expect(shotActionHeading("字幕：第一天")?.output).toBe("subtitle");
  expect(shotMediaDirections(shotDirections("字幕：\n第一天\n画面描述\n窗边的小狗"),"开场").picture).toBe("窗边的小狗");
});

it("a heading addresses its own words when other fields share the shot",()=>{
  const rows=[shot,row("a","音效提示词：翻页"),row("b","配乐：弦乐"),row("c","环境声：风声"),
    row("d","旁白：出发吧。"),row("e","屏幕文字：「九月」")];
  expect(shotOutputSource(rows,1,"sfx")).toMatchObject({prompt:"翻页",moduleId:"a"});
  expect(shotOutputSource(rows,2,"music")?.prompt).toBe("弦乐");
  expect(shotOutputSource(rows,5,"subtitle")).toMatchObject({prompt:"九月",moduleId:"e"});
  expect(shotOutputSource(rows,0,"subtitle")).toMatchObject({prompt:"出发吧。",moduleId:"shot"});
  const multi=[shot,row("c","屏幕文字：天亮了。人们出发。\n到车站。")];
  for (const index of [0,1]) expect(shotOutputSource(multi,index,"subtitle")?.prompt).toBe("天亮了。人们出发。\n到车站。");
});

it("uses the selected shot for each output and keeps spoken lines separate from sounds",()=>{
  const rows=[shot,row("picture","画面提示词：书页"),row("motion","运镜提示词：向左摇"),row("sound","音效提示词：翻页"),row("music","配乐：弦乐"),row("voice","旁白｜第 2 秒开口"),{...row("line","早安。"),videoRole:"dialogue"},row("next","下镜",null),row("wrong","画面提示词：雪山","next")];
  expect(shotOutputSource(rows,1,"image")?.prompt).toBe("书页");
  expect(shotOutputSource(rows,0,"video")?.prompt).toBe("向左摇");
  expect(shotOutputSource(rows,0,"music")?.prompt).toBe("弦乐");
  expect(shotOutputSource(rows,0,"sfx")?.prompt).toBe("翻页");
  expect(shotOutputSource(rows,0,"subtitle")?.prompt).toBe("早安。");
});

it("recovers a held photo, sequential overlays and a spoken start hidden in a legacy sound cue", () => {
  const picture = "画面描述：三人合影静止呈现，依次标出左边的人和右边的人。";
  const sound = "音效：轻微风声中，约第1秒开口：";
  const rows = [shot,row("frame",picture),row("wind",sound),{...row("voice","大家好。"),videoRole:"dialogue"}];
  expect(shotOutputSource(rows,0,"image")?.prompt).toBe("三人合影，左边的人和右边的人。");
  expect(shotOutputSource(rows,0,"video")?.prompt).toBe("三人合影静止呈现，依次标出左边的人和右边的人。");
  expect(shotOutputSource(rows,0,"sfx")?.prompt).toBe("轻微风声");
  expect(shotOutputSource(rows,0,"subtitle")).toMatchObject({prompt:"大家好。",label:"旁白｜约第1秒开口"});
  const sheet = shotDirections([picture,sound].join("\n"));
  expect(sheet.timing).toContain("旁白｜约第1秒开口");
  expect(sheet.sound).toEqual(["音效：轻微风声"]);
});
