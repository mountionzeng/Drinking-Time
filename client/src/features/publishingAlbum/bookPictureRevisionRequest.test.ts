import { expect, it } from "vitest";
import { bookPictureLightingRequest, nextBookShotAfterTake, resolveBookPictureLighting } from "./bookPictureRevisionRequest";
import type { PictureShot } from "./ShotPictureVersions";

const source = "03的两张图我都觉得太暗了，可以再调亮一点，第二张图是可以看见太阳落山的样子";
const shots = [
  {chapterId:21,placements:[]},
  {chapterId:21,placements:[{blockId:"source-02"}]},
  {chapterId:21,plan:[{number:1,url:"/room"},{number:2,url:"/sunset"}],
    placements:[{blockId:"outdoors",url:"/sunset",imageId:22},{blockId:"indoors",url:"/room",imageId:11}]},
] as PictureShot[];

it("binds colloquial numbered feedback to authored picture positions and keeps the sunset on the second", () => {
  const request = bookPictureLightingRequest(source)!;
  const edits = resolveBookPictureLighting(request,shots);
  expect(edits.map(edit=>edit.frame?.imageId)).toEqual([11,22]);
  expect(edits[0].text).not.toContain("太阳落山");
  expect(edits[1].text).toContain("太阳落山");
  expect(bookPictureLightingRequest("第二张图调亮一点")).toBeUndefined();
});

it("uses the actual originating book frame and does not guess when its edition no longer matches", () => {
  const reference = {chapterId:21,moduleId:"source-02"};
  expect(nextBookShotAfterTake(shots,undefined,reference)).toBe(3);
  expect(nextBookShotAfterTake(shots,undefined,{...reference,chapterId:22})).toBeUndefined();
  expect(nextBookShotAfterTake(shots,undefined,{chapterId:21,moduleId:"outdoors"})).toBeUndefined();
});

it("advances a paired render from its shot heading, within the same chapter", () => {
  const renderShots = [
    { ...shots[2], moduleId: "shot-03" },
    { ...shots[2], moduleId: "shot-04", placements: [] },
    { ...shots[2], chapterId: 49, moduleId: "trial", placements: [] },
  ];
  expect(nextBookShotAfterTake(renderShots, undefined, { chapterId: 21, moduleId: "shot-03" })).toBe(2);
  expect(nextBookShotAfterTake(renderShots, undefined, { chapterId: 21, moduleId: "shot-04" })).toBeUndefined();
});
