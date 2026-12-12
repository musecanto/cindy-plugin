import { useEffect, useState } from "react";
import { ArrowLeft, BookOpen } from "lucide-react";
import { Button } from "./components/button";
import { BookReader } from "./book-reader";
import { parseBook } from "./epub";
import { materialTitle, openJournal } from "./reading-state";
import { t } from "../../i18n/runtime.js";
async function readReference(item, load, progress, cancelled) {
  let bytes,
    offset = 0;
  const invalid = () => new Error(t("Incomplete EPUB download."));
  do {
    const { chunks } = await load(offset);
    if (cancelled()) return;
    if (!chunks?.length) throw invalid();
    for (const chunk of chunks) {
      const { size, data } = chunk;
      if (
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        size > 50 * 1024 * 1024 ||
        offset !== chunk.offset ||
        typeof data !== "string" ||
        !data.length ||
        data.length > 3 * 1024 * 1024
      )
        throw invalid();
      bytes ??= new Uint8Array(size);
      const part = atob(data);
      if (bytes.length !== size || !part.length || offset + part.length > size) throw invalid();
      for (let i = 0; i < part.length; i++) bytes[offset++] = part.charCodeAt(i);
      progress(Math.round((100 * offset) / size));
    }
  } while (offset < bytes.length);
  return parseBook(
    new File([bytes], item.epubName || "book.epub", { type: "application/epub+zip" }),
  );
}
export function ReferenceReader({ item, load, storageKey, back, workspace }) {
  const [book, setBook] = useState();
  const [percent, setPercent] = useState(0);
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setFailure("");
    setPercent(0);
    readReference(item, load, setPercent, () => cancelled)
      .then(async (result) => {
        if (cancelled) return;
        const session = await openJournal(storageKey, workspace);
        if (!cancelled) setBook({ result, session });
      })
      .catch((error) => {
        if (!cancelled) setFailure(error.message || t("Operation failed"));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, storageKey]);
  useEffect(() => {
    if (book) return;
    const escape = (e) => {
      if (e.key === "Escape") back();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [book, back]);
  if (book)
    return (
      <BookReader
        book={book.result}
        session={book.session}
        storageKey={storageKey}
        back={back}
        workspace={workspace}
      />
    );
  return (
    <main className="opening-book">
      <Button variant="ghost" onClick={back}>
        <ArrowLeft />
        {t("Back to references")}
      </Button>
      <section aria-live="polite">
        <BookOpen size={30} />
        <h2>{materialTitle(item)}</h2>
        {failure ? (
          <>
            <p role="alert">{failure}</p>
            <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
              {t("Retry")}
            </Button>
          </>
        ) : (
          <>
            <small>{percent === 100 ? t("Preparing chapters…") : t("Opening book…")}</small>
            <progress max={100} value={percent || undefined} />
          </>
        )}
      </section>
    </main>
  );
}
