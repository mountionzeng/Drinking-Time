import type { PictureShot } from "./ShotPictureVersions";

export function bookPictureLightingRequest(text: string) {
  const match = /^(?:请|帮我|请帮我|我想把|把)?\s*第?\s*(\d{1,3})\s*(?:镜(?:头)?(?:的)?|的)(?=\s*(?:这?[两二2][张幅]|第\s*[一二12][张幅]))\s*(.+)$/su.exec(text.trim());
  if (!match || !/太暗|调亮|提亮|亮一点|变亮|再亮/u.test(match[2])) return;
  const shotNo = Number(match[1]);
  if (!shotNo) return;
  const wording = match[2];
  const parts = [...wording.matchAll(/第\s*([一二12])\s*[张幅](?:图片|画面|图)?/gu)];
  const instructions = parts.map((part,index) => ({
    number:/[一1]/u.test(part[1]) ? 1 : 2,
    text:wording.slice(part.index! + part[0].length,parts[index+1]?.index).trim().replace(/^[，,。；\s]+|[，,。；\s]+$/gu,""),
  }));
  if (/^这?[两二2][张幅]/u.test(wording))
    return {shotNo, edits:[1,2].map(number => ({
      number,
      text:["把原图整体调亮一点，保留原有构图、人物和画风。", ...instructions.filter(edit=>edit.number===number).map(edit=>edit.text)].filter(Boolean).join(" "),
    }))};
  if (instructions.length === 1 && instructions[0].text) return {shotNo,edits:instructions};
}

export function resolveBookPictureLighting(request: NonNullable<ReturnType<typeof bookPictureLightingRequest>>, shots: readonly PictureShot[]) {
  const shot = shots[request.shotNo-1];
  if (!shot) return [];
  return request.edits.map(edit => {
    const slot = shot.plan?.find(frame => frame.number === edit.number);
    const placements = slot?.url ? shot.placements.filter(frame => frame.url === slot.url) : [];
    const frame = placements.length === 1 ? placements[0] : undefined;
    return {...edit, frame, moduleId:slot?.moduleId};
  });
}

export function nextBookShotAfterTake(shots: readonly PictureShot[], stableId?: string, bookFrame?: {chapterId:number;moduleId:string}) {
  const matches = shots.flatMap((shot,index) => {
    const same = bookFrame
      ? shot.chapterId === bookFrame.chapterId &&
        (shot.moduleId === bookFrame.moduleId || shot.placements.some(frame => frame.blockId === bookFrame.moduleId))
      : Boolean(stableId && shot.videoShotId === stableId);
    return same ? [index] : [];
  });
  const index = matches[0];
  if (matches.length === 1 && shots[index + 1]?.chapterId === shots[index].chapterId)
    return index + 2;
}

export function nextBookShotAdvice(feedback: string) {
  if (/脚步|旁白|台词|配乐|音乐|声音|环境音/u.test(feedback)) {
    if (/延续|延到|延至|跨切|带到|接到/u.test(feedback))
      return "先试让上一镜的声音延续到开场，用候选图核对声音和动作能否接上。";
    return "先核对上一镜的声音落点，再选适合这个停顿的开场图。";
  }
  if (/人物|身份|脸|背景|光线|明暗|颜色|画风/u.test(feedback))
    return "把上一镜尾帧和候选图对看，先核对你点名的人物、背景或光线。";
  return "先对照上一镜尾帧，选一张能接住你想保留的动作和节奏的开场图。";
}
