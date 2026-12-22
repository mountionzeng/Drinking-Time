import { createHash, createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import { createComputePaymentOrder, miniOrders, settleComputePayment } from "../../repositories/computePayments";
import { computeTopUpUnitsSchema, getComputeTopUpTerms } from "../computeTopUp";
import { durableChecksEnabled, queueMiniCheck, startMiniChecks } from "./miniPaymentChecks";

const appid = "wx86ae3e9d507ce52d";
const payer = z.object({ openid: z.string().regex(/^[\w-]{1,128}$/) }).strict();
export const miniRequest = z.discriminatedUnion("op", [
  payer.extend({ op: z.literal("list") }),
  payer.extend({ op: z.literal("create"), units: computeTopUpUnitsSchema, code: z.string().regex(/^[\w-]{1,512}$/) }),
  payer.extend({ op: z.literal("check"), orderId: z.string().uuid() }),
]);
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const mac = (key: string, value: string) => createHmac("sha256", key).update(value).digest("hex");
const external = (id: string) => id.replace(/-/g, "");

async function wechat(path: string, params: Record<string,string>, body?: string) {
  const response = await fetch("https://api.weixin.qq.com" + path + "?" + new URLSearchParams(params), {
    method: body ? "POST" : "GET", body, headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(3000), redirect: "error",
  });
  if (!response.ok) throw Error("wechat unavailable");
  return response.json();
}

let cached: { token: string; until: number } | undefined;
async function accessToken(secret: string) {
  if (cached && cached.until > Date.now()) return cached.token;
  const data = await wechat("/cgi-bin/stable_token", {}, JSON.stringify({
    grant_type: "client_credential", appid, secret, force_refresh: false,
  }));
  if (!data.access_token) throw Error("token unavailable");
  cached = { token: data.access_token, until: Date.now() + (data.expires_in - 300) * 1000 };
  return cached.token;
}

// Only production orders can reach the shared ledger. Never credit a sandbox receipt.
const paidOrder = z.object({
  order_id: z.string(), wx_order_id: z.string().trim().min(1).max(128),
  status: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  order_type: z.union([z.literal(0), z.literal(7)]), env_type: z.literal(1),
  paid_time: z.number().int().positive(), order_fee: z.number(), paid_fee: z.number(),
  left_fee: z.number(), refund_fee: z.literal(0).optional(),
});

export function startMiniPaymentRecovery() {
  return startMiniChecks((userId, openid, orderId) =>
    miniPayment(userId, "shiguang:" + sha(appid + ":" + openid), {op:"check",openid,orderId}));
}

// Compatibility for deployments that have not migrated to durable checks.
export function watchMiniOrder(userId: number, subject: string, openid: string, orderId: string) {
  if (durableChecksEnabled()) return;
  const delays = [15, 45, 120, 420, 1200];
  function schedule() {
    const delay = delays.shift();
    if (!delay) return;
    setTimeout(async () => {
      const result = await miniPayment(userId, subject, { op: "check", openid, orderId });
      if (["pending", "unavailable", "retry_ack"].includes(result.status)) schedule();
    }, delay * 1000).unref();
  }
  schedule();
}

const trialSchema = z.object({
  subject:z.string().regex(/^shiguang:[a-f0-9]{64}$/),
  until:z.number().int().positive(),
  requestId:z.string().uuid(),
}).strict();

function activeTrial(subject: string) {
  try {
    const trial = trialSchema.parse(JSON.parse(process.env.SHIGUANG_XPAY_TRIAL || "null"));
    return trial.subject === subject && Date.now() < trial.until ? trial : undefined;
  } catch { return undefined; }
}

export async function miniPayment(userId: number, subject: string, input: z.infer<typeof miniRequest>) {
  const { SHIGUANG_XPAY_OFFER_ID: offerId, SHIGUANG_XPAY_APP_KEY: key,
    SHIGUANG_XPAY_PRODUCT_ID: productId, SHIGUANG_XPAY_APP_SECRET: secret,
    SHIGUANG_XPAY_ENABLED } = process.env;
  if (!offerId || !key || !secret || !productId) return { status: "disabled" };
  const { openid } = input;
  if (subject !== "shiguang:" + sha(appid + ":" + openid)) return { status: "invalid" };
  const merchantId = sha(JSON.stringify([appid, offerId, openid]));
  const trial = process.env.SHIGUANG_XPAY_TRIAL ? activeTrial(subject) : undefined;
  const enabled = process.env.SHIGUANG_XPAY_TRIAL ? !!trial : SHIGUANG_XPAY_ENABLED === "true";
  try {
    if (input.op === "list") {
      const orders = await miniOrders(userId, merchantId);
      return { status: "ready", enabled, orders: orders.map(({ orderId, status, amountFen }) =>
        ({ orderId, status, units: amountFen / 100 })) };
    }
    if (input.op === "create") {
      if (!enabled || (trial && input.units !== 1)) return { status: "disabled" };
      const session = await wechat("/sns/jscode2session", {
        appid, secret, js_code: input.code, grant_type: "authorization_code",
      });
      if (session.openid !== openid || !session.session_key || session.errcode) return { status: "invalid" };
      if (trial && Date.now() >= trial.until) return { status: "disabled" };
      const { amountFen, creditMinor } = getComputeTopUpTerms(input.units);
      const order = await createComputePaymentOrder({
        userId, merchantId, channel: "wechat", requestId: trial?.requestId ?? randomUUID(), amountFen, creditMinor,
      });
      if (trial && order.status === "paid") return { status: "paid", orderId:order.orderId };
      // Never hand out a payable signature if durable scheduling failed.
      if (durableChecksEnabled()) await queueMiniCheck(order.orderId, openid);
      const signData = JSON.stringify({
        offerId, buyQuantity: input.units, env: 0, currencyType: "CNY", productId,
        goodsPrice: 100, outTradeNo: external(order.orderId), attach: order.orderId,
      });
      return { status: "created", orderId: order.orderId, signData,
        paySig: mac(key, "requestVirtualPayment&" + signData), signature: mac(session.session_key, signData) };
    }
    const [order] = await miniOrders(userId, merchantId, input.orderId);
    if (!order || order.merchantId !== merchantId) return { status: "missing" };
    const order_id = external(order.orderId);
    const access_token = await accessToken(secret);
    const postOrder = (path: "/xpay/query_order" | "/xpay/notify_provide_goods") => {
      const body = JSON.stringify({
        openid: path === "/xpay/query_order" ? openid : undefined, env: 0, order_id,
      });
      return wechat(path, { access_token, pay_sig: mac(key, path + "&" + body) }, body);
    };
    const query = await postOrder("/xpay/query_order");
    if (query.errcode !== 0) {
      if ([40001, 42001].includes(query.errcode)) cached = undefined;
      return { status: "pending" };
    }
    if (query.order?.order_id !== order_id) return { status: "invalid" };
    const receipt = query.order;
    if (receipt.refund_fee !== undefined && receipt.refund_fee !== 0) {
      if (receipt.env_type !== 1 || ![0,7].includes(receipt.order_type) ||
          !Number.isSafeInteger(receipt.refund_fee) || receipt.refund_fee <= 0 ||
          receipt.refund_fee > order.amountFen || receipt.order_fee !== order.amountFen ||
          receipt.paid_fee !== order.amountFen || receipt.left_fee !== order.amountFen - receipt.refund_fee ||
          !order.providerTransactionId || receipt.wx_order_id !== order.providerTransactionId)
        return { status: "invalid" };
      return { status: "refund_review", refundFen: receipt.refund_fee };
    }
    if (query.order.status === 6) return { status: "closed" };
    if ([0, 1].includes(query.order.status)) return { status: "pending" };
    const paid = paidOrder.parse(query.order);
    if ([paid.order_fee, paid.paid_fee, paid.left_fee].some(v => v !== order.amountFen)
      || getComputeTopUpTerms(order.amountFen / 100).creditMinor !== order.creditMinor) return { status: "invalid" };
    await settleComputePayment({
      orderId: order.orderId, merchantId, channel: "wechat", currency: "CNY",
      amountFen: paid.paid_fee, paidAt: new Date(paid.paid_time * 1000), providerTransactionId: paid.wx_order_id,
    });
    // Retry a lost delivery acknowledgement without issuing credit a second time.
    if (paid.status !== 4) {
      const ack = await postOrder("/xpay/notify_provide_goods");
      if (ack.errcode !== 0) return { status: "retry_ack" };
    }
    return { status: "paid" };
  } catch {
    // Fetch errors can contain the secret, login code or access token.
    return { status: "unavailable" };
  }
}
