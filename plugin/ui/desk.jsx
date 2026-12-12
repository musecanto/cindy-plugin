import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  BookOpen,
  BookMarked,
  BookmarkPlus,
  Clock3,
  Feather,
  Files,
  FolderOpen,
  LayoutGrid,
  List,
  PenLine,
  RefreshCw,
  Star,
  TextQuote,
} from "lucide-react";
import { Button } from "./components/button";
import { Tabs, TabsList, TabsTrigger } from "./components/tabs";
import { Badge } from "./components/badge";
import { Input } from "./components/input";
import { Textarea } from "./components/textarea";
import {
  useRequest,
  Notice,
  Empty,
  IconButton,
  Workspace,
  Library,
  LibraryIcon,
  SearchBox,
  Pages,
  Back,
  Receipt,
  dateText,
  noResults,
  articleArgs,
} from "./common";
import { Materials, Proposal, Reader } from "./reading";
import { askRuntime, hostLocale } from "./bridge";
import { Bookshelf } from "./bookshelf.jsx";
import { Landscape } from "./landscape";
import { t, locale } from "../../i18n/runtime.js";

const request = (tool, args = {}) => askRuntime("musecanto.desk", { type: "request", tool, args });
const keyFor = (name, data) =>
  "musecanto." + name + "." + JSON.stringify([data.userId, data.organizationSlug]);
function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function Draft({ data, busy, submit, back }) {
  const key = keyFor("draft", data);
  const [draft, setDraft] = useState(() =>
    load(key, { bookId: data.bookId, name: "", markdown: "" }),
  );
  const [failed, setFailed] = useState(false);
  const [discard, setDiscard] = useState(false);
  function update(change) {
    setDiscard(false);
    const next = { ...draft, ...change };
    setDraft(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  const valid =
    draft.name.trim() && draft.markdown.trim() && data.books.some((b) => b.id === draft.bookId);
  return (
    <section className="writer paper">
      <div className="line">
        <Back onClick={back} />
        <small>{failed ? t("Local save failed. Keep this page open.") : t("Local draft")}</small>
      </div>
      <div className="line">
        <Feather size={18} />
        <span className="truncate">
          {data.organizations.find((o) => o.slug === data.organizationSlug)?.name}
        </span>
        <Library
          data={{ ...data, bookId: draft.bookId }}
          choose={(bookId) => update({ bookId })}
          disabled={busy}
        />
      </div>
      <Input
        aria-label={t("Article title")}
        className="title-input"
        maxLength={150}
        value={draft.name}
        placeholder={t("Article title")}
        onChange={(e) => update({ name: e.target.value })}
        disabled={busy}
      />
      <Textarea
        aria-label={t("Article body")}
        value={draft.markdown}
        maxLength={100000}
        placeholder={t("Start writing in Markdown…")}
        onChange={(e) => update({ markdown: e.target.value })}
        disabled={busy}
      />
      <div className="line">
        <small>
          {t("{count} characters", { count: draft.markdown.length.toLocaleString(locale) })}
        </small>
        <Button disabled={busy || !valid || !data.writable} onClick={() => submit(draft)}>
          {t("Preview before saving")}
          <ArrowUpRight />
        </Button>
      </div>
      {!data.writable && (
        <p>
          {t("This connection is read-only. Connect with writing access in the plugin settings.")}
        </p>
      )}
      {localStorage.getItem(key) && (
        <div className="actions">
          {discard ? (
            <>
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => {
                  localStorage.removeItem(key);
                  back();
                }}
              >
                {t("Confirm discard local draft")}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setDiscard(false)}>
                {t("Cancel")}
              </Button>
            </>
          ) : (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDiscard(true)}>
              {t("Discard local draft")}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function Story({ article, book, featured, starred, onStar, read, keep, busy }) {
  const date = dateText(article.updatedAt);
  return (
    <article className={featured ? "feature story" : "story"}>
      {featured && <Landscape />}
      <div className="byline">
        {featured ? (
          <>
            <Clock3 size={14} />
            {t("Recently updated")}
            <span>·</span>
            {date}
          </>
        ) : (
          <>
            <LibraryIcon emoji={book?.emoji} />
            <span className="truncate">{book?.name || article.bookSlug || t("Article")}</span>
          </>
        )}
        {!featured && article.publishStatus && (
          <Badge variant="secondary" className={"state " + article.publishStatus}>
            {article.publishStatus === "published" ? t("Published") : t("Draft")}
          </Badge>
        )}
      </div>
      <h2>
        <button type="button" disabled={busy} onClick={read}>
          {article.name}
        </button>
      </h2>
      <p>{article.excerpt}</p>
      <footer>
        {featured ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={read}>
            <BookOpen />
            {t("Read article")}
          </Button>
        ) : (
          <time>{date}</time>
        )}
        <IconButton
          label={starred ? t("Remove star") : t("Star article")}
          aria-pressed={starred}
          onClick={onStar}
        >
          <Star fill={starred ? "currentColor" : "none"} />
        </IconButton>
        <IconButton label={t("Keep for a task")} disabled={busy} onClick={keep}>
          <BookmarkPlus />
        </IconButton>
      </footer>
    </article>
  );
}

async function downloadReference(base, item, progress, cancelled) {
  const parts = [];
  let offset = 0,
    size;
  progress(0);
  do {
    const { chunks } = await request("read_epub", { ...base, materialId: item.id, offset });
    if (cancelled()) return;
    if (!chunks?.length) throw new Error(t("Incomplete EPUB download."));
    for (const chunk of chunks) {
      size ??= chunk.size;
      if (
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        size > 50 * 1024 * 1024 ||
        size !== chunk.size ||
        offset !== chunk.offset ||
        typeof chunk.data !== "string" ||
        !chunk.data.length ||
        chunk.data.length > 3 * 1024 * 1024
      )
        throw new Error(t("Incomplete EPUB download."));
      const bytes = Uint8Array.from(atob(chunk.data), (c) => c.charCodeAt(0));
      if (!bytes.length || offset + bytes.length > size)
        throw new Error(t("Incomplete EPUB download."));
      parts.push(bytes);
      offset += bytes.length;
      progress(Math.round((100 * offset) / size));
    }
  } while (offset < size);
  return new File(parts, item.epubName || "book.epub", { type: "application/epub+zip" });
}
function Desk() {
  const op = useRequest();
  const [shelf, setShelf] = useState(null);
  const [data, setData] = useState();
  const [tab, setTab] = useState("articles");
  const [view, setView] = useState(null);
  const [stars, setStars] = useState([]);
  const [refs, setRefs] = useState();
  const [layout, setLayout] = useState(() =>
    localStorage.getItem("musecanto.layout") === "list" ? "list" : "grid",
  );
  const [message, setMessage] = useState("");
  const base = { userId: data?.userId, organizationSlug: data?.organizationSlug };
  const book = { ...base, bookId: data?.bookId };
  function browse(args) {
    op.run(async () => {
      const result = await request("article_picker", args);
      setData(result);
      setTab("articles");
      setView(null);
      setMessage("");
      setRefs(null);
      setStars(load(keyFor("stars", result), []));
      window.scrollTo(0, 0);
    });
  }
  useEffect(() => {
    browse({});
  }, []);
  function references(query, offset = 0) {
    op.run(async () => {
      const result = await request("list_materials", {
        ...base,
        query: query || undefined,
        offset,
      });
      setRefs({ ...result, items: offset ? [...refs.items, ...result.items] : result.items });
      setTab("refs");
      setMessage("");
    });
  }
  function star(article) {
    const next = stars.some((s) => s.id === article.id)
      ? stars.filter((s) => s.id !== article.id)
      : [article, ...stars];
    op.run(() => {
      localStorage.setItem(keyFor("stars", data), JSON.stringify(next));
      setStars(next);
    });
  }
  function read(article) {
    op.run(async () => {
      const reader = await request("read_article", articleArgs(data, article));
      setView({ ...reader, scroll: window.scrollY });
      setMessage("");
      window.scrollTo(0, 0);
    });
  }
  function keep(article) {
    op.run(async () => {
      const result = await request(
        "remember_article",
        articleArgs(
          { ...data, organizationSlug: article.organizationSlug || data.organizationSlug },
          article,
        ),
      );
      setMessage(
        t("Kept “{title}”. Open MuseCanto in a task header to use it.", {
          title: result.article.name,
        }),
      );
      window.scrollTo(0, 0);
    });
  }
  function back() {
    if (op.busy) return;
    op.clear();
    setView(null);
    setMessage("");
    requestAnimationFrame(() => window.scrollTo(0, view?.scroll || 0));
  }
  function preview(draft) {
    op.run(async () => {
      const pending = await request("propose_article", { ...base, ...draft });
      setData({ ...data, pending });
      setView({ kind: "preview" });
      window.scrollTo(0, 0);
    });
  }
  function decide(tool, p) {
    op.run(async () => {
      const result = await request(tool, { userId: data.userId, proposalId: p.proposalId });
      setData({ ...data, pending: null });
      if (p.excerpt) {
        setView(null);
        if (result.kind === "saved") setMessage(t("Excerpt saved to references."));
        return;
      }
      if (result.kind === "saved") {
        localStorage.removeItem(
          keyFor("draft", {
            ...data,
            organizationSlug: result.organizationSlug ?? p.organizationSlug,
          }),
        );
        setView({ kind: "saved", article: result.article });
      } else setView(p.organizationSlug === base.organizationSlug ? { kind: "draft" } : null);
    });
  }
  const shelfButton = (
    <Button
      className="shelf-open"
      variant="outline"
      onClick={() => {
        setShelf({});
        window.scrollTo(0, 0);
      }}
    >
      <BookOpen />
      {t("Local bookshelf")}
    </Button>
  );
  if (shelf)
    return (
      <Bookshelf
        back={() => setShelf(null)}
        download={
          shelf.item
            ? (progress, cancelled) => downloadReference(base, shelf.item, progress, cancelled)
            : null
        }
        workspace={
          base.organizationSlug && {
            writable: data.writable && !data.pending,
            proposal: data.pending?.excerpt ? data.pending : null,
            async preview(bookId, title, text) {
              const pending = await request("propose_material", { ...base, title, text });
              setData({ ...data, pending: { ...pending, bookId } });
            },
            async decide(tool, p) {
              await request(tool, { userId: base.userId, proposalId: p.proposalId });
              setData({ ...data, pending: null });
            },
          }
        }
      />
    );
  const error = <Notice {...op} initial={!data} />;
  if (!data)
    return (
      <main className="desk">
        <div className="welcome">
          <Landscape />
          <Brand />
          {shelfButton}
        </div>
        <Notice {...op} initial clear={null} />
      </main>
    );
  if (view)
    return (
      <main className="desk focused">
        {error}
        {message && <Receipt>{message}</Receipt>}
        {view.kind === "draft" && <Draft data={data} busy={op.busy} submit={preview} back={back} />}
        {view.kind === "preview" && (
          <>
            <Back onClick={back} />
            <Proposal proposal={data.pending} decide={decide} busy={op.busy} />
          </>
        )}
        {view.kind === "reader" && (
          <Reader
            data={view}
            busy={op.busy}
            keep={() => keep(view.article)}
            back={back}
            library={data.books.find((b) => b.id === view.article.bookId)}
            workspace={data.organizations.find((o) => o.slug === data.organizationSlug)?.name}
          />
        )}
        {view.kind === "saved" && (
          <div className="paper">
            <Receipt>{t("Article created")}</Receipt>
            <h1>{view.article.name}</h1>
            <div className="actions">
              <Button
                onClick={() =>
                  browse({
                    userId: data.userId,
                    organizationSlug: view.article.organizationSlug,
                    bookId: view.article.bookId,
                  })
                }
              >
                {t("Back to library")}
              </Button>
              <Button variant="outline" onClick={() => keep(view.article)}>
                {t("Keep for a task")}
              </Button>
            </div>
          </div>
        )}
      </main>
    );
  const articles = tab === "articles";
  const searching = tab === "refs" ? refs : data;
  const items = articles ? data.items : stars;
  const feature = articles && !data.query && !data.offset && layout === "grid";
  const org = !!base.organizationSlug;
  const resume = org && load(keyFor("draft", data), null);
  const title = data.pending ? t("Review changes") : resume ? t("Resume draft") : t("New draft");
  return (
    <main className="desk" aria-busy={op.busy}>
      <header className="mast">
        <Brand />
        {!!data.organizations.length && (
          <Workspace
            data={data}
            disabled={op.busy}
            choose={(slug) => browse({ userId: data.userId, organizationSlug: slug })}
          />
        )}
        <div className="actions">
          {shelfButton}
          <IconButton label={t("Refresh")} disabled={op.busy} onClick={() => browse({})}>
            <RefreshCw />
          </IconButton>
          {(data.pending || (org && !!data.books.length)) && (
            <Button
              disabled={op.busy}
              onClick={() => {
                op.clear();
                setMessage("");
                setView({ kind: data.pending ? "preview" : "draft" });
              }}
            >
              <PenLine />
              {title}
            </Button>
          )}
        </div>
      </header>
      {error}
      {message && <Receipt>{message}</Receipt>}
      {!org ? (
        <Empty icon={FolderOpen}>
          {!data.organizations.length
            ? t("No readable workspaces. Check your membership in MuseCanto.")
            : t("Choose a workspace to browse. You can also set a default in the plugin settings.")}
        </Empty>
      ) : (
        <>
          <div className="shelf-tabs">
            <Tabs
              value={tab}
              onValueChange={(value) => {
                if (value === "refs") references();
                else {
                  setTab(value);
                  setMessage("");
                  op.clear();
                }
              }}
            >
              <TabsList variant="line" aria-label={t("MuseCanto sections")}>
                <TabsTrigger value="articles" disabled={op.busy}>
                  <Files />
                  {t("Articles")}
                </TabsTrigger>
                <TabsTrigger value="stars" disabled={op.busy}>
                  <Star />
                  {t("Starred")}
                </TabsTrigger>
                <TabsTrigger value="refs" disabled={op.busy}>
                  <TextQuote />
                  {t("References")}
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {tab !== "stars" && (
              <SearchBox
                key={tab + base.organizationSlug}
                query={searching.query}
                busy={op.busy}
                placeholder={articles ? t("Search this workspace") : t("Search references")}
                submit={(query) => (articles ? browse({ ...book, query }) : references(query))}
              />
            )}
          </div>
          {tab === "refs" ? (
            <>
              <Materials
                items={refs.items}
                busy={op.busy}
                download={(item) => {
                  setShelf({ item });
                  window.scrollTo(0, 0);
                }}
              />
              {refs.nextOffset != null && (
                <Button
                  variant="outline"
                  disabled={op.busy}
                  onClick={() => references(refs.query, refs.nextOffset)}
                >
                  {t("More references")}
                </Button>
              )}
            </>
          ) : (
            <>
              <div className="shelf-tools">
                {articles && !data.query && !!data.books.length ? (
                  <Library
                    data={data}
                    disabled={op.busy}
                    choose={(bookId) => browse({ ...base, bookId })}
                  />
                ) : (
                  <h2>
                    {articles
                      ? data.query
                        ? t("Search results")
                        : t("Articles")
                      : t("Starred on this device")}
                  </h2>
                )}
                <div className="layout-switch">
                  {[
                    ["grid", LayoutGrid, t("Grid view")],
                    ["list", List, t("List view")],
                  ].map(([mode, Icon, label]) => (
                    <IconButton
                      key={mode}
                      label={label}
                      aria-pressed={mode === layout}
                      onClick={() => {
                        setLayout(mode);
                        localStorage.setItem("musecanto.layout", mode);
                      }}
                    >
                      <Icon />
                    </IconButton>
                  ))}
                </div>
              </div>
              <div className={"stories " + layout}>
                {items.map((a, i) => (
                  <Story
                    key={a.id}
                    article={a}
                    featured={feature && i === 0}
                    busy={op.busy}
                    book={data.books.find((b) => b.id === a.bookId)}
                    starred={stars.some((s) => s.id === a.id)}
                    onStar={() => star(a)}
                    read={() => read(a)}
                    keep={() => keep(a)}
                  />
                ))}
              </div>
              {!items.length && (
                <Empty icon={BookMarked}>
                  {articles
                    ? noResults(data)
                    : t("Star an article to keep it here on this device.")}
                </Empty>
              )}
              {articles && (
                <Pages
                  data={data}
                  busy={op.busy}
                  move={(offset) => browse({ ...book, query: data.query, offset })}
                />
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
function Brand() {
  return (
    <div className="brand">
      <img src="icon.png" alt="" />
      MuseCanto
    </div>
  );
}
awaitHost();
async function awaitHost() {
  await hostLocale();
  document.documentElement.lang = locale;
  createRoot(document.getElementById("root")).render(<Desk />);
}
