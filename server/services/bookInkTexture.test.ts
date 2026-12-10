import sharp from "sharp";
import { expect, it } from "vitest";
import { matchBookInk } from "./bookInkTexture";

it("transfers fine marks without moving a silhouette or painting over transparency", async () => {
  const width = 96,
    height = 64;
  const image = async (ref: boolean) => {
    const data = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const value = ref
          ? 160 + ((x + y * 2) % 5 === 0 ? -15 : 4)
          : x >= 39 && x < 45
            ? 24
            : 160;
        data.set([value, value - 3, value - 6, !ref && x < 2 ? 0 : 255], i);
      }
    return sharp(data, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
  };
  const base = await image(false),
    sample = await image(true);
  const out = await matchBookInk([sample], base);
  const { data, info } = await sharp(out)
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect([info.width, info.height, info.channels]).toEqual([width, height, 4]);
  const row = Array.from(
    { length: width },
    (_, x) => data[(25 * width + x) * 4]
  );
  expect(
    row.map((v, x) => (v < 85 && x >= 2 ? x : -1)).filter(x => x >= 0)
  ).toEqual([39, 40, 41, 42, 43, 44]);
  expect(new Set(row.slice(6, 34)).size).toBeGreaterThan(2);
  expect(data[3]).toBe(0);
  expect(out.equals(await matchBookInk([sample], base))).toBe(true);
});
