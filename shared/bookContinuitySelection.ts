export function changesFramePalette(text: string) {
  return /(?:整张|整体|画面|全图|色调|画风|色彩|配色|本镜|这张|改为|改成|换成|调整为|采用|使用)(?:的|保持|改为|改成|用|是|呈现|采用|变成|整体|画面|[：:\s]){0,6}(?:黑白|灰阶|单色|冷色|暖色)|^(?:黑白|灰阶|单色)(?:画面|插画|镜头|[，。：\s]|$)/u.test(text);
}

/** Explicit choices and other references on the adopted order keep their places.
 * The current adopted picture takes the first free style slot, ahead of suggestions. */
export function bookContinuitySelection(input: {
  eligible: number[];
  inherited: number[];
  choice: (id: number) => boolean | undefined;
  adoptedStyleId?: number;
  suggestions: number[];
  capacity: number;
}) {
  const { eligible, inherited, choice, adoptedStyleId, suggestions, capacity } = input;
  const allowed = new Set(eligible);
  const selected = new Set(inherited.filter(id => allowed.has(id) && choice(id) !== false));
  for (const id of eligible) if (choice(id) === true) selected.add(id);
  for (const id of [adoptedStyleId, ...suggestions]) {
    if (selected.size >= capacity) break;
    if (id !== undefined && allowed.has(id) && choice(id) !== false) selected.add(id);
  }
  return [...selected];
}
