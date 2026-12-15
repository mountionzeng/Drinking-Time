import { useEffect } from "react";
import { CHAT_CHIP_SEEK_EVENT, resolveChatChipSeekMs, type ChatChipSeekDetail } from "./frameNavigation";

type ChipSeekContext = Parameters<typeof resolveChatChipSeekMs>[1];

/**
 * 聊天里的图片 chip / 帧引用卡点击后，把播放头跳到那一帧（或图片片段、镜头），
 * 作用于当前时间线（实时剪辑或只读分镜版）。从 EditingNleWorkspace 抽出，行为不变。
 */
export function useChatChipSeek(
  enabled: boolean,
  context: ChipSeekContext,
  clock: { seek: (ms: number) => void; setPlaying: (playing: boolean) => void }
) {
  const { edition, timelineItems, shots, timings, fps, totalMs, shotIdOf } = context;
  useEffect(() => {
    if (!enabled) return;
    const onChipSeek = (event: Event) => {
      const detail = (event as CustomEvent<ChatChipSeekDetail>).detail;
      const atMs = resolveChatChipSeekMs(detail, { edition, timelineItems, shots, timings, fps, totalMs, shotIdOf });
      if (atMs == null) return;
      clock.setPlaying(false);
      clock.seek(atMs);
    };
    window.addEventListener(CHAT_CHIP_SEEK_EVENT, onChipSeek);
    return () => window.removeEventListener(CHAT_CHIP_SEEK_EVENT, onChipSeek);
  }, [enabled, edition, timelineItems, shots, timings, fps, totalMs, shotIdOf, clock.seek, clock.setPlaying]);
}
