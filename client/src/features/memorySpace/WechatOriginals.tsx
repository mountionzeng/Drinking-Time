import { useEffect, useState, useRef } from "react";
import { ArrowLeft } from "lucide-react";
import { trpc } from "@/lib/trpc";
import {
  originalDraftSchema,
  originalWriteSchema,
  type OriginalWrite,
  type WechatStoryRef,
} from "@shared/wechatBookImport";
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

function recover(key: string, storyId: string) {
  try {
    const value = originalDraftSchema.safeParse(
      JSON.parse(sessionStorage.getItem(key) || "null")
    );
    return value.success && value.data.ref.storyId === storyId
      ? value.data
      : null;
  } catch {
    return null;
  }
}

type Edit = OriginalWrite["edits"][number];
const target = (edit: Edit) =>
  edit.action === "edit" ? edit.blockId : edit.chapterId;
export function OriginalBody({
  source,
  accountId,
}: {
  source: WechatStoryRef;
  accountId: number;
}) {
  const t = useUiText();
  const storageKey = "wechat-original:" + accountId + ":" + source.storyId;
  const [draft, setDraft] = useState<OriginalWrite | null>(() =>
    recover(storageKey, source.storyId)
  );
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const [editing, setEditing] = useState(Boolean(draft));
  const utils = trpc.useUtils();
  const save = trpc.wechatBookImport.saveOriginal.useMutation({ retry: false });
  const read = trpc.wechatBookImport.original.useQuery(source, {
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: "always",
  });
  if (read.isError)
    return <p role="alert">{t("原稿或授权已变化，请回到书架重新打开。")}</p>;
  if (!read.data) return <p role="status">{t("正在翻开故事…")}</p>;
  const { title, cover, chapters, editable } = read.data;
  const stale =
    draft &&
    (source.revisionId !== draft.ref.revisionId ||
      source.version !== draft.ref.version);
  const canEdit = editable && editing && !stale && !saving;
  const valid = draft && originalWriteSchema.safeParse(draft).success;
  function update(edit: Edit, previous: string) {
    if (!canEdit) return;
    const edits = (draft?.edits ?? []).filter(
      item => target(item) !== target(edit)
    );
    if (edit.text !== previous) edits.push(edit);
    const next = edits.length
      ? { ref: source, requestId: crypto.randomUUID(), edits }
      : null;
    setDraft(next);
    setMessage("");
    try {
      if (next) sessionStorage.setItem(storageKey, JSON.stringify(next));
      else sessionStorage.removeItem(storageKey);
    } catch {
      setMessage(t("浏览器无法暂存草稿，请保存后再离开。"));
    }
  }
  function finish() {
    setEditing(false);
    setDraft(null);
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* storage unavailable */
    }
  }
  async function commit() {
    if (!draft || !valid || !canEdit || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setMessage("");
    try {
      const saved = await save.mutateAsync(draft);
      await utils.wechatBookImport.original.fetch(saved, { staleTime: 0 });
      await utils.wechatBookImport.originals.invalidate();
      // The reader might have closed while the network was slow.
      const local = recover(storageKey, source.storyId);
      if (!local || local.requestId === draft.requestId) finish();
      setMessage(t("已保存到小程序原稿。"));
    } catch {
      setMessage(t("暂未确认保存，请核对最新版本。草稿已保留。"));
      void utils.wechatBookImport.originals.invalidate();
      void read.refetch();
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  function paragraph(edit: Edit, key: string) {
    const local = draft?.edits.find(item => target(item) === target(edit));
    if (!editable || !editing || stale)
      return (
        <p key={key} className="whitespace-pre-wrap break-words">
          {edit.text}
        </p>
      );
    return (
      <textarea
        key={key}
        value={local?.text ?? edit.text}
        aria-label={t("修改原稿段落")}
        disabled={saving}
        maxLength={20000}
        className="my-1 min-h-28 w-full rounded border bg-transparent p-3 leading-loose"
        placeholder={t("在这里写下正文")}
        onChange={e =>
          update({ ...edit, text: e.currentTarget.value }, edit.text)
        }
      />
    );
  }
  return (
    <article className="mx-auto max-w-2xl space-y-6 leading-loose">
      <header>
        <p className="memory-space-eyebrow">
          {editable ? t("小程序原稿") : t("小程序原稿 · 只读")}
        </p>
        <h1>{title}</h1>
        {editable && !editing && (
          <button
            className="memory-link"
            onClick={() => {
              setEditing(true);
              setMessage("");
            }}
          >
            {t("修改正文")}
          </button>
        )}
      </header>
      {editable && editing && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-4 bg-background py-2">
          {!stale && (
            <button
              className="memory-button"
              disabled={!valid || saving}
              onClick={() => void commit()}
            >
              {saving ? t("保存中…") : t("保存正文")}
            </button>
          )}
          <button
            className="memory-link"
            disabled={saving}
            onClick={() => {
              if (!draft || window.confirm(t("放弃未保存的修改？"))) {
                finish();
                setMessage("");
              }
            }}
          >
            {draft ? t("放弃草稿") : t("取消")}
          </button>
          {!stale && draft && !valid && (
            <span className="text-sm">
              {t(
                "请分批保存，每次最多修改 128 段、共 2 万字，新增段落不能全为空格。"
              )}
            </span>
          )}
        </div>
      )}
      {editable && !saving && stale && (
        <section role="alert">
          <p>
            {t(
              "手机已有新版。下方是最新原稿，请先复制需要保留的草稿内容，再重新编辑。"
            )}
          </p>
          <textarea
            className="w-full"
            aria-label={t("未保存的草稿")}
            readOnly
            value={draft.edits.map(e => e.text).join("\n\n")}
          />
        </section>
      )}
      {message && <p role="status">{message}</p>}
      {cover && <OriginalPhoto source={source} photo={cover} />}
      {chapters.map(chapter => (
        <section key={chapter.id}>
          <h2 className="mb-3 font-medium">{chapter.title}</h2>
          {chapter.content.map(item =>
            item.photo ? (
              <OriginalPhoto key={item.id} source={source} photo={item.photo} />
            ) : (
              paragraph(
                { action: "edit", blockId: item.id, text: item.text ?? "" },
                item.id
              )
            )
          )}
          {editing &&
            !chapter.content.some(item => item.text !== undefined) &&
            paragraph(
              { action: "appendOwn", chapterId: chapter.id, text: "" },
              chapter.id
            )}
        </section>
      ))}
      {!chapters.length && <p>{t("这本故事还没有正文。")}</p>}
    </article>
  );
}

export function useWechatOriginals(
  enabled: boolean,
  search: string,
  accountId: number | null
) {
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
      {current && accountId !== null ? (
        <OriginalBody
          key={current.storyId}
          accountId={accountId}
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
