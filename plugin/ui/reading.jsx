import { useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUpRight, Check, CodeXml, BookOpen, FileText, BookmarkPlus } from "lucide-react";
import { Button } from "./components/button";
import { Badge } from "./components/badge";
import { details, Empty, IconButton } from "./common";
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
      {t("Open in MuseCanto")}
      <ArrowUpRight />
    </>
  );
  return open ? (
    <Button variant="outline" size="sm" onClick={() => open(url.href)}>
      {label}
    </Button>
  ) : (
    <Button variant="outline" size="sm" asChild>
      <a href={url.href}>{label}</a>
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
export function Reader({ data, open, keep, busy }) {
  const [raw, setRaw] = useState(false);
  return (
    <article className="reader paper">
      <div className="line">
        <Badge variant="secondary">{t("Read only")}</Badge>
        <small>{details(data.article)}</small>
        <IconButton
          label={raw ? t("Reading view") : t("Markdown source")}
          onClick={() => setRaw(!raw)}
        >
          {raw ? <BookOpen /> : <CodeXml />}
        </IconButton>
      </div>
      <h1>{data.article.name}</h1>
      <div className="actions">
        <External article={data.article} open={open} />
        {keep && (
          <Button disabled={busy} size="sm" onClick={keep}>
            <BookmarkPlus />
            {t("Keep for a task")}
          </Button>
        )}
      </div>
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
export function Materials({ items, attach, busy }) {
  if (!items.length) return <Empty>{t("No references yet.")}</Empty>;
  return (
    <div className="materials">
      {items.map((m, i) => (
        <section key={m.id || i} className="material sheet">
          <FileText size={17} />
          <h3>{m.title || m.sourceUrl || m.kind}</h3>
          <p>{m.preview || m.text}</p>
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
      ))}
    </div>
  );
}
