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
  const names = (verdict: "reversed" | "uncertain" | "instrument-low" | "check-contact") =>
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
  if (review.data?.vacantUpperPlace) {
    const place = review.data.vacantUpperPlace;
    return <div role="status" className="space-y-1 text-xs text-muted-foreground">
      {review.data.images.map(item => <p key={item.id}>#{item.id} · {item.verdict === "upper-person"
        ? ui("上半幅有疑似人影，请对照原图核对{0}。", [place])
        : ui("{0}的留空状态需要看原图核对。", [place])}</p>)}
      {review.data.pending && <p>{ui("正在逐张核对。")}</p>}
    </div>;
  }
  if (review.data?.receiving) {
    const {atWallFoot,optionalPerson,cargo,instrument} = review.data.receiving;
    const evidence = {
      "support-unseen": ui("未定位到{0}，悬着的状态待核对", [instrument]),
      "item-unseen": ui("未定位到{0}，交接动作待核对", [cargo]),
      "support-apart": ui("定位结果未显示{0}从上方接到{1}", [instrument,cargo]),
      "hands-unseen": ui("未定位到手，接触瞬间待核对"),
      "hands-apart": ui("手部定位与悬着的{0}下缘分开", [cargo]),
      "different-items": ui("手与{0}分属不同物件的定位区域", [instrument]),
      "hands-unresolved": ui("在同一件{0}的下方未能分辨出两只手，请看原图", [cargo]),
      "check-owner": ui("同一件{0}下方有两处手部定位，请看原图确认双手属于同一个人并从下方托住它", [cargo]),
      "check-moment": ui("两处定位都靠近同一件{0}，请看手刚碰到它还是已经拿稳", [cargo]),
    };
    return <div role="status" className="space-y-1 text-xs text-muted-foreground">
      <p>{review.data.receiving.support?.handCount === 2 && review.data.receiving.support.singleReceiver
        ? ui("核对同一人的两只手是否从下方托住{0}，{1}是否连着手上的同一批物件。", [cargo,instrument])
        : atWallFoot ? ui("看图核对接应者是否站在墙脚，以及手掌与{0}是否接触。", [cargo]) : ui("看图核对接应者的手与{0}是否接触。", [cargo])}{optionalPerson && ui("可只露出手。")}</p>
      {review.data.images.map(item=><p key={item.id}>#{item.id} · {item.handoffEvidence ? evidence[item.handoffEvidence] : ui("未能定位，请看原图")}{item.size && ` · ${item.size.width} × ${item.size.height} px`}{item.sizeMismatch && ui(" · 与本图位尺寸不符")}</p>)}
      {review.data.pending && <p>{ui("正在逐张核对。")}</p>}
    </div>;
  }
  if (review.data?.suspended) {
    const low = names("instrument-low"), contact = names("check-contact");
    const {instrument, cargo} = review.data.suspended;
    return <div role="status" className="space-y-1 text-xs text-muted-foreground">
      {low && <p>{ui("{0} 只在画面底部辨认出{1}，请核对原图。", [low,instrument])}</p>}
      {unknown && <p>{ui("{0} 未能同时定位{1}和{2}，请核对原图。", [unknown,instrument,cargo])}</p>}
      {contact && <p>{ui("{0} 已定位两样物件，请看两者是否相连、物件是否悬空。", [contact])}</p>}
      {review.data.pending && <p>{ui("正在逐张定位{0}和{1}。", [instrument,cargo])}</p>}
    </div>;
  }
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
