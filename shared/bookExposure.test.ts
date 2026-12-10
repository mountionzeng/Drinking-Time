import { expect, it } from "vitest";
import { bookExposureIntent, inheritedBookExposure } from "./bookExposure";

it("inherits confirmed exposure in manuscript order and follows a new reference from its own shot", () => {
  const shots=[1,2,3,4].map(n=>({chapterId:21,moduleId:"s"+n}));
  const previous={imageId:9,levels:[8,32,72]}, next={imageId:13,levels:[12,48,85]};
  const refs={"21:s2":previous,"21:s4":next,"22:s3":next};
  expect(inheritedBookExposure(refs,shots,0)).toBeUndefined();
  expect(inheritedBookExposure(refs,shots,2)).toMatchObject({...previous,shotNo:2});
  expect(inheritedBookExposure(refs,shots,3)).toMatchObject({...next,shotNo:4});
  expect(inheritedBookExposure({...refs,"21:s2":next},shots,2)?.imageId).toBe(13);
  expect(inheritedBookExposure(refs,[{chapterId:23,moduleId:"s2"}],0)).toBeUndefined();
});

it("distinguishes an approved brightness reference from a local change or a question", () => {
  expect(bookExposureIntent("第05镜图片 #2559 的明暗已经确认，后续镜头都沿用这个明暗。")).toMatchObject({shotNo:5,imageId:2559});
  expect(bookExposureIntent("这张图的明暗可以，后面都按这个走")).toBeDefined();
  expect(bookExposureIntent("后续镜头的明暗改用第07镜的 #3000")).toMatchObject({shotNo:7,imageId:3000});
  for(const text of ["第05镜亮一些","这张不错","后面也要用这个明暗吗？","不要沿用这张的明暗","明暗还没有确认","只在这一镜用这个亮度"])
    expect(bookExposureIntent(text)).toBeUndefined();
});

it("resolves the source shot when the author uses the numbers printed on the storyboard", () => {
  expect(bookExposureIntent("我在05已经确认了画面整体的明暗程度06还是按照原来的走，这个美术也是需要随时更新的."))
    .toMatchObject({shotNo:5});
  expect(bookExposureIntent("05的明暗定了，后面都照着走")).toMatchObject({shotNo:5});
  expect(bookExposureIntent("06镜还没跟上，我在05已经确认了整体明暗")).toMatchObject({shotNo:5});
  expect(bookExposureIntent("第05镜的明暗尚未确定")).toBeUndefined();
  expect(bookExposureIntent("如果05的明暗确认了，后面就都沿用")).toBeUndefined();
});
