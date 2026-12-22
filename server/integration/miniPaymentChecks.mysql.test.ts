import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/mysql2";
import type { ResultSetHeader } from "mysql2";
import { it, expect, vi } from "vitest";
import { withMysqlTestDatabase } from "./mysqlTestHarness";
import * as runtime from "../repositories/runtime";
import { createComputePaymentOrder } from "../repositories/computePayments";
import { miniPaymentChecks } from "../../drizzle/schema";
import { queueMiniCheck } from "../services/payments/miniPaymentChecks";

it.skipIf(!process.env.TEST_MYSQL_DATABASE_URL)(
  "resumes a leased job once after restart and retires payer data on refund review",
  async () => {
    await withMysqlTestDatabase(async ({ databaseUrl }) => {
      const db = drizzle(databaseUrl);
      const pool = db.$client.promise();
      vi.spyOn(runtime, "getDb").mockResolvedValue(db);
      vi.stubEnv("SHIGUANG_XPAY_RECOVERY_KEY", "ab".repeat(32));
      try {
        const [users] = await pool.execute<ResultSetHeader>(
          "INSERT INTO users (openId) VALUES ('check-owner')"
        );
        const userId = users.insertId;
        const { orderId } = await createComputePaymentOrder({
          userId,
          requestId: randomUUID(),
          channel: "wechat",
          merchantId: "test",
          amountFen: 100,
          creditMinor: 500000,
        });
        await queueMiniCheck(orderId, "fixture-payer");
        await queueMiniCheck(orderId, "different-payer");
        const rows = await db.select().from(miniPaymentChecks);
        expect(rows).toHaveLength(1);
        expect(rows[0].payerBox).not.toContain("fixture-payer");
        const due = () =>
          db
            .update(miniPaymentChecks)
            .set({ dueAt: new Date(Date.now() - 10000) });
        await due();
        vi.resetModules();
        const fresh = await import("../repositories/runtime");
        vi.spyOn(fresh, "getDb").mockResolvedValue(db);
        const { runMiniCheck } = await import(
          "../services/payments/miniPaymentChecks"
        );
        const check = vi.fn(async () => ({ status: "paid" }));
        await Promise.all([runMiniCheck(check), runMiniCheck(check)]);
        expect(check).toHaveBeenCalledTimes(1);
        expect(check).toHaveBeenCalledWith(userId, "fixture-payer", orderId);
        expect(await runMiniCheck(check)).toBe(false);
        await due();
        await expect(
          runMiniCheck(async () => {
            throw Error("interrupted");
          })
        ).rejects.toThrow("interrupted");
        expect(await runMiniCheck(check)).toBe(false);
        await due();
        // Simulate a stalled request that returns after another worker's lease.
        await runMiniCheck(async () => {
          await due();
          expect(
            await runMiniCheck(async () => ({
              status: "refund_review",
              refundFen: 50,
            }))
          ).toBe(true);
          return { status: "closed" };
        });
        expect(await db.select().from(miniPaymentChecks)).toMatchObject([
          {
            orderId,
            payerBox: null,
            review: "refund",
            refundFen: 50,
            dueAt: null,
            attempts: 4,
          },
        ]);
        expect(await runMiniCheck(check)).toBe(false);
      } finally {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        await pool.end();
      }
    });
  }
);
