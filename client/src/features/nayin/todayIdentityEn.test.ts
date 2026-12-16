import { describe, expect, it } from "vitest";
import { formatTodayIdentityEn } from "./todayIdentityEn";
import { getTodayNayin } from "./nayin";

describe("formatTodayIdentityEn", () => {
  it("renders the identity line in English for 2026-12-16 (bingwu year, jiazi day)", () => {
    // 2026-12-16 北京时间正午，农历丙午年冬月初八，甲子日，海中金
    const today = getTodayNayin(new Date("2026-12-16T04:00:00Z"));
    expect(formatTodayIdentityEn(today)).toBe(
      "2026-12-16 · Lunar Bingwu Year (Horse), Month 11, Day 8 · Jiazi Day · Gold in the Sea"
    );
  });

  it("has an English name for every Nayin name, so nothing falls back to Chinese", () => {
    const seen = new Set<string>();
    const start = Date.UTC(2026, 0, 1, 4);
    for (let i = 0; i < 60; i += 1) {
      const today = getTodayNayin(new Date(start + i * 86_400_000));
      seen.add(today.nayinName);
      expect(formatTodayIdentityEn(today)).not.toMatch(/[一-鿿]/);
    }
    expect(seen.size).toBe(30);
  });
});
