/** A standalone book-chat instruction to withdraw a prop reference from a candidate. */
export function bookPropStop(instruction: string) {
  const line = instruction.replace(/\[\[ref:image(?:%3A|:)([1-9]\d*)\]\]/giu, "#$1").trim().replace(/[。！!]$/u, "").trim();
  if (!line || /[？?，,。；;\n]|如果|假如|要是|是否|能否|可否|要不要|能不能|可以|吗|还是|为什么|画风|风格|配色|构图|镜头运动/u.test(line)) return;
  const ids = [...line.matchAll(/[#＃]\s*(\d+)/gu)];
  if (ids.length > 1) return;
  const imageId = ids.length ? Number(ids[0][1]) : undefined;
  if (imageId !== undefined && (!Number.isSafeInteger(imageId) || imageId < 1)) return;
  const command = line.replace(/^(?:图片|图)?[#＃]\s*\d+(?!\d|\s*(?:的|里|中))\s*/u, "")
    .replace(/(?:图片|图)?[#＃]\s*\d+/u, "这张图").replace(/\s+/gu, "")
    .replace(/^请/u, "").replace(/^(?:本镜(?:头)?(?:的)?|同镜)?(?:其他|其它|其余|后续)(?:的)?(?:图位|图片|画面|图)(?:里的|的|也|都)?/u, "");
  const parts = command.split(/撤销沿用|取消沿用|不再沿用|不用再沿用|不要再沿用/u);
  if (parts.length !== 2 || (parts[0] && parts[1])) return;
  const subject = (parts[0] || parts[1]).replace(/^(?:这张(?:图片|图)?|该图|选中图片)(?:里的|中的|的)?/u, "");
  if (subject && !/^[\p{Script=Han}]{1,12}$/u.test(subject)) return;
  if (/改|生成|然后|同时|并且|不要|沿用|试试|的话|一下|或|还要/u.test(subject)) return;
  return { imageId, subject: !subject || subject === "道具" || subject === "道具参考" ? undefined : subject };
}
