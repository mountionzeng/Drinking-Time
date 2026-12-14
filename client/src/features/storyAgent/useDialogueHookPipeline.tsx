import { useCallback, useEffect, useState, type ReactNode } from "react";
import { trpc } from "@/lib/trpc";
import {
  createDialogueHookPipeline,
  editProposalText,
  evaluateTimelineAlignment,
  extractBookShotTarget,
  updateHookStep,
  withDraftProposals,
  type DialogueHookPipelineState,
  type NarrationQuoteItem,
} from "./dialogueHookPipeline";
import { DialogueHookTodoCard } from "./views/DialogueHookTodoCard";

export function useDialogueHookPipeline(input: {
  storyId: number | null;
  onSynced?: () => Promise<void> | void;
}) {
  const { storyId, onSynced } = input;
  const [state, setState] = useState<DialogueHookPipelineState | null>(null);
  const [busy, setBusy] = useState(false);

  const utils = trpc.useUtils();
  const proposeMut = trpc.storyAgent.proposeWholeFilmDialogue.useMutation();
  const updateShotMut = trpc.storyAgent.updateStoryShotFields.useMutation();
  const editSubtitleMut = trpc.timelineMedia.editSubtitleText.useMutation();
  const quoteSoundMut = trpc.bookMedia.quoteShotSound.useMutation();
  const genNarrationMut = trpc.timelineMedia.generateNarrationCandidate.useMutation();
  const placeSoundMut = trpc.bookMedia.placeShotSound.useMutation();

  useEffect(() => {
    setState(null);
    setBusy(false);
  }, [storyId]);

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

  const start = useCallback(
    async (instruction: string) => {
      if (!storyId || storyId <= 0) return false;
      const initial = createDialogueHookPipeline(instruction);
      setState(initial);
      setBusy(true);
      try {
        const res = await proposeMut.mutateAsync({ storyId, instruction });
        setState(withDraftProposals(initial, res.summary, res.proposals));
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "梳理台词失败";
        setState({
          ...updateHookStep(initial, "draft", { status: "error", detail: msg }),
          error: msg,
        });
        return true;
      } finally {
        setBusy(false);
      }
    },
    [storyId, proposeMut]
  );

  const confirmDialogue = useCallback(async () => {
    if (!storyId || !state) return;
    setBusy(true);
    let working = updateHookStep(state, "draft", {
      status: "done",
      detail: `已确认 ${state.proposals.length} 镜台词`,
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
                textRevision: number;
                provenance?: { kind?: string; stableShotId?: string };
              }>;
            }>;
          }
        | undefined;
      const c1 = subtitleState?.tracks?.[0]?.cues ?? [];
      const epoch = `hook_sub_${Date.now()}`;
      let syncedCues = 0;
      for (const row of working.proposals) {
        if (!row.changed) continue;
        const shotCues = c1.filter(
          c =>
            c.provenance?.kind === "shot-dialogue" &&
            c.provenance.stableShotId === row.stableShotId
        );
        if (!shotCues.length) continue;
        if (shotCues.length === 1) {
          await editSubtitleMut.mutateAsync({
            storyId,
            operation: {
              editorSessionEpoch: epoch,
              operationId: `sub_${row.shotNo}_0`,
            },
            cueId: shotCues[0].id,
            text: row.newDialogue.trim(),
            expectedTextRevision: shotCues[0].textRevision,
          });
          syncedCues++;
        } else {
          // Split by sentence punctuation across existing cues
          const parts = row.newDialogue
            .trim()
            .split(/(?<=[。！？；，——])/)
            .map(s => s.trim())
            .filter(Boolean);
          const perCue = Math.max(1, Math.ceil(parts.length / shotCues.length));
          for (let ci = 0; ci < shotCues.length; ci++) {
            const slice =
              ci === shotCues.length - 1
                ? parts.slice(ci * perCue).join("")
                : parts.slice(ci * perCue, (ci + 1) * perCue).join("");
            if (!slice) continue;
            await editSubtitleMut.mutateAsync({
              storyId,
              operation: {
                editorSessionEpoch: epoch,
                operationId: `sub_${row.shotNo}_${ci}`,
              },
              cueId: shotCues[ci].id,
              text: slice,
              expectedTextRevision: shotCues[ci].textRevision,
            });
            syncedCues++;
          }
        }
      }

      await utils.storyAgent.storyMaterialState.invalidate({ storyId });
      await onSynced?.();

      working = updateHookStep(working, "sync_subtitles", {
        status: "done",
        detail: `已同步更新 ${syncedCues} 条 C1 字幕`,
      });
      working = updateHookStep(working, "narration", {
        status: "in_progress",
        detail: "正在生成重配旁白本地报价…",
      });
      setState(working);

      // Step 4 free local quote for changed book-shots
      const quoteItems: NarrationQuoteItem[] = [];
      let totalCny = 0;
      const changedShots = working.proposals.filter(
        p => p.changed && p.newDialogue.trim()
      );
      for (const row of changedShots) {
        const target = extractBookShotTarget(row.stableShotId);
        if (!target) continue;
        const endFrame = Math.max(60, Math.round((row.durationMs / 1000) * 30));
        const startFrame = Math.min(30, Math.floor(endFrame / 4));
        const q = await quoteSoundMut.mutateAsync({
          storyId,
          chapterId: target.chapterId,
          moduleId: target.moduleId,
          kind: "narration",
          edits: {
            spokenText: row.newDialogue.trim(),
            startFrame,
            endFrame,
            voice: "male",
            speed: 1,
          },
        });
        const cny = Number(q.estimatedCny ?? 0);
        totalCny += cny;
        quoteItems.push({
          shotNo: row.shotNo,
          stableShotId: row.stableShotId,
          title: row.title,
          chapterId: target.chapterId,
          moduleId: target.moduleId,
          spokenText: row.newDialogue.trim(),
          startFrame,
          endFrame,
          estimatedCny: cny,
          quoteToken: q.quoteToken,
          subtitleCueId: q.subtitleCueId,
        });
      }

      if (quoteItems.length > 0) {
        working = {
          ...updateHookStep(working, "narration", {
            status: "awaiting_confirm",
            detail: `共 ${quoteItems.length} 镜待重配，预计 ¥${totalCny.toFixed(2)}，等待你确认`,
          }),
          narrationQuote: { totalCny, items: quoteItems },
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
    quoteSoundMut,
    utils,
    onSynced,
    runMediaCheck,
  ]);

  const confirmNarration = useCallback(async () => {
    if (!storyId || !state?.narrationQuote) return;
    setBusy(true);
    const items = state.narrationQuote.items;
    const epoch = `hook_tts_${Date.now()}`;
    let working = updateHookStep(state, "narration", {
      status: "in_progress",
      detail: `正在重配旁白 0 / ${items.length}…`,
    });
    setState({ ...working, error: undefined });

    try {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        setState(prev =>
          prev
            ? updateHookStep(prev, "narration", {
                status: "in_progress",
                detail: `正在重配第 ${String(item.shotNo).padStart(2, "0")} 镜（${i + 1} / ${items.length}）…`,
              })
            : null
        );
        const gen = await genNarrationMut.mutateAsync({
          storyId,
          operation: {
            editorSessionEpoch: epoch,
            operationId: `tts_${item.shotNo}_${i}`,
          },
          subtitleCueId: item.subtitleCueId,
          quoteToken: item.quoteToken,
        });
        const assetId =
          (gen as { candidate?: { assetId?: number } })?.candidate?.assetId;
        if (!assetId) throw new Error(`第 ${item.shotNo} 镜未返回音频素材编号`);
        await placeSoundMut.mutateAsync({ storyId, assetId });
      }
      await utils.storyAgent.storyMaterialState.invalidate({ storyId });
      await onSynced?.();

      working = updateHookStep(working, "narration", {
        status: "done",
        detail: `已完成 ${items.length} 镜旁白重配并挂轨（¥${state.narrationQuote.totalCny.toFixed(2)}）`,
      });
      setState(working);
      await runMediaCheck(working, storyId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "重配旁白失败";
      setState(prev =>
        prev
          ? {
              ...updateHookStep(prev, "narration", {
                status: "error",
                detail: msg,
              }),
              error: msg,
            }
          : null
      );
    } finally {
      setBusy(false);
    }
  }, [storyId, state, genNarrationMut, placeSoundMut, utils, onSynced, runMediaCheck]);

  const skipNarration = useCallback(async () => {
    if (!storyId || !state) return;
    setBusy(true);
    const working = updateHookStep(state, "narration", {
      status: "skipped",
      detail: "已跳过重配，仅保留新台词与字幕",
    });
    setState(working);
    try {
      await runMediaCheck(working, storyId);
    } finally {
      setBusy(false);
    }
  }, [storyId, state, runMediaCheck]);

  const panel: ReactNode = state ? (
    <DialogueHookTodoCard
      state={state}
      busy={busy}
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

  return { start, panel, active: Boolean(state) };
}
