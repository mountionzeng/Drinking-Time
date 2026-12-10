import type { ImageClipEditorTarget } from "../creationEditor/imageClipEditorModel";
import type { EditionTimeline } from "./editionTimeline";
import { currentStoryboardImages } from "../storyAgent/views/StoryboardPanel";
import { StoryboardReviewBoard } from "../storyAgent/views/StoryboardReviewBoard";
import type { StoryboardBoardTimeline } from "../creationEditor/views/StoryboardEditRow";
import type { TimelineMediaController } from "../creationEditor/timelineMedia/useTimelineMediaController";
import { useUiText } from "../uiLanguage/UiLanguage";

const disabled = () => {};
const disabledAsync = async () => {};

/** Pass only playback and selection commands into a manuscript or a frozen cut. */
export function editionBoardTimeline(
  timeline: StoryboardBoardTimeline,
  media: TimelineMediaController,
  storyId: number
): StoryboardBoardTimeline {
  return {
    storySessionKey: timeline.storySessionKey,
    position: timeline.position,
    get playheadMs() {
      return timeline.playheadMs;
    },
    totalMs: timeline.totalMs,
    isPlaying: timeline.isPlaying,
    onSeek: timeline.onSeek,
    onTogglePlay: timeline.onTogglePlay,
    onTogglePlayback: timeline.onTogglePlayback,
    overlays: timeline.overlays,
    visualLayerState: timeline.visualLayerState,
    anchors: timeline.anchors,
    audioClips: timeline.audioClips,
    audioTotalMs: timeline.audioTotalMs,
    formalAudioPresent: timeline.formalAudioPresent,
    subtitle: {
      tracks: media.subtitleState.tracks,
      cues: media.cues,
      selectedCueId: media.selectedCueId,
      onSelectCue: media.selectCue,
      readOnly: true,
      pending: false,
      error: null,
      candidates: [],
      onGenerateFromText: disabled,
      onEditText: () => false,
      onMove: disabled,
      onTrim: disabled,
      onSplit: disabled,
      onMerge: disabled,
      onDelete: disabled,
    },
    audio: {
      storyId,
      audioState: media.audioState,
      selectedClipId: media.selectedAudioClipId,
      onSelectClip: media.selectAudioClip,
      pending: true,
      error: null,
      onMove: disabled,
      onTrim: disabled,
      onDelete: disabled,
      onSetGain: disabled,
      onSetMuted: disabled,
      onSetFade: disabled,
      onReclassify: disabled,
    },
    selectedRange: null,
    onSelectRange: disabled,
    writePending: true,
    onOpenInCurrentCut: () =>
      window.dispatchEvent(
        new CustomEvent("dt:creation-flow-focus", {
          detail: { storyId, target: "editing" },
        })
      ),
    canSplitAt: () => false,
    canExtractAt: () => false,
    onSplitAt: disabledAsync,
    onExtractFrameAt: disabledAsync,
    onTrimShotDuration: disabled,
    onReorderShot: disabled,
  };
}

export function EditionStoryboardPanel({
  edition,
  boardTimeline,
  selectedShotNo,
  onSelectShot,
  onSelectImageForChat,
}: {
  edition: EditionTimeline;
  boardTimeline: StoryboardBoardTimeline;
  selectedShotNo: number | null;
  onSelectShot: (no: number | null) => void;
  onSelectImageForChat?: (target: ImageClipEditorTarget) => void;
}) {
  const ui = useUiText();
  const images =
    edition.source === "video"
      ? currentStoryboardImages(edition.shots)
      : edition.shots.flatMap(shot =>
          (shot.imageVersions ?? []).map(img => ({
            id: img.id,
            imageUrl: img.imageUrl,
            shotNo: shot.shotNo,
            shotIdentity: shot.stableShotId,
            prompt: "",
            storyId: 0,
            status: "ready" as const,
          }))
        );
  return (
    <aside
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
      aria-label="Storyboard"
      data-editing-surface="storyboard"
    >
      {edition.shots.length ? (
        <StoryboardReviewBoard
          embeddedEditorMode
          defaultViewMode="full"
          editionSource={edition.source}
          boardTimeline={boardTimeline}
          images={images}
          shots={edition.shots}
          creationShots={edition.shots}
          timelineShotIds={edition.timelineShotIds}
          latestScript={null}
          isGeneratingScript={false}
          selectedShotNo={selectedShotNo}
          onSelectShot={onSelectShot}
          onSelectImageForChat={onSelectImageForChat}
          className="h-full min-h-[280px] overflow-auto"
        />
      ) : (
        <p className="p-4 text-sm text-muted-foreground">
          {ui("这份分镜稿还没有镜头。")}
        </p>
      )}
    </aside>
  );
}
