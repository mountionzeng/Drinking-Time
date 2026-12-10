export type FilmShotFocus = {
  storyId: number;
  chapterId: number;
  moduleId: string;
  open?: boolean;
};
export const filmShotFocusEvent = "dt:book-film-shot-focus";
export const filmImageEvent = "dt:book-film-image";
export const focusFilmShot = (target: FilmShotFocus) =>
  window.dispatchEvent(new CustomEvent(filmShotFocusEvent, { detail: target }));
export function insertFilmImage(
  storyId: number | null | undefined,
  imageId: number,
  imageUrl: string
) {
  if (!storyId || typeof document === "undefined") return false;
  const target = document.querySelector<HTMLElement>(
    `[data-editing-film-story="${storyId}"]`
  );
  if (!target?.getClientRects().length) return false;
  return !target.dispatchEvent(
    new CustomEvent(filmImageEvent, {
      cancelable: true,
      detail: { storyId, imageId, imageUrl },
    })
  );
}

/** On a manual warehouse open, follow the plan actually being read in the chat viewport. */
export function visibleFilmShot(storyId: number): FilmShotFocus | undefined {
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-film-story="' + storyId + '"]'
    )
  );
  const targets = nodes
    .flatMap(node => {
      const chat = node.closest(".story-chat-scroll-surface");
      if (!chat) return [];
      const clip = chat.getBoundingClientRect(),
        rect = node.getBoundingClientRect();
      const height =
        Math.min(clip.bottom, rect.bottom, window.innerHeight) -
        Math.max(clip.top, rect.top, 0);
      if (height <= 0 || clip.width <= 0 || rect.width <= 0) return [];
      return [
        {
          height,
          target: {
            storyId,
            chapterId: Number(node.dataset.filmChapter),
            moduleId: node.dataset.filmModule!,
          },
        },
      ];
    })
    .sort((a, b) => b.height - a.height);
  return targets[0]?.target;
}
