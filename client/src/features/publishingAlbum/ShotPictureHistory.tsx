import { useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";

const states = {preparing:"准备中", accepted:"生成中", unknown:"等待回执", failed:"生成失败", succeeded:"已出图"} as const;

export function ShotPictureHistory({storyId,accountId,chapterId,moduleId,pictureModuleId,resultVersion,onChoose,disabled,appendFrame=false,initiallyOpen=false,currentOnly=false}: {
  storyId:number; accountId:number; chapterId:number; moduleId:string; pictureModuleId?:string; resultVersion:string;
  onChoose(url:string):void; disabled:boolean; initiallyOpen?:boolean; appendFrame?:boolean; currentOnly?:boolean;
}) {
  const ui=useUiText();
  const [open,setOpen]=useState(initiallyOpen);
  const scope={storyId,accountId};
  const history=trpc.bookMedia.pictureHistory.useQuery({...scope,chapterId,moduleId},{enabled:open,staleTime:0});
  // The book already subscribes to this account-scoped catalog. Render its cached
  // current picture immediately, without waiting for history or generation setup.
  const pictures=trpc.chapters.shotPictures.useQuery(scope,{staleTime:10_000});
  const previousResult = useRef(resultVersion);
  useEffect(()=>{
    if (previousResult.current === resultVersion) return;
    previousResult.current = resultVersion;
    if (open) void history.refetch();
    if (resultVersion.includes("succeeded") || resultVersion.includes("accepted")) void pictures.refetch();
  },[resultVersion,open,history.refetch,pictures.refetch]);
  const shot=pictures.data?.find(row=>row.chapterId===chapterId && row.moduleId===moduleId);
  const slot = pictureModuleId ? shot?.plan?.find(p=>p.moduleId===pictureModuleId) : undefined;
  const current = pictureModuleId ? shot?.choices.find(p=>p.url===slot?.url) :
    shot?.choices.find(p=>p.status==="current") ?? shot?.choices.find(p=>p.url===shot.pageUrl);
  const slotIds = new Set(slot?.partIds ?? (pictureModuleId ? [pictureModuleId] : []));
  const choices = shot?.choices.filter(p => !pictureModuleId || p.url === slot?.url || p.sourceModuleIds?.some(id => slotIds.has(id))) ?? [];
  const rounds=(history.data ?? []).filter(r => !pictureModuleId || slotIds.has(r.moduleId));
  const seen=new Set(rounds.flatMap(r=>r.candidates));
  function candidate(id:number, index?:number) {
    const picture=shot?.choices.find(i=>i.id===id);
    const label=[index === undefined ? undefined : ui("候选 {0}",[index+1]), picture?.name !== "#"+id && picture?.name, "#"+id,
      current?.id===id ? ui("已采用") : undefined].filter(Boolean).join(" · ");
    return picture ? <button type="button" key={id} className="w-20 text-left" disabled={disabled || !appendFrame && current?.id===id}
      onClick={()=>onChoose(picture.url)} aria-label={appendFrame ? ui("追加到本镜")+" "+label : label}>
      <img loading="lazy" alt="" src={picture.url} className="h-14 w-20 rounded object-contain"/>{label}
    </button> : <span key={id}>{label}</span>;
  }
  const others=choices.filter(i=>!seen.has(i.id));
  const currentLabel = slot ? ui("第 {0} 张当前用图",[slot.number]) : ui("当前用图");
  const currentUrl = slot?.url ?? current?.url;
  return <>{currentUrl && (currentOnly ? <a href={currentUrl} target="_blank" rel="noreferrer" className="flex w-fit items-center gap-2 text-xs hover:underline">
    <img src={currentUrl} alt="" className="size-12 rounded object-cover"/>{currentLabel}{current && " · #"+current.id}
  </a> : <figure className="flex items-center gap-2 text-xs">
    <img src={currentUrl} alt={slot ? currentLabel : ui("本镜当前用图")} className="h-20 max-w-full rounded object-contain"/>
    <figcaption>{currentLabel}{current && " · #"+current.id}</figcaption>
  </figure>)}<details open={open} onToggle={e=>setOpen(e.currentTarget.open)} className="rounded border px-2 py-1 text-xs">
    <summary className="cursor-pointer">{ui(currentOnly ? "选择候选图" : "本镜图片生成记录")}{choices.length ? " · " + ui("{0} 张", [choices.length]) : ""}</summary>
    {open && <div className="space-y-3 py-2">
      {(history.isError || pictures.isError) && <button type="button" onClick={()=>{void history.refetch();void pictures.refetch();}}>{ui("读取失败，重新查看")}</button>}
      {(history.isLoading || pictures.isLoading) && <p>{ui("正在读取本镜记录…")}</p>}
      {rounds.slice().reverse().map(r=><section key={r.id}>
        <p className="font-medium">{ui("第 {0} 轮",[r.round])} · {r.provider==="midjourney" ? "Midjourney" : "GPT Image"} · {ui(states[r.status])}{r.date ? " · "+ui("提交时间")+" "+new Date(r.date).toLocaleString() : ""}</p>
        {r.failureReason && <p>{ui(r.failureReason)}</p>}
        {r.previous && <p>{ui("接续第 {0} 轮",[r.previous])}</p>}
        {!currentOnly && (r.description && r.description.length > 180 ? <details><summary className="cursor-pointer">{r.description.split("\n")[0].slice(0,120)}…</summary>
          <p className="whitespace-pre-wrap">{r.description}</p></details> : <p className="whitespace-pre-wrap">{r.description || ui("这轮没有保存画面描述")}</p>)}
        {!currentOnly && !!r.references.length && <p>{ui("参考图")} · {r.references.map(id=>"#"+id).join("、")}</p>}
        {r.adjustment && <p className="whitespace-pre-wrap">{ui("本轮修改")} · {r.adjustment}</p>}
        <div className="flex flex-wrap gap-2">{r.candidates.map(candidate)}</div>
      </section>)}
      {others.length>0 && <section><p>{ui("本镜其他版本")}</p><div className="flex flex-wrap gap-2">{others.map(i=>candidate(i.id))}</div></section>}
      {history.isSuccess && pictures.isSuccess && !rounds.length && !others.length && <p>{ui("本镜还没有生成记录。")}</p>}
    </div>}
  </details></>;
}
