import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import type { BookRenderReference } from "@shared/bookRenderReference";

type Input = {storyId:number; chapterId:number; moduleId:string; description:string; adjustment?:string; relatedImageIds?:number[]; reference?:BookRenderReference; useShotSource?:boolean};

function PromptText({ input, basisHash }: {input:Input; basisHash?:string}) {
  const ui = useUiText();
  const client = trpc.useUtils().client;
  const text = input.description.trim();
  const [settled,setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const request = {...input, description:settled};
  const query = useQuery({
    queryKey:["bookPicturePrompt", basisHash, request],
    queryFn:({signal}) => client.storyAgent.bookPicturePrompt.mutate(request,{signal}),
    enabled:Boolean(text && text === settled), retry:false, refetchOnWindowFocus:false, gcTime:0,
  });
  if (!text) return <p>{ui("先写下这张图的画面描述。")}</p>;
  if (text !== settled || query.isPending) return <p role="status">{ui("正在读取…")}</p>;
  if (query.isError) return <button type="button" onClick={() => void query.refetch()}>{ui("读取失败，重新查看")}</button>;
  return <div className="whitespace-pre-wrap break-words rounded bg-muted/50 p-3 text-foreground" aria-live="polite">
    {query.data.prompt}{" --ar "}{query.data.aspectRatio}
  </div>;
}

export function BookPicturePromptLink({basisHash, ...input}:Input & {basisHash?:string}) {
  const ui = useUiText();
  const [open,setOpen] = useState(false);
  return <details className="space-y-2 text-xs leading-relaxed text-muted-foreground" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary className="w-fit cursor-pointer list-none underline underline-offset-4 hover:text-foreground">{ui("查看生成提示词")}</summary>
    {open && <PromptText input={input} basisHash={basisHash}/>}
  </details>;
}
