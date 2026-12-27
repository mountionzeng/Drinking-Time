import { expect, it } from "vitest";
import { matchesWorkingTimeline, resolveVideoEdition } from "./videoEdition";

const source = (number: number) => ({
  id: "book-" + number,
  number,
  kind: "storyboard" as const,
});
const input = {
  bookId: "",
  videoId: "",
  reading: "",
  workingMatches: false,
  liveSource: source(13),
  versions: [
    { id: "cut-a", number: 2, manuscriptSource: source(1) },
    { id: "cut-b", number: 3, manuscriptSource: source(1) },
    { id: "legacy", number: 1 },
  ],
};
it("keeps the exact cut when two saved videos share one source edition", () => {
  expect(
    resolveVideoEdition({ ...input, bookId: "book-1", videoId: "cut-a" })
  ).toBe("cut-a");
  expect(
    resolveVideoEdition({ ...input, bookId: "book-1", videoId: "cut-b" })
  ).toBe("cut-b");
  expect(resolveVideoEdition({ ...input, bookId: "book-1" })).toBe("cut-b");
});
it("follows an explicit book change, including a manuscript without a cut", () => {
  expect(
    resolveVideoEdition({ ...input, bookId: "book-13", videoId: "cut-b" })
  ).toBe("current");
  expect(
    resolveVideoEdition({ ...input, bookId: "book-16", videoId: "current" })
  ).toBe("manuscript");
  expect(
    resolveVideoEdition({
      ...input,
      reading: "alternate",
      workingMatches: true,
    })
  ).toBe("manuscript");
});
it("opens a working timeline only when its shots match; a missing cut never opens unrelated editing", () => {
  expect(resolveVideoEdition(input)).toBe("manuscript");
  expect(resolveVideoEdition({ ...input, workingMatches: true })).toBe(
    "current"
  );
  expect(
    resolveVideoEdition({ ...input, workingMatches: true, videoId: "removed" })
  ).toBe("missing");
});
it("can view a legacy cut without guessing its source from its V number", () => {
  expect(
    resolveVideoEdition({ ...input, bookId: "book-16", videoId: "legacy" })
  ).toBe("legacy");
});
it("honors explicit videoId=current when bookId is omitted even if liveSource exists and workingMatches is false", () => {
  expect(
    resolveVideoEdition({ ...input, bookId: "", videoId: "current", workingMatches: false })
  ).toBe("current");
  expect(
    resolveVideoEdition({ ...input, bookId: "", videoId: "cut-a", workingMatches: false })
  ).toBe("cut-a");
});

it("matches exact 1:1 working chapter and live timeline shot IDs", () => {
  expect(
    matchesWorkingTimeline({
      workingShotIds: ["s1", "s2"],
      timelineDraftShotIds: ["s1", "s2"],
      hasBook: true,
      liveSource: source(13),
      isMainWorkingChapter: true,
    })
  ).toBe(true);
});

it("keeps current edition when live timeline has added manual/transition/split shots overlapping working chapter", () => {
  const workingMatches = matchesWorkingTimeline({
    workingShotIds: ["s1", "s2", "s3"],
    timelineDraftShotIds: ["s1", undefined, "s2", undefined, "s3"],
    hasBook: true,
    liveSource: undefined,
    isMainWorkingChapter: true,
  });
  expect(workingMatches).toBe(true);
  expect(
    resolveVideoEdition({
      bookId: "",
      videoId: "",
      reading: "",
      liveSource: undefined,
      versions: [],
      workingMatches,
    })
  ).toBe("current");
});

it("previews manuscript when switching to a secondary chapter that does not overlap the live timeline", () => {
  const workingMatches = matchesWorkingTimeline({
    workingShotIds: ["other-1", "other-2"],
    timelineDraftShotIds: ["s1", undefined, "s2"],
    hasBook: true,
    liveSource: undefined,
    isMainWorkingChapter: false,
  });
  expect(workingMatches).toBe(false);
  expect(
    resolveVideoEdition({
      bookId: "",
      videoId: "",
      reading: "",
      liveSource: undefined,
      versions: [],
      workingMatches,
    })
  ).toBe("manuscript");
});

it("keeps current when liveSource is set and live timeline still overlaps working chapter, and returns false for disjoint shots", () => {
  expect(
    matchesWorkingTimeline({
      workingShotIds: ["s1", "s2"],
      timelineDraftShotIds: ["s1", undefined, "s2"],
      hasBook: true,
      liveSource: source(13),
      isMainWorkingChapter: true,
    })
  ).toBe(true);
  expect(
    matchesWorkingTimeline({
      workingShotIds: ["other-1", "other-2"],
      timelineDraftShotIds: ["s1", undefined, "s2"],
      hasBook: true,
      liveSource: source(13),
      isMainWorkingChapter: false,
    })
  ).toBe(false);
});

it("keeps main working chapter on current when live timeline only contains manual shots", () => {
  expect(
    matchesWorkingTimeline({
      workingShotIds: ["s1", "s2"],
      timelineDraftShotIds: [undefined, undefined],
      hasBook: true,
      liveSource: undefined,
      isMainWorkingChapter: true,
    })
  ).toBe(true);
  expect(
    matchesWorkingTimeline({
      workingShotIds: ["s1", "s2"],
      timelineDraftShotIds: [undefined, undefined],
      hasBook: true,
      liveSource: undefined,
      isMainWorkingChapter: false,
    })
  ).toBe(false);
});
