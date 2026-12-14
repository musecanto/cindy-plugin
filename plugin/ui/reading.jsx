import { useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  NotebookPen,
  ArrowRight,
  ArrowUpRight,
  Check,
  CodeXml,
  BookOpen,
  FileText,
  BookmarkPlus,
} from "lucide-react";
import { Button } from "./components/button";
import { Badge } from "./components/badge";
import { Back, Empty, IconButton, LibraryIcon } from "./common";
import { cardReading, readingKey, materialTitle } from "./reading-state";
import { t } from "../../i18n/runtime.js";

export function External({ article, open }) {
  let url;
  try {
    url = new URL(article.url);
  } catch {
    return null;
  }
  if (url.origin !== "https://musecanto.com" || url.username || url.password) return null;
  const label = (
    <>
      <span>{t("Open in MuseCanto")}</span>
      <ArrowUpRight />
    </>
  );
  return open ? (
    <Button
      variant="outline"
      size="sm"
      aria-label={t("Open in MuseCanto")}
      title={t("Open in MuseCanto")}
      onClick={() => open(url.href)}
    >
      {label}
    </Button>
  ) : (
    <Button variant="outline" size="sm" asChild>
      <a href={url.href} aria-label={t("Open in MuseCanto")} title={t("Open in MuseCanto")}>
        {label}
      </a>
    </Button>
  );
}

// Manuscripts are untrusted data. Render links as text and never fetch remote images.
const components = {
  a: ({ children }) => <span className="link-text">{children}</span>,
  img: ({ alt }) => <em>{alt || t("Image")}</em>,
  input: ({ checked }) => <span>{checked ? "☑ " : "☐ "}</span>,
};
export function Manuscript({ text, raw }) {
  if (!text?.trim()) return <Empty icon={FileText}>{t("This article has no text yet.")}</Empty>;
  if (raw) return <pre className="manuscript">{text}</pre>;
  return (
    <div className="prose">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </Markdown>
    </div>
  );
}
export function Reader({ data, open, keep, action, busy, back, workspace, library, onRawChange }) {
  const [localRaw, setLocalRaw] = useState(false);
  const raw = onRawChange ? !!data.raw : localRaw;
  const { article } = data;
  const revision = article.version != null && t("Revision {version}", { version: article.version });
  return (
    <article className="reader paper">
      <header className="reading-bar">
        <nav id="nav">
          <Back onClick={back} label={open ? t("Back to article details") : t("Back")} />
        </nav>
        <strong className="reading-title truncate" aria-hidden="true" title={article.name}>
          {article.name}
        </strong>
        <div className="line">
          <IconButton
            label={raw ? t("Reading view") : t("Markdown source")}
            aria-pressed={raw}
            onClick={() => (onRawChange ?? setLocalRaw)(!raw)}
          >
            {raw ? <BookOpen /> : <CodeXml />}
          </IconButton>
        </div>
        <div className="actions">
          <External article={article} open={open} />
          {action}
          {keep && (
            <Button
              disabled={busy}
              size="sm"
              onClick={keep}
              aria-label={t("Keep for a task")}
              title={t("Keep for a task")}
            >
              <BookmarkPlus />
              <span>{t("Keep for a task")}</span>
            </Button>
          )}
        </div>
      </header>
      <div className="reading-meta">
        <Badge variant="secondary">{t("Read only")}</Badge>
        {library && <LibraryIcon emoji={library.emoji} />}
        <small>
          {[workspace, library?.name || article.book, revision].filter(Boolean).join("  ·  ")}
        </small>
      </div>
      <h1>{article.name}</h1>
      <Manuscript text={data.markdown} raw={raw} />
    </article>
  );
}
export function Proposal({ proposal: p, decide, busy }) {
  return (
    <section className="sheet review">
      <Badge variant="secondary">{t("Review changes")}</Badge>
      <small>
        {[
          p.organizationSlug,
          p.destination,
          p.version != null && t("Revision {version}", { version: p.version }),
        ]
          .filter(Boolean)
          .join(" / ")}
      </small>
      <h2>{p.title || p.label}</h2>
      {p.diff && (
        <>
          <small>{t("Starting at line {line}", { line: p.diff.line })}</small>
          <div className="diff">
            <div className="before">
              <strong>{t("Before")}</strong>
              <pre>{p.diff.before || t("(Added)")}</pre>
            </div>
            <div className="after">
              <strong>{t("After")}</strong>
              <pre>{p.diff.after || t("(Removed)")}</pre>
            </div>
          </div>
        </>
      )}
      {p.text && <pre className="preview">{p.text}</pre>}
      {p.sourceUrl && <p>{p.sourceUrl}</p>}
      {p.attempted && (
        <p>{t("The previous save is unconfirmed. Retry to retrieve its original result.")}</p>
      )}
      <div className="actions">
        <Button className="primary" disabled={busy} onClick={() => decide("confirm_save", p)}>
          <Check />
          {p.attempted ? t("Retry previous save") : p.label}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => decide("dismiss_preview", p)}>
          {p.attempted ? t("Result verified; close preview") : t("Dismiss preview")}
        </Button>
      </div>
    </section>
  );
}
function EpubCard({ item, scope, openBook, busy }) {
  const key = readingKey(scope, item);
  const { saved, count } = cardReading(key, item);
  const title = materialTitle(item);
  const subtitle = saved.title || item.epubName?.replace(/\.epub$/i, "").split("+-+")[0];
  const detail = saved.chapter || (item.preview && item.preview !== title ? item.preview : "");
  return (
    <button
      type="button"
      className="material sheet epub-card"
      disabled={busy}
      onClick={() => openBook(item)}
    >
      <span className="epub-jacket" aria-hidden="true">
        <BookOpen size={24} />
        <span>EPUB</span>
      </span>
      <span className="epub-info">
        <strong>{title}</strong>
        {subtitle && subtitle !== title && <span>{subtitle}</span>}
        {detail && detail !== subtitle && <small>{detail}</small>}
      </span>
      <span className="epub-details">
        <span className="epub-start">
          {saved.chapter ? t("Continue reading") : t("Start reading")}
          <ArrowRight size={15} />
        </span>
        {count > 0 && (
          <span>
            <NotebookPen size={14} />
            {t("{count} notes", { count })}
          </span>
        )}
        {saved.chapter && <span>{saved.percent}%</span>}
      </span>
      {saved.chapter && (
        <progress aria-label={t("Reading progress")} max={100} value={saved.percent} />
      )}
    </button>
  );
}
export function Materials({ items, attach, busy, scope, openBook }) {
  if (!items.length) return <Empty>{t("No references yet.")}</Empty>;
  return (
    <div className="materials">
      {items.map((m, i) =>
        m.kind === "epub" && openBook ? (
          <EpubCard key={m.id} item={m} busy={busy} scope={scope} openBook={openBook} />
        ) : (
          <section key={m.id || i} className="material sheet">
            {m.kind === "epub" ? (
              <div className="book-kicker">
                <BookOpen size={17} /> EPUB
              </div>
            ) : (
              <FileText size={17} />
            )}
            <h3>{m.title || m.epubName || m.sourceUrl || m.kind}</h3>
            {(m.preview || m.text) !== m.title && <p>{m.preview || m.text}</p>}
            {m.sourceUrl && m.title && <small>{m.sourceUrl}</small>}
            {attach && (
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                disabled={busy}
                onClick={() => attach(m.id)}
              >
                {t("Preview attachment")}
              </Button>
            )}
          </section>
        ),
      )}
    </div>
  );
}
