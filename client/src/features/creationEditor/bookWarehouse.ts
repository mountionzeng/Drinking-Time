import { useSyncExternalStore } from "react";
import { readBookShotChapter, type BookShotChapter } from "@shared/bookShotDocument";
import type { StoryMaterialState } from "@shared/storyMaterial";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { selectedBookVersion, selectedReading } from "@/features/publishingDraft/readingTrialSelection";
import type { WarehouseMedia, WarehouseShotGroup } from "./warehouseShotMedia";

type PictureRow = RouterOutputs["chapters"]["shotPictures"][number];
type Shot = ReturnType<typeof readBookShotChapter>["shots"][number];

export type BookWarehouseGroup = WarehouseShotGroup & {
  live?: Pick<PictureRow, "chapterId" | "moduleId" | "plan">;
};

export function bookRenderSlot(group: BookWarehouseGroup, target?: {chapterId:number; moduleId:string}) {
  if (!target || group.live?.chapterId !== target.chapterId) return;
  return group.live.plan?.find(slot => slot.moduleId === target.moduleId || slot.partIds?.includes(target.moduleId));
}

export type BookWarehouse = {
  edition: string;
  version?: number;
  trial: boolean;
  chapters: readonly BookShotChapter[];
  liveChapters?: readonly BookShotChapter[];
  livePictures?: readonly PictureRow[];
  loading: boolean;
  error?: unknown;
};

function subscribe(listener: () => void) {
  window.addEventListener("dt:reading-trial", listener);
  window.addEventListener("popstate", listener);
  return () => {
    window.removeEventListener("dt:reading-trial", listener);
    window.removeEventListener("popstate", listener);
  };
}

export function useBookWarehouse(storyId: number, accountId?: number, storyboardOnly = false): BookWarehouse | undefined {
  const selection = useSyncExternalStore(subscribe, () => {
    if (!accountId || typeof window === "undefined") return "";
    const urlChapter = new URLSearchParams(location.search).get("chapterId");
    let kind: string | null = null;
    try { kind = sessionStorage.getItem(`book-manuscript:${accountId}:${storyId}`); } catch { /* optional storage */ }
    return JSON.stringify([selectedBookVersion(accountId, storyId), selectedReading(accountId, storyId), urlChapter, kind]);
  }, () => "");
  const [versionId, trialId, chapter, kind] = selection ? JSON.parse(selection) as (string | null)[] : [];
  const chapterId = Number(chapter);
  const hasChapter = Number.isSafeInteger(chapterId) && chapterId > 0;
  const enabled = trpc.chapters.enabled.useQuery(undefined, { enabled: Boolean(accountId), retry: false });
  const available = Boolean(accountId && storyId > 0 && enabled.data?.enabled);
  const workflow = trpc.bookWorkflow.get.useQuery({ storyId }, { enabled: available });
  const entry = trpc.chapters.bookEntry.useQuery({ storyId, ...(hasChapter ? { chapterId } : {}) }, {
    enabled: available && !versionId && !trialId && (hasChapter || !kind),
    retry: false,
  });
  const snapshot = workflow.data?.state.versions.find(v => v.id === versionId);
  const trial = workflow.data?.state.conversions.find(v => v.id === trialId && v.status === "review");
  const working = storyboardOnly
    ? (!versionId || snapshot?.kind === "text") && !trialId
    : !versionId && !trialId && (entry.data?.kind ?? kind) === "storyboard";
  const current = snapshot?.kind === "storyboard" && snapshot.id === workflow.data?.state.current.storyboard;
  const live = available && (working || current);
  const chapters = trpc.chapters.list.useQuery({ storyId, kind: "storyboard" }, { enabled: live });
  const pictures = trpc.chapters.shotPictures.useQuery({ storyId, accountId: accountId ?? 0 }, { enabled: live });
  if (!available || !(snapshot?.kind === "storyboard" || trial?.target === "storyboard" || working)) return;
  const saved = snapshot?.chapters ?? trial?.chapters;
  return {
    edition: snapshot?.id ?? trial?.id ?? "working",
    version: snapshot?.number,
    trial: Boolean(trial),
    chapters: saved?.map((row, index) => ({ ...row, id: index + 1 })) ?? chapters.data ?? [],
    liveChapters: live ? chapters.data : undefined,
    livePictures: live ? pictures.data : undefined,
    loading: live && (chapters.isLoading || pictures.isLoading),
    error: live && (chapters.error || pictures.error),
  };
}

function matchingPictureSource(a: Shot, b: Shot) {
  return a.moduleId === b.moduleId && a.text === b.text && a.notes === b.notes &&
    a.dialogueText === b.dialogueText;
}

export function bookWarehouseGroups(book: BookWarehouse, material: Pick<StoryMaterialState, "warehouseImages" | "visualAssets"> | null | undefined, ui: (text: string, values?: (string | number)[]) => string): BookWarehouseGroup[] {
  const archive = [...(material?.warehouseImages ?? []), ...(material?.visualAssets?.images ?? [])]
    .filter(i => i.availability !== "missing" && i.status !== "rejected");
  const byUrl = new Map(archive.map(image => [image.imageUrl, image]));
  const byId = new Map(archive.map(image => [image.id, image]));
  const editsBySource = new Map<number, typeof archive>();
  for (const image of archive) {
    if (!image.parentImageId || image.generationType !== "inpaint" || image.assignment !== "unassigned") continue;
    const branch = editsBySource.get(image.parentImageId) ?? [];
    branch.push(image);
    editsBySource.set(image.parentImageId,branch);
  }
  const liveShots = (book.liveChapters ?? []).filter(c => !c.blocks.shotTextOrigin)
    .flatMap(c => readBookShotChapter(c).shots);
  return book.chapters.filter(c => !c.blocks.shotTextOrigin).flatMap(chapter =>
    readBookShotChapter(chapter).shots
  ).map((shot, index) => {
    // Saved chapter snapshots omit database IDs. A live picture is usable only
    // when there is one matching source in the current edition's working copy.
    const matches = liveShots.filter(other =>
      (book.edition !== "working" || shot.chapterId === other.chapterId) && matchingPictureSource(shot, other));
    const live = matches.length === 1 ? book.livePictures?.find(row =>
      row.chapterId === matches[0].chapterId && row.moduleId === shot.moduleId) : undefined;
    const items = new Map<number, WarehouseMedia>();
    function add(image: typeof archive[number] | undefined, role: string) {
      if (!image || items.has(image.id)) return;
      items.set(image.id, { key: `image:${image.id}`, id: image.id, kind: "image", role, url: image.imageUrl,
        version: `#${image.id}`, ready: true, createdAt: 0 });
    }
    if (live) {
      const inserted = new Set((live.placements ?? []).map(p => p.imageId));
      for (const slot of live.plan ?? []) {
        const source = slot.url ? byUrl.get(slot.url) : undefined;
        if (source) {
          const parent=source.generationType==="inpaint" && source.parentImageId ? byId.get(source.parentImageId) : undefined;
          const placed=ui("第 {0} 张 · 已插入", [slot.number]);
          add(source,parent ? placed+" · "+ui("改自 #{0}",[parent.id]) : placed);
          if(parent && !inserted.has(parent.id)) add(parent,ui("第 {0} 张 · 修改前",[slot.number]));
          for (const base of parent ? [source,parent] : [source]) {
            for(const candidate of editsBySource.get(base.id) ?? []) {
              if (!inserted.has(candidate.id)) add(candidate,ui("第 {0} 张",[slot.number])+" · "+ui("改自 #{0}",[base.id]));
            }
          }
        }
        for (const choice of live.choices) {
          if (!inserted.has(choice.id) && choice.sourceModuleIds?.some(id => id === slot.moduleId || slot.partIds?.includes(id))) {
            const image=byId.get(choice.id);
            const label=image?.parentImageId && image.generationType==="inpaint" ? ui("改自 #{0}",[image.parentImageId]) : ui("分镜候选");
            add(image,ui("第 {0} 张",[slot.number])+" · "+label);
          }
        }
      }
      for (const place of live.placements ?? []) add(byUrl.get(place.url), ui("文内图片"));
      for (const choice of live.choices) {
        if (choice.sourceModuleIds?.length) add(byId.get(choice.id), ui("候选"));
      }
    } else {
      for (const image of shot.images) if (!image.videoUrl) add(byUrl.get(image.url), ui("文内图片"));
    }
    return {
      id: shot.id,
      shotCode: String(index + 1).padStart(2, "0"),
      subject: shot.title,
      items: [...items.values()],
      live,
    };
  });
}
