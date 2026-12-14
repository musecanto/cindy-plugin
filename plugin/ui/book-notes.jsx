import { useEffect, useRef, useState } from "react";
import { Copy, Check, Highlighter, NotebookPen, PenLine, Trash2, X } from "lucide-react";
import { Button } from "./components/button";
import { Input } from "./components/input";
import { Textarea } from "./components/textarea";
import { IconButton } from "./common";
import { t } from "../../i18n/runtime.js";

export function BookNotes({
  notes,
  syncText,
  bookTitle,
  activeId,
  preview,
  draft,
  setDraft,
  close,
  visit,
  save,
  remove,
}) {
  const [query, setQuery] = useState("");
  const [confirm, setConfirm] = useState(null);
  const list = useRef();
  const [copied, setCopied] = useState(null);
  useEffect(() => {
    if (!draft && activeId)
      list.current
        ?.querySelector('[aria-current="location"]')
        ?.scrollIntoView({ block: "nearest" });
  }, [draft, activeId]);
  const result = notes.filter((n) =>
    [n.title, n.quote, n.comment].some((field) =>
      field?.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  return (
    <aside className="book-notes" aria-label={t("Reading notes")}>
      <div className="line">
        <strong>
          <NotebookPen size={16} />
          {t("Reading notes")} <span>{notes.length}</span>
        </strong>
        <IconButton label={t("Close notes")} onClick={close}>
          <X />
        </IconButton>
      </div>
      <small>{draft ? t("Draft saved on this device") : syncText}</small>
      {draft ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (save(draft)) {
              setQuery("");
              setConfirm(null);
            }
          }}
        >
          <small>
            {draft.title} · {draft.percent}%
          </small>
          <blockquote>{draft.quote}</blockquote>
          <Textarea
            autoFocus
            aria-label={t("Your thoughts")}
            placeholder={t("What did you notice?")}
            maxLength={4000}
            value={draft.comment}
            onChange={(e) => setDraft({ ...draft, comment: e.target.value })}
          />
          <div className="actions">
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(null)}>
              {t("Discard edits")}
            </Button>
            <Button size="sm" type="submit">
              {t("Save note")}
            </Button>
          </div>
        </form>
      ) : (
        <>
          {!!notes.length && (
            <Input
              type="search"
              placeholder={t("Find in notes and excerpts")}
              aria-label={t("Find in notes and excerpts")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          <div className="note-list" ref={list}>
            {!result.length && (
              <div className="note-empty">
                <Highlighter size={22} />
                {query
                  ? t("No matching notes.")
                  : t("Select a passage to highlight it or write a note.")}
              </div>
            )}
            {result.map((note) => (
              <section key={note.id} aria-current={activeId === note.id ? "location" : undefined}>
                <button type="button" className="jump-note" onClick={() => visit(note)}>
                  <small>
                    {note.title} · {note.percent}%
                  </small>
                  <blockquote>{note.quote}</blockquote>
                  {note.comment && <span>{note.comment}</span>}
                </button>
                <div className="actions">
                  {confirm === note.id ? (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                        {t("Cancel")}
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          remove(note);
                          setConfirm(null);
                        }}
                      >
                        {t("Confirm delete")}
                      </Button>
                    </>
                  ) : (
                    <>
                      {preview && <IconButton label={t("Review excerpt")} onClick={() => preview(note)}><NotebookPen /></IconButton>}
                      <IconButton
                        label={t("Copy for writing")}
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              "> " +
                                note.quote.replaceAll("\n", "\n> ") +
                                "\n\n— " +
                                bookTitle +
                                " · " +
                                note.title +
                                (note.comment ? "\n\n" + note.comment : ""),
                            );
                            setCopied(note.id);
                          } catch {
                            setCopied("error");
                          }
                        }}
                      >
                        {copied === note.id ? <Check /> : <Copy />}
                      </IconButton>
                      {copied === "error" && <small>{t("Could not copy")}</small>}
                      <IconButton
                        label={t("Edit note")}
                        onClick={() => {
                          setDraft(note);
                          setConfirm(null);
                        }}
                      >
                        <PenLine />
                      </IconButton>
                      <IconButton label={t("Delete note")} onClick={() => setConfirm(note.id)}>
                        <Trash2 />
                      </IconButton>
                    </>
                  )}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </aside>
  );
}
