import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { BookMjLatency } from "./bookMjLatency";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); dirs.length = 0; });
function latency() {
  const dir = mkdtempSync(join(tmpdir(), "book-mj-"));
  dirs.push(dir);
  return new BookMjLatency(join(dir, "state.json"), true);
}

it("keeps the 10-minute avoid window after a new instance is restored from disk", () => {
  const first = latency();
  const now = Date.now();
  first.accepted("legnext:slow-job", "legnext", now);
  first.observed("legnext:slow-job", { status: "ok" }, now + 120_000);
  expect(first.preferred(now + 120_001)).toBe("302");
  const second = new BookMjLatency(join(dirs[0]!, "state.json"), true);
  expect(second.preferred(now + 120_001)).toBe("302");
  expect(second.preferred(now + 120_000 + 10 * 60_000 + 1)).toBe("legnext");
});

it("restores a saved receipt follow without inventing a new job id", () => {
  const first = latency();
  const now = Date.now();
  first.rememberFollow({
    userId: 1, storyId: 2, chapterId: 3, moduleId: "shot", requestId: "req",
    receipt: "legnext:saved-receipt", acceptedAt: now,
  }, now);
  const second = new BookMjLatency(join(dirs[0]!, "state.json"), true);
  expect(second.activeFollows(now + 1_000)).toEqual([expect.objectContaining({
    receipt: "legnext:saved-receipt", requestId: "req",
  })]);
  expect(second.activeFollows(now + 10 * 60_000 + 1)).toEqual([]);
});
it("routes the next automatic order away from a gateway that reports an upstream timeout",()=>{
  const first = latency(), now = Date.now();
  first.accepted("legnext:fast-failure","legnext",now);
  first.observed("legnext:fast-failure",{status:"error",providerConfirmedFailure:true,errorCode:"upstream_timeout"},now+1000);
  expect(first.preferred(now+1001)).toBe("302");
});
