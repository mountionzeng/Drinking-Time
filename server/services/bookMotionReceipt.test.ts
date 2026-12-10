import { expect, it } from "vitest";
import { bookMotionPayload } from "./bookMotion302";
import { matchWanReceipt } from "./bookMotionReceipt";

it("restores only a unique receipt matching the full outgoing body and submission window", () => {
  const start = Date.now();
  const expected = bookMotionPayload("video.wan-fast", { prompt: "walk forward", sourceImage: "png", durationSec: 5 });
  const result = { id: "original-task", created_at: new Date(start).toISOString(), model: "wan-2.2-i2v-fast" };
  const row = { req: JSON.stringify(expected), resp: JSON.stringify(result) };
  const page = { items: [row], pagination: { total_page: 1 } };
  expect(matchWanReceipt(page, expected, start)).toBe(result.id);
  for (const change of [{ image: "other" }, { prompt: "turn back" }, { num_frames: 121 }]) {
    expect(matchWanReceipt({ ...page, items: [{ ...row, req: JSON.stringify({ ...expected, ...change }) }] }, expected, start)).toBeUndefined();
  }
  expect(matchWanReceipt({ ...page, items: [row, { ...row, resp: JSON.stringify({ ...result, id: "another-task" }) }] }, expected, start)).toBeUndefined();
  expect(matchWanReceipt({ ...page, pagination: { total_page: 2 } }, expected, start)).toBeUndefined();
  expect(matchWanReceipt(page, expected, start + 60000)).toBeUndefined();
});
