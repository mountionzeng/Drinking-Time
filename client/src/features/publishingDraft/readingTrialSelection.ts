import { useSyncExternalStore } from "react";

const changed = "dt:reading-trial";
export function selectedReading(
  accountId: number | null | undefined,
  storyId: number | null | undefined
) {
  if (typeof window === "undefined" || !accountId || !storyId) return "";
  const query = new URLSearchParams(window.location.search);
  if (query.get("storyId") === String(storyId) && query.has("bookVersion")) return "";
  if (query.get("storyId") === String(storyId) && query.has("reading"))
    return query.get("reading") ?? "";
  try {
    return (
      sessionStorage.getItem("dt.reading." + accountId + "." + storyId) ?? ""
    );
  } catch {
    return "";
  }
}
export function openReading(
  accountId: number | null | undefined,
  storyId: number,
  id: string,
  bookVersion = "",
  videoVersion = "",
  workingChapterId?: number
) {
  if (!accountId) return;
  try {
    sessionStorage.setItem("dt.reading." + accountId + "." + storyId, id);
    sessionStorage.setItem("dt.bookVersion." + accountId + "." + storyId, bookVersion);
    sessionStorage.setItem("dt.videoVersion." + accountId + "." + storyId, videoVersion);
    localStorage.setItem("dt.bookVersion." + accountId + "." + storyId, bookVersion);
    localStorage.setItem("dt.videoVersion." + accountId + "." + storyId, videoVersion);
  } catch {
    /* URL carries this selection. */
  }
  const url = new URL(location.href);
  if (url.searchParams.get("storyId") === String(storyId)) {
    if (id) url.searchParams.set("reading", id);
    else url.searchParams.delete("reading");
    if (bookVersion) url.searchParams.set("bookVersion", bookVersion);
    else url.searchParams.delete("bookVersion");
    if (videoVersion) url.searchParams.set("videoVersion", videoVersion);
    else url.searchParams.delete("videoVersion");
    if (workingChapterId !== undefined) url.searchParams.set("chapterId", String(workingChapterId));
    history.replaceState(history.state, "", url);
  }
  window.dispatchEvent(new CustomEvent(changed));
}
function subscribe(listener: () => void) {
  window.addEventListener(changed, listener);
  window.addEventListener("popstate", listener);
  return () => {
    window.removeEventListener(changed, listener);
    window.removeEventListener("popstate", listener);
  };
}
export function useWorkingChapterId(storyId: number) {
  return useSyncExternalStore(subscribe, () => {
    const query = new URLSearchParams(window.location.search);
    return query.get("storyId") === String(storyId) ? Number(query.get("chapterId")) : 0;
  }, () => 0);
}
/** A saved manuscript is a read-only snapshot. The chat's editable trial stays separate. */
export function selectedBookVersion(accountId: number | null | undefined, storyId: number) {
  return selectedEdition("bookVersion", accountId, storyId);
}
function selectedEdition(key: "bookVersion" | "videoVersion", accountId: number | null | undefined, storyId: number) {
  if (!accountId || typeof window === "undefined") return "";
  const query = new URLSearchParams(window.location.search);
  if (query.get("storyId") === String(storyId) && query.has(key)) return query.get(key) ?? "";
  const storageKey = "dt." + key + "." + accountId + "." + storyId;
  try {
    const fromSession = sessionStorage.getItem(storageKey);
    if (fromSession !== null) return fromSession;
  } catch { /* fallback to localStorage */ }
  try {
    return localStorage.getItem(storageKey) ?? "";
  } catch {
    return "";
  }
}
export function selectedVideoVersion(accountId: number | null | undefined, storyId: number) {
  return selectedEdition("videoVersion", accountId, storyId);
}
export function useVideoVersionSelection(accountId: number | null | undefined, storyId: number) {
  return useSyncExternalStore(subscribe, () => selectedVideoVersion(accountId, storyId), () => "");
}
export function useBookVersionSelection(accountId: number | null | undefined, storyId: number) {
  return useSyncExternalStore(subscribe, () => selectedBookVersion(accountId, storyId), () => "");
}
export function useReadingSelection(
  accountId: number | null | undefined,
  storyId: number | null | undefined
) {
  return useSyncExternalStore(
    subscribe,
    () => selectedReading(accountId, storyId),
    () => ""
  );
}
