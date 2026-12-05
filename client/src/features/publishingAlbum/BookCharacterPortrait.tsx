import React, { useEffect, useRef, useState } from "react";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { formatComputeQuote } from "@shared/computeMoney";
import { bookActionReceipt } from "./bookProductionChat";

const action = "rounded-md border px-2 py-1 text-xs hover:border-current disabled:opacity-50";
type Portrait = RouterOutputs["visualAssets"]["characterPortrait"];

export function BookCharacterPortrait({
  storyId,
  name,
  confirmed, needsSave, castInputs, importing, saveSelection, identityImageId, onChangeIdentity,
}: {
  storyId: number;
  name: string;
  confirmed: boolean;
  needsSave: boolean;
  castInputs: string;
  importing: boolean;
  identityImageId?: number;
  onChangeIdentity(id: number | undefined): void;
  saveSelection(): Promise<boolean>;
}) {
  const ui = useUiText();
  const utils = trpc.useUtils();
  const input = { storyId, name };
  const read = trpc.visualAssets.characterPortrait.useQuery(input, { enabled: confirmed && Boolean(name) });
  const quote = trpc.visualAssets.quoteCharacterPortrait.useMutation();
  const generate = trpc.visualAssets.generateCharacterPortrait.useMutation();
  const refresh = trpc.visualAssets.refreshCharacterPortrait.useMutation();
  const [direction, setDirection] = useState("");
  const [showReferences, setShowReferences] = useState(false);
  const warehouse = trpc.storyAgent.storyMaterialState.useQuery({storyId}, {enabled:showReferences});
  const references = showReferences ? warehouse.data?.warehouseImages?.filter(image =>
    image.storyId === storyId && image.imageUrl && image.status !== "rejected" && image.availability !== "missing") : undefined;
  const identity = identityImageId ? {identityImageId} : {};
  const [quotedInputs, setQuotedInputs] = useState("");
  const requesting = useRef(false);
  const state = read.data;
  const update = (result: Portrait) => {
    utils.visualAssets.characterPortrait.setData(input, result);
    if (result.status === "succeeded") {
      void utils.visualAssets.read.invalidate({ storyId });
      void utils.storyAgent.storyMaterialState.invalidate({ storyId });
    }
  };
  useEffect(() => {
    // Reopening the cast dialog after a restart must follow the same receipt.
    if (state?.status !== "submitted" && state?.status !== "claimed") return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const result = await utils.client.visualAssets.refreshCharacterPortrait.mutate({ storyId, name });
        if (disposed) return;
        utils.visualAssets.characterPortrait.setData({ storyId, name }, result);
        if (result.status === "succeeded") {
          void utils.visualAssets.read.invalidate({ storyId });
          void utils.storyAgent.storyMaterialState.invalidate({ storyId });
        }
      } catch {
        /* Keep the receipt available for a manual refresh. */
      }
      if (!disposed) timer = setTimeout(check, 12_000);
    }
    timer = setTimeout(check, 3000);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [storyId, name, state?.status, utils]);
  const inputs = JSON.stringify([castInputs, direction, identityImageId]);
  const plan = !importing && !needsSave && quotedInputs === inputs ? quote.data : undefined;
  async function requestQuote() {
    if (!name || importing || requesting.current) return;
    requesting.current = true;
    quote.reset();
    try {
      if (needsSave && !(await saveSelection())) return;
      setQuotedInputs(inputs);
      await quote.mutateAsync({...input, direction, ...identity});
    } catch {
      // The mutation exposes its error next to the retry button.
    } finally {
      requesting.current = false;
    }
  }
  const report = bookActionReceipt(storyId);
  const select = trpc.visualAssets.selectCharacterPortrait.useMutation({
    // Mutation callbacks still run if the author closes the cast dialog during the save.
    onSuccess: async result => {
      utils.visualAssets.characterPortrait.setData(input, result);
      const scope = { storyId };
      const materials = utils.storyAgent.storyMaterialState;
      const selected = result.candidates.find(candidate => candidate.versionId === result.selected);
      if (selected && result.assetId) {
        await materials.cancel(scope);
        materials.setData(scope, current => {
          const visualAssets = current?.visualAssets;
          if (!current || !visualAssets || !visualAssets.assets.some(asset =>
            asset.id === result.assetId && asset.versions.some(version => version.id === selected.versionId)
          )) return current;
          return {
            ...current,
            visualAssets: {
              ...visualAssets,
              assets: visualAssets.assets.map(asset => asset.id === result.assetId
                ? { ...asset, portraitVersionId: selected.versionId } : asset),
            },
          };
        });
      }
      void materials.invalidate(scope);
      void utils.visualAssets.read.invalidate(scope);
      void utils.storyAgent.bookModuleVisualBasis.invalidate(scope);
      if (selected) void report(
        "已采用" + name + "的造型 #" + selected.imageId + "。可回到有这个人物的画面核对人物参考。",
        undefined,
        "portrait:" + name + ":" + selected.imageId
      );
    },
  });
  const error = read.error || select.error || refresh.error || generate.error || quote.error;
  return (
    <div className="space-y-2 text-xs">
      {read.isLoading && <p role="status">{ui("正在读取人物造型…")}</p>}
      {state?.status === "succeeded" && !state.candidates.length && (
        <p>{ui("原单已结束，仓库中已无可用的人物候选图。")}</p>
      )}
      {(!state || state.status === "idle") && (
          <>
            <details onToggle={event=>setShowReferences(event.currentTarget.open)}>
              <summary className="cursor-pointer text-muted-foreground">{ui("本轮造型要求（可选）")}</summary>
              <input
                aria-label={ui("本轮造型要求（可选）")}
                className="mt-1 block w-full rounded border p-1.5"
                value={direction}
                maxLength={300}
                disabled={generate.isPending || quote.isPending}
                onChange={e => {
                  setDirection(e.target.value);
                  quote.reset();
                }}
              />
              {showReferences && <label className="mt-2 block">{ui("本人面部参考图")}
                <select className="mt-1 block w-full rounded border bg-background p-1.5" value={identityImageId ?? ""}
                  disabled={generate.isPending || quote.isPending} onChange={event=>{
                    onChangeIdentity(Number(event.target.value) || undefined); quote.reset();
                  }}>
                  <option value="">{ui("不指定")}</option>
                  {references?.map(image=><option key={image.id} value={image.id}>#{image.id} {image.prompt?.slice(0,45)}</option>)}
                </select>
                {references?.filter(image=>image.id === identityImageId).map(image=><img key={image.id} src={image.imageUrl}
                  alt={ui("本人面部参考图")} className="mt-1 h-16 rounded object-contain"/>)}
              </label>}
            </details>
            {plan ? (
              <>
                <p>
                  {plan.model === "gpt-image-2" ? ui("GPT Image 2 · 1 张候选") : ui("Legnext · 4 张候选")} · {plan.aspectRatio} · {formatComputeQuote(plan.estimatedCny)}
                </p>
                {plan.outfitImageId && <p>{plan.model === "gpt-image-2"
                  ? ui("本轮发送装束参考图 #{0}，为新人物沿用帽子和服装。",[plan.outfitImageId])
                  : ui("当前画幅由 Legnext 使用已保存的装束描述生成。")}</p>}
                {plan.identityImageId && <p>{ui("本轮使用本人面部参考图 #{0}。",[plan.identityImageId])}</p>}
                {plan.styleImageId && (
                  <p>
                    {ui("确认后将画风缩图发送给图片服务，持有缩图链接的人可查看。")} #{plan.styleImageId}
                  </p>
                )}
                <details>
                  <summary className="cursor-pointer">{ui("查看生成提示词")}</summary>
                  <p className="whitespace-pre-line py-1">{plan.prompt}</p>
                </details>
                <button
                  type="button"
                  className={action}
                  disabled={generate.isPending}
                  onClick={() =>
                    generate.mutate(
                      {
                        ...input,
                        direction,
                        ...identity,
                        quoteId: plan.quoteId,
                        shareStyleThumbnail: Boolean(plan.styleImageId),
                      },
                      {
                        onError: () => {
                          quote.reset();
                          void read.refetch();
                        },
                        onSuccess: result => {
                          update(result);
                          if (result.hasReceipt)
                            void report(name + "的人物造型已提交，回传后可在人物标签里选用。");
                        },
                      }
                    )
                  }
                >
                  {generate.isPending ? ui("正在提交…") : ui("确认渲染「{0}」", [name])}
                </button>
              </>
            ) : (
              <button
                type="button"
                className={action}
                disabled={!name || importing || quote.isPending}
                onClick={requestQuote}
              >
                {quote.isPending ? ui("正在核对…") : ui(needsSave ? "保存所选人物并查看「{0}」渲染报价" : "查看「{0}」渲染报价", [name || ui("新人物")])}
              </button>
            )}
          </>
        )}
      {state && ["claimed", "submitted", "unknown", "failed"].includes(state.status) && (
        <div role="status">
          <span>
            {state.message || ui(state.hasReceipt ? "已受理，正在等待人物候选图。" : "正在核对提交回执。")}
          </span>
          {state.hasReceipt && state.status === "submitted" && (
            <button
              type="button"
              className={action}
              disabled={refresh.isPending}
              onClick={() => refresh.mutate(input, { onSuccess: update })}
            >
              {ui("查询原单")}
            </button>
          )}
        </div>
      )}
      {state?.candidates.length ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {state.candidates.map((p, i) => (
            <button
              key={p.versionId}
              type="button"
              disabled={select.isPending}
              aria-pressed={state.selected === p.versionId}
              aria-label={ui("采用") + name + " · " + (i + 1)}
              className="overflow-hidden rounded-md border text-left aria-pressed:border-primary"
              onClick={() => select.mutate({ ...input, versionId: p.versionId })}
            >
              <img className="aspect-square w-full object-contain" src={p.imageUrl} alt={name + " · " + (i + 1)} />
              <span className="block p-1">
                {ui(state.selected === p.versionId ? "已采用" : "采用")} #{p.imageId}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {error && (
        <p role="alert" className="text-destructive">
          {error.message}
        </p>
      )}
    </div>
  );
}
