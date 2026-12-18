import { afterEach, expect, it, vi } from "vitest";
import sharp from "sharp";
import { createWechatLoginQr, wechatLoginQrConfigured } from "./wechatLoginQr";
const code = "A".repeat(28);
afterEach(() => vi.unstubAllEnvs());
it("requires an explicit flag and a configured HTTPS authority", () => {
  vi.stubEnv("WECHAT_LOGIN_QR_ENABLED", "");
  expect(wechatLoginQrConfigured()).toBe(false);
  vi.stubEnv("WECHAT_LOGIN_QR_ENABLED", "true");
  vi.stubEnv("SHIGUANG_STORY_AUTHORITY_URL", "http://unsafe.test");
  vi.stubEnv("SHIGUANG_STORY_AUTHORITY_SECRET", "s".repeat(32));
  expect(wechatLoginQrConfigured()).toBe(false);
  vi.stubEnv("SHIGUANG_STORY_AUTHORITY_URL", "https://authority.example.test");
  expect(wechatLoginQrConfigured()).toBe(true);
});
it("requests only the confirmation token and expiry; validates returned image bytes", async () => {
  const image = await sharp({
    create: { width: 360, height: 360, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const request = vi
      .fn()
      .mockResolvedValue({ base64: image.toString("base64") }),
    expires = new Date(Date.now() + 120000);
  expect(await createWechatLoginQr(code, expires, request)).toMatch(
    /^data:image\/png;base64,/
  );
  expect(request.mock.calls[0].slice(0, 2)).toEqual([
    "/v1/web-login/qr",
    { code, expiresAt: expires.getTime() },
  ]);
  request.mockResolvedValue({
    base64: Buffer.from("<svg/>").toString("base64"),
  });
  await expect(createWechatLoginQr(code, expires, request)).rejects.toThrow();
});
it("never generates from an expired token or a public six-character code", async () => {
  const request = vi.fn();
  for (const [token, date] of [
    ["ABC234", Date.now() + 10000],
    [code, Date.now() - 1],
  ] as const)
    await expect(
      createWechatLoginQr(token, new Date(date), request)
    ).rejects.toThrow("request_invalid");
  expect(request).not.toHaveBeenCalled();
});
it("每次出码都裁掉小程序码四周自带的白边，码本体不被裁", async () => {
  const size = 400;
  const circle = Buffer.from(
    `<svg width="${size}" height="${size}"><rect width="100%" height="100%" fill="white"/><circle cx="200" cy="200" r="140" fill="#222"/></svg>`
  );
  const image = await sharp(circle).png().toBuffer();
  const request = vi.fn().mockResolvedValue({ base64: image.toString("base64") });
  const dataUrl = await createWechatLoginQr(code, new Date(Date.now() + 120000), request);
  const out = Buffer.from(dataUrl.split(",")[1], "base64");
  const meta = await sharp(out).metadata();
  expect(meta.width).toBeLessThan(size);
  expect(meta.width).toBeGreaterThanOrEqual(270);
  expect(meta.width).toBeLessThanOrEqual(290);
  expect(meta.height).toBeGreaterThanOrEqual(270);
});
it("抠透明：白底、中心小鸟、绿色微信标变透明，深色码点保留", async () => {
  const size = 400;
  // 白底 + 外圈深色码点（圆环）+ 中心绿色圆（小鸟底）+ 右下角绿色方块（微信标）
  const svg = `<svg width="${size}" height="${size}">
    <rect width="100%" height="100%" fill="white"/>
    <circle cx="200" cy="200" r="150" fill="none" stroke="#222" stroke-width="28"/>
    <circle cx="200" cy="200" r="70" fill="#cfe6d6"/>
    <circle cx="335" cy="335" r="34" fill="#07c160"/>
  </svg>`;
  const image = await sharp(Buffer.from(svg)).png().toBuffer();
  const request = vi.fn().mockResolvedValue({ base64: image.toString("base64") });
  const dataUrl = await createWechatLoginQr(code, new Date(Date.now() + 120000), request);
  const out = Buffer.from(dataUrl.split(",")[1], "base64");
  const { data, info } = await sharp(out).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const scale = w / size;
  const at = (x: number, y: number) => {
    const off = (Math.round(y * scale) * w + Math.round(x * scale)) * 4;
    return [data[off], data[off + 1], data[off + 2], data[off + 3]];
  };
  // 中心（原小鸟）：透明
  expect(at(200, 200)[3]).toBe(0);
  // 右下（原绿色微信标，在码面上、挖空半径之外）：透明
  expect(at(335, 335)[3]).toBe(0);
  // 外圈码点（圆环）：沿水平中线找留下来的深色点，应不透明且被统一成深灰
  let ring: number[] | null = null;
  for (let x = Math.floor(size * 0.6); x < size; x++) {
    const p = at(x, 200);
    if (p[3] === 255) { ring = p; break; }
  }
  expect(ring).not.toBeNull();
  expect(Math.abs((ring as number[])[0] - 0x2a)).toBeLessThanOrEqual(6);
  // 角落（原白底）：透明
  expect(at(4, 4)[3]).toBe(0);
});
