import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { parse as parseCookieHeader } from "cookie";
import { randomUUID } from "node:crypto";
import type { User } from "../../drizzle/schema";
import { COOKIE_NAME, ONE_YEAR_MS } from "../../shared/const";
import { getUserByOpenId, upsertUser } from "../db";
import { getSessionCookieOptions } from "./cookies";
import { sdk } from "./sdk";
import { isAuthDisabled } from "./authMode";

export type TrpcContext = {
  storySession?: string;
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
};

const GUEST_OPEN_ID_PREFIX = "guest:";
const LEGACY_GUEST_OPEN_ID = "local-guest";

function authDisabled() {
  // 鉴权默认开启；关闭条件统一见 authMode.ts（显式 DISABLE_AUTH=true + 非生产 + 仅本机回环）。
  return isAuthDisabled(process.env);
}

function readSessionCookie(req: CreateExpressContextOptions["req"]) {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const parsed = parseCookieHeader(cookieHeader);
  return parsed[COOKIE_NAME] ?? null;
}

async function loadOrCreateGuestUser(openId: string, name = "Guest") {
  const signedInAt = new Date();
  const existing = await getUserByOpenId(openId);
  await upsertUser({
    openId,
    name: existing?.name ?? name,
    loginMethod: "guest",
    lastSignedIn: signedInAt,
  });
  const user = await getUserByOpenId(openId);
  if (!user) {
    throw new Error(`访客用户创建失败：${openId}`);
  }
  return user;
}

async function issueBrowserGuestSession(
  opts: CreateExpressContextOptions,
  guestName = "Guest",
  guestOpenId = `${GUEST_OPEN_ID_PREFIX}${randomUUID()}`
): Promise<User> {
  const sessionToken = await sdk.createSessionToken(guestOpenId, {
    name: guestName,
    expiresInMs: ONE_YEAR_MS,
  });
  const cookieOptions = getSessionCookieOptions(opts.req);
  if (typeof opts.res.cookie === "function") {
    opts.res.cookie(COOKIE_NAME, sessionToken, {
      ...cookieOptions,
      maxAge: ONE_YEAR_MS,
    });
  }
  return loadOrCreateGuestUser(guestOpenId, guestName);
}

async function resolveDisabledAuthUser(
  opts: CreateExpressContextOptions
): Promise<User> {
  const sessionCookie = readSessionCookie(opts.req);
  const session = await sdk.verifySession(sessionCookie);

  // 本机开发用固定身份：设了 DEV_FIXED_GUEST_OPEN_ID 后，所有浏览器都解析成
  // 同一个用户，故事不会因为换浏览器/清 cookie 散落到不同访客账号下。
  const fixedOpenId = process.env.DEV_FIXED_GUEST_OPEN_ID?.trim();
  if (fixedOpenId) {
    if (session?.openId === fixedOpenId) {
      return loadOrCreateGuestUser(fixedOpenId, session.name || "Guest");
    }
    // cookie 缺失或指向其他身份：按固定 openId 签发 cookie，
    // 以后即使去掉 env，老浏览器也会停留在同一账号上。
    return issueBrowserGuestSession(opts, "Guest", fixedOpenId);
  }

  if (session?.openId?.startsWith(GUEST_OPEN_ID_PREFIX)) {
    return loadOrCreateGuestUser(session.openId, session.name || "Guest");
  }

  if (session?.openId === LEGACY_GUEST_OPEN_ID) {
    // 旧版全站共用 local-guest。这里直接升级到浏览器独立访客，避免继续串号。
    return issueBrowserGuestSession(opts, "Guest");
  }

  if (session) {
    try {
      return await sdk.authenticateRequest(opts.req);
    } catch {
      // 登录 cookie 过期/异常时，降级为独立访客，不把整站打死。
    }
  }

  return issueBrowserGuestSession(opts, "Guest");
}

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  let user: User | null = null;
  let storySession: string | undefined;

  if (!authDisabled()) {
    try {
      user = await sdk.authenticateRequest(opts.req, id => { storySession = id; });
    } catch (error) {
      // Authentication is optional for public procedures.
      user = null;
    }
  } else {
    user = await resolveDisabledAuthUser(opts);
  }

  return {
    req: opts.req,
    res: opts.res,
    ...(storySession ? { storySession } : {}),
    user,
  };
}
