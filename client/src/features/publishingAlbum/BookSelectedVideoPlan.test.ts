import { expect, it } from "vitest";
import type { ChatMessage } from "../storyAgent/types";
import { selectedBookVideoResults } from "./BookSelectedVideoPlan";
import { bookChangeReplyId, bookToneEditReplyId, bookToneThenMotion, bookVideoCards, bookVideoChange } from "./bookVideoChanges";
import { revisedBookBeat } from "@shared/warehouseVideoSequence";

it("restores the paid result on its original card and keeps later requests open", () => {
  const stableShotId = "book:4:" + "a".repeat(32);
  const message = (id:string,timestamp:number):ChatMessage => ({id,timestamp,role:"assistant",content:""});
  const original = message(`book-selected-video:12:13:${stableShotId}:original`,1);
  const newer = message(`book-selected-video:12:13:${stableShotId}:new`,9);
  const messages = [original,newer,message("warehouse-video-55-ready",8)];
  const take = {id:55,status:"available" as const,videoUrl:"/55.mp4",stableShotId,
    createdAt:new Date(3).toISOString(),parameterSnapshot:{selectedBookImageIds:[12,13]}};
  expect([...selectedBookVideoResults(messages,[take]).keys()]).toEqual([original.id]);
  for (const other of [{...take,id:54},{...take,stableShotId:"other"},{...take,parameterSnapshot:{selectedBookImageIds:[12,14]}}]) {
    expect(selectedBookVideoResults(messages,[other]).size).toBe(0);
  }
});

it("keeps the result of an ordered four-picture edit on the card with the matching playback order", () => {
  const shot="book:21:"+"a".repeat(32);
  const message=(id:string,timestamp:number):ChatMessage=>({id,timestamp,role:"assistant",content:""});
  const correct=message(`book-selected-video:1:3:2:4:${shot}:a`,1);
  const other=message(`book-selected-video:1:2:3:4:${shot}:b`,2);
  const receipt=message("warehouse-video-18-ready",4);
  const results=selectedBookVideoResults([correct,other,receipt],[{
    id:18,status:"available",videoUrl:"/video.mp4",stableShotId:shot,createdAt:new Date(3).toISOString(),
    parameterSnapshot:{selectedBookImageIds:[1,3,2,4]},
  }]);
  expect([...results.keys()]).toEqual([correct.id]);
});

it("resumes the same shot and pictures after reopening, and rebuilds active directions from saved chat", () => {
  const shot="book:21:"+"a".repeat(32);
  const root="a0df7364-e6f9-4192-b1b3-c86a7bc9b4be";
  const messages:ChatMessage[]=[];
  function add(id:string,role:ChatMessage["role"]="assistant",content="") {
    messages.push({id,role,content,timestamp:messages.length});
  }
  add("book-selected-video:12:13:"+shot+":"+root);
  function revise(text:string,expectedPart:0|1|2,receipt?:number) {
    const card=bookVideoCards(messages).latest.get(root)!;
    const turn=crypto.randomUUID();
    const user="book-production:"+turn;
    const change=bookVideoChange(text,card.turnId ? card.part : undefined);
    expect(change?.part).toBe(expectedPart);
    add(user,"user",text);
    add(bookChangeReplyId(card,change!.part,receipt,user));
    return bookVideoCards(messages).latest.get(root)!;
  }
  const first=revise("第05镜前半段不要改，后半段改为两名战士从屋里走出来。",2,1725);
  const second=revise("改为两名战士把担架稳稳抬进屋里。",2);
  expect(second.directions.join("")).not.toContain("走出来");
  const final=revise("最后一截木柄完全过门槛后，镜头留在屋外停两秒。",2);
  expect(final).toMatchObject({dirty:2,base:1725});
  const beat=revisedBookBeat({performance:"旧动作",camera:"旧机位",ending:"旧结尾",direction:""},final.directions[1]);
  expect(beat).toMatchObject({performance:"两名战士把担架稳稳抬进屋里",camera:"镜头留在屋外停两秒",ending:"最后一截木柄完全过门槛后，镜头留在屋外停两秒"});
  const reopened="book-selected-video:13:12:"+shot+":"+crypto.randomUUID();
  add(reopened);
  const restored=bookVideoCards(JSON.parse(JSON.stringify(messages)));
  expect(restored.byId.get(reopened)).toEqual(final);
  expect(restored.latestMessage.get(root)).toBe(reopened);
  expect(restored.byId.get(first.id)).toEqual(first);
  const longer=revise("改成停三秒。",2);
  const longerBeat=revisedBookBeat(beat,longer.directions[1]);
  expect(longerBeat.performance).toBe(beat.performance);
  expect(longerBeat.camera).toBe("镜头留在屋外停三秒");
  expect(longerBeat.ending).toContain("木柄完全过门槛");
  expect(longerBeat.direction).not.toContain("两秒");
  const both=revise("前半段改为让最后一个人转过墙角。",1);
  expect(both.dirty).toBe(0);
  expect(both.directions[1]).toEqual(longer.directions[1]);
  const changedAgain=revise("前半段改为队伍停下，后半段改为战士迈过门槛。",0,1990);
  expect(changedAgain.directions[0]).toBe("队伍停下");
  expect(changedAgain.directions[1]).toContain("战士迈过门槛");
  expect(changedAgain.directions[1]).not.toContain("队伍停下");
  for(const key of ["book-selected-video:12:14:"+shot,"book-selected-video:12:13:book:21:"+"b".repeat(32)]) {
    const id=key+":"+crypto.randomUUID();
    add(id);
    expect(bookVideoCards(messages).byId.get(id)?.directions).toEqual([null,null]);
  }
});

it("keeps questions, approvals and changes to the book or images in their existing chat flows", () => {
  for(const words of ["后半段多少钱","后半段怎么做","后半段换图","帮我播放后半段","调整后半段时长","后半段先别改","前半段保留","把书稿结尾改一下","确认渲染","最后怎么拍？"])
    expect(bookVideoChange(words,2)).toBeUndefined();
  expect(bookVideoChange("最后定格在门槛上")?.part).toBe(2);
  expect(bookVideoChange("前半段保留后半段改成两人抬担架进屋")?.part).toBe(2);
  expect(bookVideoChange("我希望战士把担架抬进屋里")?.part).toBe(0);
  expect(bookVideoChange("后半段满意了")).toBeUndefined();
  expect(bookVideoChange("后半段保留人物动作，镜头改为缓慢拉远")?.part).toBe(2);
});

it("uses the matched second picture for the entry and restores both steps after a reload", () => {
  const text="我觉得这前后的颜色差的有点远，你先把最后的颜色调的跟前面的颜色一样，然后最后他们是进了这个门，而不是从这个门里面退出来。我们想到最方便的操作就是定位这张图，然后直接在对话框说想怎么改对话框会识别出来第一部第二部该怎么做。";
  const change=bookToneThenMotion(text)!;
  expect(change.motion).toContain("最后一人跨过门槛");
  expect(change.motion).not.toMatch(/退出来|对话框/u);
  expect(bookToneThenMotion("第一步调色和上一张一致，第二步让人物走进屋")).toBeDefined();
  for (const s of ["将前面颜色调到和后面一样，然后进门","暂不修改最后的颜色跟前面一样，然后进门","最后的颜色和前面一样吗？然后进门","最后的颜色跟前面一样，然后不要改动作"]) expect(bookToneThenMotion(s)).toBeUndefined();
  const turn=crypto.randomUUID(), root=crypto.randomUUID(), shot="book:21:"+"b".repeat(32);
  const user="book-production:"+turn;
  const id=bookToneEditReplyId(root,shot,12,13,14,17,user);
  const rows:ChatMessage[]=[{id:user,role:"user",content:text,timestamp:1},{id,role:"assistant",content:"",timestamp:2}];
  const card=bookVideoCards(JSON.parse(JSON.stringify(rows))).latest.get(root)!;
  expect(card).toMatchObject({source:{stableShotId:shot,imageIds:[12,14]},base:17,dirty:2,directions:[null,change.motion.replace(/。/gu,"")]});
  const beat=revisedBookBeat({performance:"目送战士把担架抬进屋",camera:"镜头留在屋外",ending:"最后一截木柄过门，再停两秒",direction:""},card.directions[1]);
  expect(beat.direction).toMatch(/战士把担架抬进屋.*门槛.*停两秒/u);
  const follow="book-production:"+crypto.randomUUID();
  rows.push({id:follow,role:"user",content:"后半段改成停三秒。",timestamp:3},
    {id:bookChangeReplyId(card,2,undefined,follow),role:"assistant",content:"",timestamp:4});
  expect(bookVideoCards(rows).latest.get(root)).toMatchObject({base:17,source:card.source,tone:card.tone});
});
