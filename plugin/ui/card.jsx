import { App } from "@modelcontextprotocol/ext-apps";
import { useEffect, useState, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  AtSign,
  BookOpen,
  Check,
  Feather,
  FileText,
  Paperclip,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { Button } from "./components/button";
import { t, locale, setHostLocale, actionLabel, destinationLabel } from "../../i18n/runtime.js";
import {
  useRequest,
  Notice,
  Receipt,
  Empty,
  IconButton,
  Workspace,
  Library,
  SearchBox,
  Pages,
  articleArgs,
  dateText,
  details,
  noResults,
} from "./common";
import { Reader, Manuscript, External, Proposal, Materials } from "./reading";
import { AccountGate } from "./account-gate";

const app = new App({ name: "MuseCanto", version: __VERSION__ }, {}, { autoResize: true });
const controller = new AbortController();

function viewError(text, details) {
  let envelope = details;
  const message = typeof text === "string" ? text.trim() : "";
  const json = message.startsWith("{") || message.startsWith("[");
  if (!envelope?.errorCode && json) {
    try {
      envelope = JSON.parse(message);
    } catch {
      // A truncated JSON reply is still not display copy.
    }
  }
  // Cindy can return Setup before dispatching the tool, including in a new chat.
  let accountSetup = details?.accountSetup;
  if (envelope?.errorCode === "SETUP_REQUIRED") {
    const groups = Array.isArray(envelope.setup?.groups) ? envelope.setup.groups : [];
    const expired = groups.some((group) => Array.isArray(group?.items) &&
      group.items.some((item) => item?.ref === "secret:account" && item.state === "expired"));
    accountSetup = expired ? "expired" : "missing";
  }
  return Object.assign(new Error((!json && message) || t("Operation failed")), {
    accountSetup,
    accessLost: details?.accessLost || !!accountSetup,
  });
}

function resultError(result) {
  return viewError(result.content?.[0]?.text, result.structuredContent);
}

async function call(name, args = {}) {
  let result;
  try {
    result = await app.callServerTool(
      { name, arguments: args },
      { signal: controller.signal, timeout: 120000 },
    );
  } catch (error) {
    throw viewError(error.message, error.data);
  }
  if (result.isError || !result.structuredContent || result.structuredContent.ok === false)
    throw resultError(result);
  return result.structuredContent;
}

// Cindy sends a plugin-resource mention to the model with its resolver and Resource ID.
// Keep the ID URL-safe and independent of titles, which may change or be duplicated.
function articleMention(data, article) {
  const target = JSON.stringify([data.userId, data.organizationSlug, article.id]);
  const bytes = new TextEncoder().encode(target);
  const id = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  if (id.length > 256) throw new Error(t("This article ID is too long to reference."));
  const title = article.name.replace(/\s+/g, " ").trim() || t("Article");
  return {
    type: "mentionChip",
    attrs: {
      kind: "plugin-resource",
      path: "cindy://plugin-resource/musecanto/resolve_article/" + id,
      label: title.length > 128 ? title.slice(0, 127).replace(/[\uD800-\uDBFF]$/, "") + "…" : title,
      sourceLabel: "MuseCanto",
    },
  };
}

function MentionGuide({ title, newChat, close }) {
  return (
    <aside className="mention-guide">
      <AtSign size={17} aria-hidden="true" />
      <div role="status" aria-live="polite" aria-atomic="true">
        <strong>{newChat ? t("New chats only support @ references") : t("Use @ in this input")}</strong>
        <p>{t("In the input, type")} <kbd>@mc</kbd> {t("and select this article to insert it.")}</p>
        <div className="guide-title" title={title}>{title}</div>
      </div>
      <IconButton label={t("Close")} onClick={close}><X /></IconButton>
    </aside>
  );
}

async function draft(args) {
  try {
    const result = await app.callServerTool(
      { name: "cindy.ui.draft", arguments: args },
      { signal: controller.signal, timeout: 10000 },
    );
    // Host tools return JSON in a text block, unlike the plugin's own tools.
    if (result.isError) throw new Error();
    const value = result.structuredContent ?? JSON.parse(result.content[0].text);
    if (!value?.revision) throw new Error();
    return value;
  } catch {
    throw new Error(t("Could not access the input. Return to an editable task and retry."));
  }
}

async function insertMention(mention) {
  // Check locally for an existing chip, including after the picker was reopened.
  // Never pass the user's draft to MuseCanto or rewrite it from this snapshot.
  let offset = 0;
  let revision;
  let json = "";
  do {
    const part = await draft({ mode: "read", offset, ...(revision && { revision }) });
    json += part.chunk;
    revision = part.revision;
    offset = part.nextOffset;
  } while (offset != null);
  const contains = (node) =>
    (node?.type === mention.type && node.attrs?.path === mention.attrs.path) ||
    node?.content?.some(contains);
  if (contains(JSON.parse(json))) return;
  await draft({
    mode: "append",
    document: {
      type: "doc",
      content: [{ type: "paragraph", content: [mention, { type: "text", text: " " }] }],
    },
  });
}

function Picker({ data, pick, choose, read, busy, quick, referenceButton }) {
  const base = { userId: data.userId, organizationSlug: data.organizationSlug };
  const book = { ...base, bookId: data.bookId };
  const items = data.items.filter((a) => a.type === "document");
  if (data.kind === "picker" && !data.organizations.length)
    return <Empty>{t("No readable workspaces. Check your membership in MuseCanto.")}</Empty>;
  return (
    <>
      <div className="picker-controls">
        {data.kind === "picker" && (
          <div className="filters">
            <Workspace
              data={data}
              choose={(organizationSlug) => pick({ userId: data.userId, organizationSlug })}
            />
            {!data.query && !!data.books.length && (
              <Library data={data} choose={(bookId) => pick({ ...base, bookId })} />
            )}
          </div>
        )}
        {data.organizationSlug && (
          <>
            <SearchBox
              query={data.query}
              key={data.organizationSlug}
              busy={busy}
              submit={(query) => pick({ ...book, query })}
            />
            <h2 className="section-title">
              {data.query ? t("Search results") : t("Recently updated")}
              {quick && items.length > 0 && <span className="result-count">{items.length}</span>}
            </h2>
          </>
        )}
      </div>
      {!data.organizationSlug ? (
        <Empty>
          {t("Choose a workspace to browse. You can also set a default in the plugin settings.")}
        </Empty>
      ) : (
        <div
          className="picker-results"
          key={JSON.stringify([data.organizationSlug, data.bookId, data.query, data.offset])}
        >
          {items.map((a) => (
            <section className="result" key={a.id}>
              <button className="read-row" disabled={busy} onClick={() => read(a)}>
                <strong title={a.name}>{a.name}</strong>
                <small>
                  {[
                    data.books?.find((b) => b.id === a.bookId)?.name || a.bookSlug,
                    dateText(a.updatedAt),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                {a.excerpt && !quick && <span>{a.excerpt}</span>}
              </button>
              {quick ? (
                referenceButton(data, a)
              ) : (
                <Button
                  className="choose"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => choose(a)}
                >
                  <Check />
                  {t("Use this article")}
                </Button>
              )}
            </section>
          ))}
          {!items.length && <Empty>{noResults(data)}</Empty>}
          {data.kind === "search" && data.nextOffset != null ? (
            <Button
              variant="outline"
              onClick={() => pick({ ...book, query: data.query, offset: data.nextOffset })}
            >
              {t("More results")}
            </Button>
          ) : (
            <Pages
              data={data}
              busy={busy}
              move={(offset) => pick({ ...book, query: data.query, offset })}
            />
          )}
        </div>
      )}
    </>
  );
}
function Card() {
  const [data, setData] = useState(null);
  const [source, setSource] = useState();
  const [failure, setFailure] = useState(null);
  const [, setLanguage] = useState(locale);
  const op = useRequest();
  const returning = useRef();
  useLayoutEffect(() => {
    if (!returning.current) return;
    const { scroll, index, listScroll } = returning.current;
    returning.current = null;
    window.scrollTo(0, scroll);
    document.querySelector(".picker-results")?.scrollTo(0, listScroll);
    const focus =
      document.querySelectorAll(".read-row")[index] || document.querySelector("#read-article");
    focus?.focus({ preventScroll: true });
  }, [data]);
  const quick = source === "picker" || source === "start-picker";
  const refreshing = useRef();
  const [added, setAdded] = useState(new Set());
  const [canInsert, setCanInsert] = useState(false);
  const [guide, setGuide] = useState(null);
  const [newChat, setNewChat] = useState(false);
  useLayoutEffect(() => {
    if (!guide) return;
    document.querySelector('.picker-results [data-guiding="true"]')?.scrollIntoView({ block: "nearest" });
    const timeout = setTimeout(() => setGuide(null), 5 * 60 * 1000);
    return () => clearTimeout(timeout);
  }, [guide]);
  const browsing = ["picker", "search"].includes(data?.kind);
  function show(next) {
    setData(next);
    setGuide(null);
    setFailure(null);
    op.clear();
    window.scrollTo(0, 0);
  }
  function openView() {
    setData(null);
    setGuide(null);
    setAdded(new Set());
    if (source === "article") display("task_overview");
    else display("article_picker", { cache: "resume" });
  }
  function display(name, args) {
    setFailure(null);
    op.run(async () => {
      let next;
      try {
        next = await call(name, args);
      } catch (error) {
        if (!error.accountSetup && (!error.accessLost || name !== "article_picker")) throw error;
        setData(null);
        setGuide(null);
        setAdded(new Set());
        setFailure({
          message: error.message,
          accountSetup: error.accountSetup,
          retry: () => display(name, { cache: "resume" }),
        });
        return;
      }
      show(next);
      if (["saved", "bound"].includes(next.kind)) {
        await app
          .updateModelContext({
            structuredContent: {
              operation: next.kind,
              article: next.article,
              savedResourceId: next.resourceId,
              organizationSlug: next.organizationSlug ?? next.article?.organizationSlug,
            },
          })
          .catch(() => {});
      }
    });
  }
  useEffect(() => {
    if (!quick || !data?.stale || op.busy || refreshing.current === data) return;
    refreshing.current = data;
    let current = true;
    const { userId, organizationSlug, bookId, query, offset } = data;
    const args = { userId, organizationSlug, bookId, query, offset, cache: "refresh" };
    call("article_picker", args)
      .then((page) => {
        if (!current || controller.signal.aborted) return;
        // Preserve the search field, scroll position and focused rows. The new
        // page owns membership and order, so deleted items disappear as well.
        const previous = new Map(data.items.map((item) => [item.id, item]));
        const items = page.items.map((item) => {
          const old = previous.get(item.id);
          return old && JSON.stringify(old) === JSON.stringify(item) ? old : item;
        });
        setData({ ...page, items });
      })
      .catch((error) => {
        if (!current || controller.signal.aborted) return;
        if (error.accessLost) {
          setData(null);
          setGuide(null);
          setAdded(new Set());
        }
        setFailure({
          message: error.message,
          accountSetup: error.accountSetup,
          retry: () => display("article_picker", error.accessLost ? { cache: "resume" } : args),
        });
      });
    return () => { current = false; };
  }, [quick, data, op.busy]);
  useEffect(() => {
    function theme() {
      const context = app.getHostContext() || {};
      const host = context.cindy;
      setNewChat(!host?.source?.sessionId);
      setCanInsert(!!host?.source?.sessionId && !!host.capabilities?.includes("draft"));
      setHostLocale(context);
      setLanguage(locale);
      document.documentElement.lang = locale;
      const limit = context.containerDimensions?.maxHeight;
      if (Number.isFinite(limit) && limit > 0)
        document.documentElement.style.setProperty("--available-height", limit + "px");
      else document.documentElement.style.removeProperty("--available-height");
      if (context.theme) document.documentElement.style.colorScheme = context.theme;
      for (const [key, value] of Object.entries(context.styles?.variables || {}))
        document.documentElement.style.setProperty(key, value);
    }
    app.onhostcontextchanged = theme;
    app.ontoolresult = (result) => {
      if (result.isError || result.structuredContent?.ok === false) {
        const error = resultError(result);
        setFailure({ message: error.message, accountSetup: error.accountSetup });
      } else if (result.structuredContent) show(result.structuredContent);
    };
    app.onteardown = async () => {
      controller.abort();
      return {};
    };
    app
      .connect()
      .then(() => {
        theme();
        const id = app.getHostContext()?.cindy?.source?.viewId;
        setSource(id ?? null);
        if (id === "picker" || id === "start-picker") display("article_picker", { cache: "resume" });
        if (id === "article") display("task_overview");
      })
      .catch((error) =>
        setFailure({
          message: error.message || t("Could not load the article. Try again."),
          retry: () => location.reload(),
        }),
      );
  }, []);
  const pick = (args) => display("article_picker", quick ? { ...args, cache: "select" } : args);
  const open = (url) => op.run(() => app.openLink({ url }));
  const decide = (tool, p) => display(tool, { proposalId: p.proposalId });
  const choose = (a) => display("bind_article", articleArgs(data, a));
  function referenceButton(list, article) {
    const key = JSON.stringify(articleArgs(list, article));
    const done = canInsert && added.has(key);
    const guiding = !canInsert && guide?.key === key;
    const label = done ? t("Inserted") : t("Insert");
    return (
      <Button
        className="choose cite"
        variant="outline"
        size="sm"
        title={label}
        aria-label={label + " · " + article.name}
        data-added={done}
        data-guiding={guiding}
        disabled={op.busy}
        onClick={() =>
          op.run(async () => {
            if (!canInsert) {
              setGuide(null);
              await call("prefer_article", articleArgs(list, article));
              setGuide({ key, title: article.name });
              return;
            }
            await insertMention(articleMention(list, article));
            setAdded((items) => new Set(items).add(key));
          })
        }
      >
        {done ? <Check /> : canInsert ? <Plus /> : <AtSign />}
        {label}
      </Button>
    );
  }
  const read = (a) => {
    const scroll = window.scrollY;
    const listScroll = document.querySelector(".picker-results")?.scrollTop || 0;
    const focus = document.activeElement;
    const index = [...document.querySelectorAll(".read-row")].indexOf(focus);
    op.run(async () => {
      const result = await call(
        "read_article",
        articleArgs(browsing ? data : { ...data, organizationSlug: a.organizationSlug }, a),
      );
      show({ ...result, returnTo: data, index, scroll, listScroll });
    });
  };
  function back() {
    returning.current = data;
    show(data.returnTo);
  }
  const current = data?.article,
    candidate = data?.candidate,
    kind = data?.kind;
  // Wait for Cindy to identify the surface before the first auto-resize measurement.
  if (source === undefined && !data && !failure) return null;
  const accountSetup = (op.error || failure)?.accountSetup;
  if (accountSetup) {
    return (
      <main className="compact account-gate-frame" data-popover={quick}>
        <AccountGate state={accountSetup} check={openView} busy={op.busy} />
      </main>
    );
  }
  return (
    <main className={"compact " + (quick ? "quick" : "task")} aria-busy={op.busy}>
      {kind !== "reader" && (data || failure || op.error) && (
        <header className="compact-head">
          <h1>
            <Feather />
            {browsing
              ? quick ? t("Reference articles") : t("Article picker")
              : kind === "reference"
                ? t("Referenced article")
                : kind === "materials"
                  ? data.attached
                    ? t("Attached references")
                    : t("My references")
                  : kind === "proposal"
                    ? t("Review changes")
                    : kind === "workspaces"
                      ? t("Workspace")
                      : t("Current article")}
          </h1>
          <nav id="nav" className="actions">
            {!browsing && (
              <Button
                id="browse-articles"
                variant="outline"
                disabled={op.busy}
                size="sm"
                onClick={() => pick()}
              >
                {t("Article picker")}
              </Button>
            )}
            {quick && browsing && (
              <small>{t("Click a title to preview")}</small>
            )}
            {!quick &&
              (kind === "overview" ? (
                <IconButton label={t("Refresh")} onClick={() => display("task_overview")}>
                  <RefreshCw />
                </IconButton>
              ) : (
                <Button
                  id="show-current"
                  variant="ghost"
                  size="sm"
                  onClick={() => display("task_overview")}
                >
                  {t("Current article")}
                </Button>
              ))}
          </nav>
        </header>
      )}
      <Notice
        {...op}
        busy={!data || op.busy}
        error={op.error || failure}
        initial={!data}
        clear={data && (() => { setFailure(null); op.clear(); })}
      />
      {browsing && (
        <Picker
          data={data}
          pick={pick}
          read={read}
          choose={choose}
          busy={op.busy}
          quick={quick}
          referenceButton={referenceButton}
        />
      )}
      {kind === "reader" && (
        <Reader
          data={data}
          open={open}
          back={back}
          busy={op.busy}
          library={data.returnTo.books?.find((b) => b.id === current.bookId)}
          workspace={
            data.returnTo.organizations?.find((o) => o.slug === current.organizationSlug)?.name
          }
          action={quick && referenceButton(data.returnTo, current)}
        />
      )}
      {!canInsert && guide && (
        <MentionGuide title={guide.title} newChat={newChat} close={() => setGuide(null)} />
      )}
      {kind === "bound" && <Receipt>{t("Selected for this task")}</Receipt>}
      {kind === "saved" && (
        <Receipt>
          {t("Completed · {operation}", { operation: actionLabel(data) })} ·{" "}
          {destinationLabel(data) || data.organizationSlug}
        </Receipt>
      )}
      {current && kind !== "reader" && (
        <section className="sheet selected">
          <small>{details(current)}</small>
          <h2>{current.name}</h2>
          <div className="actions">
            {kind !== "article" && (
              <Button id="read-article" size="sm" onClick={() => read(current)}>
                <BookOpen />
                {t("Read in Cindy")}
              </Button>
            )}
            <External article={current} open={open} />
            {kind === "reference" ? (
              <Button size="sm" disabled={op.busy} onClick={() => choose(current)}>
                {t("Use in this task")}
              </Button>
            ) : (
              <Button
                id="references"
                variant="ghost"
                size="sm"
                onClick={() =>
                  display("list_materials", {
                    organizationSlug: current.organizationSlug,
                    attached: true,
                  })
                }
              >
                <Paperclip />
                {t("View attached references")}
              </Button>
            )}
          </div>
          {kind === "article" && (
            <>
              {!data.editable && (
                <p>{t("Keep the original formatting by saving your changes as a new article.")}</p>
              )}
              <Manuscript text={data.markdown} />
            </>
          )}
        </section>
      )}
      {kind === "overview" && !current && !candidate && !data.pending && (
        <Empty icon={FileText}>{t("This task has no article yet.")}</Empty>
      )}
      {candidate &&
        (candidate.id !== current?.id ||
          candidate.organizationSlug !== current?.organizationSlug) && (
          <section className="sheet candidate">
            <small>
              {t("Kept for a task · {workspace}", { workspace: candidate.organizationSlug })}
            </small>
            <h2>{candidate.name}</h2>
            <Button
              disabled={op.busy || !!data.pending}
              onClick={() =>
                display(
                  "bind_article",
                  articleArgs({ ...data, organizationSlug: candidate.organizationSlug }, candidate),
                )
              }
            >
              {t("Use in this task")}
            </Button>
          </section>
        )}
      {(kind === "proposal" || data?.pending) && (
        <Proposal proposal={data.pending || data} decide={decide} busy={op.busy} />
      )}
      {kind === "materials" && (
        <>
          {data.target && (
            <div className="line">
              <small>{data.target.name}</small>
              <Button
                size="sm"
                variant="outline"
                disabled={op.busy}
                onClick={() =>
                  display("list_materials", {
                    organizationSlug: data.organizationSlug,
                    attached: !data.attached,
                  })
                }
              >
                <Paperclip />
                {data.attached ? t("Choose from references") : t("View attached references")}
              </Button>
            </div>
          )}
          {!data.attached && (
            <SearchBox
              query={data.query}
              placeholder={t("Search references")}
              busy={op.busy}
              submit={(query) =>
                display("list_materials", {
                  organizationSlug: data.organizationSlug,
                  query: query || undefined,
                })
              }
            />
          )}
          <Materials
            items={data.items}
            busy={op.busy}
            attach={
              !data.attached && data.target
                ? (materialId) =>
                    display("propose_material", {
                      organizationSlug: data.organizationSlug,
                      documentId: data.target.id,
                      materialId,
                    })
                : null
            }
          />
          {data.nextOffset != null && (
            <Button
              variant="outline"
              onClick={() =>
                display("list_materials", {
                  organizationSlug: data.organizationSlug,
                  attached: data.attached,
                  query: data.query,
                  offset: data.nextOffset,
                })
              }
            >
              {t("More references")}
            </Button>
          )}
        </>
      )}
      {kind === "workspaces" && (
        <>
          {data.items.map((org) => (
            <Button
              className="space-row"
              key={org.slug}
              variant="outline"
              onClick={() => pick({ userId: data.userId, organizationSlug: org.slug })}
            >
              {org.name}
              <small>{org.slug}</small>
            </Button>
          ))}
          {!data.items.length && (
            <Empty>{t("No workspaces are available for this account.")}</Empty>
          )}
          {data.nextOffset != null && (
            <Button onClick={() => display("workspaces", { offset: data.nextOffset })}>
              {t("More workspaces")}
            </Button>
          )}
        </>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<Card />);
