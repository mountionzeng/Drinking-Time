import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import type { BookModuleImageTaskView } from "@shared/bookModuleImageTask";

/** Show findings beside the existing candidates without holding up their display. */
export function BookFrameReviewNote({
  scope,
  task,
}: {
  scope: { storyId: number; chapterId: number; moduleId: string };
  task: BookModuleImageTaskView;
}) {
  const ui = useUiText();
  const review = trpc.storyAgent.bookFrameCandidateReview.useQuery(
    { ...scope, taskId: task.id },
    {
      refetchInterval: q => (q.state.data?.pending ? 2500 : false),
      refetchOnMount: "always",
      retry: false,
    }
  );
  const names = (verdict: "reversed" | "uncertain") =>
    (review.data?.images ?? [])
      .filter(i => i.verdict === verdict)
      .map(i => {
        const first = task.candidates.findIndex(c => c.imageId === i.id);
        if (first >= 0) return ui("候选 {0}", [first + 1]);
        const second =
          task.secondOrder?.candidates.findIndex(c => c.imageId === i.id) ?? -1;
        return second >= 0 ? ui("第二单候选 {0}", [second + 1]) : "";
      })
      .filter(Boolean)
      .join("、");
  const reversed = names("reversed"),
    unknown = names("uncertain");
  if (review.error)
    return (
      <p className="text-xs text-muted-foreground">
        {ui("位置未能核对，请对照本镜画面描述选图。")}
      </p>
    );
  if (!reversed && !unknown && !review.data?.pending) return null;
  return (
    <div role="status" className="space-y-1 text-xs">
      {reversed && (
        <p>
          {ui(
            review.data?.axis === "horizontal"
              ? "{0} 的左右位置疑似互换，请对照本镜描述选图。"
              : "{0} 的上下位置疑似颠倒，请对照本镜描述选图。",
            [reversed]
          )}
        </p>
      )}
      {unknown && (
        <p className="text-muted-foreground">
          {ui("{0} 的位置无法辨清，请看原图核对。", [unknown])}
        </p>
      )}
      {review.data?.pending && (
        <p className="text-muted-foreground">
          {ui(
            review.data?.axis === "horizontal"
              ? "正在用本地识别核对左右位置。"
              : "正在用本地识别核对上下位置。"
          )}
        </p>
      )}
    </div>
  );
}
