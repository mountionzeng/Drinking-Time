import { useEffect, useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { useOptionalCreationEditor } from "../creationEditor/CreationEditorContext";
import {
  useWarehouseShotGroups,
  warehouseMediaName,
} from "../creationEditor/views/WarehouseShotGroups";
import { warehouseMediaOrder } from "../creationEditor/warehouseShotMedia";
import {
  InlineChatComposer,
  type InlineChatComposerHandle,
} from "../storyAgent/views/InlineChatComposer";
import type { ComposerImage } from "../storyAgent/views/imageGenerationDraft";
import {
  bookAppearanceDraft,
  readBookAppearanceDraft,
  type BookCharacter,
} from "@shared/bookCharacters";
import { inlineImageToken } from "@shared/inlineChatImages";
import { prepareBookImage, type BookImageSource } from "./bookImageImport";

type Appearance = Pick<BookCharacter, "oneLiner" | "outfitReference">;
type Reading = {
  id: number;
  status: "reading" | "error" | "ready";
  text?: string;
};
const button = "rounded-md border px-2 py-1 text-xs hover:border-current";
export function BookOutfitField({
  storyId,
  person,
  onChange, importing, onImporting, drop,
}: {
  storyId: number;
  person: Appearance;
  onChange: (value: Appearance) => void;
  importing?: boolean;
  drop?: BookImageSource;
  onImporting(value: boolean): void;
}) {
  const ui = useUiText();
  const editor = useRef<InlineChatComposerHandle>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [reading, setReading] = useState<Reading>();
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const transfer = useRef<object | null>(null);
  const latest = useRef({pick, onImporting, importImage});
  latest.current = {pick, onImporting, importImage};
  const utils = trpc.useUtils();
  useEffect(() => () => {
    cancelImport();
    sequence.current++;
  }, [storyId]);
  useEffect(() => {
    if (drop) void latest.current.importImage(drop);
  }, [drop]);
  const context = useOptionalCreationEditor({ observeShotSelection: false });
  const material = trpc.storyAgent.storyMaterialState.useQuery({ storyId });
  const groups = useWarehouseShotGroups(
    storyId,
    context?.activeStoryId === storyId ? context.shots : [],
    material.data
  );
  const images = useMemo(() => {
    const options = new Map<number, ComposerImage>();
    const characterNames = new Map(
      material.data?.visualAssets?.assets
        .filter(a => a.kind === "character")
        .flatMap(a =>
          a.versions.flatMap(v =>
            v.references
              .filter(r => r.role === "character-identity")
              .map(r => [r.imageId, a.name] as const)
          )
        )
    );
    for (const { group, item } of groups.groups
      .flatMap(group => group.items.map(item => ({ group, item })))
      .sort((a, b) => warehouseMediaOrder(a.item, b.item))) {
      if (
        item.kind !== "image" ||
        !item.ready ||
        !item.url ||
        options.has(item.id)
      )
        continue;
      const name = characterNames.get(item.id);
      const label = [name, warehouseMediaName(group, item, ui), "#" + item.id]
        .filter(Boolean)
        .join(" · ");
      options.set(item.id, {
        key: item.key,
        imageId: item.id,
        imageUrl: item.url,
        label,
      });
    }
    return [...options.values()];
  }, [groups.groups, material.data, ui]);
  const recognize = trpc.visualAssets.describeBookOutfit.useMutation({
    retry: false,
  });
  const value = bookAppearanceDraft(person);
  const id = person.outfitReference?.imageId;
  function cancelImport() {
    if (!transfer.current) return;
    transfer.current = null;
    latest.current.onImporting(false);
  }
  async function importImage(source: BookImageSource) {
    const pending = {};
    transfer.current = pending;
    onImporting(true);
    setError("");
    try {
      const file = await prepareBookImage(source);
      if (transfer.current !== pending) return;
      const result = await utils.client.creationAgent.importStoryMaterial.mutate({storyId, ...file});
      if (result.status !== "ok") throw new Error(result.error);
      if (result.kind !== "image" || !result.imageUrl) throw new Error(ui("图片导入失败，请稍后再试。"));
      void Promise.allSettled([utils.storyAgent.storyMaterialState.invalidate({storyId}), utils.storyAgent.storyImages.invalidate({storyId})]);
      if (transfer.current === pending) latest.current.pick({
        key:"image:" + result.imageId, imageId:result.imageId, imageUrl:result.imageUrl, label:file.fileName,
      });
    } catch (cause) {
      if (transfer.current === pending) setError(cause instanceof Error ? ui(cause.message) : ui("图片导入失败，请稍后再试。"));
    } finally {
      if (transfer.current === pending) cancelImport();
    }
  }
  function change(text: string) {
    try {
      const next = readBookAppearanceDraft(text);
      if (next.oneLiner.length > 1000) {
        setError(ui("外观特征最多 1000 字。"));
        onChange(next);
        return;
      }
      if (next.outfitReference?.imageId !== id) {
        cancelImport();
        sequence.current++;
        setReading(undefined);
      }
      setError("");
      onChange(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : ui("图片引用无效"));
    }
  }
  async function read(imageId: number) {
    const current = ++sequence.current;
    setReading({ id: imageId, status: "reading" });
    try {
      const result = await recognize.mutateAsync({ storyId, imageId });
      if (sequence.current === current)
        setReading({ id: imageId, status: "ready", text: result.outfit });
    } catch {
      if (sequence.current === current)
        setReading({ id: imageId, status: "error" });
    }
  }
  function pick(image: ComposerImage) {
    if (!image.imageId) return;
    cancelImport();
    if (id)
      change(
        value.replace(inlineImageToken(id), inlineImageToken(image.imageId))
      );
    else if (!editor.current?.insert(image)) change(value + inlineImageToken(image.imageId));
    setOpen(false);
    setSearch("");
    void read(image.imageId);
  }
  const visible = images.filter(image =>
    image.label.toLowerCase().includes(search.trim().toLowerCase())
  );
  const current = reading?.id === id ? reading : undefined;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs">{ui("外观特征")}</span>
        <label className={button + " ml-auto cursor-pointer focus-within:ring-2"}>
          {ui("拖入或上传装束图")}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void importImage(file);
          }}/>
        </label>
        <button
          type="button"
          aria-expanded={open}
          className={button}
          onClick={() => setOpen(!open)}
        >
          {ui(open ? "收起仓库" : "从仓库选装束")}
        </button>
      </div>
      <InlineChatComposer
        ref={editor}
        value={value}
        images={images}
        label={ui("外观特征")}
        placeholder={ui("描述人物外观，或把装束图拖到这里")}
        onChange={change}
        onError={setError}
      />
      {importing && <p role="status" className="text-xs">
        {ui("正在导入装束图…")} <button type="button" className="underline" onClick={cancelImport}>{ui("跳过导入")}</button>
      </p>}
      {open && (
        <section
          aria-label={ui("仓库图片")}
          className="space-y-2 rounded-md border p-2"
        >
          <input
            type="search"
            aria-label={ui("搜索仓库图片")}
            placeholder={ui("搜索人物、版本或图片编号")}
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full rounded border bg-background px-2 py-1 text-xs"
          />
          <div className="grid max-h-52 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
            {visible.map(image => (
              <button
                key={image.key}
                type="button"
                className="overflow-hidden rounded border text-left text-xs hover:border-current focus-visible:ring-2"
                aria-label={image.label}
                onMouseDown={e => e.preventDefault()}
                onClick={() => pick(image)}
              >
                <img
                  src={image.imageUrl}
                  alt=""
                  className="aspect-square w-full object-cover"
                  loading="lazy"
                />
                <span className="block px-1 py-1">{image.label}</span>
              </button>
            ))}
          </div>
          {!visible.length && (
            <p role="status" className="text-xs">
              {ui(
                material.isLoading
                  ? "正在读取仓库…"
                  : material.isError
                    ? "仓库读取失败，请重新打开。"
                    : "没有匹配的图片"
              )}
            </p>
          )}
        </section>
      )}
      {id && (
        <div className="space-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span>{ui("只参考装束 · #{0}", [id])}</span>
            {!current && (
              <button
                type="button"
                className={button}
                onClick={() => void read(id)}
              >
                {ui("识别装束")}
              </button>
            )}
            <button
              type="button"
              className="underline"
              onClick={() => change(value.replace(inlineImageToken(id), ""))}
            >
              {ui("移除参考")}
            </button>
          </div>
          {current?.status === "reading" && (
            <p role="status">{ui("正在识别图中的装束…")}</p>
          )}
          {current?.status === "error" && (
            <p role="status">
              {ui("暂时未能读出装束，可直接填写。")}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => void read(id)}
              >
                {ui("重新识别")}
              </button>
            </p>
          )}
          {current?.status === "ready" && (
            <p>
              {current.text}{" "}
              <button
                type="button"
                className={button}
                onClick={() => {
                  const next = value.replace(
                    inlineImageToken(id),
                    inlineImageToken(id) + " " + current.text + " "
                  );
                  change(next);
                  setReading(undefined);
                }}
              >
                {ui("填入外观")}
              </button>
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
