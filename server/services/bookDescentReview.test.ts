import { expect, it } from "vitest";
import { observedDescent } from "./bookDescentReview";

it("distinguishes a reversed load from descent or an untrackable moving background", () => {
  const grid = Buffer.from(
    Array.from({ length: 4096 }, (_, i) => (i * 19) % 255)
  );
  const sample = (y: number, background = grid) => ({
    box: [0.4, y, 0.6, y + 0.3],
    background,
  });
  const sequence = [sample(0.2), sample(0.28), sample(0.4)];
  expect(observedDescent(sequence)).toBe("down");
  expect(observedDescent([...sequence].reverse())).toBe("opposite");
  expect(
    observedDescent([
      sequence[0],
      sample(0.28, Buffer.alloc(4096)),
      sequence[2],
    ])
  ).toBe("uncertain");
  expect(observedDescent([sample(0.2), sample(0.2), sample(0.2)])).toBe(
    "uncertain"
  );
});
