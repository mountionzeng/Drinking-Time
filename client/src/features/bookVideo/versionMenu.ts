export type VersionMenuItem = {
  value: string;
  label: string;
  defaultLabel: string;
  hidden: boolean;
  canHide: boolean;
  group: "current" | "saved" | "chapter" | "history";
};

export type BuildVersionMenuInput = {
  ui: (text: string, values?: readonly (string | number)[]) => string;
  currentValue: string;
  saved: ReadonlyArray<{ id: string; number: number }>;
  chapters: ReadonlyArray<{ id: number; value: string; label: string }>;
  bookSnapshots: ReadonlyArray<{ id: string; number: number }>;
  currentName?: string;
  customNames?: Record<string, string>;
  hiddenTargets?: readonly string[];
  showHistory: boolean;
};

export function buildVersionMenu(input: BuildVersionMenuInput) {
  const { ui, currentValue, customNames, currentName, showHistory } = input;
  const hiddenSet = new Set(input.hiddenTargets ?? []);

  const resolveLabel = (target: string, defaultLabel: string) => {
    const custom = customNames?.[target]?.trim();
    if (custom) return custom;
    if (target === "current" && currentName?.trim()) return currentName.trim();
    return defaultLabel;
  };

  const currentDefault = ui("当前版本");
  const current: VersionMenuItem = {
    value: "current",
    label: resolveLabel("current", currentDefault),
    defaultLabel: currentDefault,
    hidden: false,
    canHide: false,
    group: "current",
  };

  const allSaved: VersionMenuItem[] = [...input.saved]
    .sort((a, b) => b.number - a.number)
    .map(v => {
      const defaultLabel = ui("版本 {0}", [v.number]);
      return {
        value: v.id,
        label: resolveLabel(v.id, defaultLabel),
        defaultLabel,
        hidden: hiddenSet.has(v.id),
        canHide: true,
        group: "saved",
      };
    });

  const allChapters: VersionMenuItem[] = input.chapters.map(choice => ({
    value: choice.value,
    label: resolveLabel(choice.value, choice.label),
    defaultLabel: choice.label,
    hidden: hiddenSet.has(choice.value),
    canHide: true,
    group: "chapter",
  }));

  const allHistory: VersionMenuItem[] = [...input.bookSnapshots]
    .sort((a, b) => b.number - a.number)
    .map(v => {
      const value = "book/" + v.id;
      const defaultLabel = ui("历史快照 V{0}", [v.number]);
      return {
        value,
        label: resolveLabel(value, defaultLabel),
        defaultLabel,
        hidden: hiddenSet.has(value),
        canHide: true,
        group: "history",
      };
    });

  const visibleSaved = allSaved.filter(
    item => !item.hidden || item.value === currentValue
  );
  const visibleChapters = allChapters.filter(
    item => !item.hidden || item.value === currentValue
  );
  const visibleHistory = allHistory.filter(
    item => (showHistory && !item.hidden) || item.value === currentValue
  );

  const byValue = new Map<string, VersionMenuItem>([
    [current.value, current],
    ...allSaved.map(item => [item.value, item] as const),
    ...allChapters.map(item => [item.value, item] as const),
    ...allHistory.map(item => [item.value, item] as const),
  ]);

  const hiddenCount = [...allSaved, ...allChapters].filter(
    item => item.hidden
  ).length;

  return {
    current,
    allSaved,
    allChapters,
    allHistory,
    visibleSaved,
    visibleChapters,
    visibleHistory,
    historyCount: allHistory.length,
    hiddenCount,
    manageable: [current, ...allSaved, ...allChapters],
    labelFor(target: string, fallback = "") {
      return byValue.get(target)?.label ?? fallback;
    },
  };
}
