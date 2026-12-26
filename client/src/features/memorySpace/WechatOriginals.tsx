import { useEffect, useState, useRef } from "react";
import { ArrowLeft } from "lucide-react";
import { trpc } from "@/lib/trpc";
import type { WechatStoryRef } from "@shared/wechatBookImport";
import { useUiText } from "@/features/uiLanguage/UiLanguage";

type Photo = { ref: string; available: boolean };
function OriginalPhoto({
  source,
  photo,
}: {
  source: WechatStoryRef;
  photo: Photo;
}) {
  const t = useUiText();
  const node = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!node.current || !photo.available) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "400px" }
    );
    observer.observe(node.current);
    return () => observer.disconnect();
  }, [photo.available]);
  const media = trpc.wechatBookImport.photo.useQuery(
    { ref: source, mediaRef: photo.ref },
    {
      enabled: visible && photo.available,
      retry: false,
      gcTime: 0,
      refetchOnWindowFocus: "always",
    }
  );
  return (
    <div ref={node} className="min-h-10">
      {!photo.available || media.isError ? (
        <span>{t("图片暂不可用")}</span>
      ) : media.data ? (
        <img
          className="my-3 max-h-[65vh] max-w-full object-contain"
          src={media.data}
          alt={t("故事插图")}
        />
      ) : null}
    </div>
  );
}

function OriginalBody({ source }: { source: WechatStoryRef }) {
  const t = useUiText();
  const read = trpc.wechatBookImport.original.useQuery(source, {
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: "always",
  });
  if (read.isError)
    return <p role="alert">{t("原稿或授权已变化，请回到书架重新打开。")}</p>;
  if (!read.data) return <p role="status">{t("正在翻开故事…")}</p>;
  const { title, cover, chapters } = read.data;
  return (
    <article className="mx-auto max-w-2xl space-y-6 leading-loose">
      <header>
        <p className="memory-space-eyebrow">{t("小程序原稿 · 只读")}</p>
        <h1>{title}</h1>
      </header>
      {cover && <OriginalPhoto source={source} photo={cover} />}
      {chapters.map(chapter => (
        <section key={chapter.id}>
          <h2 className="mb-3 font-medium">{chapter.title}</h2>
          {chapter.content.map(item =>
            item.photo ? (
              <OriginalPhoto key={item.id} source={source} photo={item.photo} />
            ) : (
              <p key={item.id} className="whitespace-pre-wrap break-words">
                {item.text}
              </p>
            )
          )}
        </section>
      ))}
      {!chapters.length && <p>{t("这本故事还没有正文。")}</p>}
    </article>
  );
}

export function useWechatOriginals(enabled: boolean, search: string) {
  const t = useUiText();
  const [selected, select] = useState("");
  const grants = trpc.shiguangStoryAccess.list.useQuery(undefined, {
    enabled,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: "always",
  });
  const entries = trpc.wechatBookImport.originals.useInfiniteQuery(
    {},
    {
      enabled,
      retry: false,
      gcTime: 0,
      initialCursor: 0,
      getNextPageParam: page => page.nextCursor ?? undefined,
      refetchOnWindowFocus: "always",
      refetchInterval: selected ? 15_000 : 30_000,
    }
  );
  const rows = entries.isError
    ? []
    : (entries.data?.pages.flatMap(page => page.stories) ?? []);
  const current = rows.find(item => item.storyId === selected);
  const match = (item: { title: string }) =>
    item.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  const books = rows.filter(match);
  const editable = grants.isError
    ? []
    : (grants.data?.filter(book => book.status === "active" && match(book)) ??
      []);
  // Separate grant types. Never infer that two books are the same from their title.
  const shelf =
    books.length || editable.length || entries.hasNextPage ? (
      <section className="memory-shelf" aria-label={t("小程序原稿")}>
        <header>
          <h2>{t("小程序原稿")}</h2>
        </header>
        <div className="flex flex-wrap gap-4 px-2 py-3">
          {editable.map(book => (
            <a
              key={book.id}
              className="memory-link break-words"
              href={`/stories/${book.id}`}
            >
              {book.title} · {t("可编辑")}
            </a>
          ))}
          {books.map(book => (
            <button
              type="button"
              key={book.storyId}
              className="memory-link break-words"
              onClick={() => select(book.storyId)}
            >
              {book.title}
            </button>
          ))}
          {entries.hasNextPage && (
            <button
              type="button"
              className="memory-link"
              disabled={entries.isFetching}
              onClick={() => void entries.fetchNextPage()}
            >
              {t("更多故事")}
            </button>
          )}
        </div>
      </section>
    ) : null;
  const reader = selected ? (
    <section className="memory-space memory-reading">
      <button className="memory-link" onClick={() => select("")}>
        <ArrowLeft size={16} />
        {t("回到书架")}
      </button>
      {current ? (
        <OriginalBody
          key={current.revisionId}
          source={{
            storyId: current.storyId,
            revisionId: current.revisionId,
            version: current.version,
          }}
        />
      ) : (
        <p role="alert">{t("原稿暂时无法读取，请回到书架后重试。")}</p>
      )}
    </section>
  ) : null;
  return { shelf, reader };
}
