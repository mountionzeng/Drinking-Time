import { useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { trpc } from "@/lib/trpc";
import { storySpineStore } from "@/features/storyAgent/spine/storySpine";
import {
  archivedPreviewQuote,
  type ArchivedPreviewOffer,
  type ArchivedPreviewRoute,
} from "@shared/archivedPreviewRetry";
import { formatComputeQuote } from "@shared/computeMoney";

export function WarehouseArchivedPreviewRetry({
  storyId,
  offer,
  onClose,
}: {
  storyId: number;
  offer: ArchivedPreviewOffer;
  onClose(): void;
}) {
  const ui = useUiText(),
    utils = trpc.useUtils();
  const generate = trpc.artSystems.retryArchivedPreview.useMutation({
    retry: false,
  });
  const [route, setRoute] = useState<ArchivedPreviewRoute | "">("");
  const [adjustment, setAdjustment] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const price = route ? archivedPreviewQuote(offer, adjustment, route) : null;
  async function submit() {
    if (
      !route ||
      price === null ||
      lock.current ||
      storySpineStore.getState().activeStoryId !== storyId
    )
      return;
    lock.current = true;
    setError("");
    try {
      const result = await generate.mutateAsync({
        storyId,
        failedId: offer.failedId,
        route,
        adjustment,
        estimatedCny: price,
        textOnly: true,
        accepted: true,
      });
      if (result.status === "error" && !result.providerTaskId)
        setError(result.error);
      else onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : ui("请重新核对原任务。"));
    } finally {
      await Promise.allSettled([
        utils.storyAgent.warehouseImageAttempts.invalidate({ storyId }),
        utils.storyAgent.storyMaterialState.invalidate({ storyId }),
      ]);
      lock.current = false;
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {ui("重新渲染")} · V{offer.version} ·{" "}
            {ui("第 {0} 镜", [offer.shotNo])}
          </DialogTitle>
          <DialogDescription>
            {ui("本轮仅用旧分镜的文字生成，结果保存到素材仓库。")}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-40 overflow-auto whitespace-pre-line text-sm">
          {[offer.brief, ...offer.adjustments].join("\n\n")}
        </div>
        <label className="grid gap-1 text-sm">
          {ui("本次重绘要求")}
          <textarea
            rows={3}
            maxLength={1500}
            value={adjustment}
            disabled={generate.isPending}
            onChange={e => setAdjustment(e.target.value)}
            placeholder={ui("写下这次想怎么改，留空则沿用原要求。")}
            className="rounded border bg-background p-2"
          />
        </label>
        <label className="grid gap-1 text-sm">
          {ui("本轮模型与供应商")}
          <select
            className="rounded border bg-background p-2"
            value={route}
            disabled={generate.isPending}
            onChange={e => setRoute(e.target.value as typeof route)}
          >
            <option value="">{ui("请选择")}</option>
            <option value="gpt">302 · GPT Image 2.5</option>
            <option value="legnext">Legnext · Midjourney V7</option>
            <option value="302">302 · Midjourney V7</option>
          </select>
        </label>
        {price !== null && (
          <p className="text-sm">
            {ui("预计生成 {0} 张候选", [route === "gpt" ? 1 : 4])} ·{" "}
            {formatComputeQuote(price)}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="rounded border px-3 py-2" onClick={onClose}>
            {ui("关闭")}
          </button>
          <button
            disabled={!route || generate.isPending}
            className="rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
            onClick={() => void submit()}
          >
            {ui("确认重新渲染")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
