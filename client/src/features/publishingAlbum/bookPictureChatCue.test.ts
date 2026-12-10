import { expect, it } from "vitest";
import { newWritingBlock, writingStyleOf, blockBody } from "./chapterBlockTree";
import {
  pictureChatAnswer,
  pictureChatRequest,
  resolvePictureChat,
} from "./bookPictureChatCue";
import { shotCueSourceKey } from "./savedShotCue";

const owner = { ...newWritingBlock("屋内开会"), format: "shot" as const };
const one = newWritingBlock("画面｜第 1 张：众人围坐。", owner.id);
const two = newWritingBlock("画面｜第 2 张：门外有人。", owner.id);
const rows = [owner, one, two];
const chapter = {
  id: 12,
  blocks: { body: blockBody(rows), writingStyle: writingStyleOf(rows) },
};
const request = { storyId: 8, accountId: 9, action: "文字生成图片" };
it("keeps a unique legacy cue and refuses ambiguous, missing and reordered targets", () => {
  const target={...request,shot:"1",picture:"2"};
  const withText=(body:string)=>({...chapter,blocks:{...chapter.blocks,body}});
  const duplicate=withText(chapter.blocks.body.replace("第 1 张","第 2 张"));
  expect(resolvePictureChat([duplicate],"work",target).reply).toContain("同号图位");
  const legacy=withText(chapter.blocks.body.replace("画面｜第 1 张","画面"));
  expect(resolvePictureChat([legacy],"work",{...target,picture:"1"})).toMatchObject({moduleId:one.id,shotId:owner.id});
  expect(resolvePictureChat([{id:12,blocks:{body:chapter.blocks.body}}],"work",target).moduleId).toBeUndefined();
  const first=resolvePictureChat([chapter],"work",request);
  const moved={...chapter,blocks:{body:blockBody([owner,two,one]),writingStyle:writingStyleOf([owner,two,one])}};
  expect(resolvePictureChat([moved],"work",{...target,basis:first.basis}).moduleId).toBeUndefined();
});
it("previews additions for the selected cue and keeps their count across a follow-up choice", () => {
  const words = "原文保留，这段一张图交代不清，帮我再补两张图。";
  expect(pictureChatRequest(words)).toMatchObject({extraPictures:2});
  expect(pictureChatRequest("给第07镜第2张多配几张图")).toMatchObject({shot:"07",picture:"2",extraPictures:0});
  expect(pictureChatRequest("这段拆成三张图")).toMatchObject({extraPictures:2});
  for (const other of ["先不用补图","不需要加一张图","增加图片的亮度。","再加两张参考图","生成两张候选","一张图讲得很清楚。"])
    expect(pictureChatRequest(other)).toBeUndefined();
  const add = {...request,...pictureChatRequest(words)};
  expect(resolvePictureChat([chapter],"v1",add)).toMatchObject({pick:1});
  expect(resolvePictureChat([chapter],"v1",{...add,focusedCue:{chapterId:12,moduleId:two.id}})).toMatchObject({moduleId:two.id});
  expect(resolvePictureChat([chapter],"v1",{...add,focusedCue:{chapterId:14,moduleId:two.id}})).toMatchObject({pick:1});
  expect(resolvePictureChat([chapter],"v1",{...add,extraPictures:99}).reply).toContain("1 到 8");
  expect(pictureChatAnswer("第二张",[{id:"book-production:x",role:"user",content:words},
    {id:"book-draw|v1|1|x|nonce",role:"assistant",content:"哪一张？"}])).toMatchObject({extraPictures:2,picture:"二"});
});
it("asks for the shot and picture and opens the same stable cue as its manuscript button", () => {
  const extra = { ...newWritingBlock("回家"), format: "shot" as const };
  const other = {
    id: 13,
    blocks: { body: blockBody([extra]), writingStyle: writingStyleOf([extra]) },
  };
  const chapters = [chapter, other];
  const choose = resolvePictureChat(chapters, "v1", request);
  expect(choose).toMatchObject({
    pick: 0,
    reply: expect.stringContaining("第 2 镜 · 回家"),
  });
  const action = { ...request, shot: "一", basis: choose.basis };
  const round = resolvePictureChat(chapters, "v1", action);
  expect(round).toMatchObject({
    pick: 1,
    reply: expect.stringContaining("第 2 张 · 门外有人"),
  });
  expect(
    resolvePictureChat(chapters, "v1", { ...action, picture: "二" })
  ).toMatchObject({
    chapterId: 12,
    moduleId: two.id,
    sourceKey: shotCueSourceKey(rows, 2, "image"),
  });
  expect(resolvePictureChat(chapters, "v2", action).reply).toContain(
    "切换或修改"
  );
  expect(
    resolvePictureChat(chapters, "v1", { ...action, picture: "三" }).moduleId
  ).toBeUndefined();
});
it("prefers the full manuscript for a duplicated shot number and preserves standalone shot numbering", () => {
  const draft = {
    id: 14,
    blocks: {
      ...chapter.blocks,
      shotTextOrigin: {
        shotId: "s",
        trialId: "t",
        shotNo: 1,
        source: "单镜试稿",
      },
    },
  };
  const target = { ...request, shot: "1", picture: "1" };
  expect(resolvePictureChat([chapter, draft], "v1", target).chapterId).toBe(12);
  expect(resolvePictureChat([draft], "v1", target).chapterId).toBe(14);
});
it("restores only this pending conversation after reload and keeps the author's exact description", () => {
  const user = {
    role: "user",
    id: "book-production:abc",
    content: "文字生成图片：室内，画幅 3:2。",
  };
  const pick = {
    role: "assistant",
    id: "book-draw|scope|3|abc|nonce",
    content: "想先做哪张？",
  };
  expect(pictureChatAnswer("第二张", [user, pick])).toMatchObject({
    shot: "3",
    picture: "二",
    basis: "scope",
    description: "室内，画幅 3:2。",
  });
  expect(
    pictureChatAnswer("第二张", [
      user,
      pick,
      { ...pick, id: "book-frame|3|key" },
    ])
  ).toBeUndefined();
  expect(pictureChatRequest("把第三镜第二张渲染成画面")).toMatchObject({
    shot: "三",
    picture: "二",
  });
  expect(pictureChatRequest("确认生成两张")).toBeUndefined();
  expect(pictureChatRequest("制作第三镜的视频")).toBeUndefined();
});
