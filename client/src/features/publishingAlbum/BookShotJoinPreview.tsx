import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useUiText } from "@/features/uiLanguage/UiLanguage";

export type ShotJoinPreview = {
  shotNo: number;
  takeId: number;
  endSec: number;
  tailUrl: string;
  opening: string;
  sourceKey: string;
};

export function BookShotJoinPreview({ preview, onClose, onContinue }: {
  preview: ShotJoinPreview;
  onClose(): void;
  onContinue(): void;
}) {
  const ui = useUiText();
  const [frame, setFrame] = useState(0);
  const [loaded, setLoaded] = useState({ tail: false, opening: false });
  const [failed, setFailed] = useState(false);
  const ready = loaded.tail && loaded.opening && !failed;
  const shot = (number: number) => String(number).padStart(2, "0");
  const tailLabel = ui("第 {0} 镜尾帧", [shot(preview.shotNo - 1)]);
  const openingLabel = ui("第 {0} 镜开场图", [shot(preview.shotNo)]);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-w-md">
      <DialogTitle>{ui("镜头衔接预览")}</DialogTitle>
      <DialogDescription>{tailLabel} · #{preview.takeId} → {openingLabel}</DialogDescription>
      <div className="relative aspect-square overflow-hidden rounded-md bg-black">
        <img src={preview.tailUrl} alt={tailLabel} className="absolute inset-0 h-full w-full object-contain"
          onLoad={() => setLoaded(previous => ({ ...previous, tail: true }))} onError={() => setFailed(true)} />
        <img key={frame} src={preview.opening} alt={openingLabel}
          className={`absolute inset-0 h-full w-full bg-black object-contain ${frame ? "animate-in fade-in duration-700 motion-reduce:animate-none" : "opacity-0"}`}
          onLoad={() => setLoaded(previous => ({ ...previous, opening: true }))} onError={() => setFailed(true)} />
      </div>
      {!ready && !failed && <p role="status" className="text-sm text-muted-foreground">{ui("正在读取衔接画面…")}</p>}
      {failed && <p role="alert" className="text-sm">{ui("暂时读不到衔接画面。可以关闭后重新打开。")}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!ready} onClick={() => setFrame(frame + 1)}
          className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-50">{ui(frame ? "重播叠化" : "播放叠化")}</button>
        <button type="button" disabled={!ready} onClick={onContinue}
          className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">{ui("查看渲染计划")}</button>
      </div>
    </DialogContent>
  </Dialog>;
}
