import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  toastError: vi.fn(),
  popoverProps: null as Record<string, any> | null,
  contentProps: null as Record<string, any> | null,
}));

vi.mock("sonner", () => ({
  toast: { error: hoisted.toastError },
}));

vi.mock("@/features/uiLanguage/UiLanguage", () => ({
  useUiText: () => (text: string) => text,
}));

vi.mock("@/components/ui/popover", () => ({
  Popover: (props: Record<string, any>) => {
    hoisted.popoverProps = props;
    return React.createElement("div", { "data-mock": "popover" }, props.children);
  },
  PopoverTrigger: (props: Record<string, any>) =>
    React.createElement("div", { "data-mock": "trigger" }, props.children),
  PopoverContent: (props: Record<string, any>) => {
    hoisted.contentProps = props;
    return React.createElement("div", { "data-mock": "content" }, props.children);
  },
}));

// Lightweight synchronous hook harness for Node-env unit tests (no jsdom installed).
const hookStates: unknown[] = [];
const hookRefs: Array<{ current: unknown }> = [];
const hookEffectCleanups: Array<(() => void) | undefined> = [];
let stateIdx = 0;
let refIdx = 0;
let effectIdx = 0;
const pendingEffects: Array<{ idx: number; fn: () => void | (() => void) }> = [];

function resetHarness() {
  hookStates.length = 0;
  hookRefs.length = 0;
  hookEffectCleanups.forEach(fn => fn?.());
  hookEffectCleanups.length = 0;
  stateIdx = 0;
  refIdx = 0;
  effectIdx = 0;
  pendingEffects.length = 0;
  hoisted.popoverProps = null;
  hoisted.contentProps = null;
  hoisted.toastError.mockClear();
}

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useState: (initial: unknown) => {
      const i = stateIdx++;
      if (!(i in hookStates)) {
        hookStates[i] =
          typeof initial === "function" ? (initial as () => unknown)() : initial;
      }
      const setState = (next: unknown) => {
        hookStates[i] =
          typeof next === "function"
            ? (next as (prev: unknown) => unknown)(hookStates[i])
            : next;
      };
      return [hookStates[i], setState];
    },
    useRef: (initial: unknown) => {
      const i = refIdx++;
      if (!(i in hookRefs)) hookRefs[i] = { current: initial };
      return hookRefs[i];
    },
    useCallback: <T,>(fn: T) => fn,
    useEffect: (fn: () => void | (() => void)) => {
      const i = effectIdx++;
      pendingEffects.push({ idx: i, fn });
    },
  };
});

import { TimelineVideoSpeedControl } from "./TimelineVideoSpeedControl";

function findByTestId(
  node: unknown,
  testId: string
): Record<string, any> | null {
  if (!node || typeof node !== "object") return null;
  const el = node as { props?: Record<string, any> };
  if (el.props?.["data-testid"] === testId) return el.props;
  for (const child of React.Children.toArray(el.props?.children)) {
    const found = findByTestId(child, testId);
    if (found) return found;
  }
  return null;
}

function renderControl(
  props: React.ComponentProps<typeof TimelineVideoSpeedControl>
) {
  stateIdx = 0;
  refIdx = 0;
  effectIdx = 0;
  pendingEffects.length = 0;
  const tree = TimelineVideoSpeedControl(props) as React.ReactElement<any>;
  (tree.type as (p: any) => React.ReactElement)(tree.props);
  // PopoverContent is wrapped in mock fn; invoke its component props directly.
  const children = React.Children.toArray(tree.props.children);
  const contentWrapper = children[1] as React.ReactElement<any>;
  const contentEl = contentWrapper.type as (p: any) => React.ReactElement;
  contentEl(contentWrapper.props);
  const sliderProps = findByTestId(contentWrapper, "context-bar-video-speed-slider");
  return { sliderProps: sliderProps!, contentProps: hoisted.contentProps!, popoverProps: hoisted.popoverProps! };
}

function createFakeWindow() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    addEventListener: (event: string, fn: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
    removeEventListener: (event: string, fn: () => void) => {
      listeners.get(event)?.delete(fn);
    },
    dispatch: (event: string) => {
      for (const fn of [...(listeners.get(event) ?? [])]) {
        listeners.get(event)?.delete(fn);
        fn();
      }
    },
  };
}

describe("TimelineVideoSpeedControl", () => {
  let fakeWindow: ReturnType<typeof createFakeWindow>;

  beforeEach(() => {
    vi.useFakeTimers();
    resetHarness();
    fakeWindow = createFakeWindow();
    (globalThis as any).window = fakeWindow;
    (globalThis as any).React = React;
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as any).window;
    delete (globalThis as any).React;
  });

  const target = {
    type: "story-shot" as const,
    stableShotId: "shot-1",
    shotNo: 1,
  };

  it("opens upward above the context action bar so the selected clip stays visible", () => {
    const { contentProps } = renderControl({
      target,
      playbackRate: 1,
      buttonClassName: "btn",
      onChangeRate: vi.fn(),
    });
    expect(contentProps.side).toBe("top");
    expect(contentProps.sideOffset).toBe(8);
    expect(contentProps.collisionPadding).toBe(8);
  });

  it("commits dragged rate when releasing outside the slider via window pointerup", async () => {
    const onChangeRate = vi.fn(async () => {});
    const { sliderProps } = renderControl({
      target,
      playbackRate: 1,
      buttonClassName: "btn",
      onChangeRate,
    });

    sliderProps.onPointerDown({ pointerId: 1, currentTarget: {} });
    sliderProps.onChange({ target: { value: "1.5" } });
    expect(onChangeRate).not.toHaveBeenCalled();

    // Release happens outside the slider element.
    fakeWindow.dispatch("pointerup");
    await vi.runAllTimersAsync();
    expect(onChangeRate).toHaveBeenCalledTimes(1);
    expect(onChangeRate).toHaveBeenCalledWith(target, 1.5);
  });

  it("commits the dragged value even when the browser fires pointercancel", async () => {
    const onChangeRate = vi.fn(async () => {});
    const { sliderProps } = renderControl({
      target,
      playbackRate: 1,
      buttonClassName: "btn",
      onChangeRate,
    });

    sliderProps.onPointerDown({ pointerId: 2, currentTarget: {} });
    sliderProps.onChange({ target: { value: "2" } });
    sliderProps.onPointerCancel();
    await vi.runAllTimersAsync();

    expect(onChangeRate).toHaveBeenCalledTimes(1);
    expect(onChangeRate).toHaveBeenCalledWith(target, 2);
  });

  it("commits direct track clicks (change without pointerdown) and flushes on popover close", async () => {
    const onChangeRate = vi.fn(async () => {});
    const { sliderProps, popoverProps } = renderControl({
      target,
      playbackRate: 1,
      buttonClassName: "btn",
      onChangeRate,
    });

    sliderProps.onChange({ target: { value: "1.25" } });
    popoverProps.onOpenChange(false);
    await vi.runAllTimersAsync();

    expect(onChangeRate).toHaveBeenCalledTimes(1);
    expect(onChangeRate).toHaveBeenCalledWith(target, 1.25);
  });

  it("rolls back draft rate and shows toast.error when onChangeRate rejects", async () => {
    const onChangeRate = vi.fn(async () => {
      throw new Error("保存失败测试");
    });
    const { sliderProps } = renderControl({
      target,
      playbackRate: 1,
      buttonClassName: "btn",
      onChangeRate,
    });

    sliderProps.onChange({ target: { value: "1.75" } });
    await vi.advanceTimersByTimeAsync(150);
    await Promise.resolve();

    expect(onChangeRate).toHaveBeenCalledWith(target, 1.75);
    expect(hoisted.toastError).toHaveBeenCalledWith("保存失败测试");

    const rerendered = renderControl({
      target,
      playbackRate: 1,
      buttonClassName: "btn",
      onChangeRate,
    });
    expect(rerendered.sliderProps.value).toBe(1);
  });
});
