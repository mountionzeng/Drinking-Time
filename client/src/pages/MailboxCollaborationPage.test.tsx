import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import MailboxCollaborationPage from "./MailboxCollaborationPage";

vi.stubGlobal("React", React);
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/lib/trpc", () => ({
  trpc: { storyMailbox: {
    friendInviteInfo: { useQuery: () => ({ data: { title: "朋友的故事", canEdit: true } }) },
    collaborationInvite: { useQuery: () => ({}) },
    joinCollaboration: { useMutation: () => ({}) },
  } },
}));

it("offers WeChat directly on an anonymous invitation and keeps the invite for other sign-in methods", () => {
  const id = "eaf87acc-0521-45e6-a961-150276ce9712";
  const proof = "c".repeat(64);
  const html = renderToStaticMarkup(<MailboxCollaborationPage id={id} proof={proof} />);
  expect(html).toContain("朋友的故事");
  expect(html).toMatch(/<button[^>]*>使用微信登录<\/button>/);
  expect(html).toContain(`href="/login?returnTo=${encodeURIComponent(`/collaborate/${id}/${proof}`)}"`);
  expect(html).not.toContain("/api/auth/google");
  expect(html).not.toContain("一起完成</button>");
});

it("shows a copyable desktop handoff instead of a dead-end phone editor for collaboration", () => {
  const href = "https://test.example/collaborate/story/proof";
  vi.stubGlobal("navigator", { userAgent: "iPhone" });
  vi.stubGlobal("window", { location: { href } });
  try {
    const html = renderToStaticMarkup(<MailboxCollaborationPage id="eaf87acc-0521-45e6-a961-150276ce9712" proof={"c".repeat(64)} />);
    expect(html).toContain("请在电脑浏览器打开这个链接");
    expect(html).toContain(href);
    expect(html).toContain("复制链接");
    expect(html).not.toContain("使用微信登录</button>");
  } finally { vi.unstubAllGlobals(); vi.stubGlobal("React", React); }
});
