import { expect, it } from "vitest";
import { computeNextPlaybackRate, parseShotSpeedIntent } from "./shotSpeedChat";

it("parses natural Chinese shot speed complaints and explicit rates", () => {
  expect(parseShotSpeedIntent("05的图像慢了一点")).toEqual({
    shotNo: 5,
    direction: "faster",
  });
  expect(parseShotSpeedIntent("第 3 镜画面太快了")).toEqual({
    shotNo: 3,
    direction: "slower",
  });
  expect(parseShotSpeedIntent("第05镜调到1.25倍速")).toEqual({
    shotNo: 5,
    direction: "exact",
    exactRate: 1.25,
  });
  expect(parseShotSpeedIntent("05恢复正常速度")).toEqual({
    shotNo: 5,
    direction: "normal",
  });
  expect(parseShotSpeedIntent("第 5 镜台词改成你好")).toBeNull();
});

it("restores artificially slowed/sped clips to 1.0x first, otherwise steps smoothly", () => {
  expect(
    computeNextPlaybackRate(0.75, { shotNo: 5, direction: "faster" })
  ).toBe(1);
  expect(
    computeNextPlaybackRate(1, { shotNo: 5, direction: "faster" })
  ).toBe(1.2);
  expect(
    computeNextPlaybackRate(1.37, { shotNo: 5, direction: "slower" })
  ).toBe(1);
  expect(
    computeNextPlaybackRate(1, { shotNo: 5, direction: "slower" })
  ).toBe(0.83);
});
