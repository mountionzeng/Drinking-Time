import { z } from 'zod';
const finite=z.number().finite();
export const bookWritingStyleSchema=z.array(z.object({
  lineCount:z.number().int().min(1).max(200001).optional(),
  revisedBookImageFrom:z.string().min(1).max(2048).optional(),
  pictureAtFrame:z.number().int().nonnegative().max(108000).optional(),
  pictureBeat:z.object({sourceId:z.string().min(1).max(100),key:z.string().min(1).max(80)}).optional(),
  pictureTextAnchor:z.object({moduleId:z.string().min(1).max(100),offset:z.number().int().min(0).max(200000)}).optional(),
  id:z.string().min(1).max(100),format:z.enum(['text','heading1','heading2','heading3','scene','shot']),
  videoRole:z.enum(['dialogue']).optional(),
  parentId:z.string().max(100).nullable(),collapsed:z.boolean(),
  columnGroup:z.string().min(1).max(100).optional(),
  columnRatio:finite.min(.2).max(.8).optional(),
  emphasis:z.enum(['normal','bright']).optional(),backdrop:z.boolean().optional(),
  book:z.object({page:z.number().int().min(0).max(999),fontSize:finite.min(12).max(120),rect:z.object({x:finite.min(0).max(900),y:finite.min(0).max(1200),width:finite.min(24).max(900),height:finite.min(24).max(1200)})}).optional(),
})).max(20000);
export type BookWritingStyle=z.infer<typeof bookWritingStyleSchema>;
// Property insertion order differs between editor objects and validated server JSON.
// Compare meaning, so a successful save cannot remain dirty or create a save loop.
export function sameWritingStyle(a:BookWritingStyle|undefined,b:BookWritingStyle|undefined):boolean {
  if(a===b) return true;
  if(!a || !b || a.length!==b.length) return false;
  return a.every((row,index)=>{
    const other=b[index];
    if(row.videoRole!==other.videoRole || (row.lineCount ?? 1)!==(other.lineCount ?? 1) || row.id!==other.id || row.format!==other.format || row.parentId!==other.parentId || row.collapsed!==other.collapsed || row.columnGroup!==other.columnGroup || (row.columnRatio ?? .5)!==(other.columnRatio ?? .5) ||
      (row.emphasis ?? 'normal')!==(other.emphasis ?? 'normal') || Boolean(row.backdrop)!==Boolean(other.backdrop)) return false;
    if(row.revisedBookImageFrom!==other.revisedBookImageFrom || row.pictureAtFrame!==other.pictureAtFrame) return false;
    if(row.pictureBeat?.sourceId!==other.pictureBeat?.sourceId || row.pictureBeat?.key!==other.pictureBeat?.key) return false;
    if(row.pictureTextAnchor?.moduleId!==other.pictureTextAnchor?.moduleId || row.pictureTextAnchor?.offset!==other.pictureTextAnchor?.offset) return false;
    if(!row.book || !other.book) return row.book===other.book;
    return row.book.page===other.book.page && row.book.fontSize===other.book.fontSize &&
      row.book.rect.x===other.book.rect.x && row.book.rect.y===other.book.rect.y &&
      row.book.rect.width===other.book.rect.width && row.book.rect.height===other.book.rect.height;
  });
}
export function validWritingStyle(body:string,style:BookWritingStyle):boolean {
  if(style.reduce((sum,row)=>sum+(row.lineCount??1),0)!==body.replace(/\r\n?/g,'\n').split('\n').length) return false;
  const seen=new Map<string,BookWritingStyle[number]>();
  let ancestors:string[]=[];
  for(const row of style){
    if(seen.has(row.id)) return false;
    if(row.parentId!==null){
      const parent=seen.get(row.parentId);
      if(!parent || parent.format==='text' || !ancestors.includes(row.parentId)) return false;
      ancestors=ancestors.slice(0,ancestors.indexOf(row.parentId)+1);
    }else ancestors=[];
    if(row.format!=='text') ancestors.push(row.id);
    seen.set(row.id,row);
  }
  const pairs = validColumnPairs(style), paired = new Set([...pairs.keys(), ...pairs.values()]);
  return style.every(row => !row.columnGroup || paired.has(row.id));
}

/** Two adjacent sibling subtrees form a row. Orphaned/stale membership never changes reading order. */
export function validColumnPairs(rows: ReadonlyArray<{id:string;parentId:string|null;columnGroup?:string}>): Map<string,string> {
  const groups = new Map<string,number[]>();
  rows.forEach((row,index) => { if(row.columnGroup) groups.set(row.columnGroup,[...(groups.get(row.columnGroup) ?? []),index]); });
  const ends = new Map<string,number>();
  const stack: string[] = [];
  rows.forEach((row,index) => {
    while(stack.length && stack.at(-1)!==row.parentId) ends.set(stack.pop()!,index);
    stack.push(row.id);
  });
  while(stack.length) ends.set(stack.pop()!,rows.length);
  const result = new Map<string,string>();
  for(const indices of groups.values()) {
    if(indices.length!==2) continue;
    const [left,right]=indices;
    if(rows[left].parentId===rows[right].parentId && ends.get(rows[left].id)===right) result.set(rows[left].id,rows[right].id);
  }
  return result;
}
export function normalizeWritingColumns<T extends {id:string;parentId:string|null;columnGroup?:string}>(rows:T[]):T[] {
  const pairs=validColumnPairs(rows), paired=new Set([...pairs.keys(),...pairs.values()]);
  if(rows.every(row=>!row.columnGroup || paired.has(row.id))) return rows;
  return rows.map(row=>{ if(!row.columnGroup || paired.has(row.id)) return row; const {columnGroup,...rest}=row; return rest as T; });
}

/** Body remains plain text; style records how many physical lines belong to each module. */
export function writingModuleTexts(body:string,style?:BookWritingStyle):string[] {
  const lines=body.replace(/\r\n?/g,'\n').split('\n');
  if(!style || !validWritingStyle(body,style)) return lines;
  let offset=0;
  return style.map(row=>{const count=row.lineCount??1;const text=lines.slice(offset,offset+count).join('\n');offset+=count;return text;});
}
