import { App } from "@modelcontextprotocol/ext-apps";
import { useEffect, useState, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  BookmarkPlus,
  Check,
  Feather,
  FileText,
  Paperclip,
  RefreshCw,
} from "lucide-react";
import { Button } from "./components/button";
import { t, locale, setLocale } from "../../i18n/runtime.js";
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

const app = new App({ name: "MuseCanto", version: __VERSION__ }, {}, { autoResize: true });
const controller = new AbortController();
async function call(name, args = {}) {
  const result = await app.callServerTool(
    { name, arguments: args },
    { signal: controller.signal, timeout: 120000 },
  );
  if (result.isError || !result.structuredContent)
    throw new Error(result.content?.[0]?.text || t("Operation failed"));
  return result.structuredContent;
}
function Picker({ data, pick, choose, read, busy, global }) {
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
              {global && items.length > 0 && <span className="result-count">{items.length}</span>}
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
                {a.excerpt && !global && <span>{a.excerpt}</span>}
              </button>
              <Button
                className="choose"
                size={global ? "icon-sm" : "sm"}
                title={global ? t("Keep for a task") : undefined}
                aria-label={global ? t("Keep for a task") : undefined}
                variant="outline"
                disabled={busy}
                onClick={() => choose(a)}
              >
                {global ? <BookmarkPlus /> : <Check />}
                {!global && t("Use this article")}
              </Button>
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
  const global = source === "picker";
  const browsing = ["picker", "search"].includes(data?.kind);
  function show(next) {
    setData(next);
    setFailure(null);
    op.clear();
    window.scrollTo(0, 0);
  }
  function display(name, args) {
    op.run(async () => {
      const next = await call(name, args);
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
    function theme() {
      const context = app.getHostContext() || {};
      setLocale(context.locale);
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
      if (result.isError)
        setFailure({ message: result.content?.[0]?.text || t("Operation failed") });
      else if (result.structuredContent) show(result.structuredContent);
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
        setSource(id);
        if (id === "picker") display("article_picker");
        if (id === "article") display("task_overview");
      })
      .catch((error) =>
        setFailure({
          message: error.message || t("Could not load the article. Try again."),
          retry: () => location.reload(),
        }),
      );
  }, []);
  const pick = (args) => display("article_picker", args);
  const open = (url) => op.run(() => app.openLink({ url }));
  const decide = (tool, p) => display(tool, { proposalId: p.proposalId });
  const choose = (a) => display(global ? "remember_article" : "bind_article", articleArgs(data, a));
  const read = (a) => {
    const scroll = window.scrollY;
    const listScroll = document.querySelector(".picker-results")?.scrollTop || 0;
    const focus = document.activeElement;
    const index = [...document.querySelectorAll(".read-row")].indexOf(focus);
    op.run(async () => {
      const result = await call(
        "read_article",
        articleArgs({ ...data, organizationSlug: a.organizationSlug || data.organizationSlug }, a),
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
  return (
    <main className={"compact " + (global ? "quick" : "task")} aria-busy={op.busy}>
      {kind !== "reader" && (data || failure || op.error) && (
        <header className="compact-head">
          <h1>
            <Feather />
            {browsing
              ? t("Article picker")
              : kind === "candidate"
                ? t("Article selected")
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
                {global ? t("Choose another article") : t("Article picker")}
              </Button>
            )}
            {!global &&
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
        clear={data && op.clear}
      />
      {browsing && (
        <Picker
          data={data}
          pick={pick}
          read={read}
          choose={choose}
          busy={op.busy}
          global={global}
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
          keep={
            global && data.returnTo.kind === "picker"
              ? () => display("remember_article", articleArgs(data.returnTo, current))
              : undefined
          }
        />
      )}
      {kind === "bound" && <Receipt>{t("Selected for this task")}</Receipt>}
      {kind === "saved" && (
        <Receipt>
          {t("Completed · {operation}", { operation: data.label })} ·{" "}
          {data.destination || data.organizationSlug}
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
            {!global && (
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
      {kind === "candidate" && (
        <p className="hint">
          {t(
            "To use this article with AI, open a task with at least one message. In its header, choose MuseCanto, then Use in this task.",
          )}
        </p>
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
