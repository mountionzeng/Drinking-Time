import { useRef, type ChangeEvent } from "react";
import { FileUp, Upload, Loader2 } from "lucide-react";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import StoryboardPanel from "@/features/storyAgent/views/StoryboardPanel";
import type { StoryboardBoardTimeline } from "./StoryboardEditRow";
import type { VideoClipEditorTarget } from "../videoClipEditorModel";
import type { ImageClipEditorTarget } from "../imageClipEditorModel";

export default function EditingStoryboardPanel({
  presentation,
  onRelink,
  relinkProgress,
  onAttachXml,
  attachProgress,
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
  const _ui = useDesktopUiText();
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
          headerAction={
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => xmlInputRef.current?.click()}
                disabled={Boolean(attachProgress)}
                className="flex h-7 w-7 items-center justify-center rounded-sm bg-muted/50 text-muted-foreground transition hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:opacity-60"
                aria-label={attachProgress || _ui("同步 ChatCut XML")}
                title={
                  attachProgress ||
                  _ui("把 ChatCut 时间线与音频轨同步到当前故事")
                }
              >
                {attachProgress ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileUp className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={Boolean(relinkProgress)}
                className="flex h-7 w-7 items-center justify-center rounded-sm bg-muted/50 text-muted-foreground transition hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:opacity-60"
                aria-label={relinkProgress || _ui("关联本地画面素材")}
                title={
                  relinkProgress ||
                  _ui("选择图片或视频，按 XML 文件名自动关联镜头")
                }
              >
                {relinkProgress ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          }
        />
      </div>
    </aside>
  );
}
