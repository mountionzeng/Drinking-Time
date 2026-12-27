import { useCallback, useEffect, useState, type ReactNode } from "react";
import { trpc } from "@/lib/trpc";
import { executeNarrationCandidateGeneration } from "@/lib/narrationCandidateClient";
import {
  createDialogueHookPipeline,
  distributeDialogueAcrossCues,
  editProposalText,
  evaluateTimelineAlignment,
  extractBookShotTarget,
  selectProposalOption,
  updateHookStep,
  withDraftProposals,
  type DialogueHookPipelineState,
  type DialogueRewriteFocus,
  type NarrationQuoteItem,
} from "./dialogueHookPipeline";
import { DialogueHookTodoCard } from "./views/DialogueHookTodoCard";

export type DialogueConversationTurn = {
  role: "user" | "assistant";
  content: string;
};

export function useDialogueHookPipeline(input: {
  storyId: number | null;
  onSynced?: () => Promise<void> | void;
}) {
  const { storyId, onSynced } = input;
  const [state, setState] = useState<DialogueHookPipelineState | null>(null);
  const [busy, setBusy] = useState(false);
  const storageKey = storyId && storyId > 0 ? `dt:dialogue-hook:${storyId}` : null;

  const utils = trpc.useUtils();
  const proposeMut = trpc.storyAgent.proposeWholeFilmDialogue.useMutation();
  const updateShotMut = trpc.storyAgent.updateStoryShotFields.useMutation();
  const editSubtitleMut = trpc.timelineMedia.editSubtitleText.useMutation();
  const deleteSubtitleMut = trpc.timelineMedia.deleteSubtitleCue.useMutation();
  const syncSubtitlesMut = trpc.timelineMedia.syncSubtitlesFromSource.useMutation();
  const quoteSoundMut = trpc.bookMedia.quoteShotSound.useMutation();
  const quoteNarrationMut = trpc.timelineMedia.quoteNarration.useMutation();
  const quoteWholeFilmNarrationMut =
    trpc.timelineMedia.quoteWholeFilmNarration.useMutation();
  const genWholeFilmNarrationMut =
    trpc.timelineMedia.generateWholeFilmNarration.useMutation();
  const genNarrationMut = trpc.timelineMedia.generateNarrationCandidate.useMutation();
  const placeSoundMut = trpc.bookMedia.placeShotSound.useMutation();
  const adoptNarrationMut = trpc.timelineMedia.adoptNarrationCandidate.useMutation();

  useEffect(() => {
    setBusy(false);
    if (!storageKey) {
      setState(null);
      return;
    }
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) {
        setState(null);
        return;
      }
      const parsed = JSON.parse(raw) as DialogueHookPipelineState;
      if (parsed && typeof parsed.id === "string" && Array.isArray(parsed.steps)) {
        setState(parsed);
        return;
      }
    } catch {
      // ignore corrupted draft
    }
    setState(null);
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey) return;
    if (!state) {
      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // ignore storage error
      }
      return;
    }
    if (state.steps.some(s => s.status === "in_progress")) return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // ignore quota error
    }
  }, [storageKey, state]);

  const runMediaCheck = useCallback(
    async (current: DialogueHookPipelineState, activeStoryId: number) => {
      setState(
        updateHookStep(current, "media_check", {
          status: "in_progress",
          detail: "正在核对各镜画面时长、新旁白与配乐对齐状态…",
        })
      );
      const mat = await utils.storyAgent.storyMaterialState.fetch({
        storyId: activeStoryId,
      });
      const items = mat?.timeline?.items ?? [];
      const audioState = mat?.timeline?.extensions?.audioTracks as
        | {
            tracks?: Array<{
              kind?: string;
              clips?: Array<{
                timelineStartFrame: number;
                durationFrames: number;
              }>;
            }>;
          }
        | undefined;
      const tracks = audioState?.tracks ?? [];
      const narrationClips =
        tracks.find(t => t.kind === "narration")?.clips ?? [];
      const musicClips = tracks.find(t => t.kind === "music")?.clips ?? [];
      const subtitleState = mat?.timeline?.extensions?.subtitleTracks as
        | {
            tracks?: Array<{
              cues?: Array<{
                startFrame: number;
                provenance?: { kind?: string; stableShotId?: string };
              }>;
            }>;
          }
        | undefined;
      const subtitleCues = subtitleState?.tracks?.[0]?.cues ?? [];
      const shotVisualIds = new Set<string>();
      for (const sm of mat?.shots ?? []) {
        const hasVid = Boolean(sm.videoTakes?.length);
        const hasImg = Boolean(sm.imageVersions?.length);
        if (hasVid || hasImg) shotVisualIds.add(sm.stableShotId);
      }
      const titleById = new Map(
        current.proposals.map(p => [p.stableShotId, p.title])
      );
      const rows = evaluateTimelineAlignment({
        items,
        shotVisualIds,
        subtitleCues,
        narrationClips,
        musicClips,
        titleById,
      });

      const blankCount = rows.filter(r => r.visualStatus === "blank").length;
      const misalignedCount = rows.filter(
        r => r.visualStatus === "misaligned"
      ).length;
      const attentionCount = rows.filter(
        r => r.status === "needs_attention"
      ).length;
      setState(prev =>
        prev
          ? {
              ...updateHookStep(prev, "media_check", {
                status: blankCount > 0 || misalignedCount > 0 ? "awaiting_confirm" : "done",
                detail:
                  blankCount > 0
                    ? `发现 ${blankCount} 处画面空白（可保留），是否需要补上画面？`
                    : misalignedCount > 0
                      ? `发现 ${misalignedCount} 镜画面与字幕/旁白错位，建议重新对齐`
                      : attentionCount
                        ? `已核对 ${rows.length} 镜，其中 ${attentionCount} 镜建议微调配乐或时长`
                        : `已核对 ${rows.length} 镜，V1 画面、C1 字幕、A1 旁白与 A2 配乐全部对齐`,
              }),
              mediaAlignment: rows,
            }
          : null
      );
    },
    [utils]
  );

  const runPropose = useCallback(
    async (
      baseState: DialogueHookPipelineState,
      instruction: string,
      focus?: DialogueRewriteFocus,
      conversationContext?: DialogueConversationTurn[]
    ) => {
      if (!storyId || storyId <= 0) return false;
      setState(baseState);
      setBusy(true);
      try {
        const res = await proposeMut.mutateAsync({
          storyId,
          instruction,
          ...(focus ? { focus } : {}),
          ...(conversationContext?.length ? { conversationContext } : {}),
        });
        setState(
          withDraftProposals(baseState, res.summary, res.proposals, {
            diagnosis: res.diagnosis,
            locationReason: res.locationReason,
            scope: res.scope,
            focusShotIds: res.focusShotIds,
            options: res.options,
          })
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "梳理台词失败";
        setState({
          ...updateHookStep(baseState, "draft", { status: "error", detail: msg }),
          error: msg,
        });
        return true;
      } finally {
        setBusy(false);
      }
    },
    [storyId, proposeMut]
  );

  const start = useCallback(
    async (
      instruction: string,
      focus?: DialogueRewriteFocus,
      conversationContext?: DialogueConversationTurn[]
    ) => {
      if (!storyId || storyId <= 0) return false;
      const initial = createDialogueHookPipeline(instruction, undefined, focus);
      return runPropose(initial, instruction, focus, conversationContext);
    },
    [storyId, runPropose]
  );

  const refine = useCallback(
    async (
      followUpInstruction: string,
      focus?: DialogueRewriteFocus,
      conversationContext?: DialogueConversationTurn[]
    ) => {
      if (!storyId || storyId <= 0 || !state) return false;
      const nextHistory = [...(state.history ?? [state.instruction]), followUpInstruction].slice(-4);
      const mergedInstruction = nextHistory.join("；补充要求：");
      const nextFocus = state.focus ?? focus;
      const nextBase: DialogueHookPipelineState = {
        ...updateHookStep(state, "draft", {
          status: "in_progress",
          detail: "正在按你的新想法重新诊断并生成方案…",
        }),
        instruction: mergedInstruction,
        focus: nextFocus,
        history: nextHistory,
        error: undefined,
      };
      return runPropose(nextBase, mergedInstruction, nextFocus, conversationContext);
    },
    [storyId, state, runPropose]
  );

  const quoteSingleNarrationItem = useCallback(
    async (
      targetStoryId: number,
      draft: Omit<NarrationQuoteItem, "estimatedCny" | "quoteToken" | "expiresAt">
    ): Promise<NarrationQuoteItem> => {
      if (draft.mode === "book-shot" && draft.chapterId != null && draft.moduleId) {
        const q = await quoteSoundMut.mutateAsync({
          storyId: targetStoryId,
          chapterId: draft.chapterId,
          moduleId: draft.moduleId,
          kind: "narration",
          edits: {
            spokenText: draft.spokenText,
            startFrame: draft.startFrame,
            endFrame: draft.endFrame,
            voice: "male",
            speed: 1,
          },
        });
        return {
          ...draft,
          estimatedCny: Number(q.estimatedCny ?? 0),
          quoteToken: q.quoteToken,
          subtitleCueId: q.subtitleCueId,
          expiresAt: q.expiresAt,
        };
      }
      const q = await quoteNarrationMut.mutateAsync({
        storyId: targetStoryId,
        subtitleCueId: draft.subtitleCueId,
      });
      return {
        ...draft,
        estimatedCny: Number(q.estimatedCny ?? 0),
        quoteToken: q.quoteToken,
        subtitleCueId: draft.subtitleCueId,
        expectedTextRevision: q.textRevision,
        expiresAt: q.expiresAt,
      };
    },
    [quoteSoundMut, quoteNarrationMut]
  );

  const confirmDialogue = useCallback(async () => {
    if (!storyId || !state) return;
    setBusy(true);
    let working = updateHookStep(state, "draft", {
      status: "done",
      detail: `已确认 ${state.proposals.filter(p => p.changed).length || state.proposals.length} 镜台词`,
    });
    working = updateHookStep(working, "apply_dialogue", {
      status: "in_progress",
      detail: "正在写入各镜台词…",
    });
    setState({ ...working, error: undefined });

    try {
      const targetRows = working.proposals.filter(p => p.newDialogue.trim());
      let updatedCount = 0;
      for (const row of targetRows) {
        if (!row.changed) continue;
        const r = await updateShotMut.mutateAsync({
          storyId,
          stableShotId: row.stableShotId,
          patch: { dialogue: row.newDialogue.trim() },
        });
        if (r.status === "error") throw new Error(r.error);
        updatedCount++;
      }

      working = updateHookStep(working, "apply_dialogue", {
        status: "done",
        detail: `已写入 ${updatedCount} 镜新台词`,
      });
      working = updateHookStep(working, "sync_subtitles", {
        status: "in_progress",
        detail: "正在同步剪辑栏 C1 字幕…",
      });
      setState(working);

      // Sync C1 subtitles belonging to changed shots
      const mat = await utils.storyAgent.storyMaterialState.fetch({ storyId });
      const subtitleState = mat?.timeline?.extensions?.subtitleTracks as
        | {
            tracks?: Array<{
              cues?: Array<{
                id: string;
                startFrame: number;
                textRevision: number;
                provenance?: { kind?: string; stableShotId?: string };
              }>;
            }>;
          }
        | undefined;
      const c1 = subtitleState?.tracks?.[0]?.cues ?? [];
      const epoch = `hook_sub_${Date.now()}`;
      let syncedCues = 0;
      let removedCues = 0;
      let missingCueShots = 0;
      const primaryCueByShotId = new Map<string, { id: string; textRevision: number }>();

      for (const row of working.proposals) {
        if (!row.changed) continue;
        const shotCues = c1
          .filter(
            c =>
              c.provenance?.kind === "shot-dialogue" &&
              c.provenance.stableShotId === row.stableShotId
          )
          .sort((a, b) => a.startFrame - b.startFrame);
        if (!shotCues.length) {
          missingCueShots += 1;
          continue;
        }
        const slices = distributeDialogueAcrossCues(row.newDialogue.trim(), shotCues.length);
        for (let ci = 0; ci < shotCues.length; ci += 1) {
          const cue = shotCues[ci];
          const text = slices[ci] ?? "";
          if (!text) {
            await deleteSubtitleMut.mutateAsync({
              storyId,
              operation: {
                editorSessionEpoch: epoch,
                operationId: `sub_del_${row.shotNo}_${ci}`,
              },
              cueId: cue.id,
            });
            removedCues += 1;
            continue;
          }
          await editSubtitleMut.mutateAsync({
            storyId,
            operation: {
              editorSessionEpoch: epoch,
              operationId: `sub_${row.shotNo}_${ci}`,
            },
            cueId: cue.id,
            text,
            expectedTextRevision: cue.textRevision,
          });
          if (!primaryCueByShotId.has(row.stableShotId)) {
            primaryCueByShotId.set(row.stableShotId, {
              id: cue.id,
              textRevision: cue.textRevision + 1,
            });
          }
          syncedCues += 1;
        }
      }

      if (missingCueShots > 0) {
        await syncSubtitlesMut
          .mutateAsync({
            storyId,
            operation: { editorSessionEpoch: epoch, operationId: `sub_init_${Date.now()}` },
            mode: "initialize",
          })
          .catch(() => undefined);
      }

      await utils.storyAgent.storyMaterialState.invalidate({ storyId });
      await onSynced?.();

      working = updateHookStep(working, "sync_subtitles", {
        status: "done",
        detail: [
          `已同步更新 ${syncedCues} 条 C1 字幕`,
          removedCues > 0 ? `清理 ${removedCues} 条多余尾句` : "",
          missingCueShots > 0 ? `${missingCueShots} 镜待补初始化字幕` : "",
        ]
          .filter(Boolean)
          .join("，"),
      });
      working = updateHookStep(working, "narration", {
        status: "in_progress",
        detail: "正在生成重配旁白本地报价…",
      });
      setState(working);

      // Step 4 free local quote: for 2+ changed shots, automatically use ONE
      // continuous single-take whole-film master (consistent voice, -16 LUFS,
      // Whisper-aligned C1 subtitles, J/L-cut phrasing) instead of N cold starts.
      const changedShots = working.proposals.filter(
        p => p.changed && p.newDialogue.trim()
      );
      if (changedShots.length >= 2) {
        const wfQuote = await quoteWholeFilmNarrationMut.mutateAsync({
          storyId,
          voiceGender: "male",
        });
        working = {
          ...updateHookStep(working, "narration", {
            status: "awaiting_confirm",
            detail: `整片连贯重录 ${wfQuote.lineCount} 句（${wfQuote.charCount} 字 · 单次合成 + 母带响度 + 字幕对齐），预计 ¥${wfQuote.estimatedCny.toFixed(2)}，等待你确认`,
          }),
          narrationQuote: {
            totalCny: wfQuote.estimatedCny,
            items: [],
            wholeFilm: {
              quoteToken: wfQuote.quoteToken,
              provider: wfQuote.provider,
              voice: wfQuote.voice,
              charCount: wfQuote.charCount,
              lineCount: wfQuote.lineCount,
              shotCount: wfQuote.shotCount,
              estimatedCny: wfQuote.estimatedCny,
              expiresAt: wfQuote.expiresAt,
            },
          },
          narrationSubmissionUnknown: undefined,
        };
        setState(working);
        return;
      }

      const quoteItems: NarrationQuoteItem[] = [];
      let totalCny = 0;
      for (const row of changedShots) {
        const target = extractBookShotTarget(row.stableShotId);
        const endFrame = Math.max(60, Math.round((row.durationMs / 1000) * 30));
        // Keep speech continuous without inserting an artificial 1s lead pause per shot.
        const startFrame = 0;
        if (target) {
          const quoted = await quoteSingleNarrationItem(storyId, {
            shotNo: row.shotNo,
            stableShotId: row.stableShotId,
            title: row.title,
            chapterId: target.chapterId,
            moduleId: target.moduleId,
            spokenText: row.newDialogue.trim(),
            startFrame,
            endFrame,
            subtitleCueId: "",
            mode: "book-shot",
          });
          totalCny += quoted.estimatedCny;
          quoteItems.push(quoted);
        } else {
          const cueRef = primaryCueByShotId.get(row.stableShotId);
          if (!cueRef) continue;
          const quoted = await quoteSingleNarrationItem(storyId, {
            shotNo: row.shotNo,
            stableShotId: row.stableShotId,
            title: row.title,
            spokenText: row.newDialogue.trim(),
            startFrame,
            endFrame,
            subtitleCueId: cueRef.id,
            mode: "subtitle-cue",
            expectedTextRevision: cueRef.textRevision,
          });
          totalCny += quoted.estimatedCny;
          quoteItems.push(quoted);
        }
      }

      if (quoteItems.length > 0) {
        working = {
          ...updateHookStep(working, "narration", {
            status: "awaiting_confirm",
            detail: `共 ${quoteItems.length} 镜待重配，预计 ¥${totalCny.toFixed(2)}，等待你确认`,
          }),
          narrationQuote: { totalCny, items: quoteItems },
          narrationSubmissionUnknown: undefined,
        };
        setState(working);
      } else {
        working = updateHookStep(working, "narration", {
          status: "skipped",
          detail: "无需要重配旁白的变动镜头",
        });
        setState(working);
        await runMediaCheck(working, storyId);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "写入剪辑栏失败";
      setState(prev => (prev ? { ...prev, error: msg } : null));
    } finally {
      setBusy(false);
    }
  }, [
    storyId,
    state,
    updateShotMut,
    editSubtitleMut,
    deleteSubtitleMut,
    syncSubtitlesMut,
    quoteSingleNarrationItem,
    quoteWholeFilmNarrationMut,
    utils,
    onSynced,
    runMediaCheck,
  ]);

  const confirmNarration = useCallback(async () => {
    if (!storyId || !state?.narrationQuote || state.narrationSubmissionUnknown) return;
    setBusy(true);
    const wholeFilm = state.narrationQuote.wholeFilm;
    if (wholeFilm) {
      const epoch = `hook_wf_tts_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      let activeQuote = wholeFilm;
      try {
        if (activeQuote.expiresAt <= Date.now() + 10_000) {
          setState(
            updateHookStep(state, "narration", {
              status: "in_progress",
              detail: "正在刷新全片旁白报价…",
            })
          );
          const refreshed = await quoteWholeFilmNarrationMut.mutateAsync({
            storyId,
            voiceGender: "male",
          });
          activeQuote = {
            quoteToken: refreshed.quoteToken,
            provider: refreshed.provider,
            voice: refreshed.voice,
            charCount: refreshed.charCount,
            lineCount: refreshed.lineCount,
            shotCount: refreshed.shotCount,
            estimatedCny: refreshed.estimatedCny,
            expiresAt: refreshed.expiresAt,
          };
        }
        setState({
          ...updateHookStep(state, "narration", {
            status: "in_progress",
            detail: `正在单次合成全片旁白（${activeQuote.lineCount} 句）并执行母带响度与字幕对齐…`,
          }),
          narrationQuote: {
            totalCny: activeQuote.estimatedCny,
            items: [],
            wholeFilm: activeQuote,
          },
          narrationSubmissionUnknown: undefined,
          error: undefined,
        });
        const res = await genWholeFilmNarrationMut.mutateAsync({
          storyId,
          operation: { editorSessionEpoch: epoch, operationId: `${epoch}_wf` },
          quoteToken: activeQuote.quoteToken,
        });
        if (res.status !== "ready") {
          setState({
            ...updateHookStep(state, "narration", {
              status: "error",
              detail: res.message,
            }),
            narrationQuote: {
              totalCny: activeQuote.estimatedCny,
              items: [],
              wholeFilm: activeQuote,
            },
            narrationSubmissionUnknown:
              res.status === "submission-unknown" || undefined,
            error: res.message,
          });
          return;
        }
        await Promise.all([
          utils.storyAgent.storyMaterialState.invalidate({ storyId }),
          utils.timelineMedia.audioAssetLibrary.invalidate({ storyId }),
        ]);
        await onSynced?.();
        const doneState: DialogueHookPipelineState = {
          ...updateHookStep(state, "narration", {
            status: "done",
            detail: `已完成全片连贯母带合成与挂轨（${res.phraseCount} 段气口 / ${res.cueCount} 条字幕 · ¥${activeQuote.estimatedCny.toFixed(2)}）`,
          }),
          narrationQuote: {
            totalCny: activeQuote.estimatedCny,
            items: [],
            wholeFilm: { ...activeQuote, assetId: res.assetId, placed: true },
          },
          narrationSubmissionUnknown: undefined,
          error: undefined,
        };
        setState(doneState);
        await runMediaCheck(doneState, storyId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "全片旁白合成失败";
        setState({
          ...updateHookStep(state, "narration", { status: "error", detail: msg }),
          narrationQuote: {
            totalCny: activeQuote.estimatedCny,
            items: [],
            wholeFilm: activeQuote,
          },
          error: msg,
        });
      } finally {
        setBusy(false);
      }
      return;
    }
    const retryingFromError =
      state.steps.find(s => s.id === "narration")?.status === "error";
    const items = state.narrationQuote.items.map(it => ({ ...it }));
    const calcTotal = () => items.reduce((sum, it) => sum + it.estimatedCny, 0);
    const epoch = `hook_tts_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let working: DialogueHookPipelineState = {
      ...updateHookStep(state, "narration", {
        status: "in_progress",
        detail: `正在重配旁白 0 / ${items.length}…`,
      }),
      narrationQuote: { totalCny: calcTotal(), items },
      narrationSubmissionUnknown: undefined,
      error: undefined,
    };
    setState(working);

    const fetchTask = (mediaTaskId: string) =>
      utils.timelineMedia.mediaTaskStatus.fetch({ mediaTaskId }, { staleTime: 0 });

    try {
      for (let i = 0; i < items.length; i++) {
        let item = items[i];
        if (item.placed) continue;

        if (!item.assetId) {
          const needsRequote =
            retryingFromError ||
            item.expiresAt == null ||
            item.expiresAt <= Date.now() + 10_000;
          if (needsRequote) {
            working = updateHookStep(working, "narration", {
              status: "in_progress",
              detail: `正在刷新第 ${String(item.shotNo).padStart(2, "0")} 镜报价（${i + 1} / ${items.length}）…`,
            });
            setState(working);
            item = await quoteSingleNarrationItem(storyId, item);
            items[i] = item;
            working = {
              ...working,
              narrationQuote: { totalCny: calcTotal(), items: items.map(it => ({ ...it })) },
            };
            setState(working);
          }

          working = updateHookStep(working, "narration", {
            status: "in_progress",
            detail: `正在重配第 ${String(item.shotNo).padStart(2, "0")} 镜（${i + 1} / ${items.length}）…`,
          });
          setState(working);

          const outcome = await executeNarrationCandidateGeneration({
            generateInput: {
              storyId,
              operation: {
                editorSessionEpoch: epoch,
                operationId: `${epoch}_tts_${item.shotNo}_${i}`,
              },
              subtitleCueId: item.subtitleCueId,
              quoteToken: item.quoteToken,
            },
            generateCandidate: args => genNarrationMut.mutateAsync(args),
            fetchTask,
            label: `第 ${item.shotNo} 镜`,
            onPending: message => {
              setState(prev =>
                prev
                  ? updateHookStep(prev, "narration", {
                      status: "in_progress",
                      detail: `第 ${String(item.shotNo).padStart(2, "0")} 镜：${message}`,
                    })
                  : null
              );
            },
          });
          if (!outcome.ok) {
            working = {
              ...updateHookStep(working, "narration", {
                status: "error",
                detail: outcome.message,
              }),
              narrationQuote: { totalCny: calcTotal(), items: items.map(it => ({ ...it })) },
              narrationSubmissionUnknown: outcome.submissionUnknown || undefined,
              error: outcome.message,
            };
            setState(working);
            return;
          }
          item = { ...item, assetId: outcome.assetId };
          items[i] = item;
          working = {
            ...working,
            narrationQuote: { totalCny: calcTotal(), items: items.map(it => ({ ...it })) },
          };
          setState(working);
        }

        const assetId = item.assetId!;
        if (item.mode === "subtitle-cue") {
          const res = await adoptNarrationMut.mutateAsync({
            storyId,
            operation: {
              editorSessionEpoch: epoch,
              operationId: `${epoch}_adopt_${item.shotNo}_${i}`,
            },
            subtitleCueId: item.subtitleCueId,
            candidateAssetId: assetId,
            expectedTextRevision: item.expectedTextRevision ?? 0,
          });
          if (res.status === "error") {
            throw new Error(res.error || `第 ${item.shotNo} 镜旁白挂轨失败`);
          }
        } else {
          await placeSoundMut.mutateAsync({ storyId, assetId });
        }
        items[i] = { ...item, placed: true };
        working = {
          ...working,
          narrationQuote: { totalCny: calcTotal(), items: items.map(it => ({ ...it })) },
        };
        setState(working);
      }

      await Promise.all([
        utils.storyAgent.storyMaterialState.invalidate({ storyId }),
        utils.timelineMedia.audioAssetLibrary.invalidate({ storyId }),
      ]);
      await onSynced?.();

      const totalCny = calcTotal();
      working = {
        ...updateHookStep(working, "narration", {
          status: "done",
          detail: `已完成 ${items.length} 镜旁白重配并挂轨（¥${totalCny.toFixed(2)}）`,
        }),
        narrationQuote: { totalCny, items: items.map(it => ({ ...it })) },
        narrationSubmissionUnknown: undefined,
        error: undefined,
      };
      setState(working);
      await runMediaCheck(working, storyId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "重配旁白失败";
      setState({
        ...updateHookStep(working, "narration", {
          status: "error",
          detail: msg,
        }),
        narrationQuote: { totalCny: calcTotal(), items: items.map(it => ({ ...it })) },
        error: msg,
      });
    } finally {
      setBusy(false);
    }
  }, [
    storyId,
    state,
    quoteSingleNarrationItem,
    quoteWholeFilmNarrationMut,
    genWholeFilmNarrationMut,
    genNarrationMut,
    placeSoundMut,
    adoptNarrationMut,
    utils,
    onSynced,
    runMediaCheck,
  ]);

  const skipNarration = useCallback(async () => {
    if (!storyId || !state) return;
    setBusy(true);
    const working: DialogueHookPipelineState = {
      ...updateHookStep(state, "narration", {
        status: "skipped",
        detail: "已跳过重配，仅保留新台词与字幕",
      }),
      narrationSubmissionUnknown: undefined,
      error: undefined,
    };
    setState(working);
    try {
      await runMediaCheck(working, storyId);
    } finally {
      setBusy(false);
    }
  }, [storyId, state, runMediaCheck]);

  const draftStatus = state?.steps.find(s => s.id === "draft")?.status;
  const canRefine = draftStatus === "awaiting_confirm" || draftStatus === "error";

  const panel: ReactNode = state ? (
    <DialogueHookTodoCard
      state={state}
      busy={busy}
      onSelectOption={optionId =>
        setState(prev => (prev ? selectProposalOption(prev, optionId) : null))
      }
      onEditProposal={(stableShotId, text) =>
        setState(prev => (prev ? editProposalText(prev, stableShotId, text) : null))
      }
      onConfirmDialogue={() => void confirmDialogue()}
      onConfirmNarration={() => void confirmNarration()}
      onSkipNarration={() => void skipNarration()}
      onKeepBlanks={() =>
        setState(prev =>
          prev
            ? updateHookStep(prev, "media_check", {
                status: "done",
                detail: "已保留空白画面，随时可在对话框补充画面或视频",
              })
            : null
        )
      }
      onDismiss={() => setState(null)}
    />
  ) : null;

  return { start, refine, canRefine, panel, active: Boolean(state) };
}
