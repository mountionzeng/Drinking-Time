import { describe, expect, it, vi } from "vitest";
import { bindStoryboardClickToSeek, storyboardClickSeekMs } from "./storyboardClickToSeek";

// 1 秒 = 100px，总长 10 秒。
const viewport = { totalMs: 10_000, scale: 100, contentWidth: 1000 };

/** 用 closest 模拟元素所在的祖先链。 */
const within = (...ancestors: string[]) =>
  ({
    closest: (selector: string) =>
      ancestors.find(a => selector.split(", ").includes(a)) ?? null,
  }) as unknown as Element;

describe("storyboardClickSeekMs", () => {
  it("maps a click inside the track area to its time", () => {
    expect(storyboardClickSeekMs({ target: within(), clientX: 300, contentLeft: 50, viewport })).toBe(2500);
  });

  it("ignores headers, the action bar, the ruler and form controls", () => {
    for (const area of [
      '[role="rowheader"]',
      "[data-storyboard-header-rail]",
      '[data-testid="timeline-context-action-bar"]',
      '[data-testid="storyboard-timeline-ruler"]',
      "input",
    ]) {
      expect(storyboardClickSeekMs({ target: within(area), clientX: 300, contentLeft: 50, viewport })).toBeNull();
    }
  });

  it("ignores clicks left of the content or past its end", () => {
    expect(storyboardClickSeekMs({ target: within(), clientX: 40, contentLeft: 50, viewport })).toBeNull();
    expect(storyboardClickSeekMs({ target: within(), clientX: 1100, contentLeft: 50, viewport })).toBeNull();
  });
});

describe("bindStoryboardClickToSeek", () => {
  const setup = () => {
    const target = new EventTarget();
    const onSeek = vi.fn();
    bindStoryboardClickToSeek(target as unknown as HTMLElement, {
      contentLeft: () => 0,
      viewport: () => viewport,
      onSeek,
    });
    const fire = (type: string, init: Partial<PointerEvent>) => {
      const event = new Event(type) as PointerEvent;
      Object.assign(event, { button: 0, pointerId: 1, clientY: 10, ...init });
      Object.defineProperty(event, "target", { value: within() });
      target.dispatchEvent(event);
    };
    return { fire, onSeek };
  };

  it("seeks after a plain click", async () => {
    const { fire, onSeek } = setup();
    fire("pointerdown", { clientX: 420 });
    fire("pointerup", { clientX: 421 });
    await new Promise(r => setTimeout(r, 0));
    expect(onSeek).toHaveBeenCalledWith(4210);
  });

  it("does not seek after a drag or a modified click", async () => {
    const { fire, onSeek } = setup();
    fire("pointerdown", { clientX: 100 });
    fire("pointerup", { clientX: 160 });
    fire("pointerdown", { clientX: 100, shiftKey: true });
    fire("pointerup", { clientX: 100 });
    fire("pointerdown", { clientX: 100, button: 2 });
    fire("pointerup", { clientX: 100 });
    await new Promise(r => setTimeout(r, 0));
    expect(onSeek).not.toHaveBeenCalled();
  });
});
