import { describe, expect, it } from "vitest";
import { inkDirection } from "./WatercolorScrollInk";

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
