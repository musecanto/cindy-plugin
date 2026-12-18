import { useLayoutEffect, useRef, useState } from "react";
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
import { t, plural, actionLabel, destinationLabel, locale } from "../../i18n/runtime.js";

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

// Resolve only at render time. Manuscripts can contain arbitrary third-party URLs.
function articleImageUrl(src) {
  if (!src) return;
  try {
    const url = new URL(src, __ARTICLE_ASSET_ORIGIN__);
    if (url.origin === __ARTICLE_ASSET_ORIGIN__ && url.protocol === "https:" && !url.username && !url.password)
      return url.href;
  } catch {
    // Invalid URLs use the same text fallback as blocked or unavailable images.
  }
}

function ArticleImage({ src, alt, title }) {
  const [failed, setFailed] = useState(null);
  const url = articleImageUrl(src);
  if (!url || failed === url) return <em>{alt || t("Image")}</em>;
  return (
    <img
      src={url}
      alt={alt || ""}
      title={title}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(url)}
    />
  );
}

const components = {
  a: ({ children }) => <span className="link-text">{children}</span>,
  img: ArticleImage,
  input: ({ checked }) => <span>{checked ? "☑ " : "☐ "}</span>,
};
export function Manuscript({ text, raw, title }) {
  if (!text?.trim()) return <Empty icon={FileText}>{t("This article has no text yet.")}</Empty>;
  if (raw) return <pre className="manuscript">{text}</pre>;
  // The reader already shows the article title. Keep formatted and nested headings intact.
  function showElement(node, index, parent) {
    if (!title || parent.type !== "root" || index !== 0 || node.tagName !== "h1") return true;
    const [heading] = node.children;
    return node.children.length !== 1 || heading.type !== "text" || heading.value.trim() !== title.trim();
  }
  return (
    <div className="prose">
      <Markdown remarkPlugins={[remarkGfm]} components={components} allowElement={showElement}>
        {text}
      </Markdown>
    </div>
  );
}
export function Reader({ data, open, keep, action, busy, back, workspace, library, onRawChange, scrollRef }) {
  const [localRaw, setLocalRaw] = useState(false);
  const localPage = useRef(null);
  const page = scrollRef ?? localPage;
  useLayoutEffect(() => {
    // Route Page Up/Down to the manuscript when the opener leaves the DOM.
    if (document.hasFocus() && document.activeElement === document.body)
      page.current.focus({ preventScroll: true });
  }, [page]);
  const raw = onRawChange ? !!data.raw : localRaw;
  const { article } = data;
  const revision = article.version != null && t("Revision {version}", { version: article.version });
  return (
    <article className="reader">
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
      <div className="reading-page" ref={page} tabIndex={0} role="region" aria-label={article.name}>
        <div className="reading-content">
          <div className="reading-meta">
            <Badge variant="secondary">{t("Read only")}</Badge>
            {library && <LibraryIcon emoji={library.emoji} />}
            <small>
              {[workspace, library?.name || article.book, revision].filter(Boolean).join("  ·  ")}
            </small>
          </div>
          <h1>{article.name}</h1>
          <Manuscript text={data.markdown} raw={raw} title={article.name} />
        </div>
      </div>
    </article>
  );
}
export function Proposal({ proposal: p, decide, busy, targets, target }) {
  const label = actionLabel(p);
  return (
    <section className="sheet review">
      <Badge variant="secondary">{t("Review changes")}</Badge>
      <small>
        {[
          p.organizationSlug,
          destinationLabel(p),
          p.platform && t("Article icon: {name}", {
            name: locale === "zh-CN" ? p.platform.name : p.platform.nameEn || p.platform.name,
          }),
          p.version != null && t("Revision {version}", { version: p.version }),
        ]
          .filter(Boolean)
          .join(" / ")}
      </small>
      <h2>{p.title || label}</h2>
      {target && !p.attempted && targets?.length > 0 && (
        <label className="clip-target">
          {t("Also attach to an article from the current list")}
          <select disabled={busy} value={p.documentId || ""} onChange={(e) => target(e.currentTarget.value)}>
            <option value="">{t("My references")}</option>
            {p.documentId && !targets.some((a) => a.id === p.documentId) && <option value={p.documentId}>{p.destination}</option>}
            {targets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      )}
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
      {p.comment && <p>{p.comment}</p>}
      {p.sourceUrl && <p>{p.sourceUrl}</p>}
      {p.attempted && (
        <p>{t("The previous save is unconfirmed. Retry to retrieve its original result.")}</p>
      )}
      <div className="actions">
        <Button className="primary" disabled={busy} onClick={() => decide("confirm_save", p)}>
          <Check />
          {p.attempted ? t("Retry previous save") : label}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => decide("dismiss_preview", p)}>
          {p.attempted ? t("Result verified; close preview") : t("Dismiss preview")}
        </Button>
      </div>
    </section>
  );
}
export function EbookCard({ item, scope, openBook, busy }) {
  const key = readingKey(scope, item);
  const { saved, count } = cardReading(key, item);
  const title = materialTitle(item);
  const subtitle = item.author;
  const detail = saved.chapter || (item.preview && item.preview !== title ? item.preview : "");
  return (
    <button
      type="button"
      className="material sheet epub-card"
      disabled={busy}
      onClick={() => openBook(item)}
    >
      <span className="epub-jacket" aria-hidden="true">
        {item.cover && /^data:image\/(jpeg|webp|png);base64,/.test(item.cover) ? <img src={item.cover} alt="" /> : <BookOpen size={24} />}
        <span>{item.files?.map((f) => f.format.toUpperCase()).join(" · ") || "EPUB"}</span>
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
            {plural(count, "{count} note", "{count} notes")}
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
export function Materials({ items, attach, busy, source }) {
  if (!items.length) return <Empty>{t("No references yet.")}</Empty>;
  return (
    <div className="materials">
      {items.map((m, i) => (
          <section key={m.id || i} className="material sheet">
            <FileText size={17} />
            <h3>{m.title || m.sourceUrl || m.kind}</h3>
            {(m.preview || m.text) !== m.title && <p>{m.preview || m.text}</p>}
            {m.sourceUrl && m.title && <small>{m.sourceUrl}</small>}
            {source && m.source?.ebookId && <Button size="sm" variant="outline" disabled={busy} onClick={() => source(m.source)}>{t("Return to book")}</Button>}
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
