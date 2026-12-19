import { describe, expect, it } from "vitest";
import { approach, inkDirection } from "./WatercolorScrollInk";

describe("inkDirection", () => {
  it("向上滚是 up，向下滚是 down，没动是 null", () => {
    expect(inkDirection(100, 40, "y")).toBe("up");
    expect(inkDirection(40, 100, "y")).toBe("down");
    expect(inkDirection(40, 40, "y")).toBeNull();
    // 元素第一次滚动是从 0 起步
    expect(inkDirection(0, 250, "y")).toBe("down");
  });
  it("横向用 left / right", () => {
    expect(inkDirection(10, 0, "x")).toBe("left");
    expect(inkDirection(0, 10, "x")).toBe("right");
  });
});

describe("approach", () => {
  it("单调趋近目标，不越过，且与帧拆分无关", () => {
    const once = approach(0, 1, 32, 110);
    const twice = approach(approach(0, 1, 16, 110), 1, 16, 110);
    expect(once).toBeGreaterThan(0);
    expect(once).toBeLessThan(1);
    expect(twice).toBeCloseTo(once, 6);
  });
  it("落得比涨得慢（时间常数大）", () => {
    const rise = approach(0, 1, 100, 110);
    const fall = 1 - approach(1, 0, 100, 380);
    expect(fall).toBeLessThan(rise);
  });
});
