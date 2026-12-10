import { useCallback, useState, type MutableRefObject } from 'react';
import { trpc } from '@/lib/trpc';
import { useUiText } from '@/features/uiLanguage/UiLanguage';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { bookImageUrl } from '@shared/bookImageBlock';
import { illustrationParagraphs, compositionReferences } from '@shared/bookImageComposition';
import type { BookModuleImageTask } from '@shared/bookModuleImageTask';
import { formatComputeQuote } from '@shared/computeMoney';
import { compositionFailureMessage } from '@shared/imageFailureDescription';
import { useBookModuleActions } from './bookModuleActions';
import { BookImageCompositionChat, type BookImageCompositionHandle } from './BookImageCompositionChat';
import type { BookImageCompositionSession } from './bookImageCompositionSession';
import { BookImageCompositionCard, compositionModelDetails, compositionStatus, compositionTargetLabel } from './BookImageCompositionCard';
import { ImageReceiptButton } from './ImageReceiptButton';
import { compositionReceiptAction } from '@shared/imageReceiptAction';

function ParagraphLink({storyId,chapterId,url}:{storyId:number;chapterId:number;url:string}) {
  const ui=useUiText();
  const editor=useBookModuleActions(s=>s.session);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  if(editor?.storyId!==storyId || editor.chapterId!==chapterId || !editor.linkIllustration) return null;
  const blocks=editor.chapterDocument?.blocks ?? [];
  const paragraphs=illustrationParagraphs(blocks);
  return <>{blocks.filter(b=>bookImageUrl(b.text)===url).map(block=><label key={block.id} className="my-2 flex items-center gap-2 text-xs">
    {ui('关联段落')}<select className="min-w-0 max-w-full rounded border bg-background p-1" disabled={busy}
      value={block.pictureTextAnchor?.moduleId ?? ''} onChange={async event=>{
        const id=event.target.value;
        setBusy(true);setError('');
        try {await editor.linkIllustration!(block.id,url,id);}
        catch(e){setError(e instanceof Error?e.message:ui('段落关联未保存'));}
        finally{setBusy(false);}
      }}>
      <option value="">{ui('不指定段落')}</option>
      {paragraphs.map((p,i)=><option key={p.id} value={p.id}>{ui('第 {0} 段',[i+1])} · {p.text.slice(0,32)}</option>)}
    </select></label>)}{error && <p role="alert">{error}</p>}</>;
}

export function BookImageCompositionHistory({storyId,session,handle,onContinue,onEditCandidate,manuscriptKind,chapterId}: {
  storyId:number;session:BookImageCompositionSession|null;handle:MutableRefObject<BookImageCompositionHandle|null>;onContinue():void;
  manuscriptKind?:import('@shared/bookWorkflow').ManuscriptKind; chapterId?:number;
  onEditCandidate?(image:BookModuleImageTask['candidates'][number]):boolean;
}) {
  const ui=useUiText(),utils=trpc.useUtils();
  const history=trpc.bookMedia.compositionHistory.useQuery({storyId},{refetchOnWindowFocus:true,
    refetchInterval:q=>q.state.data?.some(t=>t.status==='accepted'||t.status==='preparing')?6000:false});
  const refresh=trpc.bookMedia.refreshComposition.useMutation();
  const [opened,setOpened]=useState<string|null>(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [active,setActive]=useState<{key:string;task:BookModuleImageTask|null;proposing:boolean}|null>(null);
  const onTaskChange=useCallback((task:BookModuleImageTask|null,proposing:boolean)=>{
    if(session)setActive({key:session.key,task,proposing});
  },[session?.key]);
  const all=history.data??[];
  const records=all.filter(r=>!manuscriptKind || r.manuscriptKind===manuscriptKind || (!r.manuscriptKind && r.chapterId===chapterId)),detail=records.find(task=>task.id===opened);
  function receiptFor(record:typeof records[number]) {
    if (record.status === 'succeeded') return;
    const action = record.receiptAction ?? compositionReceiptAction(record,all.findLast(r=>r.chapterId===record.chapterId && r.moduleId===record.moduleId));
    return action && <ImageReceiptButton storyId={storyId} action={action} label="换模型重新渲染"/>;
  }
  const current=active?.key===session?.key?active:null;
  const activeVersion=current?.task && !current.proposing ? records.find(r=>r.id===current.task!.id)?.version ?? all.length+1 : all.length+1;
  const activeShotNumbers=records.find(r=>r.id===current?.task?.id)?.shotNumbers ?? [...records].reverse().find(r=>session && r.chapterId===session.chapterId && r.composition?.sources.length===session.sources.length && r.composition.sources.every(s=>session.sources.some(source=>source.id===s.id)))?.shotNumbers;
  async function resume(record:typeof records[number], openParameters = false) {
    if(busy)return;
    setBusy(true);setNotice('');
    try {
      const latest=records.filter(r=>r.chapterId===record.chapterId && r.moduleId===record.moduleId).at(-1)??record;
      const editor=useBookModuleActions.getState().session;
      if(editor?.storyId!==storyId || !editor.resumeImageComposition)throw new Error('请先打开此方案对应的书稿，再继续讨论');
      await editor.resumeImageComposition(latest, openParameters);
      setOpened(null);
      if(latest.id!==record.id)setNotice(ui('已接续此方案的最新版本 V{0}；旧版仍可打开查看。',[latest.version]));
      if (!openParameters) onContinue();
    }catch(e){setNotice(e instanceof Error?e.message:'暂时无法继续此方案');}
    finally{setBusy(false);}
  }
  return <section aria-label={ui('图像创作记录')}>
    {records.filter(r=>!session || current?.proposing || r.id!==current?.task?.id).map(record=><BookImageCompositionCard key={record.id}
      version={record.version} status={compositionStatus(record)} createdAt={record.createdAt}
      shotNumbers={record.shotNumbers} illustration={record.illustration}
      instruction={record.composition?.instructions.at(-1)??''}
      summary={compositionFailureMessage(record.error) || (record.status==='succeeded'?ui('图片已生成，原素材和这一版结果均已保留。'):ui('任务已保存，可以打开方案查看进度。'))}
      receipt={receiptFor(record)}
      onOpen={()=>setOpened(record.id)} onContinue={()=>void resume(record)} disabled={busy}/>)}
    {history.error && <p role="alert" className="text-xs text-destructive">{ui('暂时无法读取图像记录，请稍后重试。')}</p>}
    {notice && <p role="status" className="text-xs text-muted-foreground">{notice}</p>}
    {session && <BookImageCompositionChat key={session.key} session={session} handle={handle} version={activeVersion} shotNumbers={activeShotNumbers} onTaskChange={onTaskChange} onContinue={onContinue}/>}
    <Dialog open={Boolean(detail)} onOpenChange={open=>{if(!open)setOpened(null);}}><DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
      {detail?.composition && <>
        <DialogHeader><DialogTitle>{compositionTargetLabel(detail.shotNumbers,ui,detail.illustration)} · {ui('图像 V{0} · 方案与参数',[detail.version])}</DialogTitle><DialogDescription>{ui(compositionStatus(detail))} · {detail.createdAt?new Date(detail.createdAt).toLocaleString():ui('历史记录')}</DialogDescription></DialogHeader>
        <p className="text-xs text-muted-foreground">{compositionModelDetails(detail.provider, ui, Boolean(detail.composition.retrySourceId))} · {ui('确认时报价：')}{formatComputeQuote(detail.composition.estimatedCny + (detail.composition.sceneMaxCny ?? detail.composition.scenePreparation?.maxCny ?? 0))}</p>
        {detail.composition.sceneFallback && <p className="text-xs">{ui('文字服务限流，本轮已沿用原文和修改要求。')}</p>}
        {detail.composition.textOnlyRetry ? <p className="text-xs">{ui('本轮仅用文字生成，不发送参考图')}</p> :
          <div className="flex flex-wrap gap-2">{compositionReferences(detail.composition.sources).map((url,i)=><img key={url} src={url} alt={ui('参考图 {0}',[i+1])} className="h-20 max-w-36 object-contain"/>)}</div>}
        <details><summary className="cursor-pointer text-sm">{ui('所选文字与想法')}</summary><p className="whitespace-pre-wrap text-sm">{[...detail.composition.sources,...(detail.composition.articleContext??[])].filter(s=>!compositionReferences([s]).length).map(s=>s.text).join('\n\n')||ui('按参考图整合画面')}</p></details>
        <div className="space-y-2 whitespace-pre-wrap text-sm">{detail.composition.instructions.map((instruction,i)=><p key={i}>{instruction}</p>)}</div>
        {detail.candidates.map(candidate=><div key={candidate.imageId}>
          <img src={candidate.imageUrl} alt={ui('图像 V{0} 的生成结果',[detail.version])} className="max-h-96 w-full object-contain"/>
          {detail.manuscriptKind==='text' && <ParagraphLink storyId={storyId} chapterId={detail.chapterId} url={candidate.imageUrl}/>}
          {onEditCandidate && <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={()=>{
            if(onEditCandidate(candidate)) setOpened(null);
            else setNotice(ui('请先核对当前图片任务，再选图修改。'));
          }}>{ui('修改图片 #{0}',[candidate.imageId])}</button>}
        </div>)}
        {detail.error && <p role="alert" className="text-sm text-destructive">{ui(compositionFailureMessage(detail.error) ?? detail.error)}</p>}
        {detail.status==='succeeded' && <button type="button" disabled={busy} className="rounded-md border px-3 py-2 text-sm" onClick={()=>void resume(detail,true)}>{ui('选择模型生成下一版')}</button>}
        {detail.status==='failed' && receiptFor(detail)}
        {['accepted','preparing','unknown'].includes(detail.status) && <button type="button" disabled={refresh.isPending} className="text-sm underline" onClick={async()=>{
          try{await refresh.mutateAsync({storyId,chapterId:detail.chapterId,moduleIds:detail.composition!.sources.map(s=>s.id),taskId:detail.id});await utils.bookMedia.compositionHistory.invalidate({storyId});}
          catch(e){setNotice(e instanceof Error?e.message:'暂未取得进度');}
        }}>{ui('查看进度')}</button>}
        <button type="button" className="rounded-md border px-3 py-2 text-sm disabled:opacity-40" disabled={busy} onClick={()=>void resume(detail)}>{ui('继续讨论')}</button>
        {notice && <p role="status" className="text-xs text-muted-foreground">{notice}</p>}
      </>}
    </DialogContent></Dialog>
  </section>;
}
