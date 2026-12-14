import { useRef, type ChangeEvent } from "react";
import StoryboardPanel from "@/features/storyAgent/views/StoryboardPanel";
import type { StoryboardBoardTimeline } from "./StoryboardEditRow";
import type { VideoClipEditorTarget } from "../videoClipEditorModel";
import type { ImageClipEditorTarget } from "../imageClipEditorModel";

export default function EditingStoryboardPanel({
  presentation,
  onRelink,
  onAttachXml,
  onEditVideo,
  onEditImage,
  onSelectImageForChat,
  onCopyVideo,
  onPasteVideo,
  videoClipboardLabel,
  boardTimeline,
}: {
  presentation?: "manuscript" | "editing";
  boardTimeline: StoryboardBoardTimeline;
  onRelink: (files: File[]) => Promise<void>;
  relinkProgress: string | null;
  onAttachXml: (file: File) => Promise<void>;
  attachProgress: string | null;
  onEditVideo: (target: VideoClipEditorTarget) => void;
  onEditImage: (target: ImageClipEditorTarget) => void;
  onSelectImageForChat: (target: ImageClipEditorTarget) => void;
  onCopyVideo: (target: VideoClipEditorTarget) => void;
  onPasteVideo: (input: {
    stableShotId: string;
    shotNo: number;
    mode?: "replace" | "append";
    targetOffsetMs?: number;
  }) => Promise<void>;
  videoClipboardLabel: string | null;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const xmlInputRef = useRef<HTMLInputElement | null>(null);
  return (
    <aside
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
      aria-label="Storyboard"
      data-editing-surface="storyboard"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/mp4,video/webm,video/quicktime"
        className="hidden"
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length > 0) void onRelink(files);
        }}
      />
      <input
        ref={xmlInputRef}
        type="file"
        accept=".xml,text/xml,application/xml"
        className="hidden"
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void onAttachXml(file);
        }}
      />
      <div className="min-h-0 flex-1">
        <StoryboardPanel
          presentation={presentation}
          defaultViewMode="full"
          embeddedEditorMode
          boardTimeline={boardTimeline}
          onEditVideo={onEditVideo}
          onEditImage={onEditImage}
          onSelectImageForChat={onSelectImageForChat}
          onCopyVideo={onCopyVideo}
          onPasteVideo={onPasteVideo}
          videoClipboardLabel={videoClipboardLabel}
        />
      </div>
    </aside>
  );
}
