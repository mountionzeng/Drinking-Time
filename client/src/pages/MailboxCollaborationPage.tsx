import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { mobileLoginHref } from "@/features/auth/mobileReturnPath";
import WechatCodeLogin from "@/features/auth/views/WechatCodeLogin";
import { rootWorkspacePath } from "@/features/mobileWorkspace/mobileWorkspaceEntry";
import { mailboxCollaborationInvite } from "@shared/mailboxCollaboration";
import { canAcceptStoryShare } from "@shared/storyContextShare";
import { useUiText } from "@/features/uiLanguage/UiLanguage";

export default function MailboxCollaborationPage({ id, proof }: { id: string; proof: string }) {
  const t = useUiText();
  const { user, loading, logout } = useAuth();
  const signedIn = canAcceptStoryShare(user);
  const valid = mailboxCollaborationInvite.safeParse({ id, proof }).success;
  const info = trpc.storyMailbox.friendInviteInfo.useQuery({ id, proof }, { enabled: valid && !signedIn, retry: false, gcTime: 0 });
  const invitation = trpc.storyMailbox.collaborationInvite.useQuery({ id, proof }, {
    enabled: valid && signedIn, retry: false, gcTime: 0, staleTime: 0,
  });
  const join = trpc.storyMailbox.joinCollaboration.useMutation({ retry: false });
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const linkField = useRef<HTMLInputElement>(null);
  const login = mobileLoginHref(`/collaborate/${id}/${proof}`);
  const details = invitation.data && "document" in invitation.data ? invitation.data : null;
  const doc = details?.document;
  const film = doc?.media.find(item => item.kind === "video" && item.finished);
  const workspace = rootWorkspacePath();
  const mobileEditor = workspace === "/m" && (details?.canEdit ?? info.data?.canEdit ?? (signedIn && !!invitation.data));
  const existingCopy = invitation.data && "copyStoryId" in invitation.data ? invitation.data.copyStoryId : null;
  useEffect(() => {
    if (existingCopy) window.location.replace(`${workspace}?storyId=${existingCopy}`);
  }, [existingCopy, workspace]);
  async function participate() {
    setError("");
    try {
      const copy = await join.mutateAsync({ id, proof });
      window.location.replace(`${workspace}?storyId=${copy.storyId}`);
    } catch {
      setError(t("暂时无法加入协作，请重新打开好友分享的故事。"));
    }
  }
  return <main className="mx-auto max-w-xl space-y-4 px-5 py-12 text-foreground">
    <h1 className="font-chat-brand text-2xl">{invitation.data?.title ?? info.data?.title ?? t("朋友邀请你一起完成故事")}</h1>
    {!valid || invitation.isError ? <>
      <p role="alert">{t("邀请已失效，或当前账号与打开小程序故事的微信账号不同。")}</p>
      {valid && <Button type="button" variant="outline" onClick={() => void logout()
        .then(() => window.location.reload()).catch(() => setError(t("暂时无法切换账号，请重试。")))}>{t("切换微信账号")}</Button>}
    </> : loading || (!signedIn && info.isPending) || (signedIn && invitation.isPending) ? <p role="status">{t("正在读取…")}</p> :
      !signedIn ? <>
        <p>{t(info.data ? info.data.canEdit ? "登录后可将故事加入你的工作区。保存的修改会显示给作者，不会覆盖原稿。" : "好友邀请你观看这份故事。注册或登录后即可打开。" : "请用打开这份故事的微信账号扫码登录。")}</p>
        <WechatCodeLogin onLoggedIn={() => window.location.reload()} />
        <a className="inline-block text-sm underline" href={login}>{t("其他登录方式")}</a>
      </> : existingCopy ? <a href={`${workspace}?storyId=${existingCopy}`}>{t("打开我的故事")}</a> : <>
        {film && <video src={film.url} controls playsInline preload="metadata" className="max-h-[55dvh] w-full rounded-md" />}
        {details?.own ? <>
          <p>{t("这是你发出的邀请。要用另一个账号接收，请在无痕窗口打开链接。")}</p>
          <Button asChild><a href={`${workspace}?storyId=${details.sourceStoryId}`}>{t("打开我的原稿")}</a></Button>
        </> : details?.canEdit === false ? <p>{t("只分享观看")}</p> : <>
        <p>{t(invitation.data?.partial ? "加入后可在自己的故事列表编辑所选内容。保存的修改会显示给作者。" :
          "故事会加入你的故事列表。保存后的正文和剪辑改动会显示给作者，不会覆盖原稿。")}</p>
        <Button disabled={join.isPending} onClick={() => void participate()}>{t(join.isPending ? "正在加入…" : "加入我的故事并打开")}</Button>
        </>}
        {doc?.chapters.map((chapter, index) => <section key={index}><h2 className="font-semibold">{chapter.title}</h2><p className="whitespace-pre-wrap">{chapter.text}</p></section>)}
        {doc?.images.map((url, index) => <img key={index} src={url} alt={t("故事配图")} loading="lazy" referrerPolicy="no-referrer" />)}
        {doc?.media.filter(item => item !== film).map((item, index) => item.kind === "audio" ?
          <audio key={index} src={item.url} controls preload="none" aria-label={item.label} /> :
          <video key={index} src={item.url} controls playsInline preload="none" className="w-full" aria-label={item.label} />)}
      </>}
    {mobileEditor && <details><summary>{t("在电脑上继续")}</summary>
        <p>{t("请在电脑浏览器打开这个链接，用你自己的微信扫码登录，即可编辑这个故事。")}</p>
        <input ref={linkField} aria-label={t("分享链接")} readOnly value={window.location.href} onFocus={e => e.currentTarget.select()} className="block w-full rounded border bg-background px-2 py-1 text-sm" />
        <Button onClick={async () => {
          try { await navigator.clipboard.writeText(window.location.href); setCopied(true); }
          catch { linkField.current?.focus(); linkField.current?.select(); }
        }}>{t(copied ? "已复制链接" : "复制链接")}</Button>
    </details>}
    {error && <p role="alert">{error}</p>}
  </main>;
}
