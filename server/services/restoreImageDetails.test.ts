import sharp from "sharp";
import { expect, it } from "vitest";
import { restoreImageDetails } from "./restoreImageDetails";

it("restores the source feature at its aligned location without altering the surrounding illustration", async () => {
  const width = 24,
    height = 20,
    raw = { width, height, channels: 3 as const };
  const photo = Buffer.alloc(width * height * 3, 150);
  photo.fill(40, (8 * width + 8) * 3, (8 * width + 8) * 3 + 3);
  const reference = await sharp(photo, { raw }).png().toBuffer();
  const canvas = await sharp({
    create: { ...raw, background: { r: 190, g: 150, b: 110 } },
  })
    .png()
    .toBuffer();
  const result = await restoreImageDetails(reference, canvas, [
    {
      source: { left: 2, top: 2, width: 12, height: 12 },
      target: { left: 7, top: 2, width: 12, height: 12 },
    },
  ]);
  const bytes = await sharp(result).removeAlpha().raw().toBuffer();
  const pixel = (x: number, y: number) => [
    ...bytes.subarray((y * width + x) * 3, (y * width + x) * 3 + 3),
  ];
  expect(pixel(13, 8)[1]).toBeLessThan(pixel(14, 8)[1] - 80);
  expect(pixel(13, 8)[0]).toBeGreaterThan(pixel(13, 8)[2]);
  expect(pixel(0, 0)).toEqual([190, 150, 110]);
});

it("keeps a bright reference background outside the corrected subject and attenuates an unmasked rim", async () => {
  const size = 50,
    raw = { width: size, height: size, channels: 3 as const };
  const pixels = Buffer.alloc(size * size * 3, 80);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < 8; x++)
      pixels.fill(246, (y * size + x) * 3, (y * size + x + 1) * 3);
  const source = await sharp(pixels, { raw }).png().toBuffer();
  const target = await sharp(Buffer.alloc(size * size * 3, 80), { raw })
    .png()
    .toBuffer();
  const box = { left: 0, top: 0, width: size, height: size };
  for (const region of [
    { source: box, target: box },
    {
      source: box,
      target: box,
      subjectOutline: [
        [13, 4],
        [40, 4],
        [40, 45],
        [13, 45],
      ] as [number, number][],
    },
  ]) {
    const edited = await restoreImageDetails(source, target, [region]);
    const bytes = await sharp(edited).raw().toBuffer();
    expect(bytes[(25 * size + 4) * 3]).toBe(80);
  }
});

it("colours only the requested background with the original photograph's light", async () => {
  const raw = { width: 28, height: 20, channels: 3 as const };
  const target = await sharp(Buffer.alloc(raw.width * raw.height * 3, 40), {
    raw,
  })
    .png()
    .toBuffer();
  const ref = await sharp(Buffer.alloc(raw.width * raw.height * 3, 182), {
    raw,
  })
    .png()
    .toBuffer();
  const result = await restoreImageDetails(ref, target, [
    {
      source: { left: 0, top: 0, width: 6, height: 8 },
      target: { left: 8, top: 2, width: 20, height: 18 },
      surface: {
        outline: [
          [8, 2],
          [28, 2],
          [28, 20],
        ],
        color: "#b7cce2",
        referenceLight: 1,
      },
    },
  ]);
  const bytes = await sharp(result).raw().toBuffer();
  const pixel = (x: number, y: number) => [
    ...bytes.subarray((y * raw.width + x) * 3, (y * raw.width + x + 1) * 3),
  ];
  expect(pixel(7, 4)).toEqual([40, 40, 40]);
  expect(pixel(9, 14)).toEqual([40, 40, 40]);
  expect(pixel(24, 4)[0]).toBeGreaterThan(135);
  expect(pixel(24, 4)[2]).toBeGreaterThan(pixel(24, 4)[0]);
});
