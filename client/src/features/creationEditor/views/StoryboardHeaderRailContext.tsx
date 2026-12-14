import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type ReactNode,
} from "react";

export const STORYBOARD_TRACK_HEADER_COLLAPSED_WIDTH = 48;
export const STORYBOARD_TRACK_HEADER_EXPANDED_WIDTH = 176;
export const STORYBOARD_TRACK_HEADER_EXPAND_DELAY_MS = 300;
export const STORYBOARD_TRACK_HEADER_COLLAPSE_DELAY_MS = 180;

type TrackHeaderRailContextValue = {
  expanded: boolean;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onFocusCapture: () => void;
  onBlurCapture: (event: ReactFocusEvent<HTMLElement>) => void;
  setPinned: (token: symbol, pinned: boolean) => void;
};

const noop = () => {};

const DEFAULT_VALUE: TrackHeaderRailContextValue = {
  expanded: false,
  onPointerEnter: noop,
  onPointerLeave: noop,
  onFocusCapture: noop,
  onBlurCapture: noop,
  setPinned: noop,
};

const TrackHeaderRailContext =
  createContext<TrackHeaderRailContextValue>(DEFAULT_VALUE);

/**
 * 左侧轨道头平时收起成 48px（只露 V1、V2、C1、A1 等小图标），
 * 鼠标停留约 300ms、键盘聚焦或菜单打开时整体浮层展开到 176px，不推挤时间线。
 */
export function TrackHeaderRailProvider({
  children,
  defaultExpanded = false,
}: {
  children: ReactNode;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const hoveredRef = useRef(false);
  const focusedRef = useRef(false);
  const pinnedTokensRef = useRef<Set<symbol>>(new Set());
  const expandTimerRef = useRef<number | null>(null);
  const collapseTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (expandTimerRef.current != null && typeof window !== "undefined") {
      window.clearTimeout(expandTimerRef.current);
      expandTimerRef.current = null;
    }
    if (collapseTimerRef.current != null && typeof window !== "undefined") {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const scheduleCollapse = useCallback(() => {
    if (collapseTimerRef.current != null && typeof window !== "undefined") {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    if (
      hoveredRef.current ||
      focusedRef.current ||
      pinnedTokensRef.current.size > 0
    ) {
      return;
    }
    if (typeof window === "undefined") {
      setExpanded(false);
      return;
    }
    collapseTimerRef.current = window.setTimeout(() => {
      collapseTimerRef.current = null;
      if (
        !hoveredRef.current &&
        !focusedRef.current &&
        pinnedTokensRef.current.size === 0
      ) {
        setExpanded(false);
      }
    }, STORYBOARD_TRACK_HEADER_COLLAPSE_DELAY_MS);
  }, []);

  const onPointerEnter = useCallback(() => {
    hoveredRef.current = true;
    if (collapseTimerRef.current != null && typeof window !== "undefined") {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    if (expandTimerRef.current != null || typeof window === "undefined") return;
    expandTimerRef.current = window.setTimeout(() => {
      expandTimerRef.current = null;
      if (hoveredRef.current) setExpanded(true);
    }, STORYBOARD_TRACK_HEADER_EXPAND_DELAY_MS);
  }, []);

  const onPointerLeave = useCallback(() => {
    hoveredRef.current = false;
    if (expandTimerRef.current != null && typeof window !== "undefined") {
      window.clearTimeout(expandTimerRef.current);
      expandTimerRef.current = null;
    }
    scheduleCollapse();
  }, [scheduleCollapse]);

  const onFocusCapture = useCallback(() => {
    focusedRef.current = true;
    clearTimers();
    setExpanded(true);
  }, [clearTimers]);

  const onBlurCapture = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      const next = event.relatedTarget;
      if (
        next instanceof Element &&
        next.closest('[data-storyboard-header-rail="true"]')
      ) {
        return;
      }
      focusedRef.current = false;
      scheduleCollapse();
    },
    [scheduleCollapse]
  );

  const setPinned = useCallback(
    (token: symbol, pinned: boolean) => {
      if (pinned) {
        pinnedTokensRef.current.add(token);
        clearTimers();
        setExpanded(true);
      } else {
        pinnedTokensRef.current.delete(token);
        scheduleCollapse();
      }
    },
    [clearTimers, scheduleCollapse]
  );

  const value = useMemo<TrackHeaderRailContextValue>(
    () => ({
      expanded,
      onPointerEnter,
      onPointerLeave,
      onFocusCapture,
      onBlurCapture,
      setPinned,
    }),
    [
      expanded,
      onPointerEnter,
      onPointerLeave,
      onFocusCapture,
      onBlurCapture,
      setPinned,
    ]
  );

  return (
    <TrackHeaderRailContext.Provider value={value}>
      {children}
    </TrackHeaderRailContext.Provider>
  );
}

export function useTrackHeaderRail() {
  return useContext(TrackHeaderRailContext);
}

export function useTrackHeaderRailPin(pinned: boolean) {
  const { setPinned } = useTrackHeaderRail();
  const tokenRef = useRef<symbol>(Symbol("track-header-rail-pin"));
  useEffect(() => {
    const token = tokenRef.current;
    setPinned(token, pinned);
    return () => setPinned(token, false);
  }, [pinned, setPinned]);
}
