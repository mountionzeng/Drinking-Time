import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CollaborationUpdateNotice } from "./CollaborationUpdateNotice";
import { FilmReviewSummary } from "./CollaborationReviewDialog";
import { CollaborationTextDiff } from "./CollaborationTextDiff";
import { UiLanguageContext } from "@/features/uiLanguage/UiLanguage";

const fixtures = vi.hoisted(() => ({
  updates: [] as Array<Record<string, unknown>>,
  review: null as Record<string, unknown> | null,
}));

vi.stubGlobal("React", React);
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, name: "作者林" }, loading: false }),
}));
vi.mock("@/lib/trpc", () => {
  const invalidate = () => Promise.resolve();
  return {
    trpc: {
      useUtils: () => ({
        client: { storyMailbox: { refreshCollaborations: { mutate: () => Promise.resolve([]) } } },
        chapters: { list: { invalidate }, get: { invalidate }, bookEntry: { invalidate } },
        storyAgent: { storyMaterialState: { invalidate } },
        storyMailbox: { collaborations: { invalidate } },
      }),
      storyMailbox: {
        collaborations: { useQuery: () => ({ data: fixtures.updates, isError: false }) },
        reviewCollaboration: { useQuery: () => ({ data: fixtures.review, isPending: false, isError: false }) },
        adoptCollaborationText: { useMutation: () => ({ isPending: false, mutateAsync: () => Promise.resolve() }) },
      },
    },
  };
});

const seenStore = new Map<string, string>();

beforeEach(() => {
  seenStore.clear();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => seenStore.get(key) ?? null,
    setItem: (key: string, value: string) => { seenStore.set(key, value); },
  } });
  fixtures.updates = [{
    threadId: "t-1",
    entryId: "e-1",
    authorName: "好友岱",
    savedAt: "2026-12-08T08:00:00.000Z",
    changes: [{ kind: "text", updated: 1, names: ["开场"] }],
    joined: false,
  }];
  fixtures.review = {
    authorName: "好友岱",
    savedAt: "2026-12-08T08:00:00.000Z",
    changes: [],
    chapters: [{ id: 1, title: "开场", before: "飞机穿过窗边。", after: "飞机掠过窗边。", mine: "飞机穿过窗边。" }],
    timeline: { mine: [], friend: [], removed: [] },
  };
});

const render = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <UiLanguageContext.Provider value={{ language: "zh", setLanguage: () => {} }}>
      {node}
    </UiLanguageContext.Provider>
  );

describe("CollaborationUpdateNotice", () => {
  it("shows the latest explicit return separately from private edits", () => {
    expect(render(<FilmReviewSummary />)).not.toMatch(/正文|回传|移除/);
    expect(render(<FilmReviewSummary seconds={5.033} />)).toContain("5.0 秒");
  });
  it("does not describe a film-only copy as a chapter change or assume a return", () => {
    fixtures.updates[0].filmOnly = true;
    const html = render(<CollaborationUpdateNotice storyId={7} />);
    expect(html).toContain("好友岱 更新了成片协作版本");
    expect(html).toContain("查看回信");
    expect(html).not.toMatch(/修改了这一章|回传了/);
  });
  it("shows who changed the chapter and offers the comparison", () => {
    const markup = render(<CollaborationUpdateNotice storyId={7} />);
    expect(markup).toContain("好友岱 修改了这一章");
    expect(markup).toContain("查看对照");
  });

  it("says a friend joined instead of claiming an edit", () => {
    fixtures.updates = [{ ...fixtures.updates[0], joined: true }];
    expect(render(<CollaborationUpdateNotice storyId={7} />)).toContain("好友岱 加入了协作，可以查看对照");
  });

  it("stays hidden once the update was ignored on this machine", () => {
    seenStore.set("dt:collab-review-seen:1", JSON.stringify(["e-1"]));
    expect(render(<CollaborationUpdateNotice storyId={7} />)).toBe("");
  });

  it("renders nothing without collaborators", () => {
    fixtures.updates = [];
    expect(render(<CollaborationUpdateNotice storyId={7} />)).toBe("");
  });
});

describe("CollaborationTextDiff", () => {
  it("marks the removed characters and the added ones", () => {
    const markup = render(<CollaborationTextDiff before="飞机穿过窗边。" after="飞机掠过窗边。" />);
    expect(markup).toContain("好友修改前");
    expect(markup).toContain("<del");
    expect(markup).toContain("<ins");
    expect(markup).toContain("穿");
    expect(markup).toContain("掠");
  });

  it("merges unchanged sentences into a single grey row", () => {
    const markup = render(<CollaborationTextDiff before="开场。改动。" after="开场。新的改动。" />);
    expect(markup).toContain("开场。");
    expect(markup).toContain("<ins");
  });
});
