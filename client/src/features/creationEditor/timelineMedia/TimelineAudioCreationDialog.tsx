import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { useEffect, useRef, useState } from "react";
import { Headphones, Music2, Sparkles, Volume2, Wind } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  NEW_MUSIC_TRACK_TARGET,
  audioTrackId,
  type AudioTrack,
} from "@shared/timelineAudioModel";
import type { SubtitleCue } from "@shared/timelineSubtitleModel";
import type { TimelineGeneratedAudioKind } from "./useTimelineMediaController";

export type TimelineAudioCreationRequest =
  | { kind: "narration"; subtitleCueId: string; targetFrame: number }
  | {
      kind: TimelineGeneratedAudioKind;
      targetFrame: number;
      initialIntent?: string;
      initialScope?: TimelineAudioGenerationScope;
      initialTrackId?: string;
    };

export type TimelineAudioGenerationScope = "shot" | "from-shot" | "story";

export const MUSIC_LAYER_PRESETS: readonly {
  id: string;
  label: string;
  prompt: string;
}[] = [
  { id: "strings", label: "弦乐铺底", prompt: "柔和低沉的弦乐长音铺底，增强空间厚度与情绪承托，不抢人声" },
  { id: "rhythm", label: "节奏鼓点", prompt: "克制稳定的低频脉冲与轻打击乐节奏层，推动叙事张力递进" },
  { id: "atmosphere", label: "氛围质感", prompt: "极薄的温暖合成器与空气感音色铺垫，丰富听觉层次" },
  { id: "crescendo", label: "情绪递进", prompt: "前段极简铺垫、中段逐步叠加弦乐与低音、高潮处克制抬升，结尾自然收束" },
  { id: "piano", label: "钢琴点缀", prompt: "稀疏干净的钢琴单音与和弦点缀，贴合停顿留白，不抢旁白" },
];

const GENERATED_AUDIO_KINDS: readonly {
  kind: TimelineGeneratedAudioKind;
  label: string;
}[] = [
  { kind: "music", label: "配乐" },
  { kind: "ambience", label: "环境声" },
  { kind: "sfx", label: "音效" },
];

export function defaultMusicTargetTrackId(
  musicTracks: readonly AudioTrack[] | undefined,
  initialTrackId?: string
): string {
  if (initialTrackId) return initialTrackId;
  if (musicTracks?.some(track => track.clips.length > 0)) {
    return NEW_MUSIC_TRACK_TARGET;
  }
  return musicTracks?.[0] ? audioTrackId(musicTracks[0]) : "music";
}

export function appendMusicPresetIntent(current: string, presetPrompt: string): string {
  const trimmed = current.trim();
  if (!trimmed) return presetPrompt.slice(0, 800);
  if (trimmed.includes(presetPrompt)) return trimmed;
  return `${trimmed}，${presetPrompt}`.slice(0, 800);
}

export const TIMELINE_AUDIO_SCOPE_OPTIONS: readonly {
  value: TimelineAudioGenerationScope;
  label: string;
  hint: string;
}[] = [
  { value: "shot", label: "当前镜头", hint: "只放在播放头所在镜头" },
  {
    value: "from-shot",
    label: "从这里到结尾",
    hint: "从当前镜头连续覆盖到故事结束",
  },
  { value: "story", label: "整个故事", hint: "从第一个镜头覆盖到最后" },
];

const COPY = {
  narration: {
    label: "旁白",
    description: "按字幕文字生成候选，采用后与字幕位置绑定。",
    placeholder: "",
  },
  music: {
    label: "音乐",
    description: "读取当前镜头的情绪、节拍和位置，生成无对白配乐。",
    placeholder: "例如：钢琴和很薄的弦乐，克制一点，不要煽情",
  },
  ambience: {
    label: "环境声",
    description: "读取当前镜头的场景和声音说明，生成可循环环境氛围。",
    placeholder: "例如：傍晚空房间，远处车流和轻微窗风，不要鸟叫",
  },
  sfx: {
    label: "音效",
    description: "围绕当前镜头动作生成一个干净、可准确落点的音效。",
    placeholder: "例如：木门轻轻合上，短促、近距离，不要混响",
  },
} as const;

export function timelineAudioCreationCopy(
  kind: TimelineAudioCreationRequest["kind"]
) {
  return COPY[kind];
}

function KindIcon({ kind }: { kind: TimelineAudioCreationRequest["kind"] }) {
  if (kind === "narration") return <Volume2 className="size-4" />;
  if (kind === "music") return <Music2 className="size-4" />;
  if (kind === "ambience") return <Wind className="size-4" />;
  return <Sparkles className="size-4" />;
}

function frameRange(startFrame: number, durationFrames: number): string {
  return `${(startFrame / 30).toFixed(1)}–${(
    (startFrame + durationFrames) /
    30
  ).toFixed(1)} 秒`;
}

export function TimelineAudioCreationDialog({
  request,
  cue,
  musicTracks,
  pending,
  error,
  onClose,
  onChangeKind,
  onAddEmptyMusicTrack,
  onGenerateNarration,
  onGenerateSceneAudio,
  onImport,
}: {
  request: TimelineAudioCreationRequest | null;
  cue: SubtitleCue | null;
  musicTracks?: readonly AudioTrack[];
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onChangeKind?: (kind: TimelineGeneratedAudioKind) => void;
  onAddEmptyMusicTrack?: () => Promise<void> | void;
  onGenerateNarration: (cueId: string) => Promise<boolean>;
  onGenerateSceneAudio: (input: {
    kind: TimelineGeneratedAudioKind;
    targetFrame: number;
    scope: TimelineAudioGenerationScope;
    trackId?: string;
    intent?: string;
    reviewQuote: (summary: string) => Promise<boolean>;
  }) => Promise<boolean>;
  onImport: (kind: TimelineGeneratedAudioKind, trackId?: string) => void;
}) {
  const _ui = useDesktopUiText();
  const [intent, setIntent] = useState("");
  const [scope, setScope] = useState<TimelineAudioGenerationScope>("shot");
  const [targetTrackId, setTargetTrackId] = useState<string>(NEW_MUSIC_TRACK_TARGET);
  const [quote, setQuote] = useState("");
  const answer = useRef<((accepted: boolean) => void) | null>(null);
  const activeRequest = useRef(request);

  useEffect(() => {
    activeRequest.current = request;
    setQuote("");
    setIntent(request && request.kind !== "narration" ? request.initialIntent?.slice(0, 800) ?? "" : "");
    setScope(request && request.kind !== "narration" ? request.initialScope ?? "shot" : "shot");
    if (request?.kind === "music") {
      setTargetTrackId(defaultMusicTargetTrackId(musicTracks, request.initialTrackId));
    }
    return () => {
      activeRequest.current = null;
      answer.current?.(false);
      answer.current = null;
    };
  }, [request]);

  if (!request) return null;
  const copy = timelineAudioCreationCopy(request.kind);
  const isNarration = request.kind === "narration";
  const isMusic = request.kind === "music";
  const resolvedTrackId = isMusic ? targetTrackId : undefined;
  const finishQuote = (accepted: boolean) => {
    answer.current?.(accepted);
    answer.current = null;
    setQuote("");
  };
  const submit = async () => {
    const generated = isNarration
      ? await onGenerateNarration(request.subtitleCueId)
      : await onGenerateSceneAudio({
          kind: request.kind,
          targetFrame: request.targetFrame,
          scope,
          ...(resolvedTrackId ? { trackId: resolvedTrackId } : {}),
          intent: intent.trim() || undefined,
          reviewQuote: summary => {
            if (activeRequest.current !== request || answer.current) return Promise.resolve(false);
            return new Promise(resolve => { answer.current = resolve; setQuote(summary); });
          },
        });
    if (generated && activeRequest.current === request) onClose();
  };

  return (
    <Dialog open onOpenChange={open => {
      if (!open && (!pending || quote)) { finishQuote(false); onClose(); }
    }}>
      <DialogContent
        data-testid="timeline-audio-creation-dialog"
        className="gap-0 overflow-hidden border-[color:var(--panel-border)] p-0 sm:max-w-[520px]"
      >
        <DialogHeader className="border-b border-border/70 bg-muted/25 px-5 py-4 pr-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] font-medium text-muted-foreground">
              <span className="flex size-7 items-center justify-center rounded-full border border-border bg-background text-foreground">
                <KindIcon kind={request.kind} />
              </span>
              {_ui("添加声音 ·")}{copy.label}
            </div>
            {!isNarration && onChangeKind ? (
              <div className="flex items-center gap-1 rounded-md border border-border/70 bg-background/80 p-0.5">
                {GENERATED_AUDIO_KINDS.map(item => (
                  <button
                    key={item.kind}
                    type="button"
                    disabled={pending}
                    aria-pressed={request.kind === item.kind}
                    data-testid={`timeline-audio-kind-tab-${item.kind}`}
                    onClick={() => onChangeKind(item.kind)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium transition disabled:opacity-40 ${
                      request.kind === item.kind
                        ? "bg-[var(--nayin-accent)] text-background"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {_ui(item.label)}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <DialogTitle className="pt-1 text-base">
            {isNarration ? _ui("让声音跟着字幕走") : _ui("为{0}生成{1}", [scope === "story" ? _ui("整个故事") : _ui("当前镜头"), copy.label])}
          </DialogTitle>
          <DialogDescription className="text-xs leading-5">
            {copy.description}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-5 py-4">
          {isNarration ? (
            cue ? (
              <div className="rounded-md border border-border bg-muted/20 p-3">
                <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-medium text-muted-foreground">
                  <span>{_ui("字幕内容")}</span>
                  <span>{frameRange(cue.startFrame, cue.durationFrames)}</span>
                </div>
                <p className="text-sm leading-6 text-foreground">{cue.text}</p>
                <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
                  {_ui("生成结果先成为候选；采用后，旁白入点和移动会与这条字幕保持绑定。")}</p>
              </div>
            ) : (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                {_ui("字幕已经变化，请重新选择一条字幕。")}</p>
            )
          ) : (
            <>
              <div className="flex items-start gap-3 rounded-md border border-border bg-muted/20 p-3">
                <Headphones className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="text-[11px] leading-5 text-muted-foreground">
                  <p className="font-medium text-foreground">{_ui("自动镜头范围")}</p>
                  <p>
                    {scope === "story" ? _ui("从第一镜配到片尾。查看报价后，可核对覆盖时长和算力。") : _ui("从当前播放头所在的镜头开始。查看报价后，可核对覆盖时长和算力。")}</p>
                </div>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-[11px] font-medium text-foreground">
                  {_ui("覆盖范围")}</legend>
                <div className="grid grid-cols-3 gap-2">
                  {TIMELINE_AUDIO_SCOPE_OPTIONS.map(option => (
                    <button
                      key={option.value}
                      type="button"
                      disabled={pending}
                      aria-pressed={scope === option.value}
                      data-testid={`timeline-audio-scope-${option.value}`}
                      onClick={() => setScope(option.value)}
                      className={`min-h-16 rounded-md border px-2 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 ${
                        scope === option.value
                          ? "border-[var(--nayin-accent)] bg-[color-mix(in_srgb,var(--nayin-accent)_10%,transparent)]"
                          : "border-border bg-background hover:bg-muted/40"
                      }`}
                    >
                      <span className="block text-[11px] font-medium text-foreground">
                        {option.label}
                      </span>
                      <span className="mt-0.5 block text-[9px] leading-4 text-muted-foreground">
                        {option.hint}
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>
              {isMusic ? (
                <fieldset className="space-y-1.5">
                  <legend className="text-[11px] font-medium text-foreground">
                    {_ui("放入轨道")}
                  </legend>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={pending}
                      aria-pressed={targetTrackId === NEW_MUSIC_TRACK_TARGET}
                      data-testid={`timeline-audio-target-track-${NEW_MUSIC_TRACK_TARGET}`}
                      onClick={() => setTargetTrackId(NEW_MUSIC_TRACK_TARGET)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-40 ${
                        targetTrackId === NEW_MUSIC_TRACK_TARGET
                          ? "border-[var(--nayin-accent)] bg-[color-mix(in_srgb,var(--nayin-accent)_10%,transparent)] text-[var(--nayin-accent)]"
                          : "border-border bg-background text-foreground hover:bg-muted/40"
                      }`}
                    >
                      {_ui("叠加新音乐轨（丰富层次）")}
                    </button>
                    {(musicTracks ?? []).map((track, idx) => {
                      const id = audioTrackId(track);
                      const baseLabel = track.label ?? (idx === 0 ? "主音乐轨" : `音乐 ${idx + 1}`);
                      const suffix = track.clips.length > 0 ? `（已有 ${track.clips.length} 段）` : "";
                      const selected = targetTrackId === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          disabled={pending}
                          aria-pressed={selected}
                          data-testid={`timeline-audio-target-track-${id}`}
                          onClick={() => setTargetTrackId(id)}
                          className={`rounded-md border px-2.5 py-1 text-[11px] transition disabled:opacity-40 ${
                            selected
                              ? "border-[var(--nayin-accent)] bg-[color-mix(in_srgb,var(--nayin-accent)_10%,transparent)] font-medium text-[var(--nayin-accent)]"
                              : "border-border bg-background text-foreground hover:bg-muted/40"
                          }`}
                        >
                          {_ui(baseLabel)}{suffix}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              ) : null}
              <label className="block space-y-1.5">
                <span className="text-[11px] font-medium text-foreground">
                  {_ui("这段声音希望是什么感觉？")}</span>
                {isMusic ? (
                  <div className="flex flex-wrap items-center gap-1.5 pb-1">
                    <span className="text-[10px] text-muted-foreground">{_ui("层次灵感")}</span>
                    {MUSIC_LAYER_PRESETS.map(preset => (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={pending}
                        data-testid={`timeline-audio-music-preset-${preset.id}`}
                        onClick={() => setIntent(prev => appendMusicPresetIntent(prev, preset.prompt))}
                        className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] text-foreground transition hover:border-[var(--nayin-accent)] hover:text-[var(--nayin-accent)] disabled:opacity-40"
                      >
                        {_ui(preset.label)}
                      </button>
                    ))}
                  </div>
                ) : null}
                <Textarea
                  autoFocus
                  value={intent}
                  maxLength={800}
                  disabled={pending}
                  data-testid="timeline-audio-generation-intent"
                  onChange={event => setIntent(event.target.value)}
                  placeholder={copy.placeholder}
                  className="min-h-24 resize-none text-xs leading-5"
                />
                <span className="block text-right text-[9px] text-muted-foreground">
                  {intent.length}{_ui("/800 · 留空则完全按镜头已有情绪生成")}</span>
              </label>
            </>
          )}

          {error ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive"
            >
              {error}
            </p>
          ) : null}
          {quote && <p role="status" className="whitespace-pre-line rounded-md border p-3 text-sm">{quote}</p>}
        </div>

        <DialogFooter className="border-t border-border/70 bg-muted/15 px-5 py-3">
          {!isNarration ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => onImport(request.kind, resolvedTrackId)}
            >
              {_ui("导入本地文件")}</Button>
          ) : null}
          {isMusic && onAddEmptyMusicTrack ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              data-testid="timeline-audio-add-empty-track"
              onClick={() => {
                void Promise.resolve(onAddEmptyMusicTrack()).then(() => onClose());
              }}
            >
              {_ui("+ 空音乐轨")}</Button>
          ) : null}
          <div className="flex-1" />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending && !quote}
            onClick={() => { finishQuote(false); onClose(); }}
          >
            {_ui("取消")}</Button>
          <Button
            type="button"
            size="sm"
            disabled={(pending && !quote) || (isNarration && !cue)}
            data-testid="timeline-audio-generation-submit"
            onClick={() => quote ? finishQuote(true) : void submit()}
          >
            {quote ? _ui("确认报价并生成") : pending ? _ui("正在处理…") : isNarration ? _ui("生成{0}", [copy.label]) : _ui("查看报价")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
