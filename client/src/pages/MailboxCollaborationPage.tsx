import { BookOpen } from "lucide-react";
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

export default function MailboxCollaborationPage({
  id,
  proof,
}: {
  id: string;
  proof: string;
}) {
  const t = useUiText();
  const { user, loading, logout } = useAuth();
  const signedIn = canAcceptStoryShare(user);
  const valid = mailboxCollaborationInvite.safeParse({ id, proof }).success;
  const info = trpc.storyMailbox.friendInviteInfo.useQuery(
    { id, proof },
    { enabled: valid && !signedIn, retry: false, gcTime: 0 }
  );
  const invitation = trpc.storyMailbox.collaborationInvite.useQuery(
    { id, proof },
    {
      enabled: valid && signedIn,
      retry: false,
      gcTime: 0,
      staleTime: 0,
    }
  );
  const join = trpc.storyMailbox.joinCollaboration.useMutation({
    retry: false,
  });
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const linkField = useRef<HTMLInputElement>(null);
  const login = mobileLoginHref(`/collaborate/${id}/${proof}`);
  const details =
    invitation.data && "document" in invitation.data ? invitation.data : null;
  const doc = details?.document;
  const film = doc?.media.find(item => item.kind === "video" && item.finished);
  const workspace = rootWorkspacePath();
  const mobileEditor =
    workspace === "/m" &&
    (details?.canEdit ?? info.data?.canEdit ?? (signedIn && !!invitation.data));
  const existingCopy =
    invitation.data && "copyStoryId" in invitation.data
      ? invitation.data.copyStoryId
      : null;
  useEffect(() => {
    if (existingCopy)
      window.location.replace(`${workspace}?storyId=${existingCopy}`);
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
  const preview = doc && (
    <>
      {film && (
        <video
          src={film.url}
          controls
          playsInline
          preload="metadata"
          className="mx-auto max-h-[55dvh] w-full rounded-lg"
        />
      )}
      {doc.chapters.map((chapter, index) => (
        <section key={index}>
          <h2 className="mb-3 text-lg font-semibold">{chapter.title}</h2>
          <p className="whitespace-pre-wrap">{chapter.text}</p>
        </section>
      ))}
      {doc.images.map((url, index) => (
        <img
          key={index}
          src={url}
          alt={t("故事配图")}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ))}
      {doc.media
        .filter(item => item !== film)
        .map((item, index) =>
          item.kind === "audio" ? (
            <audio
              key={index}
              src={item.url}
              controls
              preload="none"
              aria-label={item.label}
            />
          ) : (
            <video
              key={index}
              src={item.url}
              controls
              playsInline
              preload="none"
              className="w-full"
              aria-label={item.label}
            />
          )
        )}
    </>
  );
  return (
    <main className="min-h-dvh bg-[#f4f1ea] px-4 py-6 text-[#302e29] sm:py-12">
      <article className="mx-auto max-w-lg overflow-hidden rounded-2xl border border-[#ded9ce] bg-[#fffefb] shadow-[0_12px_50px_#53432b0c]">
        <header className="flex items-center justify-between border-b border-[#ebe6db] px-6 py-5 text-sm sm:px-9">
          <span className="flex items-center gap-2 font-chat-brand text-lg tracking-widest">
            <BookOpen aria-hidden="true" size={21} strokeWidth={1.6} />
            {t("拾光家忆")}
          </span>
          <span className="text-[#72695c]">{t("故事邀请")}</span>
        </header>
        <div className="space-y-5 px-6 py-8 text-center text-sm leading-6 sm:px-10">
          <h1 className="break-words font-chat-brand text-4xl leading-tight">
            {invitation.data?.title ??
              info.data?.title ??
              t("朋友邀请你一起完成故事")}
          </h1>
          {!valid || invitation.isError ? (
            <>
              <p role="alert">
                {t("邀请已失效，或当前账号与打开小程序故事的微信账号不同。")}
              </p>
              {valid && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    void logout()
                      .then(() => window.location.reload())
                      .catch(() => setError(t("暂时无法切换账号，请重试。")))
                  }
                >
                  {t("切换微信账号")}
                </Button>
              )}
            </>
          ) : loading ||
            (!signedIn && info.isPending) ||
            (signedIn && invitation.isPending) ? (
            <p role="status">{t("正在读取…")}</p>
          ) : !signedIn ? (
            <>
              <p>
                {t(
                  info.data
                    ? info.data.canEdit
                      ? "好友邀请你一起创作。登录后可加入自己的故事列表。"
                      : "好友邀请你观看这份故事。注册或登录后即可打开。"
                    : "请用打开这份故事的微信账号扫码登录。"
                )}
              </p>
              <div className="mx-auto max-w-xs text-foreground [&_button]:rounded-xl [&_button]:border-transparent [&_button]:bg-[#176449] [&_button]:text-white [&_button:hover]:bg-[#104b36] [&_img]:rounded-none [&_p:last-child]:text-xs">
                <WechatCodeLogin onLoggedIn={() => window.location.reload()} />
              </div>
              <a
                className="inline-block text-sm text-[#665e51] underline underline-offset-4"
                href={login}
              >
                {t("其他登录方式")}
              </a>
            </>
          ) : existingCopy ? (
            <a href={`${workspace}?storyId=${existingCopy}`}>
              {t("打开我的故事")}
            </a>
          ) : (
            <>
              {details?.own ? (
                <>
                  <p>
                    {t(
                      "这是你发出的邀请。要用另一个账号接收，请在无痕窗口打开链接。"
                    )}
                  </p>
                  <Button asChild>
                    <a href={`${workspace}?storyId=${details.sourceStoryId}`}>
                      {t("打开我的原稿")}
                    </a>
                  </Button>
                </>
              ) : details?.canEdit === false ? (
                <p>{t("只分享观看")}</p>
              ) : (
                <>
                  <p>
                    {t(
                      invitation.data?.partial
                        ? "加入后可在自己的故事列表编辑所选内容。保存的修改会显示给作者。"
                        : "故事会加入你的故事列表。保存后的正文和剪辑改动会显示给作者，不会覆盖原稿。"
                    )}
                  </p>
                  <Button
                    className="h-12 w-full max-w-xs rounded-xl bg-[#176449] text-white hover:bg-[#104b36]"
                    disabled={join.isPending}
                    onClick={() => void participate()}
                  >
                    {t(join.isPending ? "正在加入…" : "加入我的故事并打开")}
                  </Button>
                </>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="text-red-800">
              {error}
            </p>
          )}
          {mobileEditor && (
            <details className="space-y-3 text-left [&_summary]:cursor-pointer">
              <summary>{t("在电脑上继续")}</summary>
              <p>
                {t(
                  "请在电脑浏览器打开这个链接，用你自己的微信扫码登录，即可编辑这个故事。"
                )}
              </p>
              <input
                ref={linkField}
                aria-label={t("分享链接")}
                readOnly
                value={window.location.href}
                onFocus={e => e.currentTarget.select()}
                className="block w-full rounded border bg-background px-2 py-1 text-sm"
              />
              <Button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(window.location.href);
                    setCopied(true);
                  } catch {
                    linkField.current?.focus();
                    linkField.current?.select();
                  }
                }}
              >
                {t(copied ? "已复制链接" : "复制链接")}
              </Button>
            </details>
          )}
        </div>
        {preview && !existingCopy && (
          <div className="space-y-6 border-t border-[#ebe6db] px-6 py-6 leading-8 sm:px-9">
            {details?.canEdit ? (
              <details
                className="space-y-6"
                onToggle={event => setPreviewOpen(event.currentTarget.open)}
              >
                <summary className="cursor-pointer text-center text-sm text-[#665e51]">
                  {t("预览故事")}
                </summary>
                {previewOpen && preview}
              </details>
            ) : (
              preview
            )}
          </div>
        )}
      </article>
    </main>
  );
}
