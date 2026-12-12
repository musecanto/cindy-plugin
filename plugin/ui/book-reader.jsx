import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  ListTree,
  Minus,
  Plus,
  Search,
  TextQuote,
  Type,
  X,
} from "lucide-react";
import { Button } from "./components/button";
import { Input } from "./components/input";
import { IconButton, Notice, Receipt, useRequest } from "./common";
import { Proposal } from "./reading";
import { position, remember } from "./bookshelf.js";
import { t } from "../../i18n/runtime.js";

const styleKey = "musecanto.typography";
const narrow = () => window.matchMedia("(max-width: 800px)").matches;
function ReadingStyle({ prefs, change }) {
  return (
    <div className="type-panel">
      <div className="line">
        <strong>{t("Font size")}</strong>
        <div className="actions">
          <IconButton
            label={t("Smaller text")}
            disabled={prefs.size <= 15}
            onClick={() => change({ size: prefs.size - 1 })}
          >
            <Minus />
          </IconButton>
          {prefs.size}
          <IconButton
            label={t("Larger text")}
            disabled={prefs.size >= 30}
            onClick={() => change({ size: prefs.size + 1 })}
          >
            <Plus />
          </IconButton>
        </div>
      </div>
      <div className="line">
        {[
          ["serif", t("Serif")],
          ["sans", t("Sans serif")],
        ].map(([font, name]) => (
          <Button
            variant="outline"
            key={font}
            style={{ fontFamily: "var(--" + font + ")" }}
            aria-pressed={prefs.font === font}
            onClick={() => change({ font })}
          >
            {name}
          </Button>
        ))}
      </div>
      <div className="line">
        {[
          ["auto", t("System")],
          ["parchment", t("Parchment")],
          ["night", t("Night")],
        ].map(([tone, name]) => (
          <Button
            variant="ghost"
            key={tone}
            className={"tone " + tone}
            aria-pressed={prefs.tone === tone}
            onClick={() => change({ tone })}
          >
            {name}
          </Button>
        ))}
      </div>
    </div>
  );
}
function Matches({ book, query, visit }) {
  const [items, setItems] = useState([]);
  const [done, setDone] = useState(false);
  const [active, setActive] = useState(null);
  const limit = 80;
  useEffect(() => {
    if (!query) return;
    let frame,
      index = 0;
    const results = [];
    function scan() {
      const until = performance.now() + 10;
      do {
        book.searchSection(index++, query.toLowerCase(), results, limit);
      } while (index < book.metadata.count && results.length < limit && performance.now() < until);
      setItems([...results]);
      if (index < book.metadata.count && results.length < limit)
        frame = requestAnimationFrame(scan);
      else setDone(true);
    }
    const timer = setTimeout(scan, 180);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [book, query]);
  if (!query) return null;
  return (
    <>
      <small role="status">
        {!done
          ? t("Searching this book…")
          : items.length === limit
            ? t("First 80 matches · refine your search")
            : t("{count} matches", { count: items.length })}
      </small>
      {items.map((item, i) => (
        <button
          key={i}
          aria-current={active === i ? "location" : undefined}
          onClick={() => {
            setActive(i);
            visit(item);
          }}
        >
          <small>{item.title}</small>
          {item.before}
          <mark>{item.hit}</mark>
          {item.after}
        </button>
      ))}
    </>
  );
}
function highlight(content, match) {
  if (!match) return;
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  for (let i = 0; i <= match.number; i++) if (!walker.nextNode()) return;
  const node = walker.currentNode;
  if (node.length < match.start + match.length) return;
  const range = document.createRange();
  range.setStart(node, match.start);
  range.setEnd(node, match.start + match.length);
  const mark = document.createElement("mark");
  range.surroundContents(mark);
  return mark;
}
function Contents({ book, marks, current, visit, close }) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("toc");
  function switchMode(next) {
    if (next !== mode) {
      setMode(next);
      setQuery("");
    }
  }
  const saved = mode === "marks";
  const search = mode === "text";
  const prompt = search ? t("Search book text") : t("Find a chapter");
  const list = useRef();
  useEffect(() => {
    if (!query && mode === "toc")
      list.current.querySelector('[aria-current="location"]')?.scrollIntoView({ block: "nearest" });
  }, [current, query, mode]);
  const items = (saved ? marks : book.toc).filter((item) =>
    item.title.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <aside className="book-contents">
      <div className="line">
        <div className="actions">
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={mode === "toc"}
            onClick={() => switchMode("toc")}
          >
            {t("Contents")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={saved}
            onClick={() => switchMode("marks")}
          >
            {t("Bookmarks")} · {marks.length}
          </Button>
          <IconButton
            aria-pressed={search}
            label={t("Search book text")}
            onClick={() => switchMode("text")}
          >
            <Search />
          </IconButton>
        </div>
        <IconButton label={t("Close")} onClick={close}>
          <X />
        </IconButton>
      </div>
      <Input
        type="search"
        key={mode}
        autoFocus={search}
        maxLength={200}
        aria-label={prompt}
        placeholder={prompt}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <nav ref={list}>
        {search ? (
          <Matches key={query.trim()} book={book} query={query.trim()} visit={visit} />
        ) : (
          items.map((item, i) => (
            <button
              key={i}
              style={{ paddingInlineStart: 12 + (item.depth || 0) * 14 }}
              aria-current={item === current ? "location" : undefined}
              onClick={() => visit(item)}
            >
              {item.title}
              {saved && <small>{item.percent}%</small>}
            </button>
          ))
        )}
        {!search && !items.length && (
          <p className="hint">
            {saved && !query
              ? t("Bookmark a passage to return to it here.")
              : t("No matching chapters.")}
          </p>
        )}
      </nav>
    </aside>
  );
}
export function BookReader({ book, back, workspace }) {
  const { id, title, count } = book.metadata;
  const [place, setPlace] = useState(() => position(id));
  const [marks, setMarks] = useState(place.marks);
  const [percent, setPercent] = useState(place.percent);
  const [ratio, setRatio] = useState(place.ratio);
  const [caption, setCaption] = useState("");
  const [current, setCurrent] = useState();
  const [error, setError] = useState("");
  const [drawer, setDrawer] = useState(() => !narrow());
  const [style, setStyle] = useState(false);
  const [prefs, setPrefs] = useState(
    () => JSON.parse(localStorage.getItem(styleKey)) || { size: 19, font: "serif", tone: "auto" },
  );
  const [selection, setSelection] = useState("");
  const [success, setSuccess] = useState(false);
  const op = useRequest();
  const area = useRef(),
    article = useRef(),
    active = useRef(place),
    anchors = useRef(new Map());
  const index = place.index;
  const marked = marks.find((mark) => mark.index === index && Math.abs(mark.ratio - ratio) < 0.012);
  function visit({ index, ratio = 0, anchor, match }) {
    if (index < 0 || index >= count) return;
    setStyle(false);
    setSuccess(false);
    setSelection("");
    if (narrow()) setDrawer(false);
    setPlace({ index, ratio, anchor, match });
  }
  function save(next) {
    active.current = next;
    try {
      remember(id, next);
    } catch {
      setError(t("Local save failed. Keep this page open."));
    }
  }
  function toggleMark() {
    const next = marked
      ? marks.filter((m) => m !== marked)
      : [...marks, { index, ratio: active.current.ratio, title: caption, percent }];
    setMarks(next);
    save({ ...active.current, marks: next });
  }
  function change(update) {
    const next = { ...prefs, ...update };
    setPrefs(next);
    localStorage.setItem(styleKey, JSON.stringify(next));
  }
  useLayoutEffect(() => {
    const scroller = area.current;
    const content = article.current;
    setError("");
    let chapter;
    try {
      chapter = book.chapter(index);
    } catch (e) {
      content.replaceChildren();
      setError(e.message);
      return;
    }
    const hit = highlight(chapter.content, place.match);
    content.replaceChildren(chapter.content);
    anchors.current = chapter.anchors;
    const entries = book.toc.filter((entry) => entry.index === index);
    let frame;
    function update() {
      const top = scroller.getBoundingClientRect().top;
      const range = scroller.scrollHeight - scroller.clientHeight;
      const ratio = range > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / range)) : 0;
      const item =
        entries.findLast(
          (e) =>
            !e.anchor ||
            (anchors.current.get(e.anchor)?.getBoundingClientRect().top ?? top) <= top + 90,
        ) || entries[0];
      const text = item?.title || chapter.title || t("Section {number}", { number: index + 1 });
      const percent = book.progress(index, range <= 0 && index === count - 1 ? 1 : ratio);
      setCurrent(item);
      setCaption(text);
      setPercent(percent);
      setRatio(ratio);
      save({ index, ratio, percent, marks: active.current.marks });
    }
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    function restore() {
      const target = hit || anchors.current.get(place.anchor);
      if (target)
        scroller.scrollTop +=
          target.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top -
          (hit ? scroller.clientHeight * 0.35 : 32);
      else scroller.scrollTop = place.ratio * (scroller.scrollHeight - scroller.clientHeight);
      update();
    }
    restore();
    const pending = [...content.querySelectorAll("img")].filter((img) => !img.complete);
    let cancelled = false,
      touched = false;
    const touch = () => {
      touched = true;
    };
    if (pending.length)
      Promise.allSettled(pending.map((img) => img.decode())).then(() => {
        if (!cancelled && !touched) restore();
      });
    scroller.addEventListener("scroll", onScroll);
    scroller.addEventListener("wheel", touch);
    scroller.addEventListener("pointerdown", touch);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("wheel", touch);
      scroller.removeEventListener("pointerdown", touch);
    };
  }, [place]);
  useLayoutEffect(() => {
    const node = area.current;
    node.scrollTop = active.current.ratio * (node.scrollHeight - node.clientHeight);
  }, [prefs, drawer]);
  useEffect(() => {
    function selected() {
      const sel = window.getSelection();
      const text =
        sel?.rangeCount && article.current.contains(sel.getRangeAt(0).commonAncestorContainer)
          ? sel.toString().trim()
          : "";
      setSelection(text);
      if (text) setSuccess(false);
    }
    function keys(e) {
      if (e.key === "Escape") {
        if (proposal || op.busy) return;
        if (style) setStyle(false);
        else if (drawer && narrow()) setDrawer(false);
        else back();
        return;
      }
      if (
        e.target.closest("input,textarea") ||
        proposal ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey
      )
        return;
      if (e.key === "ArrowLeft") visit({ index: index - 1 });
      if (e.key === "ArrowRight") visit({ index: index + 1 });
    }
    document.addEventListener("selectionchange", selected);
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("selectionchange", selected);
      document.removeEventListener("keydown", keys);
    };
  });
  const proposal = workspace?.proposal?.bookId === id ? workspace.proposal : null;
  return (
    <main className={"folio " + prefs.tone}>
      <header className="folio-bar">
        <IconButton label={t("Local bookshelf")} onClick={back} disabled={op.busy}>
          <ArrowLeft />
        </IconButton>
        <IconButton
          label={t("Contents")}
          aria-pressed={drawer}
          onClick={() => {
            setDrawer(!drawer);
            setStyle(false);
          }}
        >
          <ListTree />
        </IconButton>
        <div className="folio-title">
          <strong className="truncate">{title}</strong>
          <small className="truncate">{caption}</small>
        </div>
        <IconButton
          label={marked ? t("Remove bookmark") : t("Add bookmark")}
          aria-pressed={!!marked}
          onClick={toggleMark}
        >
          <Bookmark fill={marked ? "currentColor" : "none"} />
        </IconButton>
        <IconButton
          label={t("Reading preferences")}
          aria-expanded={style}
          onClick={() => setStyle(!style)}
        >
          <Type />
        </IconButton>
        {style && <ReadingStyle prefs={prefs} change={change} />}
      </header>
      <div className="folio-body">
        {drawer && (
          <Contents
            book={book}
            current={current}
            marks={marks}
            visit={visit}
            close={() => setDrawer(false)}
          />
        )}
        <div
          className="folio-page"
          ref={area}
          tabIndex={0}
          onPointerDown={() => {
            setStyle(false);
            if (narrow()) setDrawer(false);
          }}
        >
          {error && (
            <div className="error notice" role="alert">
              {error}
            </div>
          )}
          <article
            className="typeset"
            ref={article}
            style={{ fontSize: prefs.size, fontFamily: "var(--" + prefs.font + ")" }}
            onClick={(e) => {
              const link = e.target.closest("a[data-index]");
              if (!link) return;
              e.preventDefault();
              visit({ index: Number(link.dataset.index), anchor: link.dataset.anchor });
            }}
          />
        </div>
      </div>
      <footer className="folio-bar">
        <IconButton
          disabled={!index}
          label={t("Previous section")}
          onClick={() => visit({ index: index - 1 })}
        >
          <ChevronLeft />
        </IconButton>
        <span>
          {index + 1} / {count}
        </span>
        <progress max="100" value={percent} />
        <span>{percent}%</span>
        <IconButton
          disabled={index >= count - 1}
          label={t("Next section")}
          onClick={() => visit({ index: index + 1 })}
        >
          <ChevronRight />
        </IconButton>
      </footer>
      {(op.error || op.busy || proposal || success || (selection && workspace?.writable)) && (
        <div className="clipping">
          <Notice {...op} />
          {proposal ? (
            <Proposal
              proposal={proposal}
              busy={op.busy}
              decide={(tool, p) =>
                op.run(async () => {
                  await workspace.decide(tool, p);
                  setSuccess(tool === "confirm_save");
                })
              }
            />
          ) : success ? (
            <Receipt>
              {t("Excerpt saved to references.")}
              <IconButton label={t("Close")} onClick={() => setSuccess(false)}>
                <Check />
              </IconButton>
            </Receipt>
          ) : (
            selection &&
            workspace?.writable && (
              <Button
                disabled={op.busy || selection.length > 10000}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  op.run(async () => {
                    await workspace.preview(
                      id,
                      [title, caption].filter(Boolean).join(" · ").slice(0, 150),
                      selection,
                    );
                    window.getSelection()?.removeAllRanges();
                  })
                }
              >
                <TextQuote />
                {selection.length > 10000
                  ? t("Select up to 10,000 characters")
                  : t("Review excerpt")}
              </Button>
            )
          )}
        </div>
      )}
    </main>
  );
}
