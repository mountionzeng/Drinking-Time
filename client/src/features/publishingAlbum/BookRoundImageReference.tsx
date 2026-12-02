import { useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { canonicalizeShotNo } from "@shared/imageAsset";
import { prepareBookImage } from "./bookImageImport";

export type RoundImageReference = { imageId: number; imageUrl: string; label: string };

export function BookRoundImageReference({ storyId, selected, onChange, onImporting, disabled }: {
  storyId: number;
  selected?: RoundImageReference;
  onChange(value?: RoundImageReference): void;
  onImporting(value: boolean): void;
  disabled: boolean;
}) {
  const ui = useUiText();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const request = useRef(false);
  const utils = trpc.useUtils();
  const material = trpc.storyAgent.storyMaterialState.useQuery({ storyId }, { enabled: open });
  const images = (material.data?.warehouseImages ?? []).filter(image =>
    image.storyId === storyId && image.status !== "rejected" && image.availability !== "missing" && image.imageUrl
  ).toSorted((a, b) => b.id - a.id);
  const query = search.trim().toLowerCase();
  const shotSearch = /^第\s*(\d+)\s*镜$/u.exec(query)?.[1];
  const matching = images.filter(image => {
    if (!query) return true;
    if (/^#\d+$/.test(query)) return image.id === Number(query.slice(1));
    if (shotSearch) return image.canonicalShotNo === canonicalizeShotNo(shotSearch);
    return [String(image.id), image.rawShotNo, image.canonicalShotNo, image.prompt]
      .some(text => text?.toLowerCase().includes(query));
  });
  function choose(value: RoundImageReference) {
    onChange(value);
    setOpen(false);
    setSearch("");
  }
  async function upload(file: File) {
    if (request.current) return;
    request.current = true;
    setImporting(true);
    onImporting(true);
    setError("");
    try {
      const input = await prepareBookImage(file);
      const result = await utils.client.creationAgent.importStoryMaterial.mutate({ storyId, ...input });
      if (result.status !== "ok") throw new Error(result.error);
      if (result.kind !== "image" || !result.imageUrl) throw new Error(ui("图片导入失败，请稍后再试。"));
      choose({ imageId: result.imageId, imageUrl: result.imageUrl, label: file.name });
      void utils.storyAgent.storyMaterialState.invalidate({ storyId });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : ui("图片导入失败，请稍后再试。"));
    } finally {
      request.current = false;
      setImporting(false);
      onImporting(false);
    }
  }
  const button = "rounded-md border px-2 py-1 hover:bg-muted";
  return <fieldset disabled={disabled || importing} className="space-y-2 rounded-md border p-2.5 text-sm">
    <legend className="px-1 font-medium">{ui("本轮参考图")}</legend>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-expanded={open} className={button} onClick={() => setOpen(!open)}>
        {ui(open ? "收起仓库" : "从仓库选参考图")}
      </button>
      <label className={button + " cursor-pointer focus-within:ring-2"}>
        {ui("从电脑上传参考图")}
        <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void upload(file);
        }}/>
      </label>
    </div>
    {importing && <p role="status">{ui("正在导入参考图…")}</p>}
    {error && <p role="alert">{error}</p>}
    {selected && <div className="flex items-center gap-2">
      <img src={selected.imageUrl} alt="" className="size-12 rounded object-contain" />
      <span>{ui("已选参考图")} #{selected.imageId} · {selected.label}</span>
      <button type="button" className="ml-auto underline" onClick={() => onChange()}>{ui("移除参考图")}</button>
    </div>}
    {open && <section aria-label={ui("仓库图片")} className="space-y-2">
      <input type="search" aria-label={ui("搜索仓库图片")} placeholder={ui("搜图片编号、镜号或描述")}
        className="w-full rounded border bg-transparent px-2 py-1" value={search} onChange={event => setSearch(event.target.value)} />
      {material.isLoading ? <p role="status">{ui("正在加载仓库图片…")}</p> : material.isError
        ? <p role="alert">{material.error.message}</p> : !matching.length ? <p>{ui("没有匹配的图片。")}</p> :
        <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
          {matching.slice(0, query ? matching.length : 48).map(image => {
            const imported = /^导入素材：(.+)$/u.exec(image.prompt ?? "")?.[1];
            const label = imported || image.canonicalShotNo?.replace(/^SH/, "第 ").concat(" 镜") ||
              ui(image.kind === "style_reference" ? "画风参考" : image.kind === "visual_asset" ? "视觉资产" : "仓库图片");
            return <button key={image.id} type="button" className={button + " flex min-w-0 items-center gap-2 text-left"}
              aria-pressed={image.id === selected?.imageId} title={image.prompt ?? undefined}
              onClick={() => choose({ imageId: image.id, imageUrl: image.imageUrl, label })}>
              <img src={image.imageUrl} alt="" loading="lazy" className="size-12 shrink-0 rounded object-contain" />
              <span className="min-w-0"><span className="block">#{image.id}</span><span className="block truncate text-xs">{label}</span></span>
            </button>;
          })}
        </div>}
    </section>}
  </fieldset>;
}
