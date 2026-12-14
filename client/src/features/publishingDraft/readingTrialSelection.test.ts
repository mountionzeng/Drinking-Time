import { afterEach, describe, expect, it, vi } from "vitest";
import { openReading, selectedBookVersion, selectedVideoVersion } from "./readingTrialSelection";

function stubBrowser(search: string) {
  const session = new Map<string, string>();
  const local = new Map<string, string>();
  let href = `http://localhost:3000/editing${search}`;
  const location = {
    get href() { return href; },
    get search() { return new URL(href).search; },
  };
  const history = {
    state: null,
    replaceState: (_state: unknown, _title: string, url: string | URL) => {
      href = String(url);
    },
  };
  const storage = (map: Map<string, string>) => ({
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, v); },
  });
  vi.stubGlobal("window", { location, dispatchEvent: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("location", location);
  vi.stubGlobal("history", history);
  vi.stubGlobal("sessionStorage", storage(session));
  vi.stubGlobal("localStorage", storage(local));
  return { session, local, setSearch: (next: string) => { href = `http://localhost:3000/editing${next}`; } };
}

describe("readingTrialSelection", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("remembers videoVersion=current when reloading view=video without videoVersion query param", () => {
    const env = stubBrowser("?storyId=1226&chapterId=21&view=video");
    openReading(1, 1226, "", "book-source-1", "current");
    expect(selectedVideoVersion(1, 1226)).toBe("current");
    expect(selectedBookVersion(1, 1226)).toBe("book-source-1");

    // Simulate reload on plain ?storyId=1226&chapterId=21&view=video
    env.setSearch("?storyId=1226&chapterId=21&view=video");
    expect(selectedVideoVersion(1, 1226)).toBe("current");
    expect(selectedBookVersion(1, 1226)).toBe("book-source-1");

    // Simulate opening in a fresh tab (sessionStorage empty, localStorage populated)
    env.session.clear();
    expect(selectedVideoVersion(1, 1226)).toBe("current");
  });

  it("clears remembered videoVersion when user explicitly switches to a book manuscript", () => {
    const env = stubBrowser("?storyId=1226&chapterId=21&view=video");
    openReading(1, 1226, "", "book-source-1", "current");
    openReading(1, 1226, "", "", "", 21);
    env.setSearch("?storyId=1226&chapterId=21&view=video");
    expect(selectedVideoVersion(1, 1226)).toBe("");
  });
});
