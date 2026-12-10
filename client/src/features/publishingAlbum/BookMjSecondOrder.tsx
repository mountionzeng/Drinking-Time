import { useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { formatComputeQuote } from "@shared/computeMoney";
import type { BookModuleImageTaskView } from "@shared/bookModuleImageTask";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { BookImageNextStep } from "./BookImageNextStep";

export function BookMjSecondOrder({
  task,
  scope,
  onInsert,
}: {
  task: BookModuleImageTaskView;
  scope: { storyId: number; chapterId: number; moduleId: string };
  onInsert: (url: string) => void;
}) {
  const ui = useUiText();
  const utils = trpc.useUtils();
  const confirm = trpc.storyAgent.confirmBookMjSecondOrder.useMutation({
    retry: false,
  });
  const lock = useRef(false);
  const [error, setError] = useState("");
  const quote = task.secondQuote,
    second = task.secondOrder;
  const gateway =
    (second?.gateway ?? quote?.gateway) === "302" ? "302.AI" : "Legnext";
  if (second)
    return (
      <div className="space-y-1 text-sm" role="status">
        <p>
          {ui("{0} 第二单", [gateway])} ·{" "}
          {ui(
            {
              preparing: "正在提交",
              accepted: "已接单，正在取图",
              failed: "生成失败",
              unknown: "提交结果待核对",
              succeeded: "候选已入库",
            }[second.status]
          )}
        </p>
        {(second.status === "failed" || second.status === "unknown") &&
          second.error && <p>{second.error}</p>}
        {second.candidates.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {second.candidates.map(c => (
              <button
                key={c.imageId}
                aria-label={ui("插入第二单候选")}
                disabled={task.sourceChanged}
                onClick={() => onInsert(c.imageUrl)}
              >
                <img
                  src={c.imageUrl}
                  alt={ui("第二单候选")}
                  className="w-full rounded"
                />
              </button>
            ))}
          </div>
        )}
        {second.status === "succeeded" && !task.sourceChanged &&
          <BookImageNextStep storyId={scope.storyId} images={second.candidates} />}
      </div>
    );
  if (!quote || task.sourceChanged) return null;
  return (
    <div className="space-y-1 text-sm">
      <p>
        {ui("原单继续取图。向 {0} 再生成一组，两单合计最多 {1}。", [
          gateway,
          formatComputeQuote(quote.totalCny),
        ])}
        {quote.imageIds.length > 0 &&
          ui(" 确认后向 {0} 提供同一组参考图（{1}）。", [
            gateway,
            quote.imageIds.map(id => "#" + id).join("、"),
          ])}
      </p>
      <button
        type="button"
        disabled={confirm.isPending}
        onClick={async () => {
          if (lock.current) return;
          lock.current = true;
          setError("");
          try {
            await confirm.mutateAsync({
              ...scope,
              originalTaskId: task.id,
              accepted: true,
              gateway: quote.gateway,
              estimatedCny: quote.estimatedCny,
              totalCny: quote.totalCny,
            });
          } catch (cause) {
            setError(
              cause instanceof Error ? cause.message : ui("暂时无法确认第二单")
            );
          } finally {
            try {
              await utils.storyAgent.bookModuleImageTask.invalidate(scope);
            } finally {
              lock.current = false;
            }
          }
        }}
      >
        {ui("确认交给 {0}（另付 {1}）", [
          gateway,
          formatComputeQuote(quote.estimatedCny),
        ])}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
