import { beforeEach, describe, expect, it } from "vitest";
import {
  clearContextBarActionRankingForTesting,
  getContextBarActionRankingVersion,
  orderContextBarActions,
  recordContextBarActionUsage,
  subscribeContextBarActionRanking,
} from "./contextBarActionRanking";

describe("contextBarActionRanking", () => {
  beforeEach(() => {
    clearContextBarActionRankingForTesting();
  });

  it("preserves default order when no usage has been recorded", () => {
    const items = [{ id: "split" }, { id: "extract" }, { id: "chat" }, { id: "delete" }];
    expect(orderContextBarActions("shot", items).map(i => i.id)).toEqual([
      "split",
      "extract",
      "chat",
      "delete",
    ]);
  });

  it("floats frequently and recently used actions to the front per domain", () => {
    const items = [{ id: "split" }, { id: "extract" }, { id: "chat" }, { id: "copy" }, { id: "delete" }];
    recordContextBarActionUsage("shot", "delete");
    recordContextBarActionUsage("shot", "copy");
    recordContextBarActionUsage("shot", "delete");
    recordContextBarActionUsage("shot", "copy");
    recordContextBarActionUsage("shot", "copy");

    expect(orderContextBarActions("shot", items).map(i => i.id)).toEqual([
      "copy",
      "delete",
      "split",
      "extract",
      "chat",
    ]);
    // Other domains are unaffected.
    expect(orderContextBarActions("audio", items).map(i => i.id)).toEqual([
      "split",
      "extract",
      "chat",
      "copy",
      "delete",
    ]);
  });

  it("uses a 20-click sliding window so new habits overtake old ones and notifies subscribers", () => {
    let calls = 0;
    const unsub = subscribeContextBarActionRanking(() => {
      calls += 1;
    });
    const beforeVersion = getContextBarActionRankingVersion();
    try {
      for (let i = 0; i < 10; i += 1) {
        recordContextBarActionUsage("shot", "copy");
      }
      for (let i = 0; i < 15; i += 1) {
        recordContextBarActionUsage("shot", "delete");
      }
      expect(calls).toBe(25);
      expect(getContextBarActionRankingVersion()).toBe(beforeVersion + 25);
      // Last 20 clicks contain 5 copy + 15 delete -> delete leads.
      expect(
        orderContextBarActions("shot", [{ id: "copy" }, { id: "delete" }, { id: "split" }]).map(
          i => i.id
        )
      ).toEqual(["delete", "copy", "split"]);
    } finally {
      unsub();
    }
  });
});
