import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AuthEntryPanel,{pairingLoginDestination} from "./AuthEntryPanel";
import { resolvePostLoginDestination } from "../mobileReturnPath";

vi.stubGlobal("React", React);
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ refresh: vi.fn() }),
}));

const nayinMock = vi.hoisted(() => ({ value: null as null | { visualTheme: string; setVisualTheme: () => void } }));
vi.mock("@/features/nayin/NayinContext", () => ({
  useOptionalNayin: () => nayinMock.value,
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/login", vi.fn()],
}));

describe("AuthEntryPanel", () => {
  it("sends a direct WeChat-code login to the authoritative story shelf while preserving explicit returns",()=>{
    expect(pairingLoginDestination(true,null)).toBe("/stories");expect(pairingLoginDestination(true,"/m")).toBe("/m");
  });
  beforeEach(() => {
    vi.stubGlobal("window", {
      location: { search: "" },
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
      setTimeout: vi.fn(() => 1),
      clearTimeout: vi.fn(),
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
      AbortController,
      navigator: { userAgent: "Mozilla/5.0 (Macintosh) Chrome/120" },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {}))
    );
  });

  it("欢迎页保留邮箱邀请码和测试站已有的 Google 入口", () => {
    const html = renderToStaticMarkup(<AuthEntryPanel />);

    expect(html).toContain("登录拾光");
    expect(html).toContain('href="/api/auth/google"');
    expect(html).toContain("邮箱");
    expect(html).toContain('placeholder="邀请码"');
    expect(html).toContain("使用邀请码登录");
    expect(html).toContain("使用邮箱和专属邀请码直接登录。");
    expect(html).not.toContain("邮箱验证码");
    expect(html).not.toContain("6位验证码");
    expect(html).toContain("还没有邀请码，请联系邀请你来测试的人。");
    expect(html).not.toContain("认识合适的人？推荐给我们");
    expect(html).not.toContain("#refer");
    expect(html).not.toContain("用 Google 帐号继续");
  });

  it("邮箱登录视图先只显示四个入口，不摊开任何表单", () => {
    const html = renderToStaticMarkup(<AuthEntryPanel variant="email" />);
    expect(html).toContain('aria-label="选择登录方式"');
    for (const title of ["微信登录", "Google 登录", "邮箱登录", "手机登录"])
      expect(html).toContain(title);
    expect(html).not.toContain('href="/api/auth/google"');
    expect(html).toContain("shiguang-auth-entry");
    expect(html).not.toContain('autoComplete="one-time-code"');
    expect(html).not.toContain('data-testid="phone-login-panel"');
    expect(html).not.toContain('aria-label="邮箱"');
    expect(html).not.toContain("或使用手机号");
    expect(html).not.toContain('placeholder="邀请码"');
    expect(html).not.toContain("使用邀请码登录");
    expect(html).toContain('<details class="group">');
  });

  it("点开邮箱入口后，验证码表单在图标行下方展开，图标行仍在", () => {
    const html = renderToStaticMarkup(
      <AuthEntryPanel variant="email" initialMethod="email" />
    );
    expect(html).toContain('aria-label="选择登录方式"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toContain("获取验证码");
    expect(html).toContain("登录拾光");
    expect(html).not.toContain("返回");
    expect(html).not.toContain('data-testid="phone-login-panel"');
    expect(html).not.toContain('placeholder="邀请码"');
  });

  it("点开手机入口后，手机号面板在图标行下方展开，并隐藏配对码折叠入口", () => {
    const html = renderToStaticMarkup(
      <AuthEntryPanel variant="email" initialMethod="phone" />
    );
    expect(html).toContain('aria-label="选择登录方式"');
    expect(html).toContain('aria-label="手机号登录"');
    expect(html).toContain('data-testid="phone-login-panel"');
    expect(html).toContain("正在检查登录服务…");
    expect(html).not.toContain('aria-label="邮箱"');
    expect(html).toMatch(/<details[^>]*hidden/);
  });

  it("点开微信入口后只挂载一个微信登录组件，图标行仍在", () => {
    const html = renderToStaticMarkup(
      <AuthEntryPanel variant="email" initialMethod="wechat" />
    );
    expect(html).toContain('aria-label="选择登录方式"');
    expect(html.match(/使用微信登录|正在生成登录二维码/g)).toHaveLength(1);
    expect(html).not.toContain('data-testid="phone-login-panel"');
    expect(html).not.toContain('aria-label="邮箱"');
  });

  it("配对码视图不挂载手机号入口", () => {
    const html = renderToStaticMarkup(<AuthEntryPanel variant="pairing" />);
    expect(html).not.toContain('data-testid="phone-login-panel"');
    expect(html).not.toContain("或使用手机号");
  });

  it("点开 Google 入口后，图标行下方展开 Google 登录链接，图标行仍在", () => {
    const html = renderToStaticMarkup(
      <AuthEntryPanel variant="email" initialMethod="google" />
    );
    expect(html).toContain('aria-label="选择登录方式"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('href="/api/auth/google"');
    expect(html).toContain("使用 Google 账号登录");
    expect(html).not.toContain('aria-label="邮箱"');
    expect(html).not.toContain('data-testid="phone-login-panel"');
  });

  it("手机入口把受控返回路径带到展开后的 Google 登录", () => {
    const html = renderToStaticMarkup(
      <AuthEntryPanel returnPath="/m" variant="email" initialMethod="google" />
    );
    expect(html).toContain('href="/api/auth/google?returnTo=%2Fm"');
    expect(html).toContain("Google 登录");
  });

  it("微信登录视图接收拾光家忆为所选故事生成的一次性电脑登录码", () => {
    const html = renderToStaticMarkup(<AuthEntryPanel variant="pairing" />);
    expect(html).toContain("打开微信里的故事");
    expect(html).toContain("微信里的拾光家忆 → 我的 → 在电脑上继续");
    expect(html).toContain("先在拾光家忆选择故事");
    expect(html).toContain('aria-label="电脑登录码"');
    expect(html).toContain("打开微信故事");
    expect(html).not.toContain("使用 Google 账号登录");
    expect(html).not.toContain('aria-label="邮箱"');
  });

  it("已记住邮箱时仍然要求填写专属邀请码", () => {
    vi.stubGlobal("window", {
      location: { search: "" },
      localStorage: {
        getItem: vi.fn(() => "friend@example.com"),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
      setTimeout: vi.fn(() => 1),
      clearTimeout: vi.fn(),
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
      AbortController,
      navigator: { userAgent: "Mozilla/5.0 (Macintosh) Chrome/120" },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {}))
    );

    const html = renderToStaticMarkup(<AuthEntryPanel />);

    expect(html).toContain('value="friend@example.com"');
    expect(html).toContain("换一个邮箱");
    expect(html).toContain('placeholder="邀请码"');
    expect(html).toContain('required=""');
  });

  it("登录成功目的地只接受规范手机入口", () => {
    expect(resolvePostLoginDestination("/m")).toBe("/m");
    expect(resolvePostLoginDestination("//evil.example")).toBe("/editing");
    expect(resolvePostLoginDestination("/admin/users")).toBe("/editing");
    expect(resolvePostLoginDestination("%2Fm")).toBe("/editing");
  });
});

import { UiLanguageProvider } from "@/features/uiLanguage/UiLanguage";

describe("login i18n + menu", () => {
  beforeEach(() => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("window", {
      location: { search: "" },
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      setTimeout: vi.fn(() => 1), clearTimeout: vi.fn(),
      setInterval: vi.fn(() => 1), clearInterval: vi.fn(),
      AbortController,
      navigator: { userAgent: "Mozilla/5.0 (Macintosh) Chrome/120" },
    });
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  });

  it("zh shows Chinese login menu and an EN toggle", () => {
    const html = renderToStaticMarkup(
      React.createElement(UiLanguageProvider, null,
        React.createElement(AuthEntryPanel, { variant: "email" }))
    );
    expect(html).toContain("微信登录");
    expect(html).toContain("选择登录方式");
    expect(html).toContain(">EN<");
  });

  it("en shows English login menu and a 中文 toggle", () => {
    (window.localStorage.getItem as unknown as { mockReturnValue(v: string): void }).mockReturnValue?.("en");
    vi.stubGlobal("window", { ...window, localStorage: { getItem: () => "en", setItem: () => {}, removeItem: () => {} } });
    const html = renderToStaticMarkup(
      React.createElement(UiLanguageProvider, null,
        React.createElement(AuthEntryPanel, { variant: "email" }))
    );
    expect(html).toContain("Sign in with WeChat");
    expect(html).toContain("Choose how to sign in");
    expect(html).toContain("中文");
  });

  it("offers a style toggle to Nayin when the shiguang style is active", () => {
    nayinMock.value = { visualTheme: "shiguang", setVisualTheme: () => {} };
    const html = renderToStaticMarkup(
      React.createElement(UiLanguageProvider, null,
        React.createElement(AuthEntryPanel, { variant: "email" }))
    );
    expect(html).toContain("纳音风格");
    expect(html).toContain("切换到纳音风格");
    nayinMock.value = null;
  });

  it("offers a style toggle back to Shiguang when the Nayin style is active", () => {
    nayinMock.value = { visualTheme: "nayin", setVisualTheme: () => {} };
    const html = renderToStaticMarkup(
      React.createElement(UiLanguageProvider, null,
        React.createElement(AuthEntryPanel, { variant: "email" }))
    );
    expect(html).toContain("拾光风格");
    expect(html).toContain("切换到拾光风格");
    nayinMock.value = null;
  });

  it("hides the style toggle when there is no Nayin provider", () => {
    nayinMock.value = null;
    const html = renderToStaticMarkup(
      React.createElement(UiLanguageProvider, null,
        React.createElement(AuthEntryPanel, { variant: "email" }))
    );
    expect(html).not.toContain("纳音风格");
    expect(html).not.toContain("拾光风格");
  });
});
