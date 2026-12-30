import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Cloud,
  CloudOff,
  RefreshCw,
  ArrowLeft,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  ListTree,
  LocateFixed,
  NotebookPen,
  Highlighter,
  Search,
  TextQuote,
  X,
} from "lucide-react";
import { Button } from "./components/button";
import { Input } from "./components/input";
import { IconButton, Notice, Receipt, useRequest } from "./common";
import { Proposal } from "./reading";
import {
  position,
  remember,
  saveAnnotations,
  readDraft,
  saveDraft,
  retainExcerpt,
} from "./reading-state";
import { ReaderTitle, ReadingSettings, useReaderPreferences } from "./reader-preferences";
import { BookNotes } from "./book-notes";
import { selectedPassage, markPassages } from "./annotations";
import { t, plural } from "../../i18n/runtime.js";

const narrow = () => window.matchMedia("(max-width: 800px)").matches;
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
            : plural(items.length, "{count} match", "{count} matches")}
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
function Contents({ book, marks, current, marked, visit, close }) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("toc");
  const [folded, setFolded] = useState(new Set());
  const list = useRef(null);
  const input = useRef(null);
  const saved = mode === "marks";
  const search = mode === "text";
  const filter = query.trim().toLowerCase();
  const prompt = search
    ? t("Search book text")
    : saved
      ? t("Find a bookmark")
      : t("Find a chapter");
  function switchMode(next) {
    if (next === mode) return;
    if (saved || next === "marks") setQuery("");
    setMode(next);
  }
  function reveal() {
    const row = list.current?.querySelector('[aria-current="location"]');
    row?.scrollIntoView({ block: "center" });
  }
  useLayoutEffect(() => {
    if (filter || mode === "text") return;
    const area = list.current?.getBoundingClientRect();
    const row = list.current
      ?.querySelector('[aria-current="location"]')
      ?.getBoundingClientRect();
    if (area && row && (row.top < area.top || row.bottom > area.bottom))
      reveal();
  }, [current, marked, filter, mode]);
  const bookmarks = saved
    ? marks.filter((item) => item.title.toLowerCase().includes(filter))
    : [];
  const rows = [];
  if (mode === "toc") {
    let hiddenBelow = Infinity;
    for (const [i, entry] of book.toc.entries()) {
      if (entry.depth > hiddenBelow) continue;
      if (filter && !entry.title.toLowerCase().includes(filter)) continue;
      const group = !filter && (book.toc[i + 1]?.depth ?? 0) > entry.depth;
      const collapsed = group && folded.has(i);
      hiddenBelow = collapsed ? entry.depth : Infinity;
      rows.push(
        <div className="contents-chapterRow" data-group={group} key={i}>
          <button
            style={{ paddingInlineStart: 14 + (filter ? 0 : entry.depth * 17) }}
            aria-current={entry === current ? "location" : undefined}
            onClick={() => visit(entry)}
          >
            {entry.title}
          </button>
          {group && (
            <button
              className="contents-disclosure"
              aria-label={
                (collapsed ? t("Expand") : t("Collapse")) + " · " + entry.title
              }
              aria-expanded={!collapsed}
              onClick={() => {
                const next = new Set(folded);
                if (collapsed) next.delete(i);
                else next.add(i);
                setFolded(next);
              }}
            >
              <ChevronRight />
            </button>
          )}
        </div>,
      );
    }
  }
  return (
    <aside className="book-contents">
      <div className="contents-modes">
        <button aria-pressed={mode === "toc"} onClick={() => switchMode("toc")}>
          {t("Contents")}
        </button>
        <button aria-pressed={saved} onClick={() => switchMode("marks")}>
          {t("Bookmarks")}
          {marks.length > 0 && <span> · {marks.length}</span>}
        </button>
        <button
          aria-pressed={search}
          aria-label={t("Search book text")}
          onClick={() => switchMode("text")}
        >
          {t("Full text")}
        </button>
        <button
          className="contents-closePanel"
          aria-label={t("Close panel")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="contents-findRow">
        <div className="contents-findField">
          <Search aria-hidden />
          <Input
            ref={input}
            type="search"
            key={mode}
            autoFocus={search}
            autoComplete="off"
            maxLength={200}
            aria-label={prompt}
            placeholder={prompt}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              aria-label={t("Clear search")}
              onClick={() => {
                setQuery("");
                input.current?.focus();
              }}
            >
              <X />
            </button>
          )}
        </div>
        {mode === "toc" && current && (
          <button
            aria-label={t("Locate current chapter")}
            title={t("Locate current chapter")}
            onClick={() => {
              setQuery("");
              const next = new Set(folded);
              let depth = current.depth;
              for (
                let i = book.toc.indexOf(current) - 1;
                i >= 0 && depth > 0;
                i--
              ) {
                const entry = book.toc[i];
                if (entry && entry.depth < depth) {
                  next.delete(i);
                  depth = entry.depth;
                }
              }
              setFolded(next);
              requestAnimationFrame(reveal);
            }}
          >
            <LocateFixed />
          </button>
        )}
      </div>
      <nav
        ref={list}
        key={mode}
        data-mode={mode}
        aria-label={
          saved ? t("Bookmarks") : search ? t("Full text") : t("Contents")
        }
      >
        {search ? (
          filter ? (
            <Matches
              key={query.trim()}
              book={book}
              query={query.trim()}
              visit={visit}
            />
          ) : (
            <p>
              <Search />
              {t("Enter a word or phrase to search this book.")}
            </p>
          )
        ) : saved ? (
          bookmarks.length ? (
            bookmarks.map((item, i) => (
              <button
                key={i}
                aria-current={item === marked ? "location" : undefined}
                onClick={() => visit(item)}
              >
                <Bookmark />
                <span>{item.title}</span>
                <small>{item.percent}%</small>
              </button>
            ))
          ) : (
            <p>
              <Bookmark />
              {filter
                ? t("No matching bookmarks.")
                : t("Bookmark a passage to return to it here.")}
            </p>
          )
        ) : rows.length ? (
          rows
        ) : (
          <p>
            <ListTree />
            {t("No matching chapters.")}
          </p>
        )}
      </nav>
    </aside>
  );
}
export function BookReader({ book, storageKey, back, workspace, session, display, displayState }) {
  const [sync, setSync] = useState(() => session.snapshot().status);
  const syncText = {
    synced: t("Synced"),
    saving: t("Syncing…"),
    merge: t("Merge local records"),
    offline: session.needsConsent() ? t("Merge failed · retry") : t("Retry sync"),
    local: t("Only on this device"),
    conflict: t("Conflict · both kept"),
    storage: t("Local save failed. Keep this page open."),
  }[sync];
  const navigated = useRef(false);
  const { count } = book.metadata;
  const title = workspace.title || book.metadata.title;
  const [place, setPlace] = useState(() => {
    const cloud = session.snapshot().state;
    const target = cloud.notes.find((note) => note.id === workspace.noteId);
    if (target) return { ...target, noteId: target.id, marks: cloud.marks };
    const previous = { ...position(storageKey), ...cloud.position, marks: cloud.marks };
    if (workspace.noteId) return { ...previous, noteId: workspace.noteId, index: previous.index < count ? previous.index : 0 };
    return previous.index >= 0 && previous.index < count
      ? previous
      : { index: 0, ratio: 0, percent: 0, marks: [] };
  });
  const [notes, setNotes] = useState(() => session.snapshot().state.notes);
  const [draft, setDraftState] = useState(() => readDraft(storageKey));
  const [journal, setJournal] = useState(
    () => !!draft || (!narrow() && !!place.journal && notes.length > 0),
  );
  const [activeId, setActiveId] = useState(place.noteId || null);
  const [noteError, setNoteError] = useState("");
  const showBoth = () => window.innerWidth >= 1150;
  const journalRef = useRef(journal);

  const [marks, setMarks] = useState(place.marks);
  const [percent, setPercent] = useState(place.percent);
  const [ratio, setRatio] = useState(place.ratio);
  const [caption, setCaption] = useState("");
  const [current, setCurrent] = useState();
  const [error, setError] = useState("");
  const [drawer, setDrawer] = useState(
    () => (!journal || showBoth()) && (displayState.prefs.contentsOpen ?? !narrow()),
  );
  const [header, setHeader] = useState(displayState.prefs.header ?? "both");
  const [displayError, setDisplayError] = useState(displayState.saveError);
  const { prefs, change } = useReaderPreferences();
  const [selection, setSelection] = useState(null);
  const [success, setSuccess] = useState(false);
  const op = useRequest();
  const area = useRef(),
    article = useRef(),
    active = useRef(place),
    anchors = useRef(new Map());
  useEffect(() => {
    let old = session.snapshot().state;
    const unsubscribe = session.subscribe((state, status) => {
      setSync(status);
      if (state.notes !== old.notes) {
        setNotes(state.notes);
        setPlace({ index: active.current.index, ratio: active.current.ratio });
      }
      if (state.marks !== old.marks) {
        setMarks(state.marks);
        active.current = { ...active.current, marks: state.marks };
      }
      if (
        state.position &&
        state.position !== old.position &&
        state.position.index < count &&
        (state.position.index !== active.current.index ||
          Math.abs(state.position.ratio - active.current.ratio) > 0.001)
      )
        setPlace(state.position);
      old = state;
    });
    const pull = () => {
      if (!["merge", "local"].includes(session.snapshot().status)) void session.flush(true);
    };
    const push = () => void session.flush();
    if (session.resume) void session.resume();
    else if (["saving", "conflict"].includes(session.snapshot().status)) push();
    window.addEventListener("focus", pull);
    window.addEventListener("online", pull);
    window.addEventListener("pagehide", push);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", pull);
      window.removeEventListener("online", pull);
      window.removeEventListener("pagehide", push);
      push();
    };
  }, [session, count]);
  const index = place.index;
  const marked = marks.find((mark) => mark.index === index && Math.abs(mark.ratio - ratio) < 0.012);
  function saveDisplay(patch) {
    display.write(patch).then(
      () => setDisplayError(null),
      setDisplayError,
    );
  }
  function chooseDrawer(open) {
    setDrawer(open);
    saveDisplay({ contentsOpen: open });
  }
  function changeSettings({ header: nextHeader, ...typography }) {
    if (Object.keys(typography).length) change(typography);
    if (nextHeader !== undefined && nextHeader !== header) {
      setHeader(nextHeader);
      saveDisplay({ header: nextHeader });
    }
  }
  function setDraft(next) {
    if (next && next.originalComment === undefined)
      next = { ...next, originalComment: next.comment };
    setDraftState(next);
    try {
      saveDraft(storageKey, next);
      setNoteError("");
    } catch {
      setNoteError(t("Local save failed. Keep this page open."));
    }
  }
  useEffect(() => {
    function resize() {
      if (!showBoth() && journalRef.current) setDrawer(false);
    }
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  function showNotes(show) {
    setJournal(show);
    journalRef.current = show;
    if (show && !showBoth()) setDrawer(false);
    save(active.current);
  }
  function visit({ index, ratio = 0, anchor, match, noteId }) {
    if (index < 0 || index >= count) return;
    setSuccess(false);
    setSelection(null);
    setActiveId(noteId || null);
    if (narrow()) {
      setDrawer(false);
      showNotes(false);
    }
    navigated.current = true;
    setPlace({ index, ratio, anchor, match, noteId });
  }
  function save(next) {
    active.current = next;
    try {
      remember(storageKey, { ...next, title, journal: journalRef.current });
    } catch {
      setError(t("Local save failed. Keep this page open."));
    }
  }
  function makeNote() {
    const found = notes.find(
      (n) => n.index === index && n.start === selection.start && n.quote === selection.quote,
    );
    return (
      found || {
        id: crypto.randomUUID(),
        index,
        title: caption,
        percent,
        ratio: active.current.ratio,
        ...selection,
        comment: "",
      }
    );
  }
  function editPassage() {
    const note = makeNote();
    setDraft(note);
    setActiveId(note.id);
    showNotes(true);
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }
  function updateNote(note, remove = false) {
    const { originalComment, ...value } = note;
    const current = notes.find((n) => n.id === note.id);
    const conflict =
      !remove &&
      current &&
      originalComment !== undefined &&
      originalComment !== current.comment &&
      note.comment !== current.comment;
    if (conflict) value.id = crypto.randomUUID();
    const rest = notes.filter((n) => n.id !== value.id);
    const next = remove ? rest : [{ ...value, comment: note.comment.trim() }, ...rest];
    try {
      saveAnnotations(storageKey, next);
    } catch {
      setNoteError(t("Could not save notes on this device. Check available storage."));
      return false;
    }
    setNoteError("");
    session.change({ notes: next });
    setNotes(next);
    if (draft?.id === note.id) setDraft(null);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
    if (conflict) setSync("conflict");
    const noteId = remove ? null : value.id;
    setActiveId(noteId);
    setPlace({ index, ratio: active.current.ratio });
    return true;
  }
  function toggleMark() {
    const next = marked
      ? marks.filter((m) => m !== marked)
      : [...marks, { index, ratio: active.current.ratio, title: caption, percent }];
    session.change({ marks: next });
    setMarks(next);
    save({ ...active.current, marks: next });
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
    const searchHit = highlight(chapter.content, place.match);
    const targetNote = markPassages(
      chapter.content,
      notes.filter((n) => n.index === index),
      place.noteId,
    );
    const hit = targetNote || searchHit;
    if (place.noteId && !targetNote)
      setError(t("The original passage could not be located. Your note is still available."));
    content.replaceChildren(chapter.content);
    anchors.current = chapter.anchors;
    const entries = book.toc.filter((entry) => entry.index === index);
    function measureHeadings() {
      const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
      return entries.map((entry) => ({
        entry,
        top: entry.anchor
          ? (chapter.anchors.get(entry.anchor)?.getBoundingClientRect().top ?? Infinity) - origin
          : -Infinity,
      }));
    }
    let headings = measureHeadings();
    const resize = new ResizeObserver(() => {
      headings = measureHeadings();
    });
    resize.observe(content);
    resize.observe(scroller);
    let frame;
    function update(fromScroll = false) {
      const range = scroller.scrollHeight - scroller.clientHeight;
      const ratio = range > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / range)) : 0;
      const item = headings.findLast((row) => row.top <= scroller.scrollTop + 90)?.entry ?? entries[0];
      const text =
        item?.title ||
        (chapter.title !== "Unknown" && chapter.title) ||
        t("Section {number}", { number: index + 1 });
      const percent = book.progress(index, range <= 0 && index === count - 1 ? 1 : ratio);
      setCurrent(item);
      setCaption(text);
      setPercent(percent);
      setRatio(ratio);
      const moved =
        navigated.current ||
        (fromScroll === true && Math.abs(active.current.ratio - ratio) > 0.00001);
      navigated.current = false;
      save({ index, ratio, percent, chapter: text, marks: active.current.marks });
      if (moved) session.change({ position: { index, ratio, percent, chapter: text } });
    }
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        update(true);
      });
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
        if (cancelled) return;
        headings = measureHeadings();
        if (!touched) restore();
      });
    window.addEventListener("pagehide", update);
    scroller.addEventListener("scroll", onScroll);
    scroller.addEventListener("wheel", touch);
    scroller.addEventListener("pointerdown", touch);
    return () => {
      cancelled = true;
      resize.disconnect();
      window.removeEventListener("pagehide", update);
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("wheel", touch);
      scroller.removeEventListener("pointerdown", touch);
    };
  }, [place, notes]);
  useLayoutEffect(() => {
    const node = area.current;
    node.scrollTop = active.current.ratio * (node.scrollHeight - node.clientHeight);
  }, [prefs, drawer, journal]);
  useEffect(() => {
    function selected() {
      const sel = window.getSelection();
      const passage = selectedPassage(article.current, sel);
      setSelection(passage);
      if (passage) setSuccess(false);
    }
    function keys(e) {
      if (e.defaultPrevented || e.target.closest('[role="dialog"]')) return;
      if (e.key === "Escape") {
        if (proposal || op.busy) return;
        e.preventDefault();
        if (selection) window.getSelection()?.removeAllRanges();
        else if (journal) showNotes(false);
        else if (drawer && narrow()) chooseDrawer(false);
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
  const proposal = workspace.proposal;
  return (
    <main className={"folio " + prefs.tone}>
      <header className="folio-bar">
        <IconButton label={t("Back to bookshelf")} onClick={back} disabled={op.busy}>
          <ArrowLeft />
        </IconButton>
        <IconButton
          label={t("Contents")}
          aria-pressed={drawer}
          onClick={() => {
            if (!drawer && !showBoth()) showNotes(false);
            chooseDrawer(!drawer);
          }}
        >
          <ListTree />
        </IconButton>
        <ReaderTitle title={title} chapter={caption} mode={header} theme={prefs.tone} />
        <IconButton
          label={marked ? t("Remove bookmark") : t("Add bookmark")}
          aria-pressed={!!marked}
          onClick={toggleMark}
        >
          <Bookmark fill={marked ? "currentColor" : "none"} />
        </IconButton>
        <IconButton
          label={t("Reading notes")}
          aria-pressed={journal}
          onClick={() => showNotes(!journal)}
          className="notes-toggle"
        >
          <NotebookPen />
          {!!notes.length && <span>{notes.length}</span>}
        </IconButton>
        <ReadingSettings prefs={{ ...prefs, header }} change={changeSettings} />
      </header>
      <div className="folio-body">
        {drawer && (
          <Contents
            book={book}
            current={current}
            marked={marked}
            marks={marks}
            visit={visit}
            close={() => chooseDrawer(false)}
          />
        )}
        <div
          className="folio-page"
          ref={area}
          tabIndex={0}
          onPointerDown={() => {
            if (narrow()) {
              setDrawer(false);
              if (journal) showNotes(false);
            }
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
            style={{
              fontSize: prefs.size,
              fontFamily: "var(--" + prefs.font + ")",
              lineHeight: prefs.spacing,
              maxWidth: prefs.width + "em",
            }}
            onClick={(e) => {
              const mark = e.target.closest("mark[data-note]");
              if (mark) {
                e.preventDefault();
                if (!window.getSelection()?.isCollapsed) return;
                setActiveId(mark.dataset.note);
                showNotes(true);
                return;
              }
              const link = e.target.closest("a[data-index]");
              if (!link) return;
              e.preventDefault();
              visit({ index: Number(link.dataset.index), anchor: link.dataset.anchor });
            }}
          />
        </div>
        {journal && (
          <BookNotes
            notes={notes}
            syncText={syncText}
            bookTitle={title}
            draft={draft}
            setDraft={setDraft}
            preview={workspace.writable ? (note) => op.run(async () => {
              await session.flush();
              await workspace.preview([title, note.title].join(" · ").slice(0, 150), note);
            }) : undefined}
            activeId={activeId}
            close={() => showNotes(false)}
            visit={(note) => visit({ ...note, noteId: note.id })}
            save={(note) => updateNote(note)}
            remove={(note) => updateNote(note, true)}
          />
        )}
      </div>
      <footer className="folio-bar">
        <IconButton
          disabled={!index}
          label={t("Previous section")}
          onClick={() => visit({ index: index - 1 })}
        >
          <ChevronLeft />
        </IconButton>
        <button
          type="button"
          className={"reading-sync " + sync}
          title={syncText}
          aria-label={syncText}
          disabled={sync === "local" || sync === "saving"}
          onClick={() => void session.sync()}
        >
          {sync === "offline" || sync === "local" ? (
            <CloudOff />
          ) : sync === "saving" ? (
            <RefreshCw />
          ) : (
            <Cloud />
          )}
          <span>{syncText}</span>
        </button>
        <span>
          {index + 1} / {count}
        </span>
        <progress aria-label={t("Reading progress")} max="100" value={percent} />
        <span>{percent}%</span>
        <IconButton
          disabled={index >= count - 1}
          label={t("Next section")}
          onClick={() => visit({ index: index + 1 })}
        >
          <ChevronRight />
        </IconButton>
      </footer>
      {(op.error || op.busy || proposal || success || selection || noteError || displayError) && (
        <div className="clipping">
          <Notice {...op} />
          {displayError && (
            <Notice
              error={{
                message: t("Could not save reading preferences. {message}", { message: displayError.message }),
                retry: () => saveDisplay({}),
              }}
              clear={() => setDisplayError(null)}
            />
          )}
          {noteError && (
            <div role="alert" className="notice error">
              {noteError}
            </div>
          )}
          {proposal ? (
            <Proposal
              proposal={proposal}
              targets={workspace.targets}
              target={(documentId) => op.run(() => workspace.target(documentId))}
              busy={op.busy}
              decide={(tool, p) =>
                op.run(async () => {
                  await workspace.decide(tool, p);
                  if (tool === "confirm_save") {
                    try {
                      const next = retainExcerpt(workspace.scope, p);
                      if (next) {
                        session.change({ notes: next });
                        setNotes(next);
                        setPlace({ index, ratio: active.current.ratio });
                      }
                      setSuccess(true);
                    } catch {
                      setNoteError(
                        t(
                          "Excerpt saved to references, but the highlight could not be saved on this device.",
                        ),
                      );
                    }
                  }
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
            selection && (
              <div className="quote-tools" onMouseDown={(e) => e.preventDefault()}>
                {selection.quote.length > 10000 ? (
                  <small>{t("Select up to 10,000 characters")}</small>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={op.busy}
                      onClick={() => updateNote(makeNote())}
                    >
                      <Highlighter />
                      {t("Highlight")}
                    </Button>
                    <Button
                      size="sm"
                      disabled={op.busy}
                      onClick={
                        draft
                          ? () => {
                              showNotes(true);
                              window.getSelection()?.removeAllRanges();
                            }
                          : editPassage
                      }
                    >
                      <NotebookPen />
                      {draft ? t("Resume note") : t("Add note")}
                    </Button>
                    {workspace.writable && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={op.busy}
                        onClick={() => {
                          const note = makeNote();
                          op.run(async () => {
                            await workspace.preview(
                              [title, caption].filter(Boolean).join(" · ").slice(0, 150),
                              note, !notes.some((entry) => entry.id === note.id),
                            );
                            window.getSelection()?.removeAllRanges();
                          });
                        }}
                      >
                        <TextQuote />
                        {t("Review excerpt")}
                      </Button>
                    )}
                  </>
                )}
              </div>
            )
          )}
        </div>
      )}
    </main>
  );
}
