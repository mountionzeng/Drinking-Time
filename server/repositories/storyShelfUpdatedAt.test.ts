import { afterEach, expect, it, vi } from "vitest";

vi.mock("./runtime", async importOriginal => {
  const actual = await importOriginal<typeof import("./runtime")>();
  return { ...actual, getDb: async () => null };
});

import { memoryState } from "./runtime";
import { listUserStorySummariesPage } from "./stories";

const at = (value: string) => new Date(value);
const saved = {
  stories: memoryState.stories,
  chapters: memoryState.storyChapters,
  timelines: memoryState.storyTimelines,
};
afterEach(() => {
  memoryState.stories = saved.stories;
  memoryState.storyChapters = saved.chapters;
  memoryState.storyTimelines = saved.timelines;
});

it("shelf time follows chapter and timeline edits, not just the story row", async () => {
  memoryState.stories = [
    { id: 1, userId: 9, title: "A", updatedAt: at("2026-12-27T16:18:00Z") },
    { id: 2, userId: 9, title: "B", updatedAt: at("2026-12-27T16:30:00Z") },
    { id: 3, userId: 9, title: "C", updatedAt: at("2026-12-27T10:00:00Z") },
    { id: 4, userId: 8, title: "other user", updatedAt: at("2026-12-28T10:00:00Z") },
  ] as never;
  memoryState.storyChapters = [
    { storyId: 1, userId: 9, updatedAt: at("2026-12-27T16:39:00Z") },
    { storyId: 4, userId: 9, updatedAt: at("2026-12-29T00:00:00Z") },
  ] as never;
  memoryState.storyTimelines = [
    { storyId: 3, userId: 9, updatedAt: at("2026-12-27T16:35:00Z") },
  ] as never;
  const page = await listUserStorySummariesPage(9, 0, 10);
  expect(page.stories.map(s => s.id)).toEqual([1, 3, 2]);
  expect(page.stories[0].updatedAt.toISOString()).toBe("2026-12-27T16:39:00.000Z");
});
