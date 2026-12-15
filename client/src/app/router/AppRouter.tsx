import AdminComputePage from "@/pages/AdminComputePage";
import { Route, Switch, Redirect, useSearch } from "wouter";
import CreationPage from "@/pages/CreationPage";
import EditingStudioPage from "@/pages/EditingStudioPage";
import LoginPage from "@/pages/LoginPage";
import WechatImportPage from "@/pages/WechatImportPage";
import WechatImportPrompt from "@/features/shiguang/WechatImportPrompt";
import MobileWorkspacePage from "@/pages/MobileWorkspacePage";
import ShiguangLandingPage from "@/pages/ShiguangLandingPage";
import PersonalMemoryPage from "@/pages/PersonalMemoryPage";
import SupabaseAuthCallbackPage from "@/pages/SupabaseAuthCallbackPage";
import PlatformRegisterPage from "@/features/auth/views/PlatformRegisterPage";
import NotFound from "@/pages/NotFound";
import AdminInvitesPage from "@/pages/AdminInvitesPage";
import AdminVisitsPage from "@/pages/AdminVisitsPage";
import StoryEditorPage from "@/features/shiguang/StoryEditorPage";
import SharedArtworkPage from "@/pages/SharedArtworkPage";
import MailboxCollaborationPage from "@/pages/MailboxCollaborationPage";
import SharedStoryPage from "@/pages/SharedStoryPage";
import ChapterClaimPage from "@/pages/ChapterClaimPage";
import { canAcceptStoryShare } from "@shared/storyContextShare";
import { useAuth } from "@/_core/hooks/useAuth";
import React, { useState, type ReactNode } from "react";
import {
  mobileLoginHref,
  readMobileReturnPath,
  resolvePostLoginDestination,
} from "@/features/auth/mobileReturnPath";
import { rootWorkspacePath } from "@/features/mobileWorkspace/mobileWorkspaceEntry";
import { requestedStoryId } from "@/features/storyAgent/recentStoryEntry";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";

function AuthGuard({
  children,
  returnPath,
}: {
  children: ReactNode;
  returnPath?: string;
}) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return null;
  if (!isAuthenticated) {
    return (
      <Redirect to={returnPath ? mobileLoginHref(returnPath) : "/login"} />
    );
  }
  return <>{children}</>;
}

function LoginEntry() {
  const { user, isAuthenticated, loading } = useAuth();
  if (loading) return null;
  if (
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("preview") === "1"
  ) {
    return <LoginPage />;
  }
  if (isAuthenticated) {
    const returnPath =
      typeof window === "undefined"
        ? null
        : readMobileReturnPath(window.location.search);
    if ((returnPath?.startsWith("/s/") || returnPath?.startsWith("/collaborate/")) && !canAcceptStoryShare(user)) return <LoginPage />;
    return (
      <Redirect
        to={resolvePostLoginDestination(returnPath, rootWorkspacePath())}
      />
    );
  }
  return <LoginPage />;
}

function RootEntry() {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return null;
  if (!isAuthenticated) return <ShiguangLandingPage />;
  return <Redirect to={rootWorkspacePath()} />;
}

function RedirectPreservingSearch({ to }: { to: string }) {
  const search = useSearch();
  return <Redirect to={search ? `${to}?${search}` : to} />;
}

function AdminGuard({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, loading } = useAuth();
  if (loading) return null;
  if (!isAuthenticated) return <Redirect to="/login" />;
  if (user?.role !== "admin") return <Redirect to="/editing" />;
  return <>{children}</>;
}

/** Choose once on entry: resizing an open desktop draft must not unmount it. */
export function EditingEntry() {
  const [mobile] = useState(() => rootWorkspacePath() === "/m");
  return mobile ? <MobileWorkspacePage /> : <EditingStudioPage />;
}

function StoryLinkAccess({ storyId, userId, children }: { storyId: number | null; userId: number; children: ReactNode }) {
  const t = useUiText();
  const library = trpc.storyAgent.storyList.useQuery(undefined, {
    enabled: storyId !== null, refetchOnMount: "always", refetchOnWindowFocus: false, retry: false,
  });
  if (storyId === null) return <>{children}</>;
  if (library.isError) return <main className="mx-auto max-w-md space-y-4 p-8">
    <p role="alert">{t("暂时无法读取故事列表。")}</p>
    <button type="button" className="underline" onClick={() => void library.refetch()}>{t("重试")}</button>
  </main>;
  if (!library.isFetchedAfterMount) return <p className="p-8" role="status">{t("正在读取…")}</p>;
  if (library.data?.stories.some(story => story.id === storyId && story.userId === userId)) return <>{children}</>;
  return <main className="mx-auto max-w-md space-y-4 p-8">
    <h1 className="text-xl font-medium">{t("当前账号无法打开这份故事")}</h1>
    <p>{t("当前拾光账号 #{0}", [userId])}</p>
    <p>{t("如需同时查看两个账号，请在另一个浏览器或无痕窗口打开此链接，并用拥有这份故事的账号登录。")}</p>
    <a className="underline" href="/editing">{t("打开我自己的工作区")}</a>
  </main>;
}

function EditingRoute() {
  // Reading the search string at entry also works with server rendering.
  const search = useSearch();
  const id = requestedStoryId(search || (typeof window !== "undefined" ? window.location.search : ""));
  const { user, isAuthenticated, loading } = useAuth();
  if (loading) return null;
  if (!isAuthenticated || !user) return <Redirect to={id ? mobileLoginHref(`/editing?storyId=${id}`) : "/login"} />;
  return <StoryLinkAccess key={user.id} storyId={id} userId={user.id}>
    <EditingEntry />
    <WechatImportPrompt />
  </StoryLinkAccess>;
}

export default function AppRouter() {
  return (
    <Switch>
      <Route path="/p/:token">{params => <SharedArtworkPage key={params.token} token={params.token} />}</Route>
      <Route path="/collaborate/:id/:proof">{p => <MailboxCollaborationPage key={p.id + p.proof} id={p.id} proof={p.proof} />}</Route>
      <Route path="/s/:token">{params => <SharedStoryPage key={params.token} token={params.token} />}</Route>
      <Route path="/chapter/claim/:token">{params => <ChapterClaimPage key={params.token} token={params.token} />}</Route>
      <Route path="/chapter/claim"><ChapterClaimPage /></Route>
      <Route path="/auth/supabase/callback">
        <SupabaseAuthCallbackPage />
      </Route>
      <Route path="/auth/platform-register">
        <PlatformRegisterPage />
      </Route>
      <Route path="/login">
        <LoginEntry />
      </Route>
      <Route path="/wechat-import"><AuthGuard returnPath="/wechat-import"><WechatImportPage /></AuthGuard></Route>
      <Route path="/welcome">
        <ShiguangLandingPage />
      </Route>
      <Route path="/shiguang">
        <RedirectPreservingSearch to="/welcome" />
      </Route>
      {/* 原网址按设备进入工作区；手机进入 /m，电脑进入完整剪辑工作室。 */}
      <Route path="/">
        <RootEntry />
      </Route>
      <Route path="/analysis">
        <Redirect to="/editing" />
      </Route>
      <Route path="/creation">
        <AuthGuard>
          <CreationPage />
        </AuthGuard>
      </Route>
      {/* 剪辑工作室：聊天驱动剪辑（聊聊对话 + 预览播放器 + 时间轴） */}
      <Route path="/editing">
        <EditingRoute />
      </Route>
      <Route path="/personal-memory">
        <AuthGuard>
          <PersonalMemoryPage />
        </AuthGuard>
      </Route>
      <Route path="/stories/:accessId">
        {params => {
          const accessId=Number(params.accessId);
          return Number.isSafeInteger(accessId)&&accessId>0?<AuthGuard><StoryEditorPage key={`story-${accessId}`} accessId={accessId}/></AuthGuard>:<Redirect to="/stories"/>;
        }}
      </Route>
      <Route path="/stories">
        <AuthGuard><StoryEditorPage key="story-list" /></AuthGuard>
      </Route>
      <Route path="/m">
        <AuthGuard returnPath={typeof window === "undefined" ? "/m" : `/m${window.location.search}`}>
          <MobileWorkspacePage />
          <WechatImportPrompt />
        </AuthGuard>
      </Route>
      <Route path="/admin/compute"><AdminGuard><AdminComputePage /></AdminGuard></Route>
      <Route path="/admin/users">
        <AdminGuard>
          <AdminVisitsPage />
        </AdminGuard>
      </Route>
      <Route path="/admin/visits">
        <Redirect to="/admin/users" />
      </Route>
      <Route path="/admin/invites">
        <AdminGuard>
          <AdminInvitesPage />
        </AdminGuard>
      </Route>
      {/* 历史手机子路径只做兼容，统一收敛到唯一入口。 */}
      <Route path="/m/:rest*">
        <Redirect to="/m" />
      </Route>
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}
