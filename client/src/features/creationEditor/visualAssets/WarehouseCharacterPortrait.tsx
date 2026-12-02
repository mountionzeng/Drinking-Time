import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { selectedCharacterPortrait, type StoryVisualAsset } from "@shared/visualAssets";

export function WarehouseCharacterPortrait({ asset, images }: {
  asset: StoryVisualAsset;
  images: ReadonlyMap<number, { imageUrl: string }>;
}) {
  const ui = useUiText();
  const adopted = selectedCharacterPortrait(asset);
  const versions = [...asset.versions].sort((a, b) => b.version - a.version).flatMap(version => {
    const first = version.references.find(ref => ref.role === "character-identity")?.imageId;
    const id = [first, version.boardImageId].find(id => id != null && images.has(id));
    const url = id == null ? undefined : images.get(id)?.imageUrl;
    return id !== undefined && id !== null && url ? [{ id, url, version: version.version, adopted: first === adopted && adopted != null && version.id === asset.portraitVersionId }] : [];
  });
  const latest = versions[0];
  if (!latest) return null;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" aria-label={ui("查看{0}的造型版本", [asset.name])}
          className="shrink-0 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30">
          <img src={latest.url} alt={asset.name} loading="lazy" className="size-14 rounded-md bg-muted object-cover" />
          <span className="block pt-0.5 text-center text-[10px] text-muted-foreground">V{latest.version}</span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{ui("{0}的造型版本", [asset.name])}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {versions.map((picture, index) => <figure key={picture.version} className="min-w-0">
            <img src={picture.url} alt={ui("{0}的造型 V{1}", [asset.name, picture.version])} loading="lazy"
              className="aspect-square w-full rounded-md bg-muted object-contain" />
            <figcaption className="mt-1 text-xs text-muted-foreground">
              V{picture.version} · #{picture.id}{index === 0 && ` · ${ui("最新")}`}{picture.adopted && ` · ${ui("已采用")}`}
            </figcaption>
          </figure>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}
