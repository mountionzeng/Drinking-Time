const STORAGE_KEY = "dt.contextBar.actionUsage.v1";
const WINDOW_SIZE = 20;

type UsageMap = Record<string, string[]>;

let loaded = false;
let usageByDomain: UsageMap = {};
let version = 0;
const listeners = new Set<() => void>();

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const next: UsageMap = {};
    for (const [domain, list] of Object.entries(parsed)) {
      if (Array.isArray(list)) {
        const cleaned = list
          .filter((item): item is string => typeof item === "string" && item.length > 0)
          .slice(-WINDOW_SIZE);
        if (cleaned.length > 0) next[domain] = cleaned;
      }
    }
    usageByDomain = next;
  } catch {
    // Ignore storage unavailability / malformed payload.
  }
}

function persist(): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(usageByDomain));
  } catch {
    // Ignore quota or storage unavailability.
  }
}

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

export function recordContextBarActionUsage(domain: string, actionId: string): void {
  if (!domain || !actionId) return;
  ensureLoaded();
  const prev = usageByDomain[domain] ?? [];
  const next = [...prev, actionId].slice(-WINDOW_SIZE);
  usageByDomain = { ...usageByDomain, [domain]: next };
  persist();
  notify();
}

export function orderContextBarActions<T extends { id: string }>(
  domain: string,
  items: readonly T[]
): T[] {
  if (items.length <= 1) return [...items];
  ensureLoaded();
  const recent = usageByDomain[domain];
  if (!recent || recent.length === 0) return [...items];
  const stats = new Map<string, { freq: number; lastIdx: number }>();
  for (let i = 0; i < recent.length; i += 1) {
    const id = recent[i]!;
    const current = stats.get(id);
    if (current) {
      current.freq += 1;
      current.lastIdx = i;
    } else {
      stats.set(id, { freq: 1, lastIdx: i });
    }
  }
  return items
    .map((item, index) => ({
      item,
      index,
      stat: stats.get(item.id) ?? { freq: 0, lastIdx: -1 },
    }))
    .sort((a, b) => {
      if (b.stat.freq !== a.stat.freq) return b.stat.freq - a.stat.freq;
      if (b.stat.lastIdx !== a.stat.lastIdx) return b.stat.lastIdx - a.stat.lastIdx;
      return a.index - b.index;
    })
    .map(entry => entry.item);
}

export function subscribeContextBarActionRanking(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getContextBarActionRankingVersion(): number {
  return version;
}

export function clearContextBarActionRankingForTesting(): void {
  loaded = true;
  usageByDomain = {};
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage unavailability.
  }
  notify();
}
