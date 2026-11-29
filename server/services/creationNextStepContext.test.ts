import { describe, expect, it } from "vitest";
import { applyCreationNextStepToReceipt } from "../../shared/creationNextStep";
import { gapsFromSources } from "./creationNextStepContext";

describe("gapsFromSources", () => {
  it("uses adopted material shots for missing images and book source for music", () => {
    const gaps = gapsFromSources({
      book: { missingImages: 2, missingMusic: 1 },
      materialShots: [
        { stableShotId: "s1", shotNo: 1, cueCode: "01", currentImage: { id: 1 }, currentVideo: null },
        { stableShotId: "s2", shotNo: 2, cueCode: "02", currentImage: null, currentVideo: null },
      ],
      currentShots: [
        { stableShotId: "s2", shotNo: 2, cueCode: "02", action: "", videoStart: "", videoEnd: "" },
      ],
    });
    expect(gaps.missingImages).toEqual([{ id: "s2", label: "第 02 镜" }]);
    expect(gaps.missingMusic).toBe(1);
    expect(gaps.videoGaps?.missingShotAction).toEqual([{ id: "s2", label: "第 02 镜" }]);
    expect(gaps.videoGaps?.missingStartEndFrames).toEqual([{ id: "s2", label: "第 02 镜" }]);
  });

  it("falls back to the book image count when there is no shot material", () => {
    const gaps = gapsFromSources({ book: { missingImages: 3, missingMusic: 0 } });
    expect(gaps.missingImages).toEqual([]);
    expect(gaps.missingImageCount).toBe(3);
    expect(gaps.missingMusic).toBe(0);
  });
  it("keeps unadopted book candidates out of the missing-image count", () => {
    const book = { missingImages: 9 };
    const row = { chapterId: 3, moduleId: "pier", choices: [{ id: 4 }] };
    expect(gapsFromSources({ book, bookPictures: [row] }).missingImageCount).toBe(0);
    const gaps = gapsFromSources({ book, bookPictures: [row, { ...row, moduleId: "boat", choices: [] }] });
    expect(gaps.missingImages).toEqual([{id:"book-shot-3-boat", label:"第 02 镜"}]);
  });
});

describe("production receipts stay at asking, not ordering", () => {
  it("does not quote or submit after a successful image receipt", () => {
    const result = applyCreationNextStepToReceipt({
      receipt: "01 已采用图片 #8。已显示在对应镜头。旧版本保留。",
      hasInProgressFilmTask: true,
      gaps: { missingImages: [{ label: "第 03 镜" }], missingMusic: 0 },
    });
    expect(result.receipt).toContain("先补这几张缺图（第 03 镜），先做音乐，还是自己看着办？");
    expect(result.quoted).toBe(false);
    expect(result.ordered).toBe(false);
  });
});
