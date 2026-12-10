import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { estimateStoryNarrationCostMinor } from "@shared/narrationCost";
import { VideoShotSoundContext } from "@/features/bookVideo/shotSoundChat";
import { formatComputeUnits } from "@shared/computeMoney";
import { formatComputeQuote } from "@shared/computeMoney";
import { GripVertical, Loader2, Volume2, Video } from "lucide-react";
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";

import type { StoryShot } from "@/features/storyAgent/types";
import type { StoryboardFieldVersionTrack } from "@shared/storyboardFieldVersions";
import type { StoryboardShotCostEstimate } from "./storyboardReviewModel";

export type StoryboardMatrixField =
  | "scriptText"
  | "dialogue"
  | "intent"
  | "action"
  | "performance"
  | "cameraMove"
  | "videoStart"
  | "videoEnd"
  | "sound"
  | "transitionOut"
  | "promptDraft"
  | "videoPrompt"
  | "emotion"
  | "beat"
  | "shotType";

export type StoryboardMatrixRow = {
  field: StoryboardMatrixField;
  label: string;
  description?: string;
  placeholder: string;
  rows: number;
};

export const STORYBOARD_MATRIX_ROWS: readonly StoryboardMatrixRow[] = [
  {
    field: "scriptText",
    label: "剧本",
    description: "文字稿转写 · 可表演/可执行",
    placeholder: "这一镜真正要说、要演或要呈现什么",
    rows: 4,
  },
  {
    field: "action",
    label: "画面动作",
    placeholder: "主体与环境正在发生什么",
    rows: 3,
  },
  {
    field: "performance",
    label: "表演",
    placeholder: "人物的动作、表情与节奏",
    rows: 3,
  },
  {
    field: "cameraMove",
    label: "运镜",
    placeholder: "从哪里开始，怎样运动，在哪里结束",
    rows: 3,
  },
  {
    field: "sound",
    label: "声音",
    placeholder: "环境声、音乐、音效或声音桥",
    rows: 3,
  },
  {
    field: "transitionOut",
    label: "衔接",
    placeholder: "如何自然进入下一镜",
    rows: 3,
  },
  {
    field: "promptDraft",
    label: "图片要求",
    description: "主体 · 画面动作 · 构图",
    placeholder: "写清主体、动作、构图和必须保持的内容",
    rows: 4,
  },
  {
    field: "videoPrompt",
    label: "视频要求",
    description: "表演 · 运镜 · 动作节拍 · 衔接",
    placeholder: "写清表演、运镜、动作节拍与镜头衔接",
    rows: 4,
  },
  {
    field: "dialogue",
    label: "语音",
    description: "旁白 / 对白 · 背景音 / 音效",
    placeholder: "这一镜要朗读的文字稿内容",
    rows: 4,
  },
];

export const STORYBOARD_MATRIX_VISIBLE_ROWS: readonly StoryboardMatrixRow[] =
  STORYBOARD_MATRIX_ROWS.filter(
    row =>
      row.field === "promptDraft" ||
      row.field === "videoPrompt" ||
      row.field === "dialogue"
  );

export function StoryboardCostCell({
  estimate,
  selected,
}: {
  estimate: StoryboardShotCostEstimate;
  selected: boolean;
}) {
  const _ui = useDesktopUiText();
  return (
    <div
      role="cell"
      className="min-w-0 border-b border-r px-2 py-2"
      style={{
        borderColor: "color-mix(in srgb, var(--panel-border) 62%, transparent)",
        background: selected
          ? "color-mix(in srgb, var(--nayin-glow) 46%, transparent)"
          : "transparent",
      }}
      aria-label={_ui("预计费用：图片 {0}，视频 {1}，合计 {2}", [formatComputeQuote(estimate.imageCny).replace(/算力$/, _ui("算力")), formatComputeQuote(estimate.videoCny).replace(/算力$/, _ui("算力")), formatComputeQuote(estimate.totalCny).replace(/算力$/, _ui("算力"))])}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[8px] text-muted-foreground">
          {_ui("图片 ·")}{" "}{estimate.imageCandidateCount} {_ui("张")}</span>
        <span className="text-[9px] font-medium tabular-nums text-foreground">
          {formatComputeQuote(estimate.imageCny).replace(/算力$/, _ui("算力"))}
        </span>
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span className="text-[8px] text-muted-foreground">{_ui("视频")}</span>
        <span className="text-[9px] font-medium tabular-nums text-foreground">
          {formatComputeQuote(estimate.videoCny).replace(/算力$/, _ui("算力"))}
        </span>
      </div>
      <div className="mt-1 border-t border-border/45 pt-1 text-right text-[10px] font-semibold tabular-nums text-[var(--nayin-accent)]">
        {_ui("合计")}{" "}{formatComputeQuote(estimate.totalCny).replace(/算力$/, _ui("算力"))}
      </div>
    </div>
  );
}

export function StoryboardVoiceCell({
  onEditSource,
  shot,
  shotLabel,
  selected,
  editable,
  generating,
  generationError,
  onFocus,
  onCommit,
  onGenerate,
}: {
  shot: StoryShot;
  shotLabel: string;
  selected: boolean;
  editable: boolean;
  onEditSource?: (field: "dialogue" | "sound") => void;
  generating: boolean;
  generationError?: string;
  onFocus: () => void;
  onCommit: (
    field: "dialogue" | "sound",
    value: string
  ) => void | Promise<void>;
  onGenerate?: (text: string) => void | Promise<void>;
}) {
  const _ui = useDesktopUiText();
  const narrationValue = shot.dialogue?.trim() || "";
  const prepareSound = useContext(VideoShotSoundContext);
  const soundValue = shot.sound ?? "";
  const [narrationText, setNarrationText] = useState(narrationValue);
  const [soundText, setSoundText] = useState(soundValue);

  useEffect(
    () => setNarrationText(narrationValue),
    [narrationValue, shotLabel]
  );
  useEffect(() => setSoundText(soundValue), [soundValue, shotLabel]);

  const audioStale = Boolean(
    shot.voiceAudioUrl &&
      (shot.voiceAudioText ?? "").trim() !== narrationText.trim()
  );
  const commit = (
    field: "dialogue" | "sound",
    draft: string,
    current: string
  ) => {
    const next = draft.trim();
    if (next !== current.trim()) void onCommit(field, next);
  };

  return (
    <div
      role="cell"
      className="min-w-0 border-b border-r p-1.5"
      style={{
        borderColor: "color-mix(in srgb, var(--panel-border) 62%, transparent)",
        background: selected
          ? "color-mix(in srgb, var(--nayin-glow) 46%, transparent)"
          : "transparent",
      }}
    >
      <label className="block text-[8px] font-semibold text-muted-foreground/80">
        {_ui("旁白 / 对白")}<textarea
          value={narrationText}
          rows={2}
          placeholder={_ui("暂用文字稿原文，可在这里调整朗读内容")}
          disabled={!editable}
          readOnly={Boolean(onEditSource)}
          onFocus={onEditSource ? () => onEditSource("dialogue") : onFocus}
          onChange={event => setNarrationText(event.currentTarget.value)}
          onBlur={() => commit("dialogue", narrationText, narrationValue)}
          onPointerDown={event => event.stopPropagation()}
          className="mt-0.5 block min-h-12 w-full resize-none rounded-sm bg-transparent px-1.5 py-1 text-[9px] font-normal leading-relaxed text-foreground outline-none transition focus:bg-background focus:ring-2 focus:ring-[var(--nayin-accent)]/30 disabled:opacity-70"
          aria-label={_ui("{0} 旁白或对白", [shotLabel])}
        />
      </label>
      <label className="mt-1 block border-t border-border/45 pt-1 text-[8px] font-semibold text-muted-foreground/80">
        {_ui("背景音 / 音效")}<textarea
          value={soundText}
          rows={1}
          placeholder={_ui("环境声、音乐、音效或声音桥")}
          disabled={!editable}
          readOnly={Boolean(onEditSource)}
          onFocus={onEditSource ? () => onEditSource("sound") : onFocus}
          onChange={event => setSoundText(event.currentTarget.value)}
          onBlur={() => commit("sound", soundText, soundValue)}
          onPointerDown={event => event.stopPropagation()}
          className="mt-0.5 block min-h-8 w-full resize-none rounded-sm bg-transparent px-1.5 py-1 text-[9px] font-normal leading-relaxed text-foreground outline-none transition focus:bg-background focus:ring-2 focus:ring-[var(--nayin-accent)]/30 disabled:opacity-70"
          aria-label={_ui("{0} 背景音或音效", [shotLabel])}
        />
      </label>
      <div className="mt-1 flex min-h-8 flex-wrap items-center gap-1.5 border-t border-border/45 pt-1">
        <button
          type="button"
          disabled={!prepareSound && (!onGenerate || !narrationText.trim() || generating)}
          onClick={() =>
            prepareSound
              ? prepareSound(shot.shotNo, {
                  narration: narrationText.trim(),
                  sound: soundText.trim(),
                })
              : void onGenerate?.(narrationText.trim())
          }
          aria-label={prepareSound ? _ui("{0} 生成配乐和配音", [shotLabel]) : undefined}
          onPointerDown={event => event.stopPropagation()}
          className="inline-flex min-h-10 max-w-full flex-col items-center justify-center gap-0.5 rounded-sm border border-border bg-background px-1 py-1 text-[9px] font-semibold text-foreground transition hover:border-[var(--nayin-accent)]/45 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35"
        >
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
          {generating ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Volume2 className="h-3 w-3" />
          )}
          {prepareSound ? _ui("生成配乐和配音") : generating ? _ui("生成中…") : _ui("生成旁白")}
          </span>
          {!prepareSound && narrationText.trim() && (
            <span className="whitespace-nowrap text-[8px] font-normal tabular-nums text-muted-foreground">
              {_ui("约")}{" "}
              {formatComputeUnits(
                estimateStoryNarrationCostMinor(narrationText)
              )}
            </span>
          )}
        </button>
        {prepareSound && onGenerate && narrationText.trim() ? (
          <button
            type="button"
            disabled={!editable || generating}
            onClick={() => void onGenerate(narrationText.trim())}
            onPointerDown={event => event.stopPropagation()}
            className="whitespace-nowrap rounded-sm px-1 py-1 text-[9px] font-normal text-muted-foreground underline decoration-dotted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35"
            aria-label={_ui("{0} 只生成旁白", [shotLabel])}
          >
            {_ui("只生成旁白")}
          </button>
        ) : null}
        {shot.voiceAudioUrl && !audioStale ? (
          <audio
            controls
            preload="none"
            src={shot.voiceAudioUrl}
            className="h-7 min-w-[120px] max-w-full flex-1"
            aria-label={_ui("{0} 已生成旁白", [shotLabel])}
          />
        ) : null}
        {audioStale ? (
          <span className="text-[8px] text-amber-600 dark:text-amber-400">
            {_ui("文字已修改，请重新生成")}</span>
        ) : null}
      </div>
      {generationError && !generating ? (
        <p role="alert" className="mt-1 break-words text-[9px] leading-relaxed text-destructive">
          {generationError}
        </p>
      ) : null}
    </div>
  );
}

export function StoryboardFieldVersionSelect({
  label,
  track,
  restoring,
  onRestore,
}: {
  label: string;
  track: StoryboardFieldVersionTrack;
  restoring: boolean;
  onRestore: (revision: number) => void;
}) {
  const _ui = useDesktopUiText();
  const currentRevision = track.currentRevision || 1;
  const history =
    track.history.length > 0
      ? [...track.history].sort((left, right) => right.revision - left.revision)
      : [
          {
            revision: 1,
            createdAt: 0,
            source: "generated" as const,
            values: {},
          },
        ];
  return (
    <select
      value={currentRevision}
      disabled={restoring || history.length < 2}
      onChange={event => {
        const revision = Number(event.currentTarget.value);
        if (revision !== currentRevision) onRestore(revision);
      }}
      onPointerDown={event => event.stopPropagation()}
      className="h-6 rounded-sm border border-border bg-background px-1 text-[8px] font-semibold text-foreground outline-none focus:ring-2 focus:ring-[var(--nayin-accent)]/30 disabled:cursor-default disabled:opacity-80"
      aria-label={_ui("{0}版本", [label])}
      title={
        history.length < 2
          ? _ui("{0}当前为 V{1}", [label, currentRevision])
          : _ui("切换{0}版本", [label])
      }
    >
      {history.map(entry => (
        <option key={entry.revision} value={entry.revision}>
          V{entry.revision}
          {entry.revision === currentRevision ? _ui(" · 当前") : ""}
        </option>
      ))}
    </select>
  );
}

export function storyboardMatrixTextareaHeight(
  scrollHeight: number,
  field: StoryboardMatrixField,
  expanded = false
): number {
  const maxHeight = expanded
    ? field === "videoPrompt"
      ? 176
      : field === "scriptText"
        ? 144
        : 112
    : field === "videoPrompt"
      ? 60
      : field === "scriptText"
        ? 72
        : 44;
  return Math.max(28, Math.min(maxHeight, Math.ceil(scrollHeight)));
}

export function storyboardMatrixSwapPlan(
  shots: readonly StoryShot[],
  sourceIndex: number,
  targetIndex: number,
  field: StoryboardMatrixField
): { sourceValue: string; targetValue: string } | null {
  if (
    sourceIndex === targetIndex ||
    sourceIndex < 0 ||
    targetIndex < 0 ||
    sourceIndex >= shots.length ||
    targetIndex >= shots.length
  ) {
    return null;
  }
  const sourceValue = shots[sourceIndex]?.[field]?.trim() ?? "";
  const targetValue = shots[targetIndex]?.[field]?.trim() ?? "";
  if (!sourceValue || sourceValue === targetValue) return null;
  return { sourceValue, targetValue };
}

export function StoryboardMatrixFieldCell({
  onEditSource,
  value,
  row,
  shotLabel,
  selected,
  dropTarget,
  editable,
  onFocus,
  onInputValue,
  onCommit,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  action,
}: {
  value?: string | null;
  row: StoryboardMatrixRow;
  shotLabel: string;
  onEditSource?: (displayedText: string) => void;
  selected: boolean;
  dropTarget: boolean;
  editable: boolean;
  onFocus: () => void;
  onInputValue?: (value: string) => void;
  onCommit: (value: string) => void | Promise<void>;
  onDragStart: (event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDragLeave: () => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
  action?: ReactNode;
}) {
  const _ui = useDesktopUiText();
  const currentValue = value ?? "";
  const [draftValue, setDraftValue] = useState(currentValue);
  const [isFocused, setIsFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const descriptionId = row.description
    ? `storyboard-${row.field}-${shotLabel.replace(/[^a-zA-Z0-9_-]/g, "-")}-description`
    : undefined;
  useEffect(() => {
    setDraftValue(currentValue);
  }, [currentValue, row.field, shotLabel]);
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    const height = storyboardMatrixTextareaHeight(
      textarea.scrollHeight,
      row.field,
      isFocused
    );
    textarea.style.height = `${height}px`;
    textarea.style.overflowY =
      textarea.scrollHeight > height ? "auto" : "hidden";
  }, [draftValue, isFocused, row.field]);

  return (
    <div
      role="cell"
      className="relative min-w-0 border-b border-r p-1.5"
      style={{
        borderColor: "color-mix(in srgb, var(--panel-border) 62%, transparent)",
        background: dropTarget
          ? "var(--nayin-glow)"
          : selected
            ? "color-mix(in srgb, var(--nayin-glow) 46%, transparent)"
            : "transparent",
      }}
      onDragOver={onEditSource ? undefined : onDragOver}
      onDragLeave={onEditSource ? undefined : onDragLeave}
      onDrop={onEditSource ? undefined : onDrop}
    >
      {editable && !onEditSource && draftValue.trim() ? (
        <button
          type="button"
          draggable
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onPointerDown={event => event.stopPropagation()}
          className="absolute right-1.5 top-1.5 z-10 inline-flex h-6 w-6 cursor-grab items-center justify-center rounded-sm text-muted-foreground/65 hover:bg-background hover:text-foreground active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)]/35"
          aria-label={_ui("拖动 {0} 的{1}", [shotLabel, _ui(row.label)])}
          title={_ui("拖动交换{0}", [_ui(row.label)])}
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
      ) : null}
      <textarea
        ref={textareaRef}
        value={draftValue}
        rows={1}
        placeholder={_ui(row.placeholder)}
        disabled={!editable}
        readOnly={Boolean(onEditSource)}
        onFocus={() => {
          if (onEditSource) { onEditSource(draftValue); return; }
          setIsFocused(true);
          onFocus();
        }}
        onChange={event => {
          const next = event.currentTarget.value;
          setDraftValue(next);
          onInputValue?.(next);
        }}
        onBlur={event => {
          setIsFocused(false);
          const next = event.currentTarget.value.trim();
          setDraftValue(next);
          if (next !== currentValue.trim()) onCommit(next);
        }}
        onPointerDown={event => event.stopPropagation()}
        className="block w-full scroll-mt-24 resize-none rounded-sm bg-transparent px-1.5 py-1 pr-7 text-[9px] leading-relaxed text-foreground outline-none transition focus:bg-background focus:ring-2 focus:ring-[var(--nayin-accent)]/30 disabled:opacity-70"
        style={{
          minHeight: 28,
          maxHeight: isFocused
            ? row.field === "videoPrompt"
              ? 176
              : row.field === "scriptText"
                ? 144
                : 112
            : row.field === "videoPrompt"
              ? 60
              : row.field === "scriptText"
                ? 72
                : 44,
        }}
        aria-label={`${shotLabel} ${_ui(row.label)}`}
        aria-describedby={descriptionId}
      />
      {row.description ? (
        <span id={descriptionId} className="sr-only">
          {_ui(row.description)}
        </span>
      ) : null}
      {action ? (
        <div className="mt-1 flex min-h-7 items-center border-t border-border/45 pt-1">
          {action}
        </div>
      ) : null}
    </div>
  );
}


/** Explain a disabled render control without implying that a job is running. */
export function StoryboardVideoBlockHint({ reason }: { reason?: string | null }) {
  const t = useDesktopUiText();
  const message = reason === "需要先选择当前主图"
    ? "先选中镜头，再到仓库把图片设为当前首帧。"
    : reason;
  return message ? <p role="status" className="text-[10px] leading-snug text-muted-foreground">{t(message)}</p> : null;
}

export function StoryboardVideoButtonContent({ checking, busy, estimatedCny, candidateCount = 1 }: {
  checking: boolean;
  busy: boolean;
  estimatedCny: number;
  candidateCount?: number;
}) {
  const _ui = useDesktopUiText();
  return <>
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {checking || busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Video className="h-3 w-3" />}
      {checking ? _ui("检查人物") : busy ? _ui("正在生成") : estimatedCny === 0 ? _ui("生成本地动画") : _ui("生成{0}条视频", [candidateCount])}
    </span>
    <span className="whitespace-nowrap text-[8px] font-normal tabular-nums text-muted-foreground">
      {estimatedCny === 0 ? _ui("免费 · 不调用AI") : _ui("总计约 {0}", [formatComputeQuote(estimatedCny).replace(/算力$/, _ui("算力"))])}
    </span>
  </>;
}
