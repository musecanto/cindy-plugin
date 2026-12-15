import { useState, useEffect, useLayoutEffect, useRef } from "react";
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
import { EbookCard, Materials, Proposal, Reader } from "./reading";
import { askRuntime, hostLocale } from "./bridge";
import { ReferenceReader } from "./reference-reader";
import { readingKey, retainExcerpt } from "./reading-state";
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

async function loadShelf(base, query, previous, notes = false) {
  const offset = previous?.nextOffset ?? 0;
  const page = await request(notes ? "shelf_notes" : "shelf_list", { ...base, query: query || undefined, offset });
  return { ...page, notes, query, offset, items: previous ? [...previous.items, ...page.items] : page.items };
}

async function loadReferences(base, query, previous) {
  const offset = previous?.nextOffset ?? 0;
  const page = await request("list_materials", { ...base, query: query || undefined, offset });
  return { ...page, offset, items: previous ? [...previous.items, ...page.items] : page.items };
}

async function restoreDesk(args, isCurrent = () => true) {
  const { navigation: saved, cached, ...data } = await request("article_picker", args);
  const scope = {
    userId: data.userId, organizationSlug: data.organizationSlug,
    ...(args.background && { background: true }),
  };
  const page = { data, tab: saved?.tab === "stars" ? "stars" : "articles", stale: cached?.stale };
  if (!saved || !isCurrent()) return page;
  try {
    if (saved.tab === "refs") {
      let refs = cached?.materials ?? await loadReferences(scope, saved.refsQuery);
      while (isCurrent() && refs.nextOffset > refs.offset && refs.nextOffset <= saved.refsOffset)
        refs = await loadReferences(scope, saved.refsQuery, refs);
      page.refs = refs;
      page.tab = "refs";
    }
    if (saved.tab === "shelf") {
      let shelf = await loadShelf(scope, saved.shelfQuery, null, saved.shelfNotes);
      while (isCurrent() && shelf.nextOffset > shelf.offset && shelf.nextOffset <= saved.shelfOffset)
        shelf = await loadShelf(scope, saved.shelfQuery, shelf, saved.shelfNotes);
      page.shelf = shelf;
      page.tab = "shelf";
      if (saved.ebookId) {
        const item = shelf.items.find((m) => m.id === saved.ebookId) ||
          await request("shelf_item", { ...scope, ebookId: saved.ebookId }).catch((error) => {
            if (error.resetDesk) throw error;
            return null;
          });
        if (item) page.book = { item, scroll: saved.listScroll };
      }
    }
    if (saved.view === "reader" && saved.documentId) {
      const reader = cached?.reader ?? await request("read_article", { ...scope, documentId: saved.documentId });
      page.view = { ...reader, raw: saved.raw === true };
    } else if (saved.view === "draft" && !data.pending && data.books.length) {
      page.view = { kind: "draft" };
    } else if (saved.proposalId && saved.proposalId === data.pending?.proposalId) {
      page.view = { kind: "preview" };
    }
  } catch (error) {
    if (error.resetDesk) throw error;
    // Keep the freshly authorized list usable if the individual item disappeared.
    page.error = error;
  }
  if (page.view) page.view.scroll = saved.listScroll;
  page.scroll = page.view || page.book ? saved.scroll : saved.listScroll ?? saved.scroll;
  return page;
}

function DeskStart({ error }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // Avoid flashing the loading screen on a quick cache hit.
    const timer = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(timer);
  }, []);
  if (!visible && !error) return null;
  const label = t("Loading…");
  return (
    <main className="desk starting">
      {error ? (
        <Notice error={error} />
      ) : (
        <div className="desk-loader" role="status" aria-label={label}>
          <div className="desk-loader-mark" aria-hidden="true">
            <img src="icon.png" alt="" width="64" height="64" />
          </div>
          <div className="desk-loader-caption">
            <p className="desk-loader-wordmark" aria-hidden="true">MuseCanto</p>
            <p>{label}</p>
          </div>
        </div>
      )}
    </main>
  );
}

function Desk() {
  const op = useRequest();
  const [openBook, setOpenBook] = useState(null);
  const [data, setData] = useState();
  const [tab, setTab] = useState("articles");
  const [view, setView] = useState(null);
  const [stars, setStars] = useState([]);
  const [refs, setRefs] = useState();
  const [shelf, setShelf] = useState();
  const restoreScroll = useRef(null);
  const refreshTarget = useRef(null);
  const [refreshError, setRefreshError] = useState(null);
  const [layout, setLayout] = useState(() =>
    localStorage.getItem("musecanto.layout") === "list" ? "list" : "grid",
  );
  const [message, setMessage] = useState("");
  const base = { userId: data?.userId, organizationSlug: data?.organizationSlug };
  const book = { ...base, bookId: data?.bookId };
  useLayoutEffect(() => {
    if (!data?.organizationSlug) return;
    if (restoreScroll.current != null) {
      window.scrollTo(0, restoreScroll.current);
      restoreScroll.current = null;
    }
    // Preserve the original destination until a failed restore is retried or dismissed.
    if (op.busy || op.error) return;
    // Persist only navigation metadata. The resident cache lives in memory.
    const location = {
      defaultSlug: data.defaultSlug,
      organizationSlug: data.organizationSlug,
      bookId: data.bookId,
      query: data.query,
      offset: data.offset,
      tab,
      refsQuery: refs?.query,
      refsOffset: refs?.offset,
      ebookId: openBook?.item.id,
      shelfQuery: shelf?.query,
      shelfNotes: shelf?.notes,
      shelfOffset: shelf?.offset,
      view: view?.kind,
      documentId: view?.kind === "reader" ? view.article.id : undefined,
      raw: view?.raw,
      proposalId: view?.kind === "preview" ? data.pending?.proposalId : undefined,
      listScroll: openBook?.scroll ?? view?.scroll,
    };
    function save() {
      try {
        localStorage.setItem(
          "musecanto.navigation." + data.userId,
          JSON.stringify({ ...location, scroll: window.scrollY }),
        );
      } catch {
        // Navigation is optional when local storage is full.
      }
    }
    save();
    window.addEventListener("scrollend", save);
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("scrollend", save);
      window.removeEventListener("pagehide", save);
    };
  }, [data, tab, refs, shelf, view, openBook, op.busy, op.error]);

  function showPage(page, background = false) {
    if (!background || page.data.organizationSlug !== data?.organizationSlug)
      restoreScroll.current = page.scroll ?? 0;
    refreshTarget.current = page.stale ? page.data : null;
    setData(page.data);
    setTab(page.tab);
    setRefs(page.refs);
    setShelf(page.shelf);
    setOpenBook(page.book);
    setView(page.view);
    setMessage("");
    setStars(load(keyFor("stars", page.data), []));
  }
  function discardPage() {
    setData(null);
    setOpenBook(null);
    setView(null);
    setRefs(null);
    setShelf(null);
    setStars([]);
  }
  function browse(args) {
    setRefreshError(null);
    op.run(async () => {
      try {
        const page = await restoreDesk(args);
        showPage(page);
        if (page.error) throw page.error;
      } catch (error) {
        if (error.resetDesk && args.resume) discardPage();
        throw error;
      }
    });
  }
  useEffect(() => {
    if (!data || op.busy || refreshTarget.current !== data) return;
    refreshTarget.current = null;
    let current = true;
    // A late refresh must never undo navigation, reader changes or a new request.
    restoreDesk({ resume: true, userId: data.userId, background: true }, () => current)
      .then((page) => {
        if (!current) return;
        showPage(page, true);
        if (page.error) throw page.error;
      })
      .catch((error) => {
        if (!current) return;
        if (error.resetDesk) discardPage();
        setRefreshError({ message: error.message, retry: () => browse({ resume: true }) });
      });
    return () => { current = false; };
  }, [data, tab, refs, shelf, view, openBook, op.busy]);
  useEffect(() => {
    browse({ resume: true, allowCache: true });
  }, []);
  function browseShelf(query, previous, notes = false) {
    op.run(async () => {
      setShelf(await loadShelf(base, query, previous, notes));
      setTab("shelf");
      setMessage("");
    });
  }
  function openSource({ ebookId, noteId }) {
    op.run(async () => {
      const item = await request("shelf_item", { ...base, ebookId });
      if (tab !== "shelf") {
        setShelf(await loadShelf(base));
        setTab("shelf");
      }
      setOpenBook({ item, noteId, scroll: window.scrollY });
      window.scrollTo(0, 0);
    });
  }
  function references(query, previous) {
    op.run(async () => {
      setRefs(await loadReferences(base, query, previous));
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
    restoreScroll.current = view?.scroll || 0;
    setView(null);
    setMessage("");
  }
  function preview(draft) {
    op.run(async () => {
      const pending = await request("propose_article", { ...base, ...draft });
      setData({ ...data, pending });
      setView({ kind: "preview", scroll: view.scroll });
      window.scrollTo(0, 0);
    });
  }
  function decide(tool, p) {
    op.run(async () => {
      const result = await request(tool, { userId: data.userId, proposalId: p.proposalId });
      setData({ ...data, pending: null });
      if (p.excerpt) {
        setView(null);
        if (result.kind === "saved") {
          try {
            retainExcerpt(base, p);
            setMessage(t("Excerpt saved to references."));
          } catch {
            setMessage(
              t(
                "Excerpt saved to references, but the highlight could not be saved on this device.",
              ),
            );
          }
        }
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
  if (openBook) {
    const { item, scroll } = openBook;
    const key = readingKey(base, item);
    const version = item.renditionId;
    return (
      <ReferenceReader
        key={key + version}
        item={item}
        storageKey={key}
        load={(offset, downloadId, retry) => request("read_epub", {
          ...base, ebookId: item.id, version, offset, downloadId, retry,
        })}
        back={() => {
          restoreScroll.current = scroll || 0;
          setOpenBook(null);
        }}
        workspace={{
          scope: base, title: item.title, noteId: openBook.noteId,
          canSync: data.writable,
          read: () => request("reading_state", { ...base, ebookId: item.id }),
          write: (patch) =>
            request("save_reading", {
              ...base,
              ebookId: item.id,
              patch,
              requestId: crypto.randomUUID(),
            }),
          writable: data.writable && !data.pending,
          proposal:
            data.pending?.excerpt &&
            data.pending.location?.ebookId === item.id &&
            data.pending.organizationSlug === base.organizationSlug
              ? data.pending
              : null,
          targets: data.items,
          async target(documentId) {
            const pending = await request("excerpt_target", {
              ...base, proposalId: data.pending.proposalId, documentId,
            });
            setData({ ...data, pending });
          },
          async preview(title, note, isNew = false) {
            const { index, ratio, percent, start } = note;
            const location = {
              ebookId: item.id,
              noteId: note.id,
              index,
              ratio,
              percent,
              start,
              title: note.title,
            };
            const pending = await request("propose_material", {
              ...base,
              title,
              text: note.quote,
              comment: note.comment,
              selection: isNew ? note : undefined,
              location,
            });
            setData({ ...data, pending });
          },
          async decide(tool, p) {
            await request(tool, { userId: base.userId, proposalId: p.proposalId });
            setData({ ...data, pending: null });
          },
        }}
      />
    );
  }
  if (!data) return <DeskStart error={op.error || refreshError} />;
  const error = (
    <Notice
      busy={op.busy}
      error={op.error || refreshError}
      clear={() => { op.clear(); setRefreshError(null); }}
    />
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
            onRawChange={(raw) => setView({ ...view, raw })}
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
  const searching = tab === "shelf" ? shelf : tab === "refs" ? refs : data;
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
          <IconButton label={t("Refresh")} disabled={op.busy} onClick={() => browse({ resume: true })}>
            <RefreshCw />
          </IconButton>
          {(data.pending || (org && !!data.books.length)) && (
            <Button
              disabled={op.busy}
              onClick={() => {
                op.clear();
                setMessage("");
                setView({ kind: data.pending ? "preview" : "draft", scroll: window.scrollY });
                window.scrollTo(0, 0);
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
                if (value === "refs") references(refs?.query);
                else if (value === "shelf") browseShelf(shelf?.query, null, shelf?.notes);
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
                <TabsTrigger value="shelf" disabled={op.busy}>
                  <BookOpen />
                  {t("Bookshelf")}
                </TabsTrigger>
                <TabsTrigger value="refs" disabled={op.busy}>
                  <TextQuote />
                  {t("References")}
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {tab !== "stars" && (
              <SearchBox
                key={tab + base.organizationSlug + !!shelf?.notes}
                query={searching.query}
                busy={op.busy}
                placeholder={tab === "shelf" ? (shelf.notes ? t("Search reading notes") : t("Search books")) : articles ? t("Search this workspace") : t("Search references")}
                submit={(query) => (tab === "shelf" ? browseShelf(query, null, shelf.notes) : articles ? browse({ ...book, query }) : references(query))}
              />
            )}
          </div>
          {tab === "shelf" ? (
            <>
              <div className="shelf-tools shelf-actions">
                <Button size="sm" disabled={op.busy} variant="outline" onClick={() => browseShelf(undefined, null, !shelf.notes)}>
                  {shelf.notes ? t("Bookshelf") : t("Reading notes")}
                </Button>
                <Button size="sm" variant="ghost" asChild>
                  <a href={"https://musecanto.com/dashboard/" + encodeURIComponent(base.organizationSlug) + "/bookshelf"}>{t("Import on the web")} <ArrowUpRight /></a>
                </Button>
              </div>
              {!shelf.items.length && <Empty>{shelf.notes ? t("No reading notes found.") : t("Import EPUB, MOBI or AZW3 books in MuseCanto to read them here.")}</Empty>}
              <div className="materials">
                {shelf.items.map((item) => shelf.notes ? (
                  <button className="material sheet shelf-note" key={item.ebookId + ":" + item.note.id} disabled={op.busy}
                    onClick={() => openSource({ ebookId: item.ebookId, noteId: item.note.id })}>
                    <small>{item.title} · {item.note.title}</small>
                    <blockquote>{item.note.quote}</blockquote>
                    <p>{item.note.comment}</p>
                  </button>
                ) : (
                  <EbookCard key={item.id} item={item} busy={op.busy} scope={base} openBook={(entry) => {
                    setOpenBook({ item: entry, scroll: window.scrollY });
                    window.scrollTo(0, 0);
                  }} />
                ))}
              </div>
              {shelf.nextOffset != null && <Button variant="outline" disabled={op.busy} onClick={() => browseShelf(shelf.query, shelf, shelf.notes)}>{t("Load more books or notes")}</Button>}
            </>
          ) : tab === "refs" ? (
            <>
              <Materials
                items={refs.items}
                busy={op.busy}
                source={openSource}
              />
              {refs.nextOffset != null && (
                <Button
                  variant="outline"
                  disabled={op.busy}
                  onClick={() => references(refs.query, refs)}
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
