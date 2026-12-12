import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  BookOpenCheck,
  FileUp,
  HardDrive,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "./components/button";
import { Input } from "./components/input";
import { IconButton, Notice, useRequest } from "./common";
import { Landscape } from "./landscape";
import { parseBook } from "./epub";
import { listBooks, readBook, removeBook, storeBook } from "./bookshelf.js";
import { BookReader } from "./book-reader";
import { t } from "../../i18n/runtime.js";

function Cover({ book }) {
  return (
    <div className="volume">
      {book.cover ? (
        <img src={book.cover} alt="" />
      ) : (
        <>
          <BookOpen />
          <strong>{book.title}</strong>
        </>
      )}
    </div>
  );
}
export function Bookshelf({ back, download, workspace }) {
  const op = useRequest();
  const input = useRef();
  const cancelled = useRef(false);
  useEffect(
    () => () => {
      cancelled.current = true;
    },
    [],
  );
  const [books, setBooks] = useState([]);
  const [current, setCurrent] = useState();
  const [drag, setDrag] = useState(false);
  const [query, setQuery] = useState("");
  const [removing, setRemoving] = useState();
  const [progress, setProgress] = useState();
  async function refresh() {
    setBooks(await listBooks());
  }
  async function open(file, save = true) {
    const book = await parseBook(file);
    if (save && !cancelled.current) await storeBook(book.metadata, book.copy());
    setRemoving(null);
    setCurrent(book);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    op.run(async () => {
      await refresh();
      if (download) {
        try {
          const file = await download(setProgress, () => cancelled.current);
          if (!cancelled.current) await open(file);
        } finally {
          setProgress(null);
        }
      }
    });
  }, []);
  if (current)
    return (
      <BookReader
        book={current}
        workspace={workspace}
        back={() => {
          setCurrent(null);
          op.run(refresh);
        }}
      />
    );
  const latest = books[0];
  const filtered = books.filter((b) =>
    (b.title + " " + b.author).toLowerCase().includes(query.trim().toLowerCase()),
  );
  function read(book) {
    op.run(async () => open(await readBook(book.id), false));
  }
  function add(file) {
    if (file) op.run(() => open(file));
  }
  const upload = (
    <Button disabled={op.busy} onClick={() => input.current.click()}>
      <FileUp />
      {t("Import EPUB")}
    </Button>
  );
  return (
    <main
      className={"desk bookshelf" + (drag ? " dropping" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        add(e.dataTransfer.files[0]);
      }}
    >
      <header className="line">
        <Button variant="ghost" onClick={back}>
          <ArrowLeft />
          MuseCanto
        </Button>
        <span>
          <HardDrive size={15} />
          {t("On this device")}
        </span>
      </header>
      <input
        ref={input}
        hidden
        type="file"
        accept=".epub,application/epub+zip"
        onChange={(e) => {
          add(e.target.files[0]);
          e.target.value = "";
        }}
      />
      <Notice {...op} />
      {progress != null && (
        <small role="status">{t("Downloading EPUB · {percent}%", { percent: progress })}</small>
      )}
      <section className="book-hero">
        <Landscape />
        {latest && <Cover book={latest} />}
        <div>
          <div className="book-kicker">
            <BookOpenCheck size={17} />
            {latest ? t("Last opened") : t("Local bookshelf")}
          </div>
          <h1>{latest?.title || t("Your reading room")}</h1>
          {latest ? (
            <>
              <p>{latest.author}</p>
              <div className="book-meter">
                <progress value={latest.percent} max="100" />
                {latest.percent}%
              </div>
              <Button onClick={() => read(latest)} disabled={op.busy}>
                <BookOpen />
                {t("Continue reading")}
                <ArrowUpRight />
              </Button>
            </>
          ) : (
            <>
              <p>
                {t(
                  "Drop a DRM-free EPUB here. Your books, bookmarks and progress stay on this device.",
                )}
              </p>
              {upload}
            </>
          )}
        </div>
      </section>
      {!!books.length && (
        <>
          <div className="line book-list-head">
            <h2>
              {t("Local bookshelf")} <span>{books.length}</span>
            </h2>
            <div className="actions">
              <label>
                <Search size={15} />
                <Input
                  type="search"
                  value={query}
                  placeholder={t("Title or author")}
                  aria-label={t("Title or author")}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              {upload}
            </div>
          </div>
          <div className="book-list">
            {filtered.map((book) => (
              <article key={book.id}>
                <button className="book-spine" disabled={op.busy} onClick={() => read(book)}>
                  <Cover book={book} />
                  <strong>{book.title}</strong>
                  <small>{book.author}</small>
                </button>
                {removing === book.id ? (
                  <div className="actions">
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={op.busy}
                      onClick={() =>
                        op.run(async () => {
                          await removeBook(book.id);
                          setRemoving(null);
                          await refresh();
                        })
                      }
                    >
                      {t("Remove local copy")}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setRemoving(null)}>
                      {t("Cancel")}
                    </Button>
                  </div>
                ) : (
                  <div className="line">
                    <div className="book-meter">
                      <progress value={book.percent} max="100" />
                      {book.percent}%
                    </div>
                    <IconButton
                      label={t("Remove book and bookmarks")}
                      onClick={() => setRemoving(book.id)}
                    >
                      <Trash2 />
                    </IconButton>
                  </div>
                )}
              </article>
            ))}
          </div>
          {!filtered.length && <p>{t("No matching books.")}</p>}
          <p className="hint">
            {t(
              "Drop a DRM-free EPUB here. Your books, bookmarks and progress stay on this device.",
            )}
          </p>
        </>
      )}
    </main>
  );
}
