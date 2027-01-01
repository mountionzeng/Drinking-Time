import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { Clapperboard } from "lucide-react";
import { useLocation } from "wouter";
import { requestNewVersion } from "@/features/publishingDraft/newVersionRequest";
import { STUDIO_CREATE_EVENT, type StudioCreateRequest } from "@/features/publishingDraft/StudioCreateMenu";
import { useDesktopWritingSession } from "@/features/writingCompanion/desktopWritingSession";

/** Review an existing storyboard, or start a new adaptation from the manuscript. */
export type BookVideoDirectOption = {
  /** 点击后直接用对话原文生成镜头表。 */
  onGenerate: () => void;
  /** 不能用时，在选项下面写明原因；为空表示可用。 */
  unavailableReason?: string;
  /** 正在生成时置灰，避免重复提交。 */
  busy?: boolean;
};

/**
 * `directOption` 只有空状态页会传：把「直接生成 Storyboard 表格」收进同一个入口，
 * 页面上就只留一个按钮。其他地方不传，弹窗里不会多出这一项。
 */
export function BookVideoStartButton({ storyId, disabled = false, directOption, receivedFilms = [], onFilmStarted }: { receivedFilms?: number[]; onFilmStarted?: () => void; storyId: number | null; disabled?: boolean; directOption?: BookVideoDirectOption }) {
  const _ui = useDesktopUiText();
  const [reviewStory, setReviewStory] = useState<number | null>(null);
  const start = trpc.storyMailbox.startReceivedFilm.useMutation({
    onSuccess: () => { setReviewStory(null); onFilmStarted?.(); },
  });
  const [location] = useLocation();
  const lookup = trpc.chapters.list.useQuery({ storyId: storyId ?? 0, kind: "storyboard" }, {
    enabled: Boolean(storyId && storyId > 0 && reviewStory === storyId),
  });
  const storyboard = lookup.data?.find(chapter => chapter.blocks.body.trim());
  const openReview = (id: number, chapterId: number) => {
    setReviewStory(null);
    window.dispatchEvent(new CustomEvent<StudioCreateRequest>(STUDIO_CREATE_EVENT, { detail: {
      id: crypto.randomUUID(), storyId: id, kind: "video", instruction: "", storyboardChapterId: chapterId,
    } }));
  };
  // This entry is handled by EditingStudioPage; the mobile workspace owns its own chat flow.
  if (location === "/m" || location.startsWith("/m/")) return null;
  return <><button type="button" disabled={disabled || !storyId || storyId <= 0}
    className="shiguang-ink-button inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--nayin-accent)] px-5 py-2 text-sm font-semibold text-[var(--background)] shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)] focus-visible:ring-offset-2 disabled:opacity-40"
    onClick={() => {
      if (!storyId || storyId <= 0) return;
      const session = useDesktopWritingSession.getState().session;
      const snapshot = session?.storyId === storyId ? session.getSnapshot() : undefined;
      const chapterId = Number(snapshot?.scope?.match(/:chapter:(\d+)/)?.[1]);
      if (!receivedFilms.length && snapshot?.manuscriptKind === "storyboard" && chapterId) {
        openReview(storyId, chapterId);
        return;
      }
      start.reset();
      setReviewStory(storyId);
    }}>
    <Clapperboard className="h-4 w-4" aria-hidden="true" />{receivedFilms.length ? _ui("开始剪辑") : _ui("把书做成视频")}</button>
    <Dialog open={Boolean(storyId && reviewStory === storyId)} onOpenChange={open => { if (!open) setReviewStory(null); }}>
      <DialogContent className="video-start-dialog sm:max-w-[28rem]">
        <DialogHeader className="video-start-head">
          <DialogTitle className="font-chat-brand text-[1.7rem] font-normal">{receivedFilms.length ? _ui("选择剪辑起点") : _ui("从书稿开始做视频")}</DialogTitle>
          <DialogDescription>{receivedFilms.length ? _ui("可以直接剪辑好友发来的成片，也可以从文字开始。") : _ui("分镜决定每一镜拍什么、放多久。图片、台词和音乐会在放入视频前列出来，请你确认。")}</DialogDescription>
        </DialogHeader>
        <fieldset disabled={start.isPending} className="video-start-choices">
          {receivedFilms.map(exportedAt => (
            <button key={exportedAt} type="button" className="video-start-choice"
              onClick={() => storyId && start.mutate({ storyId, exportedAt })}>
              <img src="/shiguang/nav-timeline-v2.png" alt="" className="video-start-art" />
              <span><b>{_ui("剪辑收到的成片")}</b><small>{new Date(exportedAt).toLocaleString("zh-CN")}</small></span>
            </button>
          ))}
          {start.isError && <p role="alert">{_ui("暂时无法开始剪辑，请刷新后检查已有剪辑和共创权限。")}</p>}
          {lookup.isLoading ? <p role="status" className="video-start-note">{_ui("正在查看这本书的分镜…")}</p> : null}
          {lookup.isError ? <p role="status" className="video-start-note">{_ui("暂时无法读取已有分镜，可以重试或从当前文字开始。")}
            <button type="button" className="video-start-retry" onClick={() => void lookup.refetch()}>{_ui("重新读取分镜")}</button></p> : null}
          {storyboard ? <button type="button" className="video-start-choice" onClick={() => { if (storyId) openReview(storyId, storyboard.id); }}>
            <img src="/shiguang/nav-materials-v2.png" alt="" className="video-start-art" />
            <span><b>{_ui("沿用已有分镜，先看素材")}</b><small>{_ui("接着上次排好的分镜，先确认图片、台词和音乐。")}</small></span>
          </button> : null}
          <button type="button" className="video-start-choice" onClick={() => {
            if (!storyId) return;
            setReviewStory(null);
            requestNewVersion({ storyId, presentation: "film" });
          }}>
            <img src="/shiguang/nav-writing-v2.png" alt="" className="video-start-art" />
            <span><b>{_ui("按当前文字准备新分镜")}</b><small>{_ui("从书稿现在的文字出发，重新安排每一镜。")}</small></span>
          </button>
          {directOption ? <button type="button" className="video-start-choice" disabled={Boolean(directOption.unavailableReason) || directOption.busy}
            onClick={() => { setReviewStory(null); directOption.onGenerate(); }}>
            <img src="/shiguang/nav-timeline-v2.png" alt="" className="video-start-art" />
            <span><b>{_ui("直接生成 Storyboard 表格")}</b>
              <small>{directOption.unavailableReason ?? _ui("不看书稿，用左侧聊天里说的内容直接排出镜头表。")}</small></span>
          </button> : null}
        </fieldset>
      </DialogContent>
    </Dialog></>;
}
