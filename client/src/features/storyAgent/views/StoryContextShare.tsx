import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { SharePermissions } from "@/features/sharing/SharePermissions";
export { ShareBackButton } from "@/features/sharing/ShareBackButton";
import { VIEW_ONLY } from "@shared/sharePermissions";
import { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  storyContextBackgroundText,
  type StoryContextSnapshot,
} from "@shared/storyContextShare";
import { isPersistedStoryId } from "@shared/persistedStoryId";
import { OPEN_STORY_MAILBOX } from "@shared/storyMailbox";

export function StoryContextText({
  snapshot,
}: {
  snapshot: StoryContextSnapshot;
}) {
  const _ui = useDesktopUiText();
  const background = storyContextBackgroundText(snapshot);
  return (
    <div className="space-y-5">
      <article className="space-y-3">
        <h2 className="font-chat-brand text-xl">
          {snapshot.article?.title || snapshot.title}
        </h2>
        {snapshot.author && (
          <p className="break-words text-sm text-muted-foreground">
            {snapshot.author.name} {_ui("· 分享")}</p>
        )}
        <p className="whitespace-pre-wrap break-words text-sm leading-7">
          {snapshot.article?.body ||
            snapshot.summary ||
            snapshot.logline ||
            _ui("这段故事还没有正文，你可以从已有的背景开始写。")}
        </p>
        {snapshot.article?.tags.length ? (
          <p className="text-xs text-muted-foreground">
            {snapshot.article.tags.join(" · ")}
          </p>
        ) : null}
      </article>
      {background ? (
        <details className="border-t pt-3">
          <summary className="cursor-pointer text-sm text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {_ui("故事背景与参考资料")}</summary>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7">
            {background}
          </p>
        </details>
      ) : null}
    </div>
  );
}

export function InheritedStorySource({ storyId }: { storyId: number }) {
  const _ui = useDesktopUiText();
  const source = trpc.storyContextShare.source.useQuery(
    { storyId },
    { enabled: isPersistedStoryId(storyId), staleTime: Infinity }
  );
  if (!source.data) return null;
  return (
    <details className="mb-3 rounded-lg border bg-background p-3">
      <summary className="cursor-pointer text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {_ui("由「")}{source.data.title}{_ui("」开始的新故事 · 查看原故事")}</summary>
      <div className="mt-4">
        <StoryContextText snapshot={source.data} />
      </div>
    </details>
  );
}

export function StoryContextShareDialog({
  storyId,
  article,
  open,
  onOpenChange,
}: {
  storyId: number;
  article?: StoryContextSnapshot["article"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const _ui = useDesktopUiText();
  const [permissions, setPermissions] = useState(VIEW_ONLY);
  const [link, setLink] = useState<string | null>(null);
  const input = { storyId, article, permissions };
  const preview = trpc.storyContextShare.preview.useQuery(input, {
    enabled: open && !link,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const create = trpc.storyContextShare.create.useMutation();
  const revoke = trpc.storyContextShare.revoke.useMutation();
  const busy = create.isPending || revoke.isPending;
  const createLink = async () => {
    if (!preview.data || preview.isFetching || busy) return;
    try {
      const result = await create.mutateAsync({
        ...input,
        fingerprint: preview.data.fingerprint,
      });
      setLink(new URL(result.path, window.location.origin).href);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "分享失败，请重试");
      void preview.refetch();
    }
  };
  const stopSharing = async () => {
    try {
      await revoke.mutateAsync({ storyId });
      setLink(null);
      await preview.refetch();
      toast.success("分享已停止；对方已创建的故事仍归对方所有");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "停止分享失败");
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={value => {
        if (!busy) onOpenChange(value);
      }}
    >
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{_ui("分享故事")}</DialogTitle>
          <DialogDescription>
            {_ui("有链接即可阅读、转发；你可以选择是否允许对方参与创作。")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {(["wechat", "web"] as const).map(channel => <Button key={channel} variant="outline" disabled={busy} onClick={() => {
            const section = "invite-" + channel;
            const unhandled = window.dispatchEvent(new CustomEvent(OPEN_STORY_MAILBOX, { cancelable: true, detail: { section, storyId } }));
            onOpenChange(false);
            if (unhandled) window.location.assign(`/editing?storyId=${storyId}&invite=${channel}`);
          }}>{_ui(channel === "wechat" ? "微信好友 · 邀请二维码" : "网页好友")}</Button>)}
        </div>
        {typeof window !== "undefined" &&
        /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname) ? (
          <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            {_ui("本机链接仅限这台电脑使用。")}</p>
        ) : null}
        {link ? (
          <div className="space-y-4 py-2">
            <label className="block space-y-2 text-sm">
              {_ui("分享链接")}<input
                aria-label={_ui("分享链接")}
                readOnly
                value={link}
                onFocus={event => event.target.select()}
                className="w-full rounded-md border bg-muted/30 px-3 py-2 text-xs"
              />
            </label>
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  toast.success("链接已复制");
                } catch {
                  toast.error("请选中上方链接手动复制");
                }
              }}
            >
              {_ui("复制链接")}</Button>
          </div>
        ) : (
          <>
            <SharePermissions
              value={permissions}
              onChange={setPermissions}
              disabled={busy}
            />
            {preview.isFetching ? (
              <p role="status" className="py-8 text-sm text-muted-foreground">
                {_ui("正在准备分享预览…")}</p>
            ) : preview.error ? (
              <p role="alert" className="text-sm text-destructive">
                {preview.error.message}
              </p>
            ) : preview.data ? (
              <StoryContextText snapshot={preview.data.snapshot} />
            ) : null}
            <Button
              disabled={!preview.data || preview.isFetching || busy}
              onClick={() => void createLink()}
            >
              {create.isPending ? _ui("正在创建…") : _ui("创建链接")}
            </Button>
          </>
        )}
        {link || (preview.data?.activeLinks ?? 0) > 0 ? (
          <div className="border-t pt-3 text-xs text-muted-foreground">
            <button
              className="underline focus-visible:ring-2 focus-visible:ring-ring"
              disabled={busy}
              onClick={() => void stopSharing()}
            >
              {_ui("停用全部链接")}</button>
            <p className="mt-1">{_ui("已续写的副本保留。")}</p>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
