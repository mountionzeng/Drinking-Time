// Keep simultaneous details together. Only start a new still at a visible change of state.
const action = /(?:跑[进出向过来去]|走[进出入向过回开上下来去]|往[上下前后回]走|驶[入出向]|跨[进过出]|退[回后出]|转过身|转身|回头|抬头|低下头|举[起高]|抬起|放下|伸出|递[给出过]|接[住过下]|托住|松[开了]|绷紧|打开|推开|关上|合上|起身|坐下|站起|倒下|落下|露出|熄灭|亮起|消失|停下|抵达|离开|握住|捡起|拿起|拆开|展开|翻开)/u;
const simultaneous = /^(?:同时|与此同时|一边|另一(?:只手|侧)|一旁|旁边|近处|远处|背景|前景)|(?:仍然|还在|一直|同时|正当|一边|站在|坐在|手里拿着)/u;
const next = /^(?:随后|然后|接着|紧接着|最后|片刻后|过了一会儿|不久后|转眼间|下一刻|这时|此时才)|^(?:再(?=把|将|从|向|往|走|拿|递|抬|转|推|关|打|伸|放|接|回|坐|站|举))|(?:翌日|次日|第二天|几天后)/u;
const ordered = /(?:一开始|最初|先(?=从|把|将|往|向|走|跑|拿|递|抬|露|出|推|打|举))/u;
const cut = /^(?:(?:然后|再|随后|接着|最后)?(?:切(?:换)?[到回向至]|(?:镜头|画面)转[到向]))\s*/u;
const outcome = /(?:接应|接过|接住|托住|松了|落下|熄灭|走出|离开|消失|倒下)/u;

function followsAction(previous:string, clause:string) {
  const movement=action.exec(clause);
  if (!movement || simultaneous.test(clause)) return false;
  // Offering and receiving are the two sides of one handoff, visible in the same frame.
  if (/(?:递[给出过]|交给|交到|送到.{0,5}手)/u.test(previous) && /(?:接[住过下]|伸(?:出双)?手)/u.test(clause)) return false;
  if (/(?:往下走|落下|降下|送下)/u.test(previous) && /(?:伸出双手|伸手|托住|接住)/u.test(clause)) return true;
  const actor=clause.slice(0,movement.index).trim();
  return ordered.test(previous) || outcome.test(clause) || !actor || /^(?:他|她|它|两人|两个人|众人)/u.test(actor) ||
    previous.includes(actor);
}

export function visualBookBeats(picture: string) {
  const literals: string[] = [];
  const protectedText = picture.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,
    s=>"\u0001"+(literals.push(s)-1)+"\u0002")
    .replace(/([^\s，,。；;！？\n])(?=然后|随后|接着|紧接着)/gu,"$1，")
    .replace(/(先[^，,。；;！？\n]{1,40}?)(?=再(?:把|将|走|取|推|放|伸|拿|递|坐|站|抬|转|打|关))/gu,"$1，");
  const restore = (s:string)=>s.replace(/\u0001(\d+)\u0002/gu,(_,i)=>literals[Number(i)]);
  const frames:string[] = [];
  let current = "", hasAction = false, sentenceStart = true;
  for (const [,raw,end] of protectedText.matchAll(/([^，,。；;！？\n]+)([，,。；;！？\n]*)/gu)) {
    const clause = raw.trim();
    if (!clause) continue;
    const change = cut.test(clause) || next.test(clause);
    if (current && (change || (sentenceStart && hasAction && followsAction(current,clause)))) {
      frames.push(restore(current.trim()));
      current = ""; hasAction = false;
    }
    current += raw.replace(cut,"") + end;
    hasAction ||= action.test(clause) || ordered.test(clause);
    sentenceStart = /[。；;！？\n]/u.test(end);
  }
  if (current.trim()) frames.push(restore(current.trim()));
  return frames;
}

/** Old manuscripts have no link from an added frame back to its paragraph. Accept an exact
 * caption, or all its clauses in order when the editor expanded pronouns and staging. */
export function sameBookBeat(original:string, candidate:string) {
  const clean = (s:string)=>s.replace(/[\s\p{P}]/gu,"");
  if (clean(original)===clean(candidate)) return true;
  const details = original.split(/[，。；！？,;\n]/u).map(s=>clean(s).replace(/^(?:还有|然后|随后|接着|他|她|它)/u,"")).filter(Boolean);
  if (details.length<2 || details.some(s=>s.length<2) || /(?:没有|不再|未曾|并未|不肯)/u.test(candidate)) return false;
  let remaining = clean(candidate);
  return details.every(detail=>{
    const at=remaining.indexOf(detail);
    if (at<0) return false;
    remaining=remaining.slice(at+detail.length);
    return true;
  });
}
