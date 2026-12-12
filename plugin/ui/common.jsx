import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Feather,
  Search,
  X,
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/select";
import { Button } from "./components/button";
import { Skeleton } from "./components/skeleton";
import { Input } from "./components/input";
import { t, locale } from "../../i18n/runtime.js";

export function useRequest() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const active = useRef(false);
  async function run(action) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError({ message: e.message || t("Operation failed"), retry: () => run(action) });
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run, clear: () => setError(null) };
}

export function Notice({ busy, error, clear, initial }) {
  if (error)
    return (
      <div className="error notice" role="alert">
        <AlertCircle size={17} />
        <span>{error.message}</span>
        {error.retry && (
          <Button id="retry" size="sm" variant="outline" onClick={error.retry}>
            {t("Retry")}
          </Button>
        )}
        {clear && (
          <IconButton label={t("Close")} onClick={clear}>
            <X />
          </IconButton>
        )}
      </div>
    );
  if (!busy) return null;
  if (initial)
    return (
      <div role="status" className="loading" aria-label={t("Loading…")}>
        <span className="loading-mark">
          <Feather size={19} />
        </span>
        <div className="loading-lines" aria-hidden="true">
          <Skeleton />
          <Skeleton />
        </div>
      </div>
    );
  return <div className="progress" role="status" aria-label={t("Loading…")} />;
}

export function Receipt({ children }) {
  return (
    <div className="receipt notice" role="status">
      <Check size={17} />
      {children}
    </div>
  );
}
export function Empty({ children, icon: Icon = Inbox }) {
  return (
    <div className="empty">
      <Icon size={30} strokeWidth={1.4} />
      <p>{children}</p>
    </div>
  );
}
export function IconButton({ label, children, ...props }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </Button>
  );
}
export function Back({ onClick, label = t("Back") }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick} aria-label={label} title={label}>
      <ArrowLeft />
      <span>{label}</span>
    </Button>
  );
}
const graphemes = new Intl.Segmenter();
export function LibraryIcon({ emoji }) {
  const glyph = typeof emoji === "string" ? emoji.trim() : "";
  // Only render a single pictograph, including flags and joined emoji.
  if (
    glyph &&
    glyph.length <= 100 &&
    /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(glyph) &&
    [...graphemes.segment(glyph)].length === 1
  ) {
    return (
      <span aria-hidden="true" className="library-emoji">
        {glyph}
      </span>
    );
  }
  return <BookOpen size={15} aria-hidden="true" />;
}
export function Choice({
  id,
  label,
  icon: Icon,
  value,
  options,
  placeholder,
  choose,
  disabled,
  itemIcon: ItemIcon,
}) {
  const selected = options.find((o) => o.value === value);
  return (
    <Select value={value || ""} onValueChange={choose} disabled={disabled}>
      <SelectTrigger id={id} aria-label={label} className="choice">
        {Icon && <Icon />}
        {ItemIcon && <ItemIcon emoji={selected?.emoji} />}
        <SelectValue placeholder={placeholder || label}>{selected?.label}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="start" collisionPadding={8}>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} textValue={o.label}>
            {ItemIcon && <ItemIcon emoji={o.emoji} />}
            <span className="choice-text">
              {o.label}
              {o.detail && <small>{o.detail}</small>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
export function Workspace({ data, choose, disabled }) {
  return (
    <Choice
      id="picker-workspace"
      icon={Building2}
      label={t("Workspace")}
      placeholder={t("Choose a workspace")}
      value={data.organizationSlug}
      choose={choose}
      disabled={disabled}
      options={data.organizations.map((o) => ({
        value: o.slug,
        label: o.name,
        detail:
          o.slug === data.defaultSlug ? t("{workspace} · default", { workspace: o.slug }) : o.slug,
      }))}
    />
  );
}
export function Library({ data, choose, disabled }) {
  return (
    <Choice
      id="picker-library"
      itemIcon={LibraryIcon}
      label={t("Library")}
      value={data.bookId}
      choose={choose}
      disabled={disabled}
      options={data.books.map((b) => ({ value: b.id, label: b.name, emoji: b.emoji }))}
    />
  );
}
export function SearchBox({
  query,
  submit,
  busy,
  placeholder = t("Search titles and text across the workspace"),
}) {
  const [text, setText] = useState(query || "");
  const input = useRef();
  useEffect(() => setText(query || ""), [query]);
  useEffect(() => {
    function focus(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.select();
      }
    }
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  function reset() {
    setText("");
    if (query) submit("");
    input.current.focus();
  }
  return (
    <form
      className="search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        submit(text.trim());
      }}
    >
      <Input
        ref={input}
        id="article-search"
        value={text}
        maxLength={200}
        placeholder={placeholder}
        aria-label={placeholder}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.nativeEvent.isComposing) reset();
        }}
        onChange={(e) => setText(e.target.value)}
      />
      <IconButton id="submit-search" type="submit" disabled={busy} label={t("Search")}>
        <Search />
      </IconButton>
      {text || query ? (
        <IconButton className="reset" disabled={busy} label={t("Clear search")} onClick={reset}>
          <X />
        </IconButton>
      ) : (
        <kbd>Ctrl K</kbd>
      )}
    </form>
  );
}
export function Pages({ data, move, busy }) {
  if (!data.offset && data.nextOffset == null) return null;
  return (
    <nav className="pages" aria-label={t("Article pages")}>
      {!!data.offset && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => move(Math.max(0, data.offset - 10))}
        >
          <ChevronLeft />
          {t("Previous page")}
        </Button>
      )}
      {data.nextOffset != null && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => move(data.nextOffset)}>
          {t("Next page")}
          <ChevronRight />
        </Button>
      )}
    </nav>
  );
}
export function dateText(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return new Date(value).toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
export function noResults(data) {
  if (data.nextOffset != null)
    return t("This page has no regular articles. Continue to the next page.");
  return data.query
    ? t("No matches. Try a shorter keyword.")
    : t("No regular articles here. Switch libraries or search the workspace.");
}
export function articleArgs(data, article) {
  return { organizationSlug: data.organizationSlug, documentId: article.id, userId: data.userId };
}
export function details(article) {
  return [
    article.organizationSlug,
    article.book,
    article.version != null && t("Revision {version}", { version: article.version }),
  ]
    .filter(Boolean)
    .join("  /  ");
}
