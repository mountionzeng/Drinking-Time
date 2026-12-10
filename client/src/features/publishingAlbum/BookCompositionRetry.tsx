import { useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useUiText } from '@/features/uiLanguage/UiLanguage';
import { trpc } from '@/lib/trpc';
import { compositionReferences, compositionRetryPlan, compositionSources, illustrationParagraphs } from '@shared/bookImageComposition';
import { formatComputeQuote } from '@shared/computeMoney';
import { storySpineStore } from '../storyAgent/spine/storySpine';

export function BookCompositionRetry({storyId, id, onClose}:{storyId:number;id:string;onClose():void}) {
  const ui = useUiText();
  const utils = trpc.useUtils();
  const basis = trpc.bookMedia.compositionRetryBasis.useQuery({storyId,id}, {refetchOnMount:'always',refetchOnWindowFocus:false,retry:false});
  const generate = trpc.bookMedia.generateComposition.useMutation({retry:false});
  const [selection,setSelection] = useState<{route:string;chapterVersion:number;latestId:string}>();
  const route = selection?.route ?? '';
  const [adjustment,setAdjustment] = useState('');
  const [withoutImages,setWithoutImages] = useState<boolean>();
  const [notice,setNotice] = useState('');
  const lock = useRef(false);
  const [submitted,setSubmitted] = useState(false);
  const record = basis.data?.tasks.find(t=>t.id===id);
  const provider = route === 'gpt' ? 'gpt-image' : 'midjourney';
  // Resolve even before a route is picked so the author can see the original material.
  let plan: ReturnType<typeof compositionRetryPlan> | undefined;
  let unavailable = '';
  if (basis.data) {
    const { tasks, missingReference } = basis.data;
    try {
      plan = compositionRetryPlan(tasks,id,provider,adjustment,withoutImages,missingReference);
      if (missingReference && !plan.textOnly) unavailable = ui('原参考图缺失，请核对本轮用图。');
    }
    catch(e){
      unavailable=e instanceof Error ? e.message : ui('未找到原版插图方案。');
      if (withoutImages || record?.composition?.textOnlyRetry) {
        try {plan = compositionRetryPlan(tasks,id,provider,adjustment,false,missingReference);} catch { /* original order unavailable */ }
      }
    }
  }
  const waiting = plan && !['succeeded','failed'].includes(plan.latest.status);
  if (selection && (selection.chapterVersion !== basis.data?.chapterVersion || selection.latestId !== plan?.latest.id))
    unavailable = ui('稿件已变化，请重新打开失败记录核对报价。');
  const disabled = !plan || !selection || waiting || Boolean(unavailable) || basis.isFetching || basis.isError || submitted;
  async function submit() {
    if (disabled || !selection || !plan || !record || lock.current || storySpineStore.getState().activeStoryId!==storyId) return;
    lock.current=true; setSubmitted(true); setNotice('');
    try {
      const task=await generate.mutateAsync({storyId, chapterId:record.chapterId, moduleIds:plan.sources.map(s=>s.id),
        retryFromId:id, expectedChapterVersion:selection.chapterVersion, sources:plan.sources, articleContext:plan.articleContext, previousTaskId:plan.latest.id, instruction:adjustment.trim(), withoutImages:plan.textOnly,
        provider, ...(route==='302'||route==='legnext'?{mjGateway:route}:{}), estimatedCny:plan.estimatedCny, sceneMaxCny:plan.sceneMaxCny, accepted:true});
      if(task.status==='failed') {setNotice(task.error || ui('生成未完成')); setSubmitted(false);}
      else onClose();
    } catch(e) {setNotice(e instanceof Error ? e.message : ui('请核对本轮回执。'));}
    finally {
      await Promise.allSettled([utils.bookMedia.compositionRetryBasis.invalidate({storyId,id}),utils.bookMedia.compositionHistory.invalidate({storyId}),utils.storyAgent.storyMaterialState.invalidate({storyId})]);
      lock.current=false;
    }
  }
  return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
    <DialogHeader><DialogTitle>{ui('换模型重新渲染')}</DialogTitle><DialogDescription>
      {basis.data ? ui('沿用图像 V{0} 的素材和要求，生成结果存入仓库。',[basis.data.version]) : ui('正在读取原单…')}
    </DialogDescription></DialogHeader>
    {plan && <>
      <div className="max-h-36 space-y-2 overflow-auto whitespace-pre-line text-sm">
        {illustrationParagraphs(compositionSources([...plan.sources, ...plan.articleContext])).map(source =>
          <p key={source.id}>{source.text}</p>)}
        {record?.composition?.instructions.map((instruction, index) =>
          <p key={index}>{instruction}</p>)}
      </div>
      <div className="flex flex-wrap gap-2">{!(withoutImages ?? record?.composition?.textOnlyRetry) && compositionReferences(plan.sources,plan.previousImage).map((url,i)=>
        <img key={url} src={url} alt={ui('参考图 {0}',[i+1])} className="h-16 max-w-28 rounded object-contain"/>)}</div>
      {(plan.canUseTextOnly || withoutImages || record?.composition?.textOnlyRetry) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={withoutImages ?? Boolean(record?.composition?.textOnlyRetry)}
        disabled={submitted} onChange={e=>setWithoutImages(e.target.checked)}/>{ui('本轮仅用文字生成，不发送参考图')}</label>}
      <label className="grid gap-1 text-sm">{ui('本次重绘要求')}
        <textarea value={adjustment} disabled={submitted} maxLength={4000} rows={3} className="rounded border bg-background p-2"
          placeholder={ui('写下这次想怎么改，留空则沿用原要求。')} onChange={event=>setAdjustment(event.target.value)}/></label>
      {waiting ? <p role="status">{ui('这个图位还有待核对的回执，请先查看原任务。')}</p> :
        <label className="grid gap-1 text-sm">{ui('本轮模型与供应商')}
          <select autoFocus value={route} disabled={submitted || basis.isFetching} className="rounded border bg-background p-2"
            onChange={e=>setSelection(e.target.value && basis.data ? {route:e.target.value,chapterVersion:basis.data.chapterVersion,latestId:plan!.latest.id} : undefined)}>
            <option value="">{ui('请选择')}</option><option value="gpt">302 · GPT Image 2.5</option>
            <option value="legnext">Legnext · Midjourney V7</option><option value="302">302 · Midjourney V7</option>
          </select></label>}
      {route && !unavailable && <p className="text-sm">{ui('预计生成 {0} 张候选',[provider==='gpt-image'?1:4])} · {formatComputeQuote(plan.estimatedCny+(plan.sceneMaxCny??0))}</p>}
    </>}
    {(notice || unavailable || basis.error) && <p role="alert">{notice || unavailable || basis.error?.message}</p>}
    <div className="flex justify-end gap-2"><button type="button" className="rounded border px-3 py-2" onClick={onClose}>{ui('关闭')}</button>
      <button type="button" disabled={disabled} className="rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50" onClick={()=>void submit()}>{ui('确认重新渲染')}</button></div>
  </DialogContent></Dialog>;
}
