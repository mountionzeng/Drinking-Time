import { expect, it } from "vitest";
import sharp from "sharp";
import { pairPhotoFaces, retouchPhoto } from "./photoRetouch";

const shape = { width: 48, height: 40, channels: 3 as const };
async function picture(fn: (x: number, y: number) => number) {
  const bytes = Buffer.alloc(shape.width * shape.height * 3);
  for (let y = 0; y < shape.height; y++)
    for (let x = 0; x < shape.width; x++) {
      const i = (y * shape.width + x) * 3;
      bytes.fill(fn(x, y), i, i + 3);
    }
  return sharp(bytes, { raw: shape }).png().toBuffer();
}
it("removes an isolated white fleck while keeping thin bright strokes, source dimensions and pixels outside the requested area", async () => {
  const src = await picture((x, y) =>
    (x === 10 && y === 20) || (x === 35 && y > 4 && y < 35) ? 251 : 72
  );
  const fixed = await retouchPhoto(src, src, {
    specks: true,
    faces: false,
    background: false,
  });
  const { info, data } = await sharp(fixed)
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(info.width).toBe(48);
  expect(info.height).toBe(40);
  expect(data[(20 * 48 + 10) * 3]).toBe(72);
  expect(data[(8 * 48 + 35) * 3]).toBe(251);
});
it("keeps the foreground pixels while applying selected background colour", async () => {
  const src = await picture(() => 120),
    base = await picture((_x, y) => (y < 12 ? 160 : 72));
  const png = await retouchPhoto(src, base, {
    background: true,
    specks: false,
    faces: false,
    color: "#85a6bf",
  });
  const pixels = await sharp(png).raw().toBuffer();
  expect(pixels[2]).toBeGreaterThan(pixels[0]);
  expect(pixels[(20 * 48 + 15) * 3]).toBe(72);
  await expect(
    retouchPhoto(src, src, { background: true, specks: false, faces: false })
  ).rejects.toThrow("框选");
});
it("never uses a different face when the correspondence is ambiguous or a strong detection has no mate", () => {
  const at = (x: number) => ({ x, y: 0.4, w: 0.1, h: 0.1, score: 100 });
  expect(pairPhotoFaces([at(0.3), at(0.7)], [at(0.71), at(0.31)])).toHaveLength(
    2
  );
  expect(() => pairPhotoFaces([at(0.3)], [at(0.29), at(0.31)])).toThrow("框选");
  expect(() => pairPhotoFaces([at(0.3), at(0.7)], [at(0.31)])).toThrow("框选");
});
