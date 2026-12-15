import { useEffect, useRef } from "react";
import { bookCutPosition, useBookCutSelection, type BookCutSelection } from "../bookVideo/bookCutSelection";

type CutShots = Parameters<typeof bookCutPosition>[1];
type CutTimings = Parameters<typeof bookCutPosition>[2];

/**
 * 从书稿点进剪辑时，把播放头和选中镜头定位到书稿里选中的那一处（每个选择只应用一次）。
 * 从 EditingNleWorkspace 抽出，行为不变。
 */
export function useBookCutSeek(input: {
  enabled: boolean;
  loadingBookPictures: boolean;
  shots: CutShots;
  timings: CutTimings;
  seek: (ms: number) => void;
  setSelectedShotNo: (shotNo: number) => void;
}) {
  const { enabled, loadingBookPictures, shots, timings, seek, setSelectedShotNo } = input;
  const cutSelection = useBookCutSelection();
  const applied = useRef<BookCutSelection | null>(null);
  useEffect(() => {
    const selection = cutSelection?.current;
    if (!enabled || !selection || selection === applied.current) return;
    if (selection.pictureBlockId && loadingBookPictures) return;
    const target = bookCutPosition(selection, shots, timings);
    if (!target) return;
    applied.current = selection;
    seek(target.ms);
    setSelectedShotNo(target.shotNo);
  }, [enabled, cutSelection, loadingBookPictures, shots, timings, seek, setSelectedShotNo]);
}
