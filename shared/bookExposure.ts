import { z } from "zod";

const level=z.number().int().min(0).max(100);
const reference=z.object({imageId:z.number().int().positive(), levels:z.tuple([level,level,level])});
export type BookExposure= z.infer<typeof reference> & {shotNo:number};

export function inheritedBookExposure(stored:unknown, shots:readonly {chapterId:number;moduleId:string}[], index:number, firstShotNo=1):BookExposure | undefined {
  if (!stored || typeof stored!=="object" || index<0 || index>=shots.length) return;
  const entries=stored as Record<string,unknown>;
  for (let i=index;i>=0;i--) {
    const shot=shots[i];
    const entry=reference.safeParse(entries[shot.chapterId+":"+shot.moduleId]);
    if (entry.success) return {...entry.data,shotNo:firstShotNo+i};
  }
}

export function bookExposureDirection(ref:BookExposure) {
  const [shadow,middle,light]=ref.levels;
  const tone = middle < 40 ? "中间调偏暗" : middle > 65 ? "中间调偏亮" : "中间调适中";
  return "画面整体明暗以已确认的影调为准，"+tone+"。暗部、中间调、高光的明度分位（P10、P50、P90，L* 0–100）约为 "+
    [shadow,middle,light].join("、")+"。局部光源、人物和构图按本镜原文。";
}

export function overridesBookExposure(text: string) {
  const subject = "(?:整体|全画面|全图|整个画面|画面|这(?:一)?镜|曝光|明暗|影调|亮度)";
  const change = "(?:(?:再|稍微|稍|略微|要|都|整体|的|往|更|偏|\\s)*)(?:调亮|调暗|压暗|提亮|更亮|更暗|[亮暗](?:一点|一些)|高调|低调|提高|降低|改为|改成)";
  return new RegExp(subject + change + "|(?:调亮|调暗|提亮|压暗)(?:整张图|全图|整个画面|整体)", "u").test(text);
}

/** A positive decision about exposure can become a reusable setting; discussion alone cannot. */
export function bookExposureGradeIntent(text:string) {
  if (/[?？]|不要|先别|吗[。！! ]*$/u.test(text) || !/(?:已确认|已定|刚确认|刚定|之前确认).{0,7}(?:明暗|亮度|影调)/u.test(text) ||
      !/(?:校正|匹配|调整|调一下|对齐)/u.test(text)) return;
  const shot=/第?\s*(\d{1,3})\s*镜/u.exec(text);
  if (!shot) return;
  const id=/#\s*([1-9]\d*)/u.exec(text);
  return {shotNo:Number(shot[1]),imageId:id ? Number(id[1]) : undefined};
}

export function bookExposureIntent(text:string) {
  if (!/明暗|亮度|曝光|影调/u.test(text) || /[?？]|吗[。！! ]*$|如果|假如|(?:还没|尚未|没有|未)(?:有)?(?:确认|确定|定)|不(?:满意|要|沿用|确定)|先别|只(?:在|改|用)(?:这|本|这一)镜/u.test(text)) return;
  const approval = /(?:明暗|亮度|曝光|影调).{0,10}(?:已(?:经)?确认|满意|定了|确认了)|(?:确认了?|确定了?|满意).{0,14}(?:明暗|亮度|曝光|影调)/u;
  const approvedClause = text.split(/[，,。；;！!\n]/u).find(clause => approval.test(clause));
  const forward=/(?:后续|后面|接下来|以后|往后|下一镜|下一?个镜头|从.{1,8}镜开始)/u.test(text);
  if (!approvedClause && !(forward && /沿用|照着|用|参考|按|保持|一致|跟/u.test(text))) return;
  // Bind the reference to the confirmation, even if a different shot is mentioned first.
  const source = approvedClause ?? text;
  const withoutImageIds = source.replace(/#\s*\d+/gu, "");
  const shot = /(?<!\d)(\d{1,3})(?!\d)\s*(?:镜(?:头)?|(?=(?:的|已|刚|之前|确认|确定|整体|明暗|亮度|影调|曝光)))/u.exec(withoutImageIds);
  const image=/#\s*([1-9]\d*)/u.exec(source);
  return {shotNo:shot ? Number(shot[1]) : undefined,imageId:image ? Number(image[1]) : undefined};
}
