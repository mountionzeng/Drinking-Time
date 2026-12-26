import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { createWechatLoginQr, wechatLoginQrConfigured } from "../services/wechatLoginQr";
import { allowedLoginReturnPath } from "../../shared/loginReturnPath";
import type { Express, Request, Response } from "express";
import axios from "axios";
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { parse as parseCookieHeader } from "cookie";
import * as db from "../db";
import { getSessionCookieOptions } from "./cookies";
import {
  issuePairingCode,
  redeemPairingCode,
} from "../services/accountIdentity";
import { sdk } from "./sdk";
import { consumePlatformOAuthState, issuePlatformOAuthState, PLATFORM_OAUTH_COOKIE, PLATFORM_OAUTH_STATE_TTL_MS } from "./platformOAuthState";
import { ENV } from "./env";
import { registerPhoneLoginRoutes } from "./phoneLoginRoutes";
import { consumePersistentRateLimit } from "../repositories/accounts";
import { registrationDatabase, RegistrationStorageUnavailable } from "../repositories/registrationDatabase";
import { generateOtpCode as generateUniformOtpCode } from "../services/accountSecurity";
import { googleAuthConfig } from "../services/googleAuthConfig";
import { hashInviteCode } from "../services/inviteAccess";
import {
  authenticateWithPassword,
  changeAccountPassword,
  completePasswordRecovery,
  issueEmailOtp,
  resolveGoogleLogin,
  setAccountPassword,
  verifyEmailOtp,
  resolveForLogin,
} from "../services/accountIdentity";
import {
  createWebLoginRequest,
  isWechatScanLoginEnabled,
  pollWebLoginRequest,
  webLoginStorySession,
} from "../services/webLogin";
import { openRegisteredAccount } from "../services/webLoginGift";
import { phoneSmsConfigured, sendPhoneLoginSms } from "../services/phoneSms";
import {
  abandonPlatformRegistration,
  beginPlatformRegistration,
  completePlatformRegistration,
  readPlatformRegistration,
  sendPlatformRegistrationCode,
} from "../services/platformRegistration";
import { PLATFORM_REGISTRATION_COOKIE, PLATFORM_REGISTRATION_TTL_MS } from "../repositories/platformRegistrationStore";
import {
  buildSupabaseGoogleAuthorizeUrl,
  verifySupabaseGoogleToken,
} from "../services/supabaseGoogleAuth";

const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes

/**
 * 账号会话最长 30 天。
 *
 * 取代旧的一年：一年的 cookie 意味着一台丢失的设备一年内都能进创作内容。
 * 30 天在手机常用性和风险之间取平衡，配合 sessionVersion 可以随时撤销。
 */
const ACCOUNT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** 余额不足、需要人工处理时向用户显示的负责人邮箱。 */
const OWNER_CONTACT_EMAIL = "mountionzeng@gmail.com";
const GOOGLE_OAUTH_STATE_COOKIE = "dt_google_oauth_state";
const DIRECT_GOOGLE_OAUTH_STATE_COOKIE = "dt_google_direct_oauth_state";
const GOOGLE_RETURN_COOKIE = "dt_google_return_to";
const GOOGLE_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

/** 只用 Express 在 trust proxy 关闭或仅回环时算出的地址，不读取客户端自己写的 X-Forwarded-For。 */
export function trustedClientIp(req: { ip?: string; socket?: { remoteAddress?: string | null } }): string {
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function clientIp(req: Request): string {
  return trustedClientIp(req);
}

/** 均匀分布的 6 位验证码（crypto.randomInt），与账号/手机登录共用。 */
const generateOtpCode = generateUniformOtpCode;

/** 每个邮箱验证码最多允许的校验次数，超过即作废。 */
const EMAIL_OTP_MAX_ATTEMPTS = 5;
/** 非生产环境没配 OTP_DIGEST_SECRET 时用的进程内随机 secret，库里依旧不落明文。 */
const DEV_EMAIL_OTP_SECRET = randomBytes(32).toString("hex");

function emailOtpSecret(): string | null {
  const secret = ENV.otpDigestSecret?.trim() ?? "";
  if (secret) return secret;
  return ENV.isProduction ? null : DEV_EMAIL_OTP_SECRET;
}

/**
 * 邮箱验证码摘要：HMAC-SHA256(OTP_DIGEST_SECRET) 绑定用途和邮箱。
 * email_otps.code 列是 varchar(16)，为免迁移截取前 16 个 hex（64 bit），
 * 对 6 位码的在线防猜解没有影响（真正的防线是 secret + 次数限制）。
 */
function emailOtpDigest(secret: string, email: string, code: string): string {
  return createHmac("sha256", secret)
    .update(`legacy-email-otp:v1:${email}:${code.trim()}`)
    .digest("hex")
    .slice(0, 16);
}

function digestEquals(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const privateRateSubject = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** 持久化限流（复用 consumePersistentRateLimit）；返回 null 表示放行。 */
async function emailOtpLimit(
  scope: string,
  subject: string,
  windowSeconds: number,
  maxAttempts: number
): Promise<number | null> {
  const result = await consumePersistentRateLimit({
    scope: `email-otp:${scope}`,
    subject,
    windowSeconds,
    maxAttempts,
  });
  return result.allowed ? null : result.retryAfterMs;
}

async function sendOtpEmail(to: string, code: string): Promise<void> {
  if (!ENV.resendApiKey) {
    // 本地开发保留日志兜底；生产环境由路由提前阻止“假发送”。
    console.log(`[EmailOTP] Code for ${to}: ${code}`);
    return;
  }
  await axios.post(
    "https://api.resend.com/emails",
    {
      from: ENV.resendFromEmail,
      to: [to],
      subject: "拾光登录验证码",
      text: `你的验证码是：${code}\n\n10 分钟内有效。`,
      html: `<p style="font-size:24px;font-weight:bold;letter-spacing:8px">${code}</p><p>10 分钟内有效。</p>`,
    },
    { headers: { Authorization: `Bearer ${ENV.resendApiKey}` } }
  );
}

function getQueryParam(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
}

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, "");
}

function getOrigin(req: Request): string {
  if (ENV.appOrigin) {
    return normalizeOrigin(ENV.appOrigin);
  }
  const proto =
    (req.headers["x-forwarded-proto"] as string | undefined) ?? req.protocol;
  const host =
    (req.headers["x-forwarded-host"] as string | undefined) ?? req.get("host");
  return `${proto}://${host}`;
}

function getEmail(req: Request): string {
  return typeof req.body?.email === "string"
    ? req.body.email.trim().toLowerCase()
    : "";
}

function getInviteCode(req: Request): string {
  return typeof req.body?.inviteCode === "string"
    ? req.body.inviteCode.trim()
    : "";
}

function oauthStateMatches(
  req: Request,
  cookieName: string,
  returnedState: string | undefined
) {
  if (!returnedState) return false;
  const expected = parseCookieHeader(req.headers.cookie ?? "")[cookieName];
  if (!expected) return false;
  const expectedBytes = Buffer.from(expected);
  const returnedBytes = Buffer.from(returnedState);
  return expectedBytes.length === returnedBytes.length && timingSafeEqual(expectedBytes, returnedBytes);
}

async function establishUserSession(
  req: Request,
  res: Response,
  userId: number,
  displayName?: string | null,
  storySession?: string
): Promise<void> {
  const user = await db.getUserById(userId);
  if (!user) throw new Error("账号不存在，无法建立会话");
  const sessionToken = await sdk.createSessionToken(user.openId, {
    name: (displayName ?? user.name ?? user.email?.split("@")[0]) || "拾光用户",
    expiresInMs: ACCOUNT_SESSION_TTL_MS,
    sessionVersion: Number(user.sessionVersion ?? 1),
    ...(storySession ? { storySession } : {}),
  });
  res.cookie(COOKIE_NAME, sessionToken, {
    ...getSessionCookieOptions(req),
    maxAge: ACCOUNT_SESSION_TTL_MS,
  });
}

async function establishEmailSession(
  req: Request,
  res: Response,
  email: string
): Promise<"ok" | "conflict"> {
  const opened = await openRegisteredAccount({
    openId: `email:${email}`,
    email,
    emailVerified: true,
    loginMethod: "email",
    lastSignedIn: new Date(),
    requestIp: clientIp(req),
  });
  if (opened.outcome === "conflict" || opened.userId == null) return "conflict";
  const user = await db.getUserById(opened.userId);
  if (!user) {
    throw new Error("邮箱用户创建后无法读取");
  }
  await db.bindRedeemedInviteToUser(email, user.id);

  const sessionToken = await sdk.createSessionToken(user.openId, {
    name: email.split("@")[0],
    expiresInMs: ONE_YEAR_MS,
  });
  const cookieOptions = getSessionCookieOptions(req);
  res.cookie(COOKIE_NAME, sessionToken, {
    ...cookieOptions,
    maxAge: ONE_YEAR_MS,
  });
  return "ok";
}

/**
 * 建立账号会话：必要时创建用户、登记邮箱身份，签发带会话版本的 30 天 Cookie。
 *
 * 只在身份已经明确（已登记 identity，或全新邮箱）时调用。历史账号的认领由 U3 的
 * 人工映射负责，不在这里猜。
 */
async function establishAccountSession(
  req: Request,
  res: Response,
  input: { email: string; userId: number | null }
): Promise<{ userId: number }> {
  let user: Awaited<ReturnType<typeof db.getUserById>>;
  if (input.userId != null) {
    user = await db.getUserById(input.userId);
    if (!user) throw new Error("已解析的账号不存在");
    await db.upsertUser({
      openId: user.openId,
      email: input.email,
      lastSignedIn: new Date(),
    });
    user = await db.getUserById(input.userId);
  } else {
    const opened = await openRegisteredAccount({
      openId: `email:${input.email}`,
      email: input.email,
      emailVerified: true,
      loginMethod: "email",
      lastSignedIn: new Date(),
      requestIp: clientIp(req),
    });
    if (opened.outcome === "conflict" || opened.userId == null) {
      throw new Error("registration_identity_conflict");
    }
    user = await db.getUserById(opened.userId);
  }
  if (!user) throw new Error("邮箱用户创建后无法读取");

  const identity = await db.linkEmailIdentity({
    userId: user.id,
    email: input.email,
  });
  if (identity.kind === "taken" && identity.userId !== user.id) {
    throw new Error("邮箱身份在登录过程中已绑定到另一个账号");
  }

  await establishUserSession(req, res, user.id, input.email.split("@")[0]);
  return { userId: user.id };
}

/**
 * 配对成功后建立会话。
 *
 * 刻意不走 establishAccountSession：那条路要邮箱、还会 linkEmailIdentity。
 * 配对的身份在签发那一刻就已经确定了（码是从某个登录态上签出来的），
 * 这里只是把同一个 userId 的会话发给第二台设备，不该顺带改任何身份数据。
 */
async function establishPairedSession(
  req: Request,
  res: Response,
  userId: number,
  storySession?: string
): Promise<void> {
  const user = await db.getUserById(userId);
  if (!user) throw new Error("配对码指向的账号不存在");
  await db.upsertUser({ openId: user.openId, lastSignedIn: new Date() });

  await establishUserSession(req, res, user.id, undefined, storySession);
}

/** 需要人工映射时的统一响应：告诉用户找谁，而不是让他对着一个死循环重试。 */
function respondNeedsManualMapping(res: Response) {
  res.status(409).json({
    error: "account_needs_manual_setup",
    contactEmail: OWNER_CONTACT_EMAIL,
  });
}

async function registrationStorageReady(res: Response): Promise<boolean> {
  if (!ENV.isProduction) return true;
  try {
    await registrationDatabase();
    return true;
  } catch (error) {
    if (!(error instanceof RegistrationStorageUnavailable)) throw error;
    res.status(503).json({ error: "not_configured" });
    return false;
  }
}

export function registerOAuthRoutes(app: Express) {
  registerPhoneLoginRoutes(app, establishUserSession);
  // ── 统一账号：邮箱验证码 ────────────────────────────────────────────
  app.post(
    "/api/auth/account/otp/request",
    async (req: Request, res: Response) => {
      const email = getEmail(req);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: "invalid_email" });
        return;
      }
      const purpose = req.body?.purpose === "recover" ? "recover" : "login";
      if (purpose === "login" && !await registrationStorageReady(res)) return;
      const result = await issueEmailOtp({
        email,
        purpose,
        requestIp: clientIp(req),
      });

      if (result.outcome === "rate_limited") {
        res
          .status(429)
          .json({ error: "rate_limited", retryAfterMs: result.retryAfterMs });
        return;
      }
      if (result.outcome === "not_configured") {
        res.status(503).json({ error: "email_not_configured" });
        return;
      }
      if (result.outcome === "identity_conflict") {
        respondNeedsManualMapping(res);
        return;
      }
      await sendOtpEmail(email, result.otp.code);
      // 无论邮箱是否已有账号，响应都一样——响应差异本身就是枚举信道。
      res.json({ ok: true });
    }
  );

  app.post(
    "/api/auth/account/otp/verify",
    async (req: Request, res: Response) => {
      const email = getEmail(req);
      const code =
        typeof req.body?.code === "string" ? req.body.code.trim() : "";
      if (!email || !code) {
        res.status(400).json({ error: "invalid_request" });
        return;
      }
      if (!await registrationStorageReady(res)) return;
      const verified = await verifyEmailOtp({
        email,
        purpose: "login",
        code,
        requestIp: clientIp(req),
      });

      if (verified.outcome === "rate_limited") {
        res
          .status(429)
          .json({ error: "rate_limited", retryAfterMs: verified.retryAfterMs });
        return;
      }
      if (
        verified.outcome === "identity_conflict" ||
        verified.outcome === "needs_manual_mapping"
      ) {
        respondNeedsManualMapping(res);
        return;
      }
      if (verified.outcome !== "verified") {
        res.status(401).json({ error: "invalid_or_expired" });
        return;
      }

      try {
        await establishAccountSession(req, res, {
          email,
          userId: verified.userId,
        });
      } catch (error) {
        if (error instanceof Error && error.message === "registration_identity_conflict") {
          respondNeedsManualMapping(res);
          return;
        }
        throw error;
      }
      res.json({ ok: true });
    }
  );

  // ── 统一账号：密码 ────────────────────────────────────────────────
  app.post(
    "/api/auth/account/password/login",
    async (req: Request, res: Response) => {
      const email = getEmail(req);
      const password =
        typeof req.body?.password === "string" ? req.body.password : "";
      if (!email || !password) {
        res.status(400).json({ error: "invalid_request" });
        return;
      }
      const result = await authenticateWithPassword({
        email,
        password,
        requestIp: clientIp(req),
      });

      if (result.outcome === "rate_limited") {
        res
          .status(429)
          .json({ error: "rate_limited", retryAfterMs: result.retryAfterMs });
        return;
      }
      if (
        result.outcome === "identity_conflict" ||
        result.outcome === "needs_manual_mapping"
      ) {
        respondNeedsManualMapping(res);
        return;
      }
      if (result.outcome !== "authenticated") {
        // 未知邮箱、没设过密码、密码错误一律同一个响应
        res.status(401).json({ error: "invalid_credentials" });
        return;
      }

      await establishAccountSession(req, res, { email, userId: result.userId });
      res.json({ ok: true });
    }
  );

  app.post(
    "/api/auth/account/password/set",
    async (req: Request, res: Response) => {
      const password =
        typeof req.body?.password === "string" ? req.body.password : "";
      let userId: number;
      try {
        userId = (await sdk.authenticateRequest(req)).id;
      } catch {
        res.status(401).json({ error: "unauthenticated" });
        return;
      }
      const result = await setAccountPassword({ userId, password });
      if (result.outcome === "rejected") {
        res.status(400).json({ error: result.reason, message: result.message });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.post(
    "/api/auth/account/password/change",
    async (req: Request, res: Response) => {
      const currentPassword =
        typeof req.body?.currentPassword === "string"
          ? req.body.currentPassword
          : "";
      const nextPassword =
        typeof req.body?.nextPassword === "string" ? req.body.nextPassword : "";
      let user: { id: number; openId: string; email: string | null };
      try {
        const authenticated = await sdk.authenticateRequest(req);
        user = {
          id: authenticated.id,
          openId: authenticated.openId,
          email: authenticated.email,
        };
      } catch {
        res.status(401).json({ error: "unauthenticated" });
        return;
      }

      const result = await changeAccountPassword({
        userId: user.id,
        currentPassword,
        nextPassword,
      });
      if (result.outcome === "invalid_credentials") {
        res.status(401).json({ error: "invalid_credentials" });
        return;
      }
      if (result.outcome === "rejected") {
        res.status(400).json({ error: result.reason, message: result.message });
        return;
      }

      // 其他设备已被撤销；当前设备换发一张带新版本号的 Cookie，不用重新登录。
      const sessionToken = await sdk.createSessionToken(user.openId, {
        name: (user.email ?? "").split("@")[0],
        expiresInMs: ACCOUNT_SESSION_TTL_MS,
        sessionVersion: result.sessionVersion,
      });
      res.cookie(COOKIE_NAME, sessionToken, {
        ...getSessionCookieOptions(req),
        maxAge: ACCOUNT_SESSION_TTL_MS,
      });
      res.json({ ok: true });
    }
  );

  app.post(
    "/api/auth/account/password/recover",
    async (req: Request, res: Response) => {
      const email = getEmail(req);
      const code =
        typeof req.body?.code === "string" ? req.body.code.trim() : "";
      const password =
        typeof req.body?.password === "string" ? req.body.password : "";
      if (!email || !code || !password) {
        res.status(400).json({ error: "invalid_request" });
        return;
      }

      const result = await completePasswordRecovery({
        email,
        code,
        nextPassword: password,
        requestIp: clientIp(req),
      });
      if (result.outcome === "rate_limited") {
        res
          .status(429)
          .json({ error: "rate_limited", retryAfterMs: result.retryAfterMs });
        return;
      }
      if (
        result.outcome === "identity_conflict" ||
        result.outcome === "needs_manual_mapping"
      ) {
        respondNeedsManualMapping(res);
        return;
      }
      if (result.outcome === "rejected") {
        res.status(400).json({ error: result.reason, message: result.message });
        return;
      }
      if (result.outcome !== "recovered") {
        res.status(401).json({ error: "invalid_or_expired" });
        return;
      }

      // 全部旧 session 已撤销，且**不自动登录**：用户必须用新密码正常登录一次。
      res.clearCookie(COOKIE_NAME, getSessionCookieOptions(req));
      res.json({ ok: true });
    }
  );

  app.get("/api/auth/google/config", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(googleAuthConfig(ENV, getOrigin(req)));
  });

  // ── Google OAuth ────────────────────────────────────────────────────
  app.get("/api/auth/google", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const config = googleAuthConfig(ENV, getOrigin(req));
    if (!config.configured) {
      res.status(503).json({ error: config.error, message: "Google 登录暂不可用，请使用邮箱登录或联系管理员。" });
      return;
    }
    const returnTo = allowedLoginReturnPath(getQueryParam(req, "returnTo"));
    // Keep bearer share paths out of third-party OAuth URLs.
    res.cookie(GOOGLE_RETURN_COOKIE, returnTo ?? "/", {
      ...getSessionCookieOptions(req), path: "/api/auth", maxAge: GOOGLE_OAUTH_STATE_TTL_MS,
    });
    if (config.provider === "supabase") {
      const state = randomBytes(24).toString("base64url");
      const callbackUrl = new URL(config.redirectUri);
      callbackUrl.searchParams.set("state", state);
      res.cookie(GOOGLE_OAUTH_STATE_COOKIE, state, {
        ...getSessionCookieOptions(req),
        path: "/api/auth/supabase/complete",
        maxAge: GOOGLE_OAUTH_STATE_TTL_MS,
      });
      res.redirect(
        302,
        buildSupabaseGoogleAuthorizeUrl({
          supabaseUrl: ENV.supabaseAuthUrl,
          callbackUrl: callbackUrl.toString(),
        })
      );
      return;
    }
    const redirectUri = config.redirectUri;
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", ENV.googleClientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("prompt", "select_account");
    const state = randomBytes(24).toString("base64url");
    url.searchParams.set("state", state);
    res.cookie(DIRECT_GOOGLE_OAUTH_STATE_COOKIE, state, {
      ...getSessionCookieOptions(req),
      path: "/api/auth/google/callback",
      maxAge: GOOGLE_OAUTH_STATE_TTL_MS,
    });
    res.redirect(302, url.toString());
  });

  app.post(
    "/api/auth/supabase/complete",
    async (req: Request, res: Response) => {
      const suppliedState =
        typeof req.body?.state === "string" ? req.body.state : "";
      const accessToken =
        typeof req.body?.accessToken === "string" ? req.body.accessToken : "";
      const stateMatches = oauthStateMatches(req, GOOGLE_OAUTH_STATE_COOKIE, suppliedState);
      res.clearCookie(GOOGLE_OAUTH_STATE_COOKIE, {
        ...getSessionCookieOptions(req),
        path: "/api/auth/supabase/complete",
      });
      if (!stateMatches || !accessToken) {
        res.status(401).json({ error: "invalid_oauth_state" });
        return;
      }

      try {
        if (!await registrationStorageReady(res)) return;
        const identity = await verifySupabaseGoogleToken({
          supabaseUrl: ENV.supabaseAuthUrl,
          publishableKey: ENV.supabaseAuthPublishableKey,
          accessToken,
        });
        const emailResolution = await resolveForLogin(identity.email);
        if (
          emailResolution.kind === "new" &&
          ENV.googleInviteRequired &&
          !(await db.hasRedeemedInviteForEmail(identity.email))
        ) {
          res.status(403).json({ error: "invite_required" });
          return;
        }
        const resolution = await resolveGoogleLogin({
          subject: identity.subject,
          email: identity.email,
          emailVerified: true,
          name: identity.name,
          requestIp: clientIp(req),
        });
        if (resolution.outcome === "identity_conflict" || resolution.outcome === "needs_manual_mapping") {
          respondNeedsManualMapping(res);
          return;
        }
        if (resolution.outcome !== "authenticated") {
          res.status(401).json({ error: "oauth_failed" });
          return;
        }
        await establishUserSession(req, res, resolution.userId, identity.name);
        const returnTo = allowedLoginReturnPath(parseCookieHeader(req.headers.cookie ?? "")[GOOGLE_RETURN_COOKIE]);
        res.clearCookie(GOOGLE_RETURN_COOKIE, { ...getSessionCookieOptions(req), path: "/api/auth" });
        res.json({ ok: true, ...(returnTo ? { returnTo } : {}) });
      } catch (error) {
        console.error("[Supabase Google OAuth] Completion failed", error);
        res.status(401).json({ error: "oauth_failed" });
      }
    }
  );

  app.get("/api/auth/google/callback", async (req: Request, res: Response) => {
    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");
    res.clearCookie(DIRECT_GOOGLE_OAUTH_STATE_COOKIE, {
      ...getSessionCookieOptions(req),
      path: "/api/auth/google/callback",
    });
    if (!oauthStateMatches(req, DIRECT_GOOGLE_OAUTH_STATE_COOKIE, state)) {
      res.redirect(302, "/login?error=invalid_oauth_state");
      return;
    }
    if (!code) {
      res.redirect(302, "/login?error=missing_code");
      return;
    }
    const config = googleAuthConfig(ENV, getOrigin(req));
    if (!config.configured || config.provider !== "direct") {
      res.redirect(302, "/login?error=oauth_failed");
      return;
    }
    try {
      if (!await registrationStorageReady(res)) return;
      const redirectUri = config.redirectUri;

      // Exchange code → tokens
      const tokenRes = await axios.post<{ access_token: string }>(
        "https://oauth2.googleapis.com/token",
        {
          code,
          client_id: ENV.googleClientId,
          client_secret: ENV.googleClientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        },
        { timeout: 12_000 }
      );

      // Get user info from Google
      const userRes = await axios.get<{
        sub: string;
        email: string;
        name: string;
        email_verified: boolean;
      }>("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${tokenRes.data.access_token}` },
        timeout: 12_000,
      });

      const { sub, email, name, email_verified } = userRes.data;
      const emailResolution = await resolveForLogin(email);
      if (
        emailResolution.kind === "new" &&
        ENV.googleInviteRequired &&
        !(await db.hasRedeemedInviteForEmail(email))
      ) {
        res.redirect(302, "/login?error=invite_required");
        return;
      }
      const resolution = await resolveGoogleLogin({
        subject: sub,
        email,
        emailVerified: email_verified === true,
        name,
        requestIp: clientIp(req),
      });
      if (resolution.outcome === "invalid_profile") {
        res.redirect(302, "/login?error=google_email_not_verified");
        return;
      }
      if (resolution.outcome !== "authenticated") {
        res.redirect(302, "/login?error=account_needs_manual_setup");
        return;
      }
      await establishUserSession(req, res, resolution.userId, name);
      const returnTo = allowedLoginReturnPath(parseCookieHeader(req.headers.cookie ?? "")[GOOGLE_RETURN_COOKIE]);
      res.clearCookie(GOOGLE_RETURN_COOKIE, { ...getSessionCookieOptions(req), path: "/api/auth" });
      res.redirect(302, returnTo ?? "/");
    } catch (error) {
      console.error("[Google OAuth] Callback failed", error);
      res.redirect(302, "/login?error=oauth_failed");
    }
  });

  // ── 专属邀请码直接登录 ─────────────────────────────────────────────
  app.post(
    "/api/auth/email/invite-login",
    async (req: Request, res: Response) => {
      const email = getEmail(req);
      const inviteCode = getInviteCode(req);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: "invalid_email" });
        return;
      }
      if (!inviteCode) {
        res.status(403).json({ error: "invite_required" });
        return;
      }

      try {
        if (!await registrationStorageReady(res)) return;
        const claimedInvite = await db.redeemInviteForEmail(
          hashInviteCode(inviteCode),
          email
        );
        if (!claimedInvite) {
          res.status(403).json({ error: "invalid_invite" });
          return;
        }
        if (await establishEmailSession(req, res, email) === "conflict") {
          respondNeedsManualMapping(res);
          return;
        }
        res.json({ ok: true });
      } catch (error) {
        console.error("[InviteLogin] login failed", error);
        res.status(500).json({ error: "login_failed" });
      }
    }
  );

  // ── Email OTP ────────────────────────────────────────────────────────
  /** 已登录的设备签发配对码，给另一台设备抄。 */
  app.post("/api/auth/pair/create", async (req: Request, res: Response) => {
    let userId: number;
    try {
      userId = (await sdk.authenticateRequest(req)).id;
    } catch {
      res.status(401).json({ error: "unauthenticated" });
      return;
    }

    const result = await issuePairingCode({ userId });
    if (result.outcome === "rate_limited") {
      res
        .status(429)
        .json({ error: "rate_limited", retryAfterMs: result.retryAfterMs });
      return;
    }
    if (result.outcome === "not_configured") {
      res.status(503).json({ error: "not_configured" });
      return;
    }
    res.json({
      code: result.code,
      expiresAt: result.expiresAt.toISOString(),
    });
  });

  // ── 网页请微信小程序确认登录/绑定（契约 1.6.0，默认关闭） ─────────────
  app.post("/api/auth/wechat-scan/create", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isWechatScanLoginEnabled()) { res.status(404).json({ error: "disabled" }); return; }
    if (req.body && typeof req.body === "object" && "subject" in req.body) {
      res.status(400).json({ error: "subject_not_accepted" });
      return;
    }
    const qr = req.body?.presentation === "qr";
    if (qr && !wechatLoginQrConfigured()) { res.status(503).json({ error: "qr_not_configured" }); return; }
    let bindUserId: number | undefined;
    if (req.body?.mode === "bind") {
      if (!await registrationStorageReady(res)) return;
      try {
        const user = await sdk.authenticateRequest(req);
        if (user.loginMethod === "guest" || user.openId?.startsWith("guest:") || user.openId === "local-guest") {
          res.status(403).json({ error: "guest_not_bindable" });
          return;
        }
        bindUserId = user.id;
      } catch { res.status(401).json({ error: "unauthenticated" }); return; }
    }
    try {
      const result = await createWebLoginRequest({
        requestIp: clientIp(req), userAgent: req.get("user-agent") ?? undefined, bindUserId,
        ...(qr ? { qr: true } : {}),
      });
      if (result.outcome === "rate_limited") { res.status(429).json({ error: "rate_limited", retryAfterMs: result.retryAfterMs }); return; }
      if (result.outcome === "not_configured") { res.status(503).json({ error: "not_configured" }); return; }
      // QR contains only the confirmation token, never the browser lookup/verifier.
      const presentation = qr ? { qrDataUrl: await createWechatLoginQr(result.code, result.expiresAt) } : { code: result.code };
      res.json({ l: result.l, v: result.v, ...presentation, expiresAt: result.expiresAt.toISOString(), clientHint: result.clientHint });
    } catch (error) {
      console.error("[WechatScan] create failed", error);
      res.status(503).json({ error: "unavailable" });
    }
  });

  app.post("/api/auth/wechat-scan/poll", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isWechatScanLoginEnabled()) { res.status(404).json({ error: "disabled" }); return; }
    if (req.body && typeof req.body === "object" && "subject" in req.body) {
      res.status(400).json({ error: "subject_not_accepted" });
      return;
    }
    const l = typeof req.body?.l === "string" ? req.body.l : "";
    const v = typeof req.body?.v === "string" ? req.body.v : "";
    try {
      const result = await pollWebLoginRequest({ l, v, requestIp: clientIp(req) });
      if (result.status === "rate_limited") { res.status(429).json({ error: "rate_limited", retryAfterMs: result.retryAfterMs }); return; }
      if (result.status === "not_configured") { res.status(503).json({ error: "not_configured" }); return; }
      if (result.status !== "confirmed") { res.json({ status: result.status }); return; }
      if (result.mode === "login") await establishPairedSession(req, res, result.userId, webLoginStorySession(l));
      res.json({ status: "confirmed", mode: result.mode });
    } catch (error) {
      console.error("[WechatScan] poll failed", error);
      res.status(503).json({ error: "unavailable" });
    }
  });

  /** 另一台设备拿配对码换同一个账号的会话。 */
  app.post("/api/auth/pair/redeem", async (req: Request, res: Response) => {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    if (!code) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }

    const result = await redeemPairingCode({ code, requestIp: clientIp(req) });
    if (result.outcome === "rate_limited") {
      res
        .status(429)
        .json({ error: "rate_limited", retryAfterMs: result.retryAfterMs });
      return;
    }
    if (result.outcome === "not_configured") {
      res.status(503).json({ error: "not_configured" });
      return;
    }
    if (result.outcome !== "paired") {
      // 不存在、过期、已用过：对外只有这一种失败
      res.status(401).json({ error: "invalid_code" });
      return;
    }

    await establishPairedSession(req, res, result.userId);
    res.json({ ok: true });
  });

  app.post("/api/auth/email/request", async (req: Request, res: Response) => {
    const email = getEmail(req);
    const inviteCode = getInviteCode(req);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: "invalid_email" });
      return;
    }
    try {
      // 先按 IP 限流，避免单一来源无限创建按邮箱计数的限流行。
      const ipBlocked = await emailOtpLimit(
        "send:ip",
        privateRateSubject(clientIp(req)),
        3600,
        20
      );
      if (ipBlocked !== null) {
        res.status(429).json({ error: "rate_limited", retryAfterMs: ipBlocked });
        return;
      }
      if (ENV.betaInviteRequired) {
        if (!inviteCode) {
          res.status(403).json({ error: "invite_required" });
          return;
        }
        const invite = await db.findInviteCodeForEmailAccess(
          hashInviteCode(inviteCode),
          email
        );
        if (!invite) {
          res.status(403).json({ error: "invalid_invite" });
          return;
        }
      }
      const secret = emailOtpSecret();
      if (ENV.isProduction && (!ENV.resendApiKey || !secret)) {
        res.status(503).json({ error: "email_not_configured" });
        return;
      }
      for (const [scope, windowSeconds, max] of [
        ["send:email:minute", 60, 1],
        ["send:email:day", 86400, 10],
      ] as const) {
        const blocked = await emailOtpLimit(
          scope,
          privateRateSubject(email),
          windowSeconds,
          max
        );
        if (blocked !== null) {
          res.status(429).json({ error: "rate_limited", retryAfterMs: blocked });
          return;
        }
      }

      const code = generateOtpCode();
      const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS);
      // 库里只存摘要；createEmailOtp 会同时作废该邮箱的旧码。
      await db.createEmailOtp(email, emailOtpDigest(secret!, email, code), expiresAt);
      await sendOtpEmail(email, code);
      res.json({ ok: true });
    } catch (error) {
      console.error("[EmailOTP] request failed", error);
      res.status(500).json({ error: "send_failed" });
    }
  });

  app.post("/api/auth/email/verify", async (req: Request, res: Response) => {
    const email = getEmail(req);
    const inviteCode = getInviteCode(req);
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    if (!email || !code) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    try {
      if (!await registrationStorageReady(res)) return;
      for (const [scope, subject, windowSeconds, max] of [
        ["verify:ip", privateRateSubject(clientIp(req)), 600, 60],
        ["verify:email", privateRateSubject(email), 600, 20],
      ] as const) {
        const blocked = await emailOtpLimit(scope, subject, windowSeconds, max);
        if (blocked !== null) {
          res.status(429).json({ error: "rate_limited", retryAfterMs: blocked });
          return;
        }
      }

      const secret = emailOtpSecret();
      const otp = secret ? await db.findLatestActiveEmailOtp(email) : null;
      if (!otp || !secret) {
        res.status(401).json({ error: "invalid_or_expired" });
        return;
      }
      // 按码计数：同一个码最多试 5 次，超限立即作废。
      const attemptsExceeded = await emailOtpLimit(
        "verify:otp",
        String(otp.id),
        Math.ceil(OTP_EXPIRY_MS / 1000),
        EMAIL_OTP_MAX_ATTEMPTS
      );
      if (attemptsExceeded !== null) {
        await db.consumeEmailOtp(otp.id);
        res.status(401).json({ error: "invalid_or_expired" });
        return;
      }
      if (!digestEquals(otp.code, emailOtpDigest(secret, email, code))) {
        res.status(401).json({ error: "invalid_or_expired" });
        return;
      }

      if (ENV.betaInviteRequired) {
        if (!inviteCode) {
          res.status(403).json({ error: "invite_required" });
          return;
        }
        const claimedInvite = await db.redeemInviteForEmail(
          hashInviteCode(inviteCode),
          email
        );
        if (!claimedInvite) {
          res.status(403).json({ error: "invalid_invite" });
          return;
        }
      }

      // 原子消费：并发提交同一个码只有一个请求能建立会话。
      if (!(await db.consumeEmailOtp(otp.id))) {
        res.status(401).json({ error: "invalid_or_expired" });
        return;
      }
      if (await establishEmailSession(req, res, email) === "conflict") {
        respondNeedsManualMapping(res);
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error("[EmailOTP] verify failed", error);
      res.status(500).json({ error: "verify_failed" });
    }
  });

  function platformCookie(req: Request) {
    return parseCookieHeader(req.headers.cookie ?? "")[PLATFORM_REGISTRATION_COOKIE];
  }

  function clearPlatformCookie(req: Request, res: Response) {
    res.clearCookie(PLATFORM_REGISTRATION_COOKIE, getSessionCookieOptions(req));
  }

  async function deliverPlatformCode(channel: "email" | "phone", subject: string, code: string) {
    if (channel === "email") {
      if (!ENV.resendApiKey) throw new Error("email_not_configured");
      await sendOtpEmail(subject, code);
      return;
    }
    if (!phoneSmsConfigured()) throw new Error("sms_not_configured");
    await sendPhoneLoginSms(subject, code);
  }

  const platformRegistrationRoute =
    (run: (req: Request, res: Response) => Promise<void>) =>
    async (req: Request, res: Response) => {
      res.setHeader("Cache-Control", "no-store");
      try {
        if (!await registrationStorageReady(res)) return;
        await run(req, res);
      } catch (error) {
        if (error instanceof RegistrationStorageUnavailable) {
          res.status(503).json({ error: "not_configured" });
          return;
        }
        console.warn("[PlatformRegistration] Request could not be completed");
        res.status(503).json({ error: "unavailable" });
      }
    };

  app.get("/api/auth/platform-registration", platformRegistrationRoute(async (req, res) => {
    const status = await readPlatformRegistration(platformCookie(req));
    res.json(status);
  }));

  app.post("/api/auth/platform-registration/cancel", platformRegistrationRoute(async (req, res) => {
    await abandonPlatformRegistration(platformCookie(req));
    clearPlatformCookie(req, res);
    res.json({ ok: true, status: "cancelled" });
  }));

  app.post("/api/auth/platform-registration/code", platformRegistrationRoute(async (req, res) => {
    const channel = req.body?.channel === "phone" ? "phone" : req.body?.channel === "email" ? "email" : null;
    if (!channel) {
      res.status(400).json({ error: "invalid_subject" });
      return;
    }
    const result = await sendPlatformRegistrationCode({
      cookie: platformCookie(req),
      channel,
      subject: req.body?.subject,
      requestIp: clientIp(req),
      deliver: deliverPlatformCode,
    });
    if ("error" in result) {
      const status = result.error === "not_configured" ? 503 : result.error === "rate_limited" ? 429 : result.error === "missing" || result.error === "expired" ? 401 : 400;
      res.status(status).json(result);
      return;
    }
    res.json(result);
  }));

  app.post("/api/auth/platform-registration/complete", platformRegistrationRoute(async (req, res) => {
    const channel = req.body?.channel === "phone" ? "phone" : req.body?.channel === "email" ? "email" : null;
    if (!channel) {
      res.status(400).json({ error: "invalid" });
      return;
    }
    const result = await completePlatformRegistration({
      cookie: platformCookie(req),
      channel,
      subject: req.body?.subject,
      code: req.body?.code,
      requestIp: clientIp(req),
    });
    if ("error" in result) {
      if (result.error === "conflict") clearPlatformCookie(req, res);
      const status = result.error === "not_configured" ? 503 : result.error === "conflict" ? 409 : result.error === "rate_limited" ? 429 : result.error === "missing" || result.error === "expired" ? 401 : 400;
      res.status(status).json({ error: result.error === "conflict" ? "identity_conflict" : result.error, ...("retryAfterMs" in result ? { retryAfterMs: result.retryAfterMs } : {}) });
      return;
    }
    clearPlatformCookie(req, res);
    await establishUserSession(req, res, result.userId);
    res.json({ ok: true });
  }));

  function platformRedirectUri(req: Request) {
    const origin = ENV.appOrigin || (!ENV.isProduction ? `${req.protocol}://${req.get("host")}` : "");
    try {
      const url = new URL(origin);
      if (url.protocol !== "https:" && (ENV.isProduction || url.protocol !== "http:")) return null;
      return new URL("/api/oauth/callback", url).toString();
    } catch {
      return null;
    }
  }

  app.get("/api/oauth/login", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const redirectUri = platformRedirectUri(req);
    const portal = process.env.OAUTH_PORTAL_URL || process.env.VITE_OAUTH_PORTAL_URL;
    if (!portal || !redirectUri || !ENV.appId || !ENV.cookieSecret) {
      res.status(503).json({ error: "platform_oauth_not_configured" });
      return;
    }
    try {
      const authorize = new URL(portal.replace(/\/+$/, "") + "/app-auth");
      if (authorize.protocol !== "https:" || authorize.username || authorize.password) {
        res.status(503).json({ error: "platform_oauth_not_configured" });
        return;
      }
      if (!await registrationStorageReady(res)) return;
      const issued = issuePlatformOAuthState(redirectUri, ENV.cookieSecret);
      authorize.search = new URLSearchParams({ appId: ENV.appId, redirectUri, state: issued.state, type: "signIn" }).toString();
      res.cookie(PLATFORM_OAUTH_COOKIE, issued.cookie, {
        ...getSessionCookieOptions(req), path: "/api/oauth/callback", maxAge: PLATFORM_OAUTH_STATE_TTL_MS,
      });
      res.redirect(302, authorize.toString());
    } catch {
      res.status(503).json({ error: "platform_oauth_unavailable" });
    }
  });

  app.get("/api/oauth/callback", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");

    try {
      if (!await registrationStorageReady(res)) return;
      const redirectUri = platformRedirectUri(req);
      const cookie = parseCookieHeader(req.headers.cookie ?? "")[PLATFORM_OAUTH_COOKIE];
      if (!code || !redirectUri || !await consumePlatformOAuthState({ state, cookie, redirectUri, key: ENV.cookieSecret })) {
        res.status(401).json({ error: "invalid_oauth_state" });
        return;
      }
      res.clearCookie(PLATFORM_OAUTH_COOKIE, { ...getSessionCookieOptions(req), path: "/api/oauth/callback" });
      const tokenResponse = await sdk.exchangeCodeForToken(code, redirectUri);
      const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);

      if (!userInfo.openId) {
        res.status(400).json({ error: "openId missing from user info" });
        return;
      }
      const existingUser = await db.getUserByOpenId(userInfo.openId);
      if (existingUser) {
        await db.upsertUser({
          openId: userInfo.openId,
          name: existingUser.name ?? (userInfo.name || null),
          loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
          lastSignedIn: new Date(),
        });
      } else if (ENV.betaInviteRequired) {
        res.status(403).json({ error: "invite_required" });
        return;
      } else {
        const started = await beginPlatformRegistration({
          openId: userInfo.openId,
          name: userInfo.name || null,
          loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
        });
        if ("error" in started) {
          res.status(400).json({ error: started.error });
          return;
        }
        res.cookie(PLATFORM_REGISTRATION_COOKIE, started.cookieValue, {
          ...getSessionCookieOptions(req),
          maxAge: PLATFORM_REGISTRATION_TTL_MS,
        });
        res.redirect(302, "/auth/platform-register");
        return;
      }

      const sessionToken = await sdk.createSessionToken(userInfo.openId, {
        name: userInfo.name || "",
        expiresInMs: ONE_YEAR_MS,
      });

      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, sessionToken, {
        ...cookieOptions,
        maxAge: ONE_YEAR_MS,
      });

      res.redirect(302, "/");
    } catch (error) {
      if (error instanceof RegistrationStorageUnavailable) {
        res.status(503).json({ error: "not_configured" });
        return;
      }
      console.error("[OAuth] Callback failed");
      res.status(500).json({ error: "OAuth callback failed" });
    }
  });
}
