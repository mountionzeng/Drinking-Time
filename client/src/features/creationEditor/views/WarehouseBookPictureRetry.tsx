import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { updateBookRenderChat } from "@/features/publishingAlbum/bookRenderChat";
import { storySpineStore } from "@/features/storyAgent/spine/storySpine";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { trpc } from "@/lib/trpc";
import { bookRoundRatio, supportsBookGptRatio } from "@shared/bookImageFrame";
import { formatComputeQuote } from "@shared/computeMoney";
import { estimatePublishingCoverFallbackCost, estimateStoryboardImageCost } from "@shared/imageRenderCost";
import { MAX_CHAT_IMAGE_REFS } from "@shared/chatImageRefs";
import type { WarehouseRenderJob } from "../warehouseRenderActivity";

const routes = { "302": "302 · Midjourney", legnext: "Legnext · Midjourney", gpt: "302 · GPT Image 2" };
type Route = keyof typeof routes;

export function WarehouseBookPictureRetry({
  storyId,
  picture,
  requestId,
  label,
  onClose,
}: {
  storyId: number;
  picture: NonNullable<WarehouseRenderJob["bookPicture"]>;
  requestId: string;
  label: string;
  onClose(): void;
}) {
  const ui = useUiText();
  const scope = { storyId, chapterId: picture.chapterId, moduleId: picture.moduleId };
  const query = trpc.storyAgent.bookPictureRetryBasis.useQuery(
    { ...scope, attempt: { requestId, previousTaskId: picture.previousTaskId } },
    { retry: false, refetchOnMount: "always" }
  );
  const generate = trpc.storyAgent.generateForMobile.useMutation({ retry: false });
  const [route, setRoute] = useState<Route | "">("");
  const [ratioChoice, setRatioChoice] = useState("");
  const [skipReferences, setSkipReferences] = useState(false);
  const [consent, setConsent] = useState("");
  const [busy, setBusy] = useState(false);
  const [awaitingReceipt, setAwaitingReceipt] = useState(false);
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const data = query.data;
  const selected = skipReferences ? {} : (data?.references ?? {});
  const people =
    selected.gptCharacterImageIds ?? (selected.characterImageId ? [selected.characterImageId] : []);
  const gpt = route === "gpt";
  const ratio = bookRoundRatio(data?.adjustment) ?? data?.aspectRatio ?? "1:1";
  const changeRatio = gpt && !supportsBookGptRatio(ratio);
  const style = data?.styleImageId;
  const hosted = [
    style && data?.needsStyleCopy ? style : undefined,
    selected.reference?.allowPublicHosting ? selected.reference.imageId : undefined,
  ].filter(Boolean);
  const consentKey = [route, data?.basisHash, ...hosted].join(":");
  const quote = gpt ? estimatePublishingCoverFallbackCost() : estimateStoryboardImageCost(!!people.length);
  const refs = [
    selected.sourceImageId,
    selected.reference?.imageId,
    ...(selected.sceneReferenceImageIds ?? []),
    ...(selected.relatedImageIds ?? []),
    ...(selected.continuityImageIds ?? []),
    ...people,
  ].filter(Boolean);
  const referenceGroups = [
    { label: "原图", ids: [selected.sourceImageId] },
    { label: "画风", ids: [style] },
    { label: "人物", ids: people },
    { label: "场景", ids: selected.sceneReferenceImageIds ?? [] },
    { label: "关联图片", ids: selected.relatedImageIds ?? [] },
    { label: "连续性参考", ids: selected.continuityImageIds ?? [] },
    { label: ({ continuity: "连续性参考", scene: "场景", style: "画风" })[selected.reference?.use ?? "continuity"], ids: [selected.reference?.imageId] },
  ];
  const referenceLabels = referenceGroups.flatMap(({ label, ids }) => ids.filter(Boolean).map(id => ui(label) + " #" + id));
  const tooMany = gpt ? refs.length + Number(Boolean(style)) + Number(Boolean(selected.gptSupportSketch)) > MAX_CHAT_IMAGE_REFS : people.length > 1;
  const incompatible =
    (!!selected.sourceImageId && route !== "302") || (gpt && !!selected.reference) || tooMany;
  const blocked =
    !route ||
    !data ||
    data.blocked ||
    query.isFetching ||
    query.isError ||
    busy ||
    awaitingReceipt ||
    incompatible ||
    (changeRatio && !ratioChoice) ||
    (hosted.length > 0 && consent !== consentKey);

  async function submit() {
    const session = storySpineStore.getState();
    if (blocked || lock.current || !data || !route || !session.accountId || session.activeStoryId !== storyId)
      return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    let sent = false;
    // Without a durable predecessor, concurrent submissions must still share one order identity.
    const nextId = data.previousTaskId ? crypto.randomUUID() : requestId;
    const chat = { storyId, accountId: session.accountId, epoch: session.storyScopeEpoch, requestId: nextId };
    const heading = ui("重新渲染") + " · " + (picture.receiptHeading || label) + " · " + routes[route];
    try {
      const fresh = await query.refetch({ throwOnError: true });
      const current = storySpineStore.getState();
      if (
        !mounted.current ||
        current.activeStoryId !== storyId ||
        current.accountId !== session.accountId ||
        current.storyScopeEpoch !== session.storyScopeEpoch
      )
        return;
      if (!fresh.data || JSON.stringify(fresh.data) !== JSON.stringify(data)) {
        setConsent("");
        setNotice(ui("图位或原单状态已更新，请核对后再提交。"));
        return;
      }
      const { sourceImageId, sceneReferenceImageIds, reference, relatedImageIds } = selected;
      const adjustment =
        [data.adjustment, changeRatio && "画幅改为" + ratioChoice].filter(Boolean).join("\n") || undefined;
      updateBookRenderChat(chat, "preparing", ui("正在提交本轮图片。"), heading);
      sent = true;
      const result = await generate.mutateAsync({
        storyId,
        imageProvider: gpt ? "gpt-image" : "midjourney",
        moduleTarget: {
          chapterId: picture.chapterId,
          moduleId: picture.moduleId,
          expectedText: data.expectedText,
          requestId: nextId,
          previousTaskId: data.previousTaskId,
          basisHash: data.basisHash,
          naturalFrame: true,
          shotPicture: true,
          followReceipt: true,
          sourceImageId,
          sceneReferenceImageIds,
          ...(selected.sceneDetailImageId && {sceneDetailImageId:selected.sceneDetailImageId}),
          ...(gpt && selected.gptSupportSketch && {gptSupportSketch:true}),
          reference,
          relatedImageIds,
          continuityImageIds: selected.continuityImageIds,
          adjustment,
          omitFilmStyleImage: style ? undefined : true,
          ...(style && data.needsStyleCopy ? { allowPublicHosting: true, copyImageId: style } : {}),
          ...(gpt
            ? { gptCharacterImageIds: people }
            : {
                mjGateways: route === "legnext" ? "legnext-only" : "302-only",
                useCharacterReference: !!people.length,
                characterImageId: people[0],
              }),
        },
        prompt: data.description,
        ...(gpt ? { gptImageModel: "gpt-image-2" } : {}),
        mode: "final",
        autoSelect: false,
        costConfirmation: { accepted: true, estimatedCny: quote.estimatedCny },
      });
      if (result.status === "error") {
        const pending =
          ("pending" in result && result.pending) ||
          ("recoveryPending" in result && result.recoveryPending) ||
          ("submissionUncertain" in result && result.submissionUncertain) ||
          ("providerTaskId" in result && result.providerTaskId);
        updateBookRenderChat(chat, pending ? "unknown" : "failed", result.error, heading);
        if (!pending) {
          setNotice(result.error);
          await query.refetch();
          return;
        }
      } else updateBookRenderChat(chat, "succeeded", ui("候选图已生成。"), heading);
      onClose();
    } catch (error) {
      if (sent) {
        setAwaitingReceipt(true);
        updateBookRenderChat(chat, "unknown", ui("正在核对本轮回执。"), heading);
        setNotice(ui("提交结果待核对，请在仓库查看本轮回执。"));
      } else setNotice(error instanceof Error ? error.message : ui("暂时无法读取原单。"));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{ui("重新渲染")}</DialogTitle>
          <DialogDescription>
            {picture.receiptHeading || (data?.shotNo ? ui("第 {0} 镜", [data.shotNo]) : label)}
          </DialogDescription>
        </DialogHeader>
        {query.isLoading && <p role="status">{ui("正在读取原单…")}</p>}
        {query.error && <p role="alert">{query.error.message}</p>}
        {data && (
          <div className="space-y-3 text-sm">
            <p className="max-h-28 overflow-y-auto whitespace-pre-line">{data.description}</p>
            <details>
              <summary>{ui("查看图位与原单")}</summary>
              {data.sourceChapter && <p>{ui(data.sourceChapter.archived ? "已归档章节" : "当前工作稿")} · {data.sourceChapter.title}</p>}
              <p>{ui("故事")} #{storyId} · {ui("章节")} #{picture.chapterId} · {ui("图位")} {picture.moduleId}</p>
              <p>{ui("原单")} · {data.originalTaskId ?? ui("未找到回执")}</p>
              {data.originalDescription && data.originalDescription !== data.description &&
                <p>{ui("原单画面")} · {data.originalDescription}</p>}
            </details>
            {data.adjustment && <p>{data.adjustment}</p>}
            {data.blocked ? (
              <p role="status">
                {ui(
                  data.originalSucceeded
                    ? "这笔原单已出图，请在仓库查看候选。"
                    : "这个图位还有待核对的回执，请先查看原任务。"
                )}
              </p>
            ) : (
              <>
                {data.latestSucceeded && <p>{ui("这个图位后来已出图。继续渲染会新增一版候选。")}</p>}
                {data.previousRoute && (
                  <p>
                    {ui("原单通道")} · {routes[data.previousRoute as Route]}
                  </p>
                )}
                <label className="grid gap-1">
                  {ui("本轮模型与供应商")}
                  <select
                    className="rounded border p-2"
                    value={route}
                    disabled={busy}
                    onChange={e => {
                      setRoute(e.target.value as Route);
                      setConsent("");
                    }}
                  >
                    <option value="">{ui("请选择")}</option>
                    {Object.entries(routes).map(([key, name]) => (
                      <option key={key} value={key} disabled={key === "legnext" && !data.legnextAvailable}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                {!data.hasOriginalReferences && (
                  <p>{ui("旧回执没有保存参考图清单，请核对当前图位的参考。")}</p>
                )}
                <p>
                  {ui("本轮参考图")} ·{" "}
                  {gpt && selected.gptSupportSketch && ui("双手承托构图参考 · ")}
                  {[...new Set(referenceLabels)].join("、") || ui("无")}
                </p>
                {(refs.length > 0 || skipReferences) && (
                  <label className="flex gap-2">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={skipReferences}
                      onChange={e => {
                        setSkipReferences(e.target.checked);
                        setConsent("");
                      }}
                    />
                    {ui("本轮移除人物和场景等附加参考")}
                  </label>
                )}
                {route && incompatible && (
                  <p role="status">{ui("所选通道无法沿用这组参考。可切换通道，或移除附加参考后生成。")}</p>
                )}
                {changeRatio && (
                  <label className="grid gap-1">
                    {ui("GPT Image 不支持原画幅 {0}，请选择本轮画幅。", [ratio])}
                    <select
                      className="rounded border p-2"
                      value={ratioChoice}
                      disabled={busy}
                      onChange={e => setRatioChoice(e.target.value)}
                    >
                      <option value="">{ui("请选择")}</option>
                      {["1:1", "3:2", "2:3"].map(r => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                )}
                {hosted.length > 0 && (
                  <label className="flex gap-2">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={consent === consentKey}
                      onChange={e => setConsent(e.target.checked ? consentKey : "")}
                    />
                    {ui("允许为本轮上传参考缩图 {0}，持有链接的人可查看。", [
                      hosted.map(id => "#" + id).join("、"),
                    ])}
                  </label>
                )}
                {route && (
                  <p>
                    {ui("预计生成 {0} 张候选", [quote.candidateCount])} ·{" "}
                    {formatComputeQuote(quote.estimatedCny).replace("算力", ui("算力"))}
                  </p>
                )}
              </>
            )}
          </div>
        )}
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded border px-3 py-2" disabled={busy} onClick={onClose}>
            {ui("关闭")}
          </button>
          {!data?.blocked && (
            <button
              type="button"
              className="rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
              disabled={blocked}
              onClick={() => void submit()}
            >
              {ui(busy ? "正在提交…" : "确认重新渲染")}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
