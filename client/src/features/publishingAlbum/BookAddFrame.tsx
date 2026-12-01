import { useContext, useState } from "react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { BookFrameCatalog } from "./BookFrameChip";

export function BookAddFrame({shotId,onAdd,onGenerate}:{
  shotId:string; onAdd(url:string):void; onGenerate?():void;
}) {
  const shot = useContext(BookFrameCatalog).find(s=>s.moduleId===shotId);
  const [open,setOpen] = useState(false);
  if (!onGenerate && !shot?.choices.length) return null;
  return <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild>
    <button type="button" aria-label="增加新图" title="增加新图" className="inline-flex size-8 shrink-0 items-center justify-center self-center rounded-md border text-lg leading-none text-muted-foreground hover:text-foreground">＋</button>
  </PopoverTrigger><PopoverContent align="start" className="z-[201] max-h-[50vh] w-60 overflow-y-auto p-2" onClick={e=>e.stopPropagation()}>
    {onGenerate && <button type="button" className="w-full rounded p-2 text-left text-sm hover:bg-accent" onClick={()=>{setOpen(false);onGenerate();}}>在聊天中生成新图</button>}
    {Boolean(shot?.choices.length) && <div className="grid grid-cols-3 gap-1" aria-label="本镜可追加的图片">{shot!.choices.map(choice=><button
      type="button" key={choice.id} aria-label={"追加 "+choice.name+" #"+choice.id} className="rounded p-1 text-xs hover:bg-accent"
      onClick={()=>{setOpen(false);onAdd(choice.url);}}><img src={choice.url} loading="lazy" alt="" className="h-12 w-full object-contain"/>{choice.name}</button>)}</div>}
  </PopoverContent></Popover>;
}

