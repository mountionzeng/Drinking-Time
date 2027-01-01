import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { trpc } from "@/lib/trpc";
import { useEffect, useRef, useState } from "react";
import { Film, Loader2, Music2, Sparkles, Volume2, Wind } from "lucide-react";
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
  formatTimelineSecond,
  type TimelineAudioGenerationScope,
} from "@shared/timelineAudioEditScope";
import {
  NEW_MUSIC_TRACK_TARGET,
  REPLACE_MUSIC_TRACK_TARGET,
  audioTrackId,
  type AudioTrack,
} from "@shared/timelineAudioModel";
import type { SubtitleCue } from "@shared/timelineSubtitleModel";
import type { TimelineGeneratedAudioKind } from "./useTimelineMediaController";

export type { TimelineAudioGenerationScope };

export type TimelineAudioCreationRequest =
  | { kind: "narration"; subtitleCueId: string; targetFrame: number }
  | {
      kind: TimelineGeneratedAudioKind;
      targetFrame: number;
      initialIntent?: string;
      initialScope?: TimelineAudioGenerationScope;
      initialTrackId?: string;
      initialWindowDurationFrames?: number;
      initialReplaceClipId?: string;
      initialScopeReason?: string;
    };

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
    return REPLACE_MUSIC_TRACK_TARGET;
  }
  return musicTracks?.[0] ? audioTrackId(musicTracks[0]) : "music";
}

export const TIMELINE_AUDIO_SCOPE_OPTIONS: readonly {
  value: TimelineAudioGenerationScope;
  label: string;
  hint: string;
}[] = [
  { value: "shot", label: "当前镜头", hint: "仅覆盖播放头所在镜头" },
  { value: "from-shot", label: "从这里到结尾", hint: "连续覆盖至故事结尾" },
  { value: "story", label: "整个故事", hint: "从第一镜覆盖到片尾" },
];

const COPY = {
  narration: {
    label: "旁白",
    description: "按字幕文字生成候选，采用后与字幕位置绑定。",
    placeholder: "",
  },
  music: {
    label: "音乐",
    description: "结合整片调性、情绪起伏与现有音轨层次，先整理方案再报价生成。",
    placeholder:
      "可以先写一句想法，再点右上角「AI 帮我整理方案」结合全片调性生成完整方案，或直接编辑方案后查看报价",
  },
  ambience: {
    label: "环境声",
    description: "读取整片与当前镜头场景，生成可循环环境氛围。",
    placeholder: "例如：傍晚空房间，远处车流和轻微窗风；也可先点「AI 帮我整理方案」",
  },
  sfx: {
    label: "音效",
    description: "围绕当前镜头动作生成一个干净、可准确落点的音效。",
    placeholder: "例如：木门轻轻合上，短促、近距离；也可先点「AI 帮我整理方案」",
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

type PlanState = {
  source: "llm" | "deterministic";
  filmToneSummary: string;
  currentLayerDiagnosis: string;
  scopeSummary: string;
  recommendedTrackTarget: string;
  sections: Array<{ timeRange: string; stage: string; arrangement: string }>;
  planPrompt: string;
  avoid: string;
  compiledPromptPreview: string;
};

export function TimelineAudioCreationDialog({
  storyId,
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
  storyId?: number | null;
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
    windowDurationFrames?: number;
    replaceClipId?: string;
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
  const [trackOverridden, setTrackOverridden] = useState(false);
  const [plan, setPlan] = useState<PlanState | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [quote, setQuote] = useState("");
  const answer = useRef<((accepted: boolean) => void) | null>(null);
  const activeRequest = useRef(request);

  const isNarration = request?.kind === "narration";
  const isMusic = request?.kind === "music";
  const hasStoryContext = Boolean(storyId && request && !isNarration);
  const hasClipOption = Boolean(
    request &&
      !isNarration &&
      (request.initialScope === "clip" ||
        request.initialReplaceClipId ||
        request.initialWindowDurationFrames !== undefined)
  );
  const clipWindowFrames =
    request && !isNarration ? request.initialWindowDurationFrames : undefined;
  const clipReplaceId =
    request && !isNarration ? request.initialReplaceClipId : undefined;
  const activeClipWindowFrames =
    scope === "clip" ? clipWindowFrames ?? 60 : undefined;
  const activeReplaceClipId = scope === "clip" ? clipReplaceId : undefined;

  const overviewQuery = trpc.timelineMedia.sceneAudioContext.useQuery(
    {
      storyId: storyId ?? 0,
      kind: request && !isNarration ? request.kind : "music",
      targetFrame: request?.targetFrame ?? 0,
      scope,
      ...(activeClipWindowFrames !== undefined
        ? { windowDurationFrames: activeClipWindowFrames }
        : {}),
    },
    { enabled: hasStoryContext, retry: false }
  );
  const planMut = trpc.timelineMedia.planSceneAudio.useMutation({ retry: false });

  useEffect(() => {
    activeRequest.current = request;
    setQuote("");
    setPlan(null);
    setPlanError(null);
    setTrackOverridden(false);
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
  const resolvedTrackId = isMusic
    ? targetTrackId
    : !isNarration && request.initialTrackId
      ? request.initialTrackId
      : undefined;
  const planning = planMut.isPending;
  const finishQuote = (accepted: boolean) => {
    answer.current?.(accepted);
    answer.current = null;
    setQuote("");
  };

  const handleOrganizePlan = async () => {
    if (!storyId || isNarration || planning || pending) return;
    setPlanError(null);
    const currentReq = request;
    try {
      const result = await planMut.mutateAsync({
        storyId,
        kind: currentReq.kind,
        targetFrame: currentReq.targetFrame,
        scope,
        ...(activeClipWindowFrames !== undefined
          ? { windowDurationFrames: activeClipWindowFrames }
          : {}),
        ...(resolvedTrackId ? { targetTrackId: resolvedTrackId } : {}),
        userIdea: intent.trim() || undefined,
      });
      if (activeRequest.current !== currentReq) return;
      setPlan(result);
      setIntent(result.planPrompt.slice(0, 800));
      if (isMusic && !trackOverridden && result.recommendedTrackTarget) {
        setTargetTrackId(result.recommendedTrackTarget);
      }
    } catch (err) {
      if (activeRequest.current !== currentReq) return;
      setPlanError(err instanceof Error ? err.message : _ui("整理方案失败，请重试"));
    }
  };

  const submit = async () => {
    const generated = isNarration
      ? await onGenerateNarration(request.subtitleCueId)
      : await onGenerateSceneAudio({
          kind: request.kind,
          targetFrame: request.targetFrame,
          scope,
          ...(activeClipWindowFrames !== undefined
            ? { windowDurationFrames: activeClipWindowFrames }
            : {}),
          ...(activeReplaceClipId ? { replaceClipId: activeReplaceClipId } : {}),
          ...(resolvedTrackId ? { trackId: resolvedTrackId } : {}),
          intent: intent.trim() || undefined,
          reviewQuote: summary => {
            if (activeRequest.current !== request || answer.current) return Promise.resolve(false);
            return new Promise(resolve => { answer.current = resolve; setQuote(summary); });
          },
        });
    if (generated && activeRequest.current === request) onClose();
  };

  const overview = overviewQuery.data;

  return (
    <Dialog open onOpenChange={open => {
      if (!open && (!pending || quote)) { finishQuote(false); onClose(); }
    }}>
      <DialogContent
        data-testid="timeline-audio-creation-dialog"
        className={`flex max-h-[88vh] flex-col gap-0 overflow-hidden border-[color:var(--panel-border)] p-0 ${
          isNarration ? "sm:max-w-[520px]" : "sm:max-w-[780px]"
        }`}
      >
        <DialogHeader className="shrink-0 border-b border-border/70 bg-muted/25 px-5 py-3.5 pr-12">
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
                    disabled={pending || planning}
                    aria-pressed={request.kind === item.kind}
                    data-testid={`timeline-audio-kind-tab-${item.kind}`}
                    onClick={() => onChangeKind(item.kind)}
                    className={`rounded px-2.5 py-0.5 text-[11px] font-medium transition disabled:opacity-40 ${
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
            {isNarration
              ? _ui("让声音跟着字幕走")
              : _ui("为{0}整理并生成{1}", [
                  scope === "clip"
                    ? clipReplaceId
                      ? _ui("当前片段")
                      : _ui("当前点位")
                    : scope === "story"
                      ? _ui("整个故事")
                      : scope === "from-shot"
                        ? _ui("当前至片尾")
                        : _ui("当前镜头"),
                  copy.label,
                ])}
          </DialogTitle>
          <DialogDescription className="text-xs leading-5">
            {copy.description}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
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
            <div className="grid grid-cols-1 gap-5 md:grid-cols-[280px_minmax(0,1fr)]">
              {/* Left: whole-film tone, scope, target track */}
              <div className="space-y-4">
                <section
                  data-testid="timeline-audio-film-context"
                  className="space-y-2 rounded-lg border border-border/80 bg-muted/20 p-3 text-[11px] leading-5"
                >
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <Film className="size-3.5 text-[var(--nayin-accent)]" />
                    {_ui("影片调性参考")}
                  </div>
                  {overviewQuery.isLoading ? (
                    <p className="text-muted-foreground">{_ui("正在读取整片调性与现有音轨…")}</p>
                  ) : overview ? (
                    <div className="space-y-1.5 text-muted-foreground">
                      <p className="font-medium text-foreground">
                        《{overview.storyTitle}》
                        {overview.artStyle ? ` · ${overview.artStyle}` : ""}
                      </p>
                      <p>
                        <span className="text-foreground/80">{_ui("范围：")}</span>
                        {overview.scopeLabel}（{overview.durationSec.toFixed(1)}s）
                      </p>
                      <p>
                        <span className="text-foreground/80">{_ui("调性：")}</span>
                        {overview.filmTone}
                      </p>
                      <p>
                        <span className="text-foreground/80">{_ui("现有配乐：")}</span>
                        {overview.existingMusicSummary}
                      </p>
                      {overview.dialogueExcerpt ? (
                        <p className="line-clamp-4">
                          <span className="text-foreground/80">{_ui("文字与旁白依据：")}</span>
                          {overview.dialogueExcerpt}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-muted-foreground">
                      {_ui("将结合当前故事与播放头所在镜头情绪整理声音方案。")}
                    </p>
                  )}
                </section>

                <fieldset className="space-y-1.5">
                  <legend className="text-[11px] font-medium text-foreground">
                    {_ui("覆盖范围")}
                  </legend>
                  {!isNarration && request.initialScopeReason ? (
                    <p
                      data-testid="timeline-audio-auto-scope-reason"
                      className="rounded-md border border-[var(--nayin-accent)]/35 bg-[color-mix(in_srgb,var(--nayin-accent)_7%,transparent)] px-2.5 py-1.5 text-[10px] leading-4 text-foreground"
                    >
                      {request.initialScopeReason}
                      {_ui("，可随时切换")}
                    </p>
                  ) : null}
                  <div className="flex flex-col gap-1.5">
                    {hasClipOption ? (
                      <button
                        type="button"
                        disabled={pending || planning}
                        aria-pressed={scope === "clip"}
                        data-testid="timeline-audio-scope-clip"
                        onClick={() => setScope("clip")}
                        className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left transition disabled:opacity-40 ${
                          scope === "clip"
                            ? "border-[var(--nayin-accent)] bg-[color-mix(in_srgb,var(--nayin-accent)_10%,transparent)]"
                            : "border-border bg-background hover:bg-muted/40"
                        }`}
                      >
                        <span className="text-[11px] font-medium text-foreground">
                          {clipReplaceId
                            ? _ui("当前片段（原位替换）")
                            : _ui("当前点位（局部插入）")}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {formatTimelineSecond(request.targetFrame)} · {((clipWindowFrames ?? 60) / 30).toFixed(1)}s
                        </span>
                      </button>
                    ) : null}
                    {TIMELINE_AUDIO_SCOPE_OPTIONS.map(option => (
                      <button
                        key={option.value}
                        type="button"
                        disabled={pending || planning}
                        aria-pressed={scope === option.value}
                        data-testid={`timeline-audio-scope-${option.value}`}
                        onClick={() => setScope(option.value)}
                        className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left transition disabled:opacity-40 ${
                          scope === option.value
                            ? "border-[var(--nayin-accent)] bg-[color-mix(in_srgb,var(--nayin-accent)_10%,transparent)]"
                            : "border-border bg-background hover:bg-muted/40"
                        }`}
                      >
                        <span className="text-[11px] font-medium text-foreground">
                          {_ui(option.label)}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {_ui(option.hint)}
                        </span>
                      </button>
                    ))}
                  </div>
                </fieldset>

                {isMusic ? (
                  <fieldset className="space-y-1.5">
                    <legend className="text-[11px] font-medium text-foreground">
                      {_ui("写入方式")}
                    </legend>
                    <div className="flex flex-col gap-1.5">
                      {musicTracks?.some(track => track.clips.length > 0) ? (
                        <button
                          type="button"
                          disabled={pending || planning}
                          aria-pressed={targetTrackId === REPLACE_MUSIC_TRACK_TARGET}
                          data-testid={`timeline-audio-target-track-${REPLACE_MUSIC_TRACK_TARGET}`}
                          onClick={() => {
                            setTrackOverridden(true);
                            setTargetTrackId(REPLACE_MUSIC_TRACK_TARGET);
                          }}
                          className={`rounded-md border px-2.5 py-1.5 text-left text-[11px] font-medium transition disabled:opacity-40 ${
                            targetTrackId === REPLACE_MUSIC_TRACK_TARGET
                              ? "border-[var(--nayin-accent)] bg-[color-mix(in_srgb,var(--nayin-accent)_10%,transparent)] text-[var(--nayin-accent)]"
                              : "border-border bg-background text-foreground hover:bg-muted/40"
                          }`}
                        >
                          {_ui("替换现有音乐轨（清空旧配乐）")}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={pending || planning}
                        aria-pressed={targetTrackId === NEW_MUSIC_TRACK_TARGET}
                        data-testid={`timeline-audio-target-track-${NEW_MUSIC_TRACK_TARGET}`}
                        onClick={() => {
                          setTrackOverridden(true);
                          setTargetTrackId(NEW_MUSIC_TRACK_TARGET);
                        }}
                        className={`rounded-md border px-2.5 py-1.5 text-left text-[11px] transition disabled:opacity-40 ${
                          targetTrackId === NEW_MUSIC_TRACK_TARGET
                            ? "border-[var(--nayin-accent)] bg-[color-mix(in_srgb,var(--nayin-accent)_10%,transparent)] font-medium text-[var(--nayin-accent)]"
                            : "border-border bg-background text-foreground hover:bg-muted/40"
                        }`}
                      >
                        {_ui("叠加新音乐轨（保留旧配乐）")}
                      </button>
                      {(musicTracks ?? []).map((track, idx) => {
                        const id = audioTrackId(track);
                        const baseLabel = track.label ?? (idx === 0 ? "主音乐轨" : `音乐 ${idx + 1}`);
                        const suffix = track.clips.length > 0 ? `（追加，已有 ${track.clips.length} 段）` : "";
                        const selected = targetTrackId === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            disabled={pending || planning}
                            aria-pressed={selected}
                            data-testid={`timeline-audio-target-track-${id}`}
                            onClick={() => {
                              setTrackOverridden(true);
                              setTargetTrackId(id);
                            }}
                            className={`rounded-md border px-2.5 py-1.5 text-left text-[11px] transition disabled:opacity-40 ${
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
              </div>

              {/* Right: AI plan organizer + editable prompt */}
              <div className="flex min-w-0 flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    {_ui("方案与描述")}
                  </span>
                  <button
                    type="button"
                    disabled={!storyId || pending || planning}
                    data-testid="timeline-audio-ai-plan-btn"
                    onClick={() => void handleOrganizePlan()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nayin-accent)]/50 bg-[color-mix(in_srgb,var(--nayin-accent)_8%,transparent)] px-3 py-1 text-[11px] font-medium text-[var(--nayin-accent)] transition hover:bg-[color-mix(in_srgb,var(--nayin-accent)_15%,transparent)] disabled:opacity-40"
                  >
                    {planning ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Sparkles className="size-3" />
                    )}
                    {planning ? _ui("正在整理方案…") : _ui("AI 帮我整理方案")}
                  </button>
                </div>

                {plan ? (
                  <section
                    data-testid="timeline-audio-ai-plan-card"
                    className="space-y-2 rounded-lg border border-[var(--nayin-accent)]/35 bg-[color-mix(in_srgb,var(--nayin-accent)_5%,transparent)] p-3 text-[11px] leading-5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        {_ui("已整理配乐方案")}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {plan.source === "llm" ? _ui("AI 结合全片调性整理") : _ui("按影片基线整理")}
                      </span>
                    </div>
                    <p className="text-muted-foreground">
                      <span className="font-medium text-foreground">{_ui("整片调性：")}</span>
                      {plan.filmToneSummary}
                    </p>
                    <p className="text-muted-foreground">
                      <span className="font-medium text-foreground">{_ui("层次建议：")}</span>
                      {plan.currentLayerDiagnosis}
                    </p>
                    {plan.sections.length > 0 ? (
                      <div className="space-y-1 border-t border-border/50 pt-1.5">
                        {plan.sections.map((section, idx) => (
                          <div key={`${section.timeRange}-${idx}`} className="flex gap-2">
                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                              {section.timeRange} · {section.stage}
                            </span>
                            <span className="text-foreground">{section.arrangement}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {plan.avoid ? (
                      <p className="text-[10px] text-muted-foreground">
                        <span className="font-medium text-foreground/80">{_ui("避免：")}</span>
                        {plan.avoid}
                      </p>
                    ) : null}
                  </section>
                ) : null}

                {planError ? (
                  <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-1.5 text-[11px] text-destructive">
                    {planError}
                  </p>
                ) : null}

                <label className="block space-y-1.5">
                  <Textarea
                    autoFocus
                    value={intent}
                    maxLength={800}
                    disabled={pending || planning}
                    data-testid="timeline-audio-generation-intent"
                    onChange={event => setIntent(event.target.value)}
                    placeholder={copy.placeholder}
                    className="min-h-36 resize-y text-xs leading-5"
                  />
                  <span className="block text-right text-[10px] text-muted-foreground">
                    {intent.length}{_ui("/800 · 可直接修改方案后查看报价")}
                  </span>
                </label>

                {plan?.compiledPromptPreview ? (
                  <details className="text-[11px] text-muted-foreground">
                    <summary className="cursor-pointer hover:text-foreground">
                      {_ui("查看底层提示词")}
                    </summary>
                    <pre className="mt-1.5 max-h-28 overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-muted/20 p-2 font-mono text-[10px] leading-4 text-foreground">
                      {plan.compiledPromptPreview}
                    </pre>
                  </details>
                ) : null}
              </div>
            </div>
          )}

          {error ? (
            <p
              role="alert"
              className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive"
            >
              {error}
            </p>
          ) : null}
          {quote ? (
            <p role="status" className="mt-3 whitespace-pre-line rounded-md border p-3 text-sm">
              {quote}
            </p>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 border-t border-border/70 bg-muted/15 px-5 py-3">
          {!isNarration ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending || planning}
              onClick={() => onImport(request.kind, resolvedTrackId)}
            >
              {_ui("导入本地文件")}
            </Button>
          ) : null}
          {isMusic && onAddEmptyMusicTrack ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending || planning}
              data-testid="timeline-audio-add-empty-track"
              onClick={() => {
                void Promise.resolve(onAddEmptyMusicTrack()).then(() => onClose());
              }}
            >
              {_ui("+ 空音乐轨")}
            </Button>
          ) : null}
          <div className="flex-1" />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending && !quote}
            onClick={() => { finishQuote(false); onClose(); }}
          >
            {_ui("取消")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={(pending && !quote) || planning || (isNarration && !cue)}
            data-testid="timeline-audio-generation-submit"
            onClick={() => (quote ? finishQuote(true) : void submit())}
          >
            {quote
              ? _ui("确认报价并生成")
              : pending
                ? _ui("正在处理…")
                : isNarration
                  ? _ui("生成{0}", [copy.label])
                  : _ui("查看报价")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
