import { describe, expect, it } from "vitest";
import { assessHandoffRegions, handoffPictureDirection } from "./bookHandoff";

const sling = [0.45, 0.02, 0.53, 0.43];
const box = [0.35, 0.4, 0.7, 0.57];
const palm = [0.5, 0.56, 0.62, 0.65];

describe("单幅画面的接应关系", () => {
  it("requires separate hand regions below the same supported object, and leaves ownership for visual review", () => {
    const below = [0.36, 0.56, 0.44, 0.66], above = [0.36,0.35,0.44,0.41];
    const check = (hands: number[][]) => assessHandoffRegions([sling],[box],hands,2);
    expect(check([palm])).toBe("hands-unresolved");
    expect(check([palm,palm])).toBe("hands-unresolved");
    expect(check([palm,above])).toBe("hands-unresolved");
    expect(check([palm,below])).toBe("check-owner");
  });
  it("说明仍悬着的是哪件物品，以及手刚碰到它的哪一处", () => {
    const text = handoffPictureDirection("吊带", "药箱", "箱底", "掌心");
    expect(text).toContain("吊带仍承着药箱");
    expect(text).toContain("掌心刚碰到同一件药箱的箱底");
  });

  it("检查同一件物品，分属两件物品的接触不凑在一起", () => {
    const left = [0.12, 0.36, 0.24, 0.52], right = [0.72, 0.36, 0.83, 0.52];
    expect(assessHandoffRegions([[0.17,0,0.19,0.4]], [left,right], [[0.73,0.51,0.82,0.56]])).toBe("different-items");
  });

  it("缺少承载、由上而下或手与物品相接的证据时分别说明", () => {
    expect(assessHandoffRegions([], [box], [palm])).toBe("support-unseen");
    expect(assessHandoffRegions([sling], [], [palm])).toBe("item-unseen");
    expect(assessHandoffRegions([[0.17,0.05,0.2,0.4]], [box], [palm])).toBe("support-apart");
    expect(assessHandoffRegions([[0.4,0.55,0.45,0.9]], [box], [palm])).toBe("support-apart");
    expect(assessHandoffRegions([sling], [box], [])).toBe("hands-unseen");
    expect(assessHandoffRegions([sling], [box], [[0.85,0.75,0.92,0.85]])).toBe("hands-apart");
    expect(assessHandoffRegions([sling], [box], [palm])).toBe("check-moment");
  });
});
