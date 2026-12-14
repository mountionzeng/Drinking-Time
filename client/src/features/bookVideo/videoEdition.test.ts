import { expect, it } from "vitest";
import { resolveVideoEdition } from "./videoEdition";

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
