import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { and, eq, lte, sql } from "drizzle-orm";
import {
  computePaymentOrders as orders,
  miniPaymentChecks as checks,
} from "../../../drizzle/schema";
import { paymentDatabase } from "../../repositories/computePayments";

const day = 86400000;
export function durableChecksEnabled() {
  return process.env.SHIGUANG_XPAY_RECOVERY === "true";
}

function key() {
  const hex = process.env.SHIGUANG_XPAY_RECOVERY_KEY;
  if (!hex || !/^[a-f0-9]{64}$/i.test(hex))
    throw Error("Invalid payment recovery key");
  return Buffer.from(hex, "hex");
}

// Store only the payer needed for a signed query, never login codes or sessions.
function seal(orderId: string, openid: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(orderId));
  return Buffer.concat([
    iv,
    cipher.update(openid),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}

function open(orderId: string, box: string) {
  const data = Buffer.from(box, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(orderId));
  decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([
    decipher.update(data.subarray(12, -16)),
    decipher.final(),
  ]).toString();
}

export async function queueMiniCheck(orderId: string, openid: string) {
  const db = await paymentDatabase();
  await db
    .insert(checks)
    .values({
      orderId,
      payerBox: seal(orderId, openid),
      dueAt: new Date(Date.now() + 15000),
    })
    .onDuplicateKeyUpdate({ set: { orderId: sql`${checks.orderId}` } });
}

type Check = (
  userId: number,
  openid: string,
  orderId: string
) => Promise<{ status: string; refundFen?: number }>;

// Release the row lock before network I/O. The attempt number fences a stale worker.
export async function runMiniCheck(check: Check) {
  const db = await paymentDatabase();
  const job = await db.transaction(async tx => {
    const [row] = await tx
      .select({
        orderId: checks.orderId,
        box: checks.payerBox,
        attempts: checks.attempts,
        userId: orders.userId,
        createdAt: orders.createdAt,
        status: orders.status,
      })
      .from(checks)
      .innerJoin(orders, eq(checks.orderId, orders.orderId))
      .where(and(lte(checks.dueAt, new Date()), eq(orders.channel, "wechat")))
      .orderBy(checks.dueAt)
      .limit(1)
      .for("update", { skipLocked: true });
    if (!row) return;
    const attempts = row.attempts + 1;
    await tx
      .update(checks)
      .set({ attempts, dueAt: new Date(Date.now() + 60000) })
      .where(eq(checks.orderId, row.orderId));
    return { ...row, attempts };
  });
  if (!job) return false;
  const result = await check(
    job.userId,
    open(job.orderId, job.box!),
    job.orderId
  );
  const age = Date.now() - job.createdAt.getTime();
  const owner = and(
    eq(checks.orderId, job.orderId),
    eq(checks.attempts, job.attempts)
  );
  const review = async (reason: "invalid" | "refund" | "unconfirmed") => {
    await db
      .update(checks)
      .set({
        dueAt: null,
        payerBox: null,
        review: reason,
        refundFen: result.refundFen ?? null,
      })
      .where(owner);
  };
  if (result.status === "refund_review") await review("refund");
  else if (result.status === "closed" && job.status === "paid")
    await review("invalid");
  else if (
    result.status === "closed" ||
    (result.status === "paid" && age >= 30 * day)
  ) {
    await db.delete(checks).where(owner);
  } else if (result.status === "invalid" || result.status === "missing")
    await review("invalid");
  else if (
    result.status !== "paid" &&
    age >= (job.status === "paid" ? 31 : 1) * day
  )
    await review("unconfirmed");
  else {
    const seconds =
      result.status === "paid"
        ? 86400
        : ([45, 120, 420, 1200][job.attempts - 1] ?? 3600);
    await db
      .update(checks)
      .set({ dueAt: new Date(Date.now() + seconds * 1000) })
      .where(owner);
  }
  return true;
}

export function startMiniChecks(check: Check) {
  if (!durableChecksEnabled()) return () => {};
  let stopped = false;
  let timer: NodeJS.Timeout;
  async function poll() {
    try {
      for (let i = 0; i < 20 && !stopped; i++) {
        if (!(await runMiniCheck(check))) break;
      }
    } catch {
      console.warn("[xpay] recovery failed; check MySQL and recovery key");
    }
    if (!stopped) timer = setTimeout(poll, 5000).unref();
  }
  void poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
