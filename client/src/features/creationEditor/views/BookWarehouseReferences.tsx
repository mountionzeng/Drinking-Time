import type { ReactNode } from "react";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import type { BookWarehouseGroup } from "../bookWarehouse";
import type { WarehouseMedia } from "../warehouseShotMedia";

export function BookWarehouseReferences({ storyId, shot, imageUrl, renderImage }: {
  storyId: number;
  shot: BookWarehouseGroup;
  imageUrl: (id: number) => string | undefined;
  renderImage: (image: WarehouseMedia) => ReactNode;
}) {
  const ui = useUiText();
  const live = shot.live;
  const slots = live?.plan ?? [];
  const bases = trpc.useQueries(t => live ? slots.map(slot => t.storyAgent.bookModuleVisualBasis(
    { storyId, chapterId: live.chapterId, moduleId: slot.moduleId },
    { retry: false, staleTime: 30_000 },
  )) : []);

  if (!slots.length) return null;
  const references = new Map<number, WarehouseMedia>();
  const placed = new Set(shot.items.map(item => item.id));
  function add(id: number | undefined, url: string | undefined, label: string) {
    if (!id || !url || placed.has(id) || references.has(id)) return;
    references.set(id, { id, key: `image:${id}`, kind: "image", url, role: label,
      version: `#${id}`, createdAt: 0, ready: true });
  }
  bases.forEach(({ data }, index) => {
    if (!data) return;
    for (const person of data.characterPictures ?? []) {
      add(person.imageId, person.imageUrl, ui(person.source === "identity"
        ? "第 {0} 张 · {1} 本人原照" : "第 {0} 张 · {1} 已采用造型", [slots[index].number, person.name]));
    }
    if (data.styleImageId) add(data.styleImageId, imageUrl(data.styleImageId), ui("全片画风"));
    for (const picture of data.relatedPictures ?? []) {
      add(picture.imageId, picture.imageUrl, picture.kind === "style" ? ui("全片美术参考") : picture.sourceTitle);
    }
  });
  return <>
    {Array.from(references.values(), image => renderImage(image))}
    {!shot.items.length && !references.size && bases.every(base => base.isSuccess) &&
      <p className="py-4 text-xs text-muted-foreground">{ui("本镜还没有已记录的图像素材")}</p>}
    {bases.some(base => base.isLoading) && <p role="status" className="py-4 text-xs text-muted-foreground">{ui("正在读取参考图…")}</p>}
    {bases.some(base => base.isError) && <p role="status" className="py-4 text-xs text-muted-foreground">{ui("部分参考图暂时无法读取")}</p>}
  </>;
}
