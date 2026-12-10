import { useEffect, useState } from "react";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { formatComputeQuote } from "@shared/computeMoney";
import { Images, Loader2, Sparkles, X } from "lucide-react";
import { chatImageRefRole } from "../chatImageRefs";
import type { ChatImageRemixController } from "../useChatImageRemix";
import { writeStoryImageDragPayload } from "../storyImageDrag";
import { BookImageNextStep } from "@/features/publishingAlbum/BookImageNextStep";

/**
 * 对话框里的图生图托盘：选中的参考图 → 待确认的改图卡 → 生成出来的新图。
 *
 * 放在输入框正上方而不是消息流里：这几张图是「正在编辑的东西」，跟着输入框走
 * 才能一直看得见；生成出来的新图也停在这里，直接拖去时间轴或镜头设计表。
 */
export default function ChatImageRemixTray({
  remix, onReference, book, storyId,
}: {
  onReference?: (id: number, shot?: string) => void;
  remix: ChatImageRemixController;
  book?: boolean;
  storyId?:number;
}) {
  const _ui = useDesktopUiText();
  const { refs, status, draft, result, error } = remix;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (status !== "generating" || draft?.target?.bookPicture) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [status,draft?.target?.bookPicture]);
  const elapsed = Math.max(0, Math.floor((now - (remix.startedAt ?? now)) / 1000));
  if (status === "generating" && draft?.target?.bookPicture && refs.length === 0) return null;
  if (refs.length === 0 && !draft && !result && !error && status !== "generating") return null;

  const resultImage = result && (
          <img
            src={result.imageUrl}
            alt={result.instruction}
            draggable
            onDragStart={event =>
              writeStoryImageDragPayload(event.dataTransfer, {
                imageId: result.imageId,
                imageUrl: result.imageUrl,
                label: "对话框改图",
              })
            }
            className="h-16 w-16 shrink-0 cursor-grab rounded object-cover active:cursor-grabbing"
            data-testid="chat-image-remix-result"
          />
  );
  return (
    <div className="mt-2.5 min-w-0" data-testid="chat-image-remix-tray" data-thumbnail-preview-own={book || undefined}>
      {refs.length > 0 ? (
        <>
          <div className="flex gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
            {refs.map((ref, index) => (
              <figure
                key={ref.imageId}
                className={`group relative h-13 w-13 shrink-0 overflow-hidden rounded-md bg-muted ${
                  index === 0 ? "ring-1 ring-[var(--nayin-accent)]" : ""
                }`}
                title={_ui("{0} · 图片 #{1}{2}", [ref.label, ref.imageId, index === 0 ? _ui("（底图）") : _ui("，点一下设为底图")])}
              >
                <button
                  type="button"
                  onClick={() => remix.promoteRef(ref.imageId)}
                  className="block h-full w-full"
                  aria-pressed={index === 0}
                  data-thumbnail-trigger={book || undefined}
                  aria-label={book ? _ui("编辑图片 #{0}", [ref.imageId]) : _ui("把 {0} 设为底图", [ref.label])}
                >
                  <img
                    src={ref.imageUrl}
                    alt={ref.label}
                    className="h-full w-full object-cover"
                  />
                </button>
                <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/75 px-0.5 text-center text-[10px] leading-tight text-white">
                  {book ? <>{refs.length>1 && <>{_ui(index===0 ? "正在改" : "参考图")}<br/></>}<span>#{ref.imageId}</span></> : index === 0 ? _ui("图1底") : _ui("图{0}", [index + 1])}
                </span>
                <button
                  type="button"
                  onClick={() => remix.removeRef(ref.imageId)}
                  className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded bg-black/65 text-white opacity-85 transition-opacity hover:opacity-100"
                  aria-label={_ui("取消引用 {0}", [ref.label])}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </figure>
            ))}
          </div>
          <p className="mt-0.5 truncate text-[9.5px] text-muted-foreground">
            {book && refs.length===1 ? _ui("写下修改要求，或回复“下一张”“做视频”。") :
              book && refs.length===2 ? _ui("正在改 #{0}，参考 #{1}。点图可切换，回复“统一色调”即可调色。",[refs[0].imageId,refs[1].imageId]) :
              <>{_ui("引用")}{" "}{refs.length} {_ui("张 · 图1 是底图（画幅和构图从它来）· 说清楚从每张取什么")}</>}</p>
        </>
      ) : null}

      {draft && status === "confirming" ? (
        <article
          className="mt-1.5 rounded-md border border-[var(--nayin-accent)] bg-[var(--nayin-glow)] px-2.5 py-2"
          aria-label={_ui("确认改图")}
        >
          <div className="flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-wider text-muted-foreground">
            <Images className="h-3 w-3" />
            <span>{_ui("多图改图 ·")}{" "}{draft.refs.length} {_ui("张参考")}</span>
          </div>
          <ul className="mt-1 space-y-0.5 text-[10px] leading-relaxed text-foreground/80">
            {draft.refs.map((ref, index) => (
              <li key={ref.imageId} className="truncate">
                {chatImageRefRole(index)}＝{ref.label}
                <span className="ml-1 text-muted-foreground">
                  #{ref.imageId}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] leading-relaxed text-foreground">
            {draft.instruction}
          </p>
          <p className="mt-1 text-[9.5px] text-muted-foreground">
            {_ui("预计")}{formatComputeQuote(draft.estimatedCny).replace(/算力$/, _ui("算力"))}{_ui("；确认后才会提交 302 并产生费用。新图先进素材仓库，拖到时间轴或镜头设计表才算采用。")}</p>
          <div className="mt-1.5 flex gap-1.5">
            <button
              type="button"
              onClick={() => void remix.confirm()}
              className="rounded bg-[var(--nayin-accent)] px-2 py-1 text-[10px] font-medium text-white transition-opacity hover:opacity-90"
            >
              {_ui("确认并生成")}</button>
            <button
              type="button"
              onClick={remix.cancel}
              className="rounded border border-border px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
            >
              {_ui("取消")}</button>
          </div>
        </article>
      ) : null}

      {status === "generating" && !draft?.target?.bookPicture ? (
        <div role="status" aria-live="polite" className="mt-1.5 space-y-1 text-[11px] text-muted-foreground" data-testid="chat-remix-progress">
          <p>{remix.recoveryQuoteId ? "原任务已受理，正在按任务号取回；不会重复购买。" : `已锁定 ${draft?.refs.map(ref => `#${ref.imageId}`).join("、") ?? "原图"}；正在提交修改要求。`}</p>
          <p className="flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />等待图片服务返回 · {Math.floor(elapsed / 60)}分{elapsed % 60}秒</p>
          <p>完成后自动进仓库，继续聊即可修改新图。</p>
          {draft && <p>报价 {formatComputeQuote(draft.estimatedCny)} · 实扣尚无结算回执</p>}
        </div>
      ) : null}

      {result && status === "done" ? (
        <article
          className="mt-1.5 flex items-start gap-2 rounded-md border border-border bg-background px-2.5 py-2"
          aria-label={_ui("改图结果")}
        >
          {onReference ? <button type="button" aria-label={_ui("引用图片 #{0}", [result.imageId])} onClick={() => onReference(result.imageId, result.target?.stableShotId)}>{resultImage}</button> : resultImage}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-wider text-muted-foreground">
              <Sparkles className="h-3 w-3" />
              <span>{_ui("新图 #")}{result.imageId} {_ui("· 已存进素材仓库")}</span>
            </div>
            <p className="mt-0.5 truncate text-[10.5px] text-foreground/80">
              {result.instruction}
            </p>
            {book && storyId ? <BookImageNextStep storyId={storyId} images={[result]} /> :
              <p className="mt-0.5 text-[9.5px] text-muted-foreground">继续输入即可修改此图；尚未替换剪辑。</p>}
            <p className="mt-0.5 text-[9.5px] text-muted-foreground">实际扣费：尚无结算回执</p>
          </div>
          <button
            type="button"
            onClick={remix.dismissResult}
            className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
            aria-label={_ui("收起改图结果")}
          >
            <X className="h-3 w-3" />
          </button>
        </article>
      ) : null}

      {status === "pending" ? <div role="status" className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
        <p>{error || "原任务正在核对，不会重新生成。"}</p>
        {remix.recoveryQuoteId && <button type="button" className="mt-1 rounded border px-2 py-1" onClick={() => void remix.restore(remix.recoveryQuoteId!)}>继续取回原任务</button>}
      </div> : null}

      {error && status === "error" ? (
        <p className="mt-1.5 text-[10px] leading-relaxed text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
