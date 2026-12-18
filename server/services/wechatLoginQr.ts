import sharp from "sharp";
import { z } from "zod";
import {
  authorityRequest,
  isShiguangStoryAuthorityConfigured,
} from "./shiguangStoryAuthorityClient";

export const wechatLoginQrConfigured = () =>
  process.env.WECHAT_LOGIN_QR_ENABLED === "true" &&
  isShiguangStoryAuthorityConfigured({ enabled: true });

/** The mini-program cloud function owns AppSecret; browser verifier never leaves the web server. */
export async function createWechatLoginQr(
  code: string,
  expiresAt: Date,
  request = authorityRequest,
  purpose?: "mailbox"
) {
  if (!/^[A-F0-9]{28}$/.test(code) || expiresAt.getTime() <= Date.now())
    throw new Error("wechat_qr_request_invalid");
  const response = await request(
    "/v1/web-login/qr",
    { code, expiresAt: expiresAt.getTime(), ...(purpose ? { purpose } : {}) },
    {
      enabled: wechatLoginQrConfigured(),
      maxResponseBytes: 1_500_000,
    }
  );
  const { base64 } = z
    .object({
      base64: z
        .string()
        .min(1)
        .max(1_400_000)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    })
    .strict()
    .parse(response);
  const bytes = Buffer.from(base64, "base64");
  const metadata = await sharp(bytes, {
    limitInputPixels: 1_000_000,
  }).metadata();
  if (
    !["png", "jpeg"].includes(metadata.format ?? "") ||
    (metadata.pages ?? 1) !== 1 ||
    !metadata.width ||
    !metadata.height ||
    metadata.width < 200 ||
    metadata.height < 200 ||
    expiresAt.getTime() <= Date.now()
  )
    throw new Error("wechat_qr_response_invalid");
  // 去掉小程序码四周自带的白边；裁得过小（异常图）就用原图。透明处理总是执行：
  // 白底/中心小鸟/绿色微信标抠成透明，码点留给页面端用五行渐变上色。
  let source = bytes;
  try {
    const trimmed = await sharp(bytes, { limitInputPixels: 1_000_000 })
      .trim({ background: "#ffffff", threshold: 12 })
      .png()
      .toBuffer({ resolveWithObject: true });
    if (trimmed.info.width >= 150 && trimmed.info.height >= 150) source = trimmed.data;
  } catch {}
  try {
    const transparent = await makeModulesTransparent(source);
    if (transparent) return `data:image/png;base64,${transparent.toString("base64")}`;
    // 抠透明失败（图不像预期的小程序码）时，退回裁边后的图，至少白边没了。
    if (source !== bytes) return `data:image/png;base64,${source.toString("base64")}`;
  } catch {}
  return `data:image/${metadata.format};base64,${base64}`;
}

/**
 * 把官方小程序码改成透明底：白底/白边、中心的水彩小鸟、右下角绿色微信标全部抠成透明，
 * 只留下深色的码点。颜色由页面端用 CSS 渐变叠加，跟当天五行保持一致。
 * 官方码是不透明、无抗锯齿的位图，所以按亮度阈值抠图是干净的，不会留下半透明的毛边。
 * 返回 null 表示图不像预期的小程序码，调用方退回裁边后的原图。
 */
async function makeModulesTransparent(png: Buffer): Promise<Buffer | null> {
  const { data, info } = await sharp(png, { limitInputPixels: 1_000_000 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  if (!width || !height) return null;
  const cx = width / 2;
  const cy = height / 2;
  // 中心小鸟占码面约 1/4，整块挖掉；扫码靠外圈的码点，中心留空不影响识别。
  const clearR = Math.min(width, height) * 0.26;
  let kept = 0;
  for (let iy = 0; iy < height; iy++) {
    for (let ix = 0; ix < width; ix++) {
      const off = (iy * width + ix) * 4;
      const dx = ix - cx;
      const dy = iy - cy;
      if (dx * dx + dy * dy < clearR * clearR) {
        data[off + 3] = 0;
        continue;
      }
      const r = data[off];
      const g = data[off + 1];
      const b = data[off + 2];
      const brightness = (r + g + b) / 3;
      // 白/浅色底抠掉；绿色（小鸟底色、微信绿标）抠掉；其余深色码点保留并统一成深灰，由页面端上色。
      // 小鸟翅膀是奶油色，只靠亮度抠不掉，所以绿色通道也放宽到「绿略多于红」就把鸟的底一起带走。
      const greenish = g > r + 8 && g >= b - 14;
      if (brightness >= 232 || greenish) {
        data[off + 3] = 0;
        continue;
      }
      data[off] = 0x2a;
      data[off + 1] = 0x2a;
      data[off + 2] = 0x2a;
      data[off + 3] = 255;
      kept++;
    }
  }
  // 一个正常的小程序码至少有几千个码点；少得多说明图不对，别返回一张空图。
  if (kept < 3000) return null;
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}
