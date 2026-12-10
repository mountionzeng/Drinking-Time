import { useRef, useState, type ReactNode } from "react";
import type { WarehouseVideoSequenceInput } from "@shared/warehouseVideoSequence";
import { FeedbackDialog } from "@/features/computeAccount/FeedbackDialog";
import { trpc, type RouterOutputs } from "@/lib/trpc";

const states = {
  unknown: "待查回执",
  unsent: "尚未提交",
  pending: "提交中",
  accepted: "供应商已受理",
  unconfirmedResult: "已取得任务号，结果待查",
  ready: "已生成",
  failed: "生成失败",
};
const link =
  "text-xs text-primary underline underline-offset-2 disabled:opacity-50";
type Receipt = RouterOutputs["warehouseVideoSequence"]["submit"]["take"];

export function BookSequenceRecovery({
  storyId,
  takeId,
  uncertain,
  input: cardInput,
  superseded,
  onUpdate,
  renderAlternative,
}: {
  storyId: number;
  takeId: number;
  uncertain: boolean;
  input?: WarehouseVideoSequenceInput;
  superseded?: boolean;
  onUpdate(take: Receipt): void;
  renderAlternative(
    input: WarehouseVideoSequenceInput,
    requestId: string
  ): ReactNode;
}) {
  const lookup = trpc.warehouseVideoSequence.recovery.useQuery(
    { storyId, takeId },
    { retry: false, refetchOnMount: "always" }
  );
  const receipt = lookup.data;
  const input = superseded ? undefined : (receipt?.coverageInput ?? cardInput);
  const refresh = trpc.creationAgent.refreshShotVideoStatus.useMutation({
    retry: false,
  });
  const resume = trpc.warehouseVideoSequence.submit.useMutation({
    retry: false,
  });
  const [report, setReport] = useState(false);
  const [alternative, setAlternative] = useState(false);
  const [notice, setNotice] = useState("");
  const locked = useRef(false);
  const busy = refresh.isPending || resume.isPending || lookup.isFetching;
  async function check() {
    if (locked.current) return;
    locked.current = true;
    setNotice("");
    try {
      const result = await refresh.mutateAsync({ takeId });
      if (result.status !== "ok") throw Error(result.error);
      const details = await lookup.refetch({ throwOnError: true });
      const missing = details.data?.segments.some(s => s.state === "unknown");
      setNotice(
        missing ? "已查原单，仍有分段缺少供应商任务号。" : "已更新原单状态。"
      );
      onUpdate(result.take);
    } catch {
      setNotice("这次未能查到原单状态，可以稍后再查，或反馈订单号。");
    } finally {
      locked.current = false;
    }
  }
  async function sendUnsent(id: number) {
    const segment = receipt?.segments.find(s => s.id === id);
    if (
      locked.current ||
      !input ||
      !receipt?.requestId ||
      !receipt.fingerprint ||
      receipt.totalCny == null ||
      receipt.status !== "unfollowable" ||
      receipt.replacementId ||
      segment?.state !== "unsent" ||
      segment.cost == null
    )
      return;
    locked.current = true;
    setNotice("");
    try {
      const result = await resume.mutateAsync({
        ...input,
        requestId: receipt.requestId,
        fingerprint: receipt.fingerprint,
        onlyUnsentTakeId: id,
        costConfirmation: { accepted: true, estimatedCny: segment.cost },
      });
      await lookup.refetch({ throwOnError: true });
      onUpdate(result.take);
      setNotice("已核对这次续交结果，请查看分段状态。");
    } catch {
      setNotice("续交未能确认，请先查询原单。");
    } finally {
      locked.current = false;
    }
  }
  const canSwitch =
    input?.bookCut?.sameSceneShot &&
    receipt?.canOfferWan &&
    !receipt.replacementId;
  const showAlternative =
    input?.bookCut &&
    receipt &&
    (receipt.replacementId || (canSwitch && alternative));
  const summary = (receipt?.segments ?? []).map(
    s => `第 ${s.index + 1} 段 · ${s.seconds ?? "?"} 秒 · ${states[s.state]}`
  );
  return (
    <div aria-label={`订单 #${takeId} 后续操作`} className="space-y-2 text-xs">
      <p className="font-medium">
        {uncertain
          ? receipt?.canOfferWan
            ? "提交超时，供应商是否受理仍待确认"
            : "还没拿到完整的视频回执"
          : "视频生成未完成"}{" "}
        · #{takeId}
      </p>
      <ul className="space-y-1">
        {receipt?.segments.map((s, i) => (
          <li key={s.id}>
            {summary[i]}
            {s.state === "unsent" &&
              receipt.status === "unfollowable" &&
              !receipt.replacementId &&
              input?.motionProfile &&
              receipt.requestId &&
              receipt.fingerprint &&
              receipt.totalCny != null &&
              s.cost != null && (
                <button
                  type="button"
                  className={"ml-2 " + link}
                  disabled={busy}
                  onClick={() => void sendUnsent(s.id)}
                >
                  确认仅提交第 {s.index + 1} 段 · ¥{s.cost.toFixed(2)}
                </button>
              )}
          </li>
        ))}
      </ul>
      {uncertain ? (
        <p>
          先免费查询原单。回执未明的分段仍可能计费。
          {canSwitch &&
            !showAlternative &&
            "想换模型继续制作，可以先查看万相报价。"}
        </p>
      ) : (
        <p>
          {receipt?.errorMessage?.includes("合成失败")
            ? "分段视频已保留，合成整镜时出错。可以反馈这笔订单。"
            : "可查询各段结果，或把这笔订单反馈给我们。"}
        </p>
      )}
      {receipt?.errorMessage && (
        <details>
          <summary className="cursor-pointer text-muted-foreground">
            查看错误详情
          </summary>
          <p className="whitespace-pre-line break-words">
            {receipt.errorMessage}
          </p>
        </details>
      )}
      {lookup.isError && <p role="alert">暂时读不到分段记录，可以再查一次。</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          className={link}
          disabled={busy}
          onClick={() => void check()}
        >
          {refresh.isPending ? "正在查询…" : "查询原单"}
        </button>
        <button type="button" className={link} onClick={() => setReport(true)}>
          反馈问题
        </button>
        {canSwitch && !showAlternative && (
          <button
            type="button"
            className={link}
            disabled={busy}
            onClick={() => setAlternative(true)}
          >
            查看万相报价
          </button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      {showAlternative && input && receipt && (
        <div className="space-y-1">
          <p className="font-medium">备用模型 · 通义万相</p>
          <p>沿用原图、取景和每段动作。确认后另行计费，原单费用仍待核对。</p>
          {renderAlternative(
            {
              ...input,
              motionProfile: "video.wan-fast",
              bookCut: { ...input.bookCut!, fallbackFromTakeId: takeId },
            },
            receipt.alternateId
          )}
        </div>
      )}
      {report && (
        <FeedbackDialog
          issue={{
            title: `视频订单 #${takeId} 状态核对`,
            content: [
              `作品 #${storyId} · 视频订单 #${takeId}`,
              input?.bookCut?.sameSceneShot &&
                `第 ${input.bookCut.sameSceneShot} 镜`,
              ...summary,
              uncertain
                ? "请协助核对供应商回执和扣费。"
                : "请协助核对视频生成失败的原因。",
            ]
              .filter(Boolean)
              .join("\n"),
          }}
          onDismiss={() => setReport(false)}
        />
      )}
    </div>
  );
}
