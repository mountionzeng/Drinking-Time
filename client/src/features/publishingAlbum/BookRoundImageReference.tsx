import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { canonicalizeShotNo } from "@shared/imageAsset";
import { importBookImages } from "./bookImageImport";

export type RoundImageReference = { imageId: number; imageUrl: string; label: string };

export function BookRoundImageReference({ storyId, selected, onSelect, onRemove, onImporting, disabled }: {
  storyId: number;
  selected: RoundImageReference[];
  onSelect(value: RoundImageReference): void;
  onRemove(imageId: number): void;
  onImporting(value: boolean): void;
  disabled: boolean;
}) {
  const ui = useUiText();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const request = useRef<symbol | null>(null);
  useEffect(() => () => { request.current = null; }, [storyId]);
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
  async function upload(files: File[]) {
    if (request.current) return;
    const batch = Symbol();
    request.current = batch;
    const current = () => request.current === batch;
    onImporting(true);
    setError("");
    try {
      const result = await importBookImages(files, async input => {
        const image = await utils.client.creationAgent.importStoryMaterial.mutate({ storyId, ...input });
        if (image.status !== "ok") throw new Error(image.error);
        if (image.kind !== "image" || !image.imageUrl) throw new Error(ui("图片导入失败，请稍后再试。"));
        if (current()) onSelect({ imageId: image.imageId, imageUrl: image.imageUrl, label: input.fileName });
        return image.imageUrl;
      }, current, (done, total) => setProgress(ui("正在加入图片 {0}/{1}…", [done, total])));
      if (result.urls.length) void utils.storyAgent.storyMaterialState.invalidate({ storyId });
      if (current() && result.errors.length) setError(ui("部分图片未能加入：{0}", [result.errors.join("；")]));
    } catch (cause) {
      if (current()) setError(ui(cause instanceof Error ? cause.message : "图片导入失败，请稍后再试。"));
    } finally {
      if (current()) {
        request.current = null;
        setProgress("");
        onImporting(false);
      }
    }
  }
  const button = "rounded-md border px-2 py-1 hover:bg-muted";
  return <fieldset disabled={disabled || Boolean(progress)} className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-expanded={open} className={button} onClick={() => setOpen(!open)}>
        {ui(open ? "收起仓库" : "从仓库选参考图")}
      </button>
      <label className={button + " cursor-pointer focus-within:ring-2"}>
        {ui("从电脑上传参考图")}
        <input type="file" multiple className="sr-only" accept="image/jpeg,image/png,image/webp" onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void upload(files);
        }}/>
      </label>
    </div>
    {progress && <p role="status">{progress}</p>}
    {error && <p role="alert">{error}</p>}
    {open && <section aria-label={ui("仓库图片")} className="space-y-2">
      <p className="text-xs text-muted-foreground">{ui("可多选，再点一次取消。")}</p>
      <input type="search" aria-label={ui("搜索仓库图片")} placeholder={ui("搜图片编号、镜号或描述")}
        className="w-full rounded border bg-transparent px-2 py-1" value={search} onChange={event => setSearch(event.target.value)} />
      {material.isLoading ? <p role="status">{ui("正在加载仓库图片…")}</p> : material.isError
        ? <p role="alert">{material.error.message}</p> : !matching.length ? <p>{ui("没有匹配的图片。")}</p> :
        <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
          {matching.slice(0, query ? matching.length : 48).map(image => {
            const imported = /^导入素材：(.+)$/u.exec(image.prompt ?? "")?.[1];
            const label = imported || image.canonicalShotNo?.replace(/^SH/, "第 ").concat(" 镜") ||
              ui(image.kind === "style_reference" ? "画风参考" : image.kind === "visual_asset" ? "视觉资产" : "仓库图片");
            const checked = selected.some(ref => ref.imageId === image.id);
            return <button key={image.id} type="button" className={button + " flex min-w-0 items-center gap-2 text-left aria-pressed:border-primary aria-pressed:bg-muted"}
              aria-pressed={checked} title={image.prompt ?? undefined}
              onClick={() => checked ? onRemove(image.id) : onSelect({ imageId: image.id, imageUrl: image.imageUrl, label })}>
              <img src={image.imageUrl} alt="" loading="lazy" className="size-12 shrink-0 rounded object-contain" />
              <span className="min-w-0"><span className="block">#{image.id}</span><span className="block truncate text-xs">{label}</span></span>
              {checked && <Check aria-hidden="true" className="ml-auto size-4 shrink-0" />}
            </button>;
          })}
        </div>}
    </section>}
  </fieldset>;
}
