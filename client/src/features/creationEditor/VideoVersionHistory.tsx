import { MailboxCollaborationHistory } from "@/features/storyMailbox/MailboxCollaborationHistory";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { VideoWorkflowControls } from "./VideoWorkflowControls";
import { confirmedBookVideoVersions } from "@shared/bookVideoCreation";
import { useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useCreationEditor } from "./CreationEditorContext";
import { readVideoEditHistory } from "@shared/videoEditHistory";
import { EditingConfirmationDialog } from "./EditingConfirmationDialog";

/** Existing server-owned video references; viewing never changes the timeline. */
export function VideoVersionHistory({ storyId, disabled = false }: { storyId: number; disabled?: boolean }) {
  const _ui = useDesktopUiText();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [restoreTarget, setRestoreTarget] = useState<{ version: number; currentVersion: number } | null>(null);
  const lock = useRef(false);
  const query = trpc.publishingDraft.finishedProduct.useQuery({ storyId }, { enabled: open && !disabled });
  const historyQuery = trpc.storyAgent.storyVideoEditHistory.useQuery({ storyId }, { enabled: open && !disabled });
  const bookPlans = trpc.bookVideo.list.useQuery({ storyId }, { enabled: open && !disabled });
  const confirmedPlans = confirmedBookVideoVersions(bookPlans.data?.records ?? []);
  const mutation = trpc.publishingDraft.updateFinishedProduct.useMutation();
  const { materialState, restoreVisualRevision, editorSessionEpoch, visualEditSessionReady } = useCreationEditor();
  const material = materialState?.storyId === storyId ? materialState : null;
  const revisions = readVideoEditHistory(historyQuery.data?.videoEditHistory ?? material?.timeline.extensions?.videoEditHistory);
  const takes = new Map([
    ...(material?.reusableVideoTakes ?? []),
    ...(material?.unassignedVideoTakes ?? []),
    ...(material?.shots.flatMap(shot => shot.videoTakes) ?? []),
  ].map(take => [take.id, take]));
  const hasVideo = material?.shots.some(shot => {
    const owned = new Set(shot.videoTakes.map(take => take.id));
    const item = shot.timelineItem;
    return (item?.primaryVideoEdit && owned.has(item.primaryVideoEdit.takeId)) ||
      item?.visualClips?.some(clip => owned.has(clip.takeId));
  }) ?? false;
  const state = query.data?.finishedProduct;
  const editing = state?.versions.find(version => version.status === "editing");
  const versions = state?.versions.filter(version => version.videos.length > 0) ?? [];
  async function restore(version: number, currentVersion: number) {
    if (!material || lock.current || disabled || !visualEditSessionReady) return;
    setRestoreTarget(null);
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await restoreVisualRevision({
        operation: { editorSessionEpoch, operationId: crypto.randomUUID() },
        version, expectedTimelineVersion: currentVersion,
      });
      await historyQuery.refetch();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "恢复失败，请重试");
    } finally { lock.current = false; setBusy(false); }
  }

  async function save(complete: boolean) {
    if (!state || lock.current || disabled) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const token = crypto.randomUUID();
    try {
      await mutation.mutateAsync({
        storyId,
        operationToken: token,
        requestHash: token,
        expectedRevision: state.revision,
        command: complete ? { type: "complete" } : {
          type: "save_layer", layer: "video",
          // Internal required title, not an invented author change summary.
          ...(editing ? {} : { purpose: "视频版本" }),
        },
      });
      await query.refetch();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败，请重试");
      await query.refetch();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <div className="relative shrink-0">
    <EditingConfirmationDialog open={restoreTarget != null} title={_ui("恢复剪辑修订 {0}", [restoreTarget?.version ?? ""])} description={_ui("恢复这次修订的镜头和画面排列，当前画面作为新修订保留。聊天、现有镜头文字、音乐和字幕保持当前内容。")} confirmLabel={_ui("确认恢复镜头和画面 / Restore")} onCancel={() => setRestoreTarget(null)} onConfirm={() => { if (restoreTarget) void restore(restoreTarget.version, restoreTarget.currentVersion); }} />
    <button type="button" className="shiguang-quiet-button inline-flex h-8 items-center rounded-md border px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40" disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}>{_ui("历史与恢复")}</button>
    {open && <section aria-label={_ui("视频历史版本")} className="shiguang-wash absolute right-0 top-10 z-40 max-h-[65vh] w-[min(26rem,90vw)] space-y-3 overflow-auto rounded-lg border bg-background p-3 text-sm shadow-lg">
      <div className="flex items-center justify-between border-b pb-2">
        <span className="text-xs text-muted-foreground">{_ui("当前视频 · 剪辑修订")}{" "}{material?.timeline.version ?? 0}</span>
        <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen(false)}>{_ui("关闭")}</button>
      </div>
      <MailboxCollaborationHistory key={storyId} storyId={storyId} />
      <VideoWorkflowControls key={storyId} storyId={storyId} disabled={disabled} />
      {revisions.length > 0 && <div className="space-y-2" aria-label={_ui("自动剪辑修订")}>
        <p className="text-xs text-muted-foreground">{_ui("最近 30 次剪辑修订会自动保留，刷新后仍可恢复镜头和画面。查看不会采用；恢复保留当前聊天、现有镜头文字、音乐和字幕。")}</p>
        {[...revisions].reverse().map(revision => <details key={revision.version} className="rounded border p-2">
          <summary className="cursor-pointer">{_ui("剪辑修订")}{" "}{revision.version} · {new Date(revision.savedAt).toLocaleString()}</summary>
          <button type="button" className="my-2 rounded border px-2 py-1 disabled:opacity-40" disabled={busy || disabled || !visualEditSessionReady || revision.version === material?.timeline.version} onClick={() => { if (material) setRestoreTarget({ version: revision.version, currentVersion: material.timeline.version }); }}>{_ui("恢复此修订的镜头和画面 / Restore visuals")}</button>
          <div className="mt-2 space-y-2">{revision.shots.map((shot, index) => <div key={String(shot.stableShotId ?? shot.shotIdentity ?? index)} className="border-t pt-2 text-xs leading-5">
            <strong>{String(shot.cueCode ?? shot.shotNo ?? index + 1)} · {String(shot.subject ?? "")}</strong>
            <p>{String(shot.action ?? "")}</p><p>{String(shot.dialogue ?? "")}</p>
          </div>)}</div>
        </details>)}
      </div>}
      <details><summary className="cursor-pointer text-xs text-muted-foreground">旧版成品与方案</summary>
      <p className="text-xs text-muted-foreground">{_ui("每次确认的视频方案都会保留。查看旧版不会改变当前时间轴。")}</p>
      {bookPlans.isLoading && <p>{_ui("正在读取已确认方案…")}</p>}
      {bookPlans.error && <p role="alert">{_ui("视频方案版本暂未读到，请重新打开历史版本。")}</p>}
      {[...confirmedPlans].reverse().map(({record,version}) => <details key={record.id} className="rounded border p-2">
        <summary className="cursor-pointer">{_ui("视频方案 V")}{version} {_ui("· 已确认方案 ·")}{" "}{record.preview?.shots.length ?? 0} {_ui("个镜头")}</summary>
        <p className="text-xs">{record.author?.name || "未记录编辑者"} · {record.confirmedAt ? new Date(record.confirmedAt).toLocaleString() : "未记录确认时间"}{record.manuscriptSource ? ` · 来源分镜版 V${record.manuscriptSource.number}` : ""}</p>
        <p className="mt-2 text-xs">{record.request}</p>
        <p className="mt-1 text-xs text-muted-foreground">{record.brief?.duration} · {record.brief?.tone}</p>
        <div className="mt-2 space-y-2">{record.preview?.shots.map((shot,index) => <div key={shot.draftShotId} className="border-t pt-2">
          <strong>{index+1}. {shot.subject}</strong>
          <p>{_ui("画面：")}{shot.action}</p><p>{_ui("旁白：")}{shot.voiceText}</p>
          <p>{_ui("图片要求：")}{shot.imageRequirement}</p><p>{_ui("动作与镜头：")}{shot.videoRequirement}</p><p>{_ui("音乐与音效：")}{shot.soundRequirement}</p>
        </div>)}</div>
      </details>)}
      <p className="text-xs text-muted-foreground">{_ui("以下是已生成视频的素材与截取记录，暂不包含完整字幕、音轨和排版恢复。")}</p>
      {query.isLoading ? <p>{_ui("正在读取…")}</p> : query.error ? <p role="alert">{_ui("历史版本读取失败，请关闭后重试。")}</p> : <>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={busy || disabled || !state || !hasVideo} onClick={() => void save(false)}>{busy ? _ui("正在保存…") : _ui("记录当前视频")}</button>
          {editing && <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={busy || disabled} onClick={() => void save(true)}>{_ui("保留为历史版本")}</button>}
        </div>
        {editing && <p className="text-xs text-muted-foreground">{_ui("记录后，点“保留为历史版本”冻结当前成品组合；以后编辑会留下新版本。")}</p>}
        {versions.length === 0 && <p className="text-muted-foreground">{_ui("还没有生成的视频片段；有素材后可以在这里记录。")}</p>}
        {[...versions].reverse().map(version => <details key={version.id} className="rounded border p-2">
          <summary className="cursor-pointer">{version.status === "editing" ? _ui("待保留") : _ui("视频 V{0}", [version.videoVersion ?? version.sequence])} · {new Date(version.updatedAt).toLocaleString("zh-CN")} · {version.videos.length} {_ui("个片段")}</summary>
          {version.purpose !== _ui("视频版本") && <p className="mt-2">{version.purpose}</p>}
          <div className="mt-2 grid gap-3 sm:grid-cols-2">{version.videos.map((reference, index) => {
            const take = takes.get(reference.takeId);
            return <div key={`${reference.takeId}-${index}`}>
              <p className="text-xs text-muted-foreground">{_ui("片段")}{" "}{index + 1} · {reference.sourceStartSec.toFixed(1)}–{reference.sourceEndSec.toFixed(1)} {_ui("秒")}</p>
              {take?.videoUrl ? <video className="mt-1 max-h-48 w-full rounded bg-black" controls preload="none" src={`${take.videoUrl}#t=${reference.sourceStartSec},${reference.sourceEndSec}`} /> : <p className="text-xs">{_ui("原视频暂不可播放，版本记录仍保留。")}</p>}
            </div>;
          })}</div>
        </details>)}
      </>}
      </details>
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </section>}
  </div>;
}
