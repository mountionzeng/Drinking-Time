import { createHmac, randomBytes } from "node:crypto";

import { getUserById, upsertUser } from "../repositories/users";
import { ENV } from "../_core/env";
import {
  consumeConfirmedWebLogin,
  decideWebLogin,
  confirmWebLoginWithAccount,
  findOpenWebLoginByCode,
  findWebLoginByLookup,
  insertWebLoginRequest,
  markWebLoginScanned,
} from "../repositories/webLoginRequests";
import { registrationDatabase } from "../repositories/registrationDatabase";
import { consumePersistentRateLimit } from "../repositories/accounts";
import { bindWechatAccount, registerWechatAccountOnExecutor } from "./accountIdentity";
import {
  generatePairingCode,
  normalizePairingCode,
  PAIRING_CODE_LENGTH,
} from "./accountSecurity";

/** 网页登录请求 120 秒有效。 */
export const WEB_LOGIN_TTL_MS = 120_000;

export const WEB_LOGIN_LIMITS = {
  create: { windowSeconds: 600, maxAttempts: 10 },
  poll: { windowSeconds: 10, maxAttempts: 10 },
  confirmMinute: { windowSeconds: 60, maxAttempts: 5 },
  confirmHour: { windowSeconds: 3600, maxAttempts: 20 },
  confirmGlobal: { windowSeconds: 60, maxAttempts: 120 },
};

export function isWechatScanLoginEnabled(): boolean {
  return process.env.WECHAT_SCAN_LOGIN_ENABLED === "true";
}

function secret(): string {
  return ENV.otpDigestSecret;
}
function secretVersion(): number {
  const version = Number(ENV.otpDigestSecretVersion);
  return Number.isSafeInteger(version) && version > 0 ? version : 1;
}

/** 与配对码同样的带密钥摘要；没有密钥失败关闭，绝不退化成裸哈希。 */
function digest(kind: "lookup" | "verifier" | "code", value: string): string {
  const key = secret();
  if (!key.trim()) throw new Error("web_login_not_configured");
  return createHmac("sha256", key).update(`weblogin:${kind}:${secretVersion()}:${value}`, "utf8").digest("hex");
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// Both halves of a successful login derive the same session marker. The
// cloud still requires a separate, unexpired consent record for that login.
function storySession(lookupHash: string) {
  return createHmac("sha256", secret()).update("owned-stories:v1:" + lookupHash).digest("hex");
}

export function webLoginStorySession(lookup: string) {
  return storySession(digest("lookup", lookup));
}

/** 只保留粗粒度的系统和浏览器，不保存完整 User-Agent 或 IP。 */
export function coarseClientHint(userAgent: string | undefined): string {
  const ua = userAgent ?? "";
  const os = /Windows/i.test(ua) ? "Windows" : /Mac OS X|Macintosh/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "电脑";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "浏览器";
  return `${os} · ${browser}`;
}

export type CreateWebLoginResult =
  | { outcome: "created"; l: string; v: string; code: string; expiresAt: Date; clientHint: string }
  | { outcome: "rate_limited"; retryAfterMs: number }
  | { outcome: "not_configured" };

export async function createWebLoginRequest(input: {
  requestIp: string;
  userAgent?: string;
  /** 已登录用户发起「绑定微信」时传入；登录模式为 undefined。 */
  bindUserId?: number;
  /** QR scenes carry a separate 112-bit confirmation token, never L or V. */
  qr?: boolean;
  now?: Date;
}): Promise<CreateWebLoginResult> {
  if (!secret().trim()) return { outcome: "not_configured" };
  if (ENV.isProduction) await registrationDatabase();
  const now = input.now ?? new Date();
  const limit = await consumePersistentRateLimit({
    scope: "weblogin:create", subject: input.requestIp || "unknown", ...WEB_LOGIN_LIMITS.create, now,
  });
  if (!limit.allowed) return { outcome: "rate_limited", retryAfterMs: limit.retryAfterMs };

  const clientHint = coarseClientHint(input.userAgent);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const l = randomBytes(32).toString("base64url");
    const v = randomBytes(32).toString("base64url");
    const code = input.qr ? randomBytes(14).toString("hex").toUpperCase() : generatePairingCode();
    const expiresAt = new Date(now.getTime() + WEB_LOGIN_TTL_MS);
    const inserted = await insertWebLoginRequest({
      lookupHash: digest("lookup", l),
      verifierHash: digest("verifier", v),
      codeHash: digest("code", code),
      secretVersion: secretVersion(),
      mode: input.bindUserId ? "bind" : "login",
      bindUserId: input.bindUserId ?? null,
      clientHint,
      expiresAt,
    }, now);
    if (inserted) return { outcome: "created", l, v, code, expiresAt, clientHint };
  }
  throw new Error("web_login_code_space_busy");
}

export type PollWebLoginResult =
  | { status: "pending" | "scanned" | "denied" | "merge_required" | "expired" }
  | { status: "confirmed"; userId: number; mode: "login" | "bind" }
  | { status: "rate_limited"; retryAfterMs: number }
  | { status: "not_configured" };

export async function pollWebLoginRequest(input: {
  l: string;
  v: string;
  requestIp: string;
  now?: Date;
}): Promise<PollWebLoginResult> {
  if (!secret().trim()) return { status: "not_configured" };
  if (!TOKEN_PATTERN.test(input.l) || !TOKEN_PATTERN.test(input.v)) return { status: "expired" };
  if (ENV.isProduction) await registrationDatabase();
  const now = input.now ?? new Date();
  const lookupHash = digest("lookup", input.l);
  const limit = await consumePersistentRateLimit({
    scope: "weblogin:poll", subject: `${lookupHash}:${input.requestIp || "unknown"}`, ...WEB_LOGIN_LIMITS.poll, now,
  });
  if (!limit.allowed) return { status: "rate_limited", retryAfterMs: limit.retryAfterMs };

  const verifierHash = digest("verifier", input.v);
  const row = await findWebLoginByLookup(lookupHash);
  // 验证值不对和不存在对外一样：别人拿到 L 也只能看到 expired。
  if (!row || row.verifierHash !== verifierHash) return { status: "expired" };
  if (row.status === "confirmed") {
    const consumed = await consumeConfirmedWebLogin({ lookupHash, verifierHash, now });
    return consumed ? { status: "confirmed", userId: consumed.userId, mode: consumed.mode } : { status: "expired" };
  }
  if (row.status === "denied" || row.status === "merge_required") return { status: row.status };
  if (row.status === "consumed" || row.expiresAt.getTime() <= now.getTime()) return { status: "expired" };
  return { status: row.status };
}

export type ConfirmDecision = "preview" | "confirm" | "deny";
export type ConfirmWebLoginResult =
  | { outcome: "preview"; clientHint: string; mode: "login" | "bind" }
  | { outcome: "confirmed" | "denied" | "merge_required"; storySession?: string }
  | { outcome: "invalid" }
  | { outcome: "rate_limited" }
  | { outcome: "not_configured" };

/** 小程序云上下文的钱包身份。网页 OAuth 的 appId:openid 明文不能当作同一个 subject。 */
const SHIGUANG_WALLET_SUBJECT = /^shiguang:[0-9a-f]{64}$/;

/** subject 来自验过签的桥接请求，由云函数从 OPENID 计算，这里不接受客户端传入的身份。 */
export async function confirmWebLoginBySubject(input: {
  subject: string;
  code: string;
  decision: ConfirmDecision;
  editOriginals?: boolean;
  displayName?: string;
  now?: Date;
}): Promise<ConfirmWebLoginResult> {
  if (!secret().trim()) return { outcome: "not_configured" };
  if (!SHIGUANG_WALLET_SUBJECT.test(input.subject)) return { outcome: "invalid" };
  if (ENV.isProduction) await registrationDatabase();
  const now = input.now ?? new Date();
  for (const [scope, subject, limit] of [
    ["weblogin:confirm:minute", input.subject, WEB_LOGIN_LIMITS.confirmMinute],
    ["weblogin:confirm:hour", input.subject, WEB_LOGIN_LIMITS.confirmHour],
    ["weblogin:confirm:global", "all", WEB_LOGIN_LIMITS.confirmGlobal],
  ] as const) {
    const decision = await consumePersistentRateLimit({ scope, subject, ...limit, now });
    if (!decision.allowed) return { outcome: "rate_limited" };
  }

  const normalized = normalizePairingCode(input.code);
  if (normalized.length !== PAIRING_CODE_LENGTH && !/^[A-F0-9]{28}$/.test(normalized)) return { outcome: "invalid" };
  const row = await findOpenWebLoginByCode(digest("code", normalized), now);
  if (!row) return { outcome: "invalid" };

  if (input.decision === "preview") {
    await markWebLoginScanned(row.id, now);
    return { outcome: "preview", clientHint: row.clientHint, mode: row.mode };
  }
  if (input.decision === "deny") {
    return (await decideWebLogin({ id: row.id, status: "denied", userId: null, now })) ? { outcome: "denied" } : { outcome: "invalid" };
  }

  const decision = await confirmWebLoginWithAccount({
    id: row.id,
    now: () => input.now ?? new Date(),
    async resolve(locked, tx) {
      if (locked.mode === "login") {
        return { outcome: "confirmed", userId: await registerWechatAccountOnExecutor(input.subject, tx) };
      }
      const userId = locked.bindUserId!;
      return await bindWechatAccount(userId, input.subject, tx) === "bound"
        ? { outcome: "confirmed", userId } : { outcome: "merge_required" };
    },
  });
  if (decision.outcome === "confirmed" && process.env.WECHAT_MAILBOX_ENABLED === "true") {
    // The identity transaction has committed. A failed delivery must not block login.
    try {
      const { resumeShelfCopies } = await import("./storyMailboxLinkedCopy");
      await resumeShelfCopies(input.subject);
    } catch { console.warn("[web-login] mailbox delivery deferred"); }
  }
  if (decision.outcome !== "confirmed" || decision.mode !== "login") return { outcome: decision.outcome };
  const name = input.displayName?.trim();
  if (name && Array.from(name).length <= 8) {
    // Only the signed cloud bridge supplies this profile. Never rename a linked
    // email account, and do not make optional profile sync block authentication.
    try {
      const user = await getUserById(decision.userId);
      if (user?.loginMethod === "wechat") await upsertUser({ openId: user.openId, name });
    } catch { console.warn("[web-login] profile sync unavailable"); }
  }
  return input.editOriginals === true && /^[A-F0-9]{28}$/.test(normalized)
    ? { outcome: "confirmed", storySession: storySession(row.lookupHash) }
    : { outcome: "confirmed" };
}
