import { pxToMs, type TimelineViewport } from "@shared/timelineViewport";

/** 按下和松开之间移动超过这个距离就算拖动，不落播放头。 */
export const CLICK_TO_SEEK_MAX_MOVE_PX = 4;

/**
 * 点不落播放头的区域：表头、操作栏、弹出菜单和各种表单控件。
 * 时间标尺有自己的点击定位，也排除，避免定位两次。
 */
const CLICK_TO_SEEK_EXCLUDE = [
  '[role="rowheader"]',
  '[data-storyboard-header-rail]',
  '[data-testid="timeline-context-action-bar"]',
  '[data-testid="storyboard-timeline-ruler"]',
  '[role="menu"]',
  '[role="dialog"]',
  'input',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
].join(", ");

/** 时间轴内容区里点到的这一点对应的毫秒数；点在表头、操作栏等区域时返回 null。 */
export function storyboardClickSeekMs(input: {
  target: Element | null;
  clientX: number;
  contentLeft: number;
  viewport: TimelineViewport;
}): number | null {
  const { target, clientX, contentLeft, viewport } = input;
  if (!target || target.closest(CLICK_TO_SEEK_EXCLUDE)) return null;
  const x = clientX - contentLeft;
  if (!Number.isFinite(x) || x < 0 || x > viewport.contentWidth + 0.5) return null;
  const raw = pxToMs(viewport, x);
  if (!Number.isFinite(raw)) return null;
  return Math.max(0, Math.min(Math.max(0, viewport.totalMs), Math.round(raw)));
}

/**
 * 在整条时间轴上「点哪里，播放头就到哪里」。
 *
 * 只在捕获阶段记下按下位置、在冒泡阶段之后（setTimeout 0）落播放头，
 * 所以各轨道原有的选中、拖动、右键菜单都先照常处理；拖动、右键、带修饰键的点击不触发。
 */
export function bindStoryboardClickToSeek(element: HTMLElement, options: {
  /** 时间内容（第二列）左边缘的 clientX，随横向滚动变化。 */
  contentLeft: () => number;
  viewport: () => TimelineViewport;
  onSeek: (ms: number) => void;
  blocked?: () => boolean;
}) {
  let down: { pointerId: number; x: number; y: number } | null = null;
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) {
      down = null;
      return;
    }
    down = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const onUp = (event: PointerEvent) => {
    const start = down;
    down = null;
    if (!start || start.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_TO_SEEK_MAX_MOVE_PX) return;
    if (options.blocked?.()) return;
    const ms = storyboardClickSeekMs({
      target: event.target as Element | null,
      clientX: event.clientX,
      contentLeft: options.contentLeft(),
      viewport: options.viewport(),
    });
    if (ms == null) return;
    // 让各轨道自己的 pointerup / click（选中片段、关菜单等）先跑完，再落播放头。
    setTimeout(() => options.onSeek(ms), 0);
  };
  const onCancel = () => {
    down = null;
  };
  element.addEventListener("pointerdown", onDown, true);
  element.addEventListener("pointerup", onUp, true);
  element.addEventListener("pointercancel", onCancel, true);
  return () => {
    element.removeEventListener("pointerdown", onDown, true);
    element.removeEventListener("pointerup", onUp, true);
    element.removeEventListener("pointercancel", onCancel, true);
  };
}
