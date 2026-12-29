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

  it("snaps the clicked time to the nearest 30fps frame", () => {
    // 253px = 2530ms = 75.9 帧，落到第 76 帧 = 2533ms。
    expect(storyboardClickSeekMs({ target: within(), clientX: 303, contentLeft: 50, viewport })).toBe(2533);
    // 7696ms 这类不在帧上的值不应再出现。
    for (const x of [17, 123, 251, 407, 653, 911]) {
      const ms = storyboardClickSeekMs({ target: within(), clientX: x + 50, contentLeft: 50, viewport })!;
      expect(Math.abs(ms - Math.round((ms * 30) / 1000) * (1000 / 30))).toBeLessThan(1);
    }
  });

  it("never snaps past the end of the film", () => {
    expect(storyboardClickSeekMs({ target: within(), clientX: 1050, contentLeft: 50, viewport })).toBe(10_000);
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
    // 421px = 4210ms = 126.3 帧，落到第 126 帧 = 4200ms。
    expect(onSeek).toHaveBeenCalledWith(4200);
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
