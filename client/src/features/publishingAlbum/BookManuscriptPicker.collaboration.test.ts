import { describe, expect, it, vi } from "vitest";
import { routeManuscriptSelection } from "./BookManuscriptPicker";

describe("manuscript picker collaboration routing", () => {
  it("routes a collaboration entry to the review callback without changing the version", () => {
    const onSelect = vi.fn();
    const onCollaboration = vi.fn();
    routeManuscriptSelection("collab:entry-1", onSelect, onCollaboration);
    expect(onCollaboration).toHaveBeenCalledWith("entry-1");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("keeps ordinary version selection untouched", () => {
    const onSelect = vi.fn();
    const onCollaboration = vi.fn();
    routeManuscriptSelection("storyboard", onSelect, onCollaboration);
    expect(onSelect).toHaveBeenCalledWith("storyboard");
    expect(onCollaboration).not.toHaveBeenCalled();
  });

  it("ignores collaboration picks when no review handler is wired", () => {
    const onSelect = vi.fn();
    routeManuscriptSelection("collab:entry-2", onSelect, undefined);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
