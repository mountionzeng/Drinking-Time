import { useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { useUiText } from "@/features/uiLanguage/UiLanguage";

export type FriendInvite = { id: string; path: string; title: string; mode: "view" | "edit" };

export function FriendInviteCode({ invite }: { invite: FriendInvite }) {
  const t = useUiText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState(false);
  const url = new URL(invite.path, window.location.origin);
  const localOnly = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const invitation = t("邀请你一起剪《{0}》。请在电脑浏览器打开下面的链接，用你自己的微信扫码登录，即可进入你的编辑版本。", [invite.title]) + "\n" + url.href;
  const message = useRef<HTMLTextAreaElement>(null);
  function download() {
    if (!canvas.current) return;
    const a = document.createElement("a");
    a.download = `${invite.title}-${t("好友邀请二维码")}.png`;
    a.href = canvas.current.toDataURL("image/png");
    a.click();
  }
  return <section className="my-4 space-y-3 rounded-md border p-4 text-sm" aria-label={t("好友邀请二维码")}>
    <h3 className="font-medium">{invite.title} · {t(invite.mode === "edit" ? "邀请一起完成" : "只分享观看")}</h3>
    {localOnly ? <p role="status">{t("请在手机可访问的网站生成邀请二维码。")}</p> : <>
      {invite.mode === "edit" ? <>
        <textarea ref={message} readOnly aria-label={t("网页协作邀请")} rows={3} value={invitation}
          onFocus={e => e.currentTarget.select()} className="w-full rounded border bg-background p-2" />
        <button type="button" className="rounded-md border px-3 py-2" onClick={async () => {
          try { await navigator.clipboard.writeText(invitation); setCopied(true); }
          catch { message.current?.focus(); message.current?.select(); }
        }}>{t(copied ? "已复制邀请" : "复制邀请")}</button>
      </> : null}
      <details open={invite.mode === "view"}>
      <summary>{t("好友邀请二维码")}</summary>
      <QRCodeCanvas ref={canvas} value={url.href} size={256} marginSize={4} level="M"
        className="h-auto max-w-full" role="img" aria-label={t("好友邀请二维码")} />
      <p>{t(invite.mode === "view" ? "把二维码发给好友。好友扫码注册或登录后，可观看这次分享的内容。" : "编辑请在电脑浏览器打开邀请链接。")}</p>
      <button type="button" className="rounded-md border px-3 py-2" onClick={download}>{t("保存二维码")}</button>
      <input aria-label={t("分享链接")} value={url.href} readOnly onFocus={e => e.target.select()} className="block w-full rounded border bg-background px-2 py-1" />
      </details>
    </>}
  </section>;
}
