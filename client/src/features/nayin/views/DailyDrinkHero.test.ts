import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("DailyDrinkHero 登录品牌标识", () => {
  it("将放大后的中英文字标缩小四分之一，并在手机端校正视觉中心", () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        "client/src/features/nayin/views/DailyDrinkHero.tsx"
      ),
      "utf8"
    );

    expect(source).toContain('fontSize="69"');
    expect(source).toContain('fontSize="24"');
    expect(source).toContain('startOffset="25%"');
    expect(source).toContain('startOffset="78%"');
    // 非登录页（GuidedLanding）的杯子尺寸和位移保持原样；登录页另有放大版。
    expect(source).toContain('"h-[19rem] w-[19rem] sm:h-96 sm:w-96"');
    expect(source).toContain('"-mb-12 sm:-mb-14"');
    expect(source).toContain("rounded-full translate-y-6 sm:translate-y-0");
    expect(source).toContain('translate-x-2 sm:translate-x-0');
    expect(source).toContain('translate-x-1 sm:translate-x-0');
  });
});
