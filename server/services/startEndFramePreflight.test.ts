import sharp from "sharp";
import { expect, it } from "vitest";
import { startEndFramePreflight } from "./startEndFramePreflight";

it("detects local ground edits without a network request and ignores identical pixels", async () => {
  const frame = async (id: number, changed: boolean) => {
    const data = Buffer.alloc(64 * 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      data[y * 64 + x] = y < 30 || (changed && y >= 35) ? (Math.floor(x / 2) % 2 ? 240 : 30) : 100;
    }
    return { id, imageUrl: `data:image/png;base64,${(await sharp(data, { raw: { width: 64, height: 64, channels: 1 } }).png().toBuffer()).toString("base64")}` };
  };
  const first = await frame(1, false);
  const last = await frame(2, true);
  expect(await startEndFramePreflight(first, last, [])).toEqual({ risk: "high-risk-static-mutation", suggestedImageId: 2 });
  expect(await startEndFramePreflight(first, await frame(3, false), [])).toBeNull();
});
