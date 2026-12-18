import { describe, expect, it } from "vitest";
import { spawnBloom } from "./WatercolorClickBloom";

/** 项目的测试在 node 环境里跑，没有 DOM，所以用一个最小的假 document。 */
function fakeDocument() {
  const live: any[] = [];
  const makeEl = () => {
    const props = new Map<string, string>();
    const attrs = new Map<string, string>();
    const el: any = {
      className: "",
      style: {
        left: "",
        top: "",
        setProperty: (k: string, v: string) => props.set(k, v),
      },
      props,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k),
      addEventListener: () => {},
      remove: () => {
        const i = live.indexOf(el);
        if (i >= 0) live.splice(i, 1);
      },
    };
    return el;
  };
  const doc: any = {
    createElement: makeEl,
    querySelectorAll: () => [...live],
    body: { appendChild: (el: any) => live.push(el) },
  };
  return { doc: doc as Document, live };
}

describe("WatercolorClickBloom.spawnBloom", () => {
  it("在点击位置放一个晕染元素，并对读屏隐藏", () => {
    (globalThis as any).window = { setTimeout: () => 0 };
    const { doc, live } = fakeDocument();
    spawnBloom(120, 80, "oklch(0.74 0.11 153 / 85%)", doc);
    expect(live).toHaveLength(1);
    expect(live[0].className).toBe("shiguang-click-bloom");
    expect(live[0].style.left).toBe("120px");
    expect(live[0].style.top).toBe("80px");
    expect(live[0].getAttribute("aria-hidden")).toBe("true");
    expect(live[0].props.get("--bloom-pigment")).toBe("oklch(0.74 0.11 153 / 85%)");
  });

  it("同时最多留 6 团，连点时不会堆满页面", () => {
    (globalThis as any).window = { setTimeout: () => 0 };
    const { doc, live } = fakeDocument();
    for (let i = 0; i < 10; i += 1) spawnBloom(i, i, "red", doc);
    expect(live.length).toBeLessThanOrEqual(6);
  });
});
