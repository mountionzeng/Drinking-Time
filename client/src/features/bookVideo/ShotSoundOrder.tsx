import { useEffect, useRef, type RefObject } from "react";
import { toast } from "sonner";
import { readShotField } from "@shared/bookShotFormat";
import {
  formatComputeQuote,
  formatComputeUnits,
  fromYuan,
} from "@shared/computeMoney";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { awaitMediaTask } from "@/lib/mediaTaskPolling";
import { executeNarrationCandidateGeneration } from "@/lib/narrationCandidateClient";
import { storySpineStore } from "../storyAgent/spine/storySpine";
import { recordBookProductionTurn } from "../publishingAlbum/bookProductionChat";
import { prepareMountedBook, refreshMountedBook } from "./bookPreparation";
import {
  changeSoundOrder,
  confirmsShotSound,
  cancelsShotSound,
  isShotSoundRequest,
  isShotSoundUpdate,
  listenShotSoundChat,
  type SoundOrderRow,
  type SoundSelection,
  type VisibleSoundDraft,
} from "./shotSoundChat";

type Quote = RouterOutputs["bookMedia"]["quoteShotSound"];
type Job = SoundOrderRow & {
  quote: Quote;
  operationId: string;
  assetId?: number;
  placed?: boolean;
  started?: boolean;
};
type Order = {
  id: string;
  jobs: Job[];
  confirmed: boolean;
  needsQuote?: boolean;
};
const active = new Set<string>();
const seconds = (frames: number) => String(Number((frames / 30).toFixed(2)));
function readOrder(key: string): Order | undefined {
  const raw = sessionStorage.getItem(key);
  if (!raw) return;
  try {
    return JSON.parse(raw) as Order;
  } catch {
    return;
  }
}
function quoteText(jobs: Job[]) {
  const lines = jobs.map(({ shotNo, kind, edits, quote: q }) => {
    const kindLabel = kind === "music" ? "配乐" : kind === "sfx" ? "音效" : "配音";
    const details =
      kind === "music" || kind === "sfx"
        ? [q.content, edits.intent, q.model].filter(Boolean).join(" · ")
        : [
            edits.voice === "male"
              ? "男声"
              : edits.voice === "female"
                ? "女声"
                : "当前音色",
            edits.speed && edits.speed + " 倍速",
            "「" + q.content + "」",
          ]
            .filter(Boolean)
            .join(" · ");
    return `第 ${String(shotNo).padStart(2, "0")} 镜 · ${kindLabel} · 镜内 ${seconds(q.startFrame)}–${seconds(q.endFrame)} 秒 · ${details}（${formatComputeQuote(q.estimatedCny)}）`;
  });
  const total = jobs.reduce(
    (sum, job) => sum + fromYuan(job.quote.estimatedCny),
    0
  );
  return [
    ...lines,
    "合计 " + formatComputeUnits(total) + "。可以继续改参数，或确认提交渲染。",
  ].join("\n");
}

function splitDraftSound(raw?: string): { music: string; sfx: string } {
  if (!raw?.trim()) return { music: "", sfx: "" };
  const lines = raw.split(/\r?\n/);
  const labelled = lines.some(line => Boolean(readShotField(line)));
  if (!labelled) return { music: raw.trim(), sfx: "" };
  const musicLines: string[] = [];
  const sfxLines: string[] = [];
  let bucket: "music" | "sfx" | null = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const field = readShotField(trimmed);
    if (field) {
      bucket = field.kind === "music" ? "music" : field.kind === "sound" ? "sfx" : null;
      if (bucket && field.inline) {
        (bucket === "music" ? musicLines : sfxLines).push(field.inline.trim());
      }
      continue;
    }
    if (bucket && !/\/api\/story-audio-asset\//i.test(trimmed)) {
      (bucket === "music" ? musicLines : sfxLines).push(trimmed);
    }
  }
  return { music: musicLines.join("\n").trim(), sfx: sfxLines.join("\n").trim() };
}

/** Mounted only by an editable video table. A hidden tab cannot claim chat turns. */
export function ShotSoundOrder({
  storyId,
  chapterId,
  table,
  shots,
  listenerOnly = false,
}: {
  storyId: number;
  chapterId: number;
  table: RefObject<HTMLElement | null>;
  shots: SoundSelection[];
  listenerOnly?: boolean;
}) {
  const utils = trpc.useUtils();
  const run = useRef(handle);
  run.current = handle;
  useEffect(
    () =>
      listenShotSoundChat(({ storyId: target, text, quoteId, buttonShot, draft }) => {
        const spine = storySpineStore.getState();
        if (
          target !== storyId ||
          spine.activeStoryId !== storyId ||
          !table.current?.getClientRects().length
        )
          return false;
        const order = readOrder(storageKey());
        const last = spine.messages.at(-1);
        const discussing =
          last?.id === "shot-sound-quote:" + order?.id ||
          last?.id.startsWith("shot-sound-status:" + order?.id + ":");
        if (
          !quoteId &&
          buttonShot === undefined &&
          !isShotSoundRequest(text) &&
          !(
            order &&
            discussing &&
            (isShotSoundUpdate(text) ||
              confirmsShotSound(text) ||
              cancelsShotSound(text))
          )
        )
          return false;
        void run.current(text, quoteId, buttonShot, draft);
        return true;
      }),
    [storyId, chapterId, table]
  );
  function storageKey() {
    return `shot-sound:v1:${storySpineStore.getState().accountId}:${storyId}:${chapterId}`;
  }
  async function handle(
    text: string,
    quoteId?: string,
    buttonShot?: number | "all",
    draft?: VisibleSoundDraft
  ) {
    const key = storageKey();
    if (active.has(key)) {
      toast.info("正在处理这份声音方案。");
      return;
    }
    active.add(key);
    const { accountId, storyScopeEpoch } = storySpineStore.getState();
    const current = () =>
      storySpineStore.getState().storyScopeEpoch === storyScopeEpoch &&
      storySpineStore.getState().accountId === accountId &&
      storySpineStore.getState().activeStoryId === storyId;
    let order = readOrder(key);
    const reply = (value: string, id?: string) => {
      if (current())
        recordBookProductionTurn(
          storyId,
          text,
          value,
          id ??
            (order &&
              "shot-sound-status:" + order.id + ":" + crypto.randomUUID())
        );
    };
    const save = (value: Order) =>
      sessionStorage.setItem(key, JSON.stringify(value));
    try {
      if (quoteId && quoteId !== order?.id) {
        toast.info("这份报价已更新，请查看最新的声音方案。");
        return;
      }
      if (cancelsShotSound(text)) {
        sessionStorage.removeItem(key);
        reply("已关闭本次声音方案。已生成的声音可在仓库查看。");
        return;
      }
      if (!listenerOnly) await prepareMountedBook(storyId, accountId);
      if (!current()) return;
      if (order?.needsQuote && confirmsShotSound(text)) {
        reply("这次调整还没有有效报价。请修改参数或回复「重新报价」。");
        return;
      }
      if (
        order &&
        confirmsShotSound(text) &&
        (order.confirmed ||
          !order.jobs.some(
            job => !job.started && job.quote.expiresAt <= Date.now()
          ))
      ) {
        // Expiration applies to new submissions. Reconciliation uses the original operation.
        order.confirmed = true;
        save(order);
        const receipt = order;
        toast.info("已确认声音方案，正在处理配乐、音效和配音。");
        const fetchTask = (id: string) =>
          utils.timelineMedia.mediaTaskStatus.fetch(
            { mediaTaskId: id },
            { staleTime: 0 }
          );
        const processJob = async (job: Job) => {
          const label = `第 ${job.shotNo} 镜${job.kind === "music" ? "配乐" : job.kind === "sfx" ? "音效" : "配音"}`;
          if (job.placed) return label + "已放入";
          if (!job.started && job.quote.expiresAt <= Date.now())
            return label + "未提交，报价已过期，请回复「重新报价」。";
          try {
            if (!job.assetId) {
              const operation = {
                editorSessionEpoch: receipt.id,
                operationId: job.operationId,
              };
              job.started = true;
              save(receipt);
              const input = {
                storyId,
                operation,
                quoteToken: job.quote.quoteToken,
              };
              if (job.kind === "music" || job.kind === "sfx") {
                const result = await awaitMediaTask(
                  await utils.client.timelineMedia.generateSceneAudio.mutate(
                    input
                  ),
                  fetchTask
                );
                if (result.status !== "ready") throw new Error(result.message);
                job.assetId = result.assetId;
              } else {
                const outcome = await executeNarrationCandidateGeneration({
                  generateInput: {
                    ...input,
                    subtitleCueId: job.quote.subtitleCueId,
                  },
                  generateCandidate: args =>
                    utils.client.timelineMedia.generateNarrationCandidate.mutate(
                      args
                    ),
                  fetchTask,
                  label,
                });
                if (!outcome.ok) throw new Error(outcome.message);
                job.assetId = outcome.assetId;
              }
              save(receipt);
            }
            const placement =
              await utils.client.bookMedia.placeShotSound.mutate({
                storyId,
                assetId: job.assetId,
              });
            job.placed = true;
            save(receipt);
            return (
              label +
              (placement.linkedToLiveCut
                ? "已放入分镜和当前剪辑音轨"
                : "已放入本版分镜（当前剪辑没有对应镜头，可在剪辑里手动加入）")
            );
          } catch (e) {
            return (
              label + "：" + (e instanceof Error ? e.message : "请核对原任务")
            );
          }
        };
        const outcomes: string[] = [];
        const queue = receipt.jobs.entries();
        const worker = async () => {
          for (const [i, job] of queue) outcomes[i] = await processJob(job);
        };
        await Promise.all([worker(), worker()]);
        const ids = [
          ...new Set(receipt.jobs.map(job => job.chapterId ?? chapterId)),
        ];
        const versions = await Promise.all(
          ids.map(
            async id =>
              (
                await utils.chapters.get.fetch(
                  { chapterId: id },
                  { staleTime: 0 }
                )
              ).chapter
          )
        );
        await Promise.all([
          utils.chapters.list.invalidate({ storyId }),
          utils.storyAgent.storyMaterialState.invalidate({ storyId }),
          utils.timelineMedia.audioAssetLibrary.invalidate({ storyId }),
        ]);
        if (current())
          await refreshMountedBook(
            storyId,
            accountId,
            versions.map(ch => ({ id: ch.id, version: ch.version }))
          );
        if (receipt.jobs.every(job => job.placed))
          sessionStorage.removeItem(key);
        reply(
          outcomes.join("\n") +
            (receipt.jobs.every(job => job.placed)
              ? "。可在「剪辑与预览」试听。"
              : "\n可回复「确认提交渲染」继续核对原单。")
        );
        return;
      }
      if (
        order?.confirmed &&
        order.jobs.some(job => job.started && !job.placed)
      ) {
        // A failed submission must not trap the order: only an explicit
        // re-quote clears the started flag, and generated audio always keeps
        // its asset so a retry only replays placement.
        if (text.trim() !== "重新报价") {
          reply(
            "还有已提交的声音待核对。回复「确认提交渲染」继续原单，回复「重新报价」为未生成的轨重新报价，或「取消」关闭这次方案。"
          );
          return;
        }
        for (const job of order.jobs)
          if (!job.placed && !job.assetId) job.started = false;
        order.confirmed = false;
        save(order);
      }
      if (order) {
        order.needsQuote = true;
        save(order);
      }
      const pendingRows = order?.jobs.filter(job => !job.placed) ?? [];
      const kept = pendingRows.filter(job => Boolean(job.assetId));
      const existing = pendingRows.filter(job => !job.assetId);
      const renew =
        (confirmsShotSound(text) || text.trim() === "重新报价") &&
        existing.length > 0;
      const rows = renew
        ? existing
        : changeSoundOrder(text, shots, existing, buttonShot);
      if (draft && !renew) {
        const draftSplit = splitDraftSound(draft.sound);
        for (const row of rows) {
          if (
            row.kind === "narration" &&
            draft.narration &&
            !row.edits.spokenText
          )
            row.edits.spokenText = draft.narration;
          if (row.kind === "music" && draftSplit.music && !row.edits.intent)
            row.edits.intent = draftSplit.music;
          if (row.kind === "sfx" && draftSplit.sfx && !row.edits.intent)
            row.edits.intent = draftSplit.sfx;
        }
      }
      if (!rows.length && !kept.length)
        throw new Error("这行分镜没有可生成的声音参数。");
      const jobs: Job[] = kept.map(job => ({ ...job }));
      for (const row of rows) {
        const quote = await utils.client.bookMedia.quoteShotSound.mutate({
          storyId,
          chapterId: row.chapterId ?? chapterId,
          moduleId: row.moduleId,
          kind: row.kind,
          edits: row.edits,
        });
        jobs.push({ ...row, quote, operationId: crypto.randomUUID() });
      }
      if (!current() || !table.current?.getClientRects().length) return;
      order = { id: crypto.randomUUID(), jobs, confirmed: false };
      save(order);
      reply(quoteText(jobs), "shot-sound-quote:" + order.id);
    } catch (error) {
      reply(
        error instanceof Error
          ? error.message
          : "声音方案暂时无法读取，请再试一次。"
      );
    } finally {
      active.delete(key);
    }
  }
  if (listenerOnly) return null;
  return (
    <button
      type="button"
      className="ml-1 text-xs font-normal underline decoration-dotted"
      onClick={() =>
        void handle("按当前分镜表生成配乐、音效和配音", undefined, "all")
      }
    >
      生成声音
    </button>
  );
}
