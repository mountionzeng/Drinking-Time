import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  loading: false,
  user: { id: 7, role: "user" },
}));

const library = vi.hoisted(() => ({ stories: [{ id: 2, userId: 7 }] }));
vi.mock("@/lib/trpc", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/trpc")>()),
  trpc: { storyAgent: { storyList: { useQuery: () => ({ data: library, isFetchedAfterMount: true }) } } },
}));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => auth,
}));
vi.mock("@/pages/CreationPage", () => ({ default: () => "creation" }));
vi.mock("@/features/shiguang/WechatImportPrompt", () => ({ default: () => null }));
vi.mock("@/pages/EditingStudioPage", () => ({
  default: () => "desktop-editing",
}));
vi.mock("@/pages/LoginPage", () => ({ default: () => "login" }));
vi.mock("@/pages/MobileWorkspacePage", () => ({
  default: () => "mobile-workspace",
}));
vi.mock("@/pages/WelcomePreviewPage", () => ({ default: () => "welcome" }));
vi.mock("@/pages/ShiguangLandingPage", () => ({
  default: () => "shiguang-landing",
}));
vi.mock("@/pages/PersonalMemoryPage", () => ({
  default: () => "personal-memory",
}));
vi.mock("@/pages/NotFound", () => ({ default: () => "not-found" }));
vi.mock("@/pages/AdminInvitesPage", () => ({ default: () => "invites" }));
vi.mock("@/pages/AdminVisitsPage", () => ({ default: () => "visits" }));
vi.mock("@/features/shiguang/StoryEditorPage", () => ({ default: ({accessId}:{accessId?:number}) => `story-editor:${accessId??"list"}` }));

import AppRouter from "./AppRouter";
import {
  mobileLoginHref,
  readMobileReturnPath,
  resolvePostLoginDestination,
} from "@/features/auth/mobileReturnPath";
import {
  resolveRootWorkspacePath,
  rootWorkspacePath,
} from "@/features/mobileWorkspace/mobileWorkspaceEntry";

type RouterResult = {
  html: string;
  redirectTo?: string;
};

function renderRoute(path: string): RouterResult {
  const ssrContext: { redirectTo?: string } = {};
  const html = renderToStaticMarkup(
    <Router ssrPath={path} ssrContext={ssrContext}>
      <AppRouter />
    </Router>
  );
  return { html, redirectTo: ssrContext.redirectTo };
}

function stubBrowser({
  userAgent,
  userAgentDataMobile,
  viewportWidth,
  coarsePointer,
  maxTouchPoints = 0,
  search = "",
  hasMatchMedia = true,
}: {
  userAgent: string;
  userAgentDataMobile?: boolean;
  viewportWidth: number;
  coarsePointer: boolean;
  maxTouchPoints?: number;
  search?: string;
  hasMatchMedia?: boolean;
}) {
  vi.stubGlobal("navigator", {
    userAgent,
    maxTouchPoints,
    ...(typeof userAgentDataMobile === "boolean"
      ? { userAgentData: { mobile: userAgentDataMobile } }
      : {}),
  });
  vi.stubGlobal("window", {
    innerWidth: viewportWidth,
    location: { search },
    ...(hasMatchMedia
      ? {
          matchMedia: () => ({ matches: coarsePointer }),
        }
      : {}),
  });
}

beforeEach(() => {
  auth.isAuthenticated = true;
  auth.loading = false;
  auth.user = { id: 7, role: "user" };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("root workspace entry", () => {
  it("only mounts an explicit editing link for its signed-in owner", () => {
    const open = (id: number) => {
      stubBrowser({ userAgent: "Chrome desktop", viewportWidth: 1280, coarsePointer: false, search: "?storyId=" + id });
      return renderRoute("/editing");
    };
    expect(open(1).html).toContain("当前账号无法打开这份故事");
    expect(open(1).html).not.toContain("desktop-editing");
    expect(open(2).html).toContain("desktop-editing");
    auth.isAuthenticated = false;
    expect(open(2).redirectTo).toBe("/login?returnTo=%2Fediting%3FstoryId%3D2");
  });
  it("keeps the public Shiguang introduction outside authentication", () => {
    auth.isAuthenticated = false;
    expect(renderRoute("/welcome")).toMatchObject({
      html: "shiguang-landing",
      redirectTo: undefined,
    });
    expect(renderRoute("/")).toMatchObject({
      html: "shiguang-landing",
      redirectTo: undefined,
    });
    expect(renderRoute("/shiguang").redirectTo).toBe("/welcome");
    expect(renderRoute("/shiguang?lang=en").redirectTo).toBe("/welcome?lang=en");
  });

  it("sends phone browsers from the original URL to the mobile workspace", () => {
    expect(
      resolveRootWorkspacePath({
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
        viewportWidth: 390,
        coarsePointer: true,
      })
    ).toBe("/m");
    expect(
      resolveRootWorkspacePath({
        userAgent: "reduced-agent",
        userAgentDataMobile: true,
        viewportWidth: 412,
        coarsePointer: true,
      })
    ).toBe("/m");
  });

  it("uses narrow touch signals only when user-agent data is unavailable", () => {
    expect(
      resolveRootWorkspacePath({
        userAgent: "reduced-agent",
        viewportWidth: 430,
        coarsePointer: true,
      })
    ).toBe("/m");
    expect(
      resolveRootWorkspacePath({
        userAgent: "reduced-agent",
        userAgentDataMobile: false,
        viewportWidth: 430,
        coarsePointer: true,
      })
    ).toBe("/editing");
  });

  it("reads real browser signals and falls back to maxTouchPoints", () => {
    stubBrowser({
      userAgent: "reduced-agent",
      viewportWidth: 390,
      coarsePointer: false,
      maxTouchPoints: 5,
      hasMatchMedia: false,
    });

    expect(rootWorkspacePath()).toBe("/m");
  });

  it("routes the mounted original URL by device while preserving deep links", () => {
    stubBrowser({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148",
      viewportWidth: 390,
      coarsePointer: true,
    });
    expect(renderRoute("/").redirectTo).toBe("/m");

    stubBrowser({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      userAgentDataMobile: false,
      viewportWidth: 390,
      coarsePointer: true,
    });
    expect(renderRoute("/").redirectTo).toBe("/editing");
    expect(renderRoute("/editing")).toMatchObject({
      html: "desktop-editing",
      redirectTo: undefined,
    });
  });
});

describe("mobile route and login return", () => {
  it("builds one canonical protected mobile return", () => {
    expect(mobileLoginHref("/m")).toBe("/login?returnTo=%2Fm");
    expect(readMobileReturnPath("?returnTo=%2Fm")).toBe("/m");
    expect(resolvePostLoginDestination("/m")).toBe("/m");
    expect(resolvePostLoginDestination(null)).toBe("/editing");
  });

  // 直接打开 /login 是没有 returnTo 的（分享出去的就是这个地址）。
  // 这时落点必须回到设备判断，否则手机登录完会掉进电脑版工作室。
  it("falls back to the device workspace when /login is opened directly", () => {
    expect(resolvePostLoginDestination(null, "/m")).toBe("/m");
    expect(resolvePostLoginDestination(undefined, "/m")).toBe("/m");
    expect(resolvePostLoginDestination(null, "/editing")).toBe("/editing");
    // 白名单仍然优先，fallback 不能被用来绕过校验
    expect(resolvePostLoginDestination("//evil.example", "/m")).toBe("/m");
  });

  it("rejects open redirects and encoded normalization bypasses", () => {
    const unsafeSearches = [
      "?returnTo=https%3A%2F%2Fevil.example",
      "?returnTo=%2F%2Fevil.example",
      "?returnTo=%5C%5Cevil.example",
      "?returnTo=%252Fm",
      "?returnTo=%2Fm%252f..%252fadmin",
      "?returnTo=%2Fm%2F..%2Fadmin",
      "?returnTo=%2Fadmin%2Fusers",
      "?returnTo=%2Fm%2F",
      "?returnTo=%2Fm&returnTo=%2Fadmin",
      "?returnTo=%00%2Fm",
    ];

    for (const search of unsafeSearches) {
      expect(readMobileReturnPath(search), search).toBeNull();
    }
  });

  it("mounts the canonical mobile route before its legacy redirect", () => {
    expect(renderRoute("/m")).toMatchObject({
      html: "mobile-workspace",
      redirectTo: undefined,
    });
    expect(renderRoute("/m/legacy").redirectTo).toBe("/m");
  });

  it("keeps the mobile login return through the mounted auth guards", () => {
    auth.isAuthenticated = false;
    expect(renderRoute("/m").redirectTo).toBe("/login?returnTo=%2Fm");

    auth.isAuthenticated = true;
    stubBrowser({
      userAgent: "mobile",
      viewportWidth: 390,
      coarsePointer: true,
      search: "?returnTo=%2Fm",
    });
    expect(renderRoute("/login").redirectTo).toBe("/m");
  });
});

describe("personal memory route", () => {
  it("mounts the private timeline behind the normal account guard", () => {
    expect(renderRoute("/personal-memory")).toMatchObject({
      html: "personal-memory",
      redirectTo: undefined,
    });
    auth.isAuthenticated = false;
    expect(renderRoute("/personal-memory").redirectTo).toBe("/login");
  });
});

describe("authoritative story route",()=>{
  it("mounts list and exact story behind the normal account guard",()=>{
    expect(renderRoute("/stories").html).toBe("story-editor:list");expect(renderRoute("/stories/42").html).toBe("story-editor:42");
    expect(renderRoute("/stories/not-a-number").redirectTo).toBe("/stories");auth.isAuthenticated=false;expect(renderRoute("/stories/42").redirectTo).toBe("/login");
  });
});

it('opens the phone workspace from a saved /editing link on a phone', () => {
  stubBrowser({userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile', viewportWidth:390,coarsePointer:true});
  expect(renderRoute('/editing').html).toContain('mobile-workspace');
});
it('keeps /editing on desktop even with a narrow mouse-controlled window', () => {
  stubBrowser({userAgent:'Mozilla/5.0 Macintosh',viewportWidth:390,coarsePointer:false});
  expect(renderRoute('/editing').html).toContain('desktop-editing');
});
