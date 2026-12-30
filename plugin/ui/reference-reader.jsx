import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "./components/button";
import { BrandLoadingMark } from "./brand-loading";
import { BookReader } from "./book-reader";
import { coverPreview, parseBook } from "./epub";
import { materialTitle, openJournal } from "./reading-state";
import { t } from "../../i18n/runtime.js";
async function readReference(item, load, progress, showCover, cancelled, retry) {
  const downloadId = crypto.randomUUID();
  let preview, hasCover = false;
  let cached = false;
  let bytes,
    offset = 0;
  const invalid = () => new Error(t("Incomplete EPUB download."));
  do {
    const start = offset;
    const batch = await load(offset, downloadId, retry);
    const { chunks } = batch;
    cached = batch.cached === true;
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
    if (offset < bytes.length && !hasCover) {
      preview ??= coverPreview((src) => {
        hasCover = !!src;
        showCover(src);
      });
      preview(bytes.subarray(start, offset));
    }
  } while (offset < bytes.length);
  const result = await parseBook(
    new File([bytes], "book.epub", { type: "application/epub+zip" }),
  );
  if (!cached && !hasCover && !cancelled()) showCover(result.cover());
  return { result, cached };
}
export function ReferenceReader({ item, load, storageKey, back, workspace, display }) {
  const [book, setBook] = useState();
  const [cover, setCover] = useState(null);
  const [percent, setPercent] = useState(0);
  const [failure, setFailure] = useState("");
  const [visible, setVisible] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => setVisible(true), 180);
    setVisible(false);
    setCover(null);
    setFailure("");
    setPercent(0);
    const displayState = display.read();
    readReference(item, load, setPercent, setCover, () => cancelled, attempt > 0)
      .then(async (opened) => {
        if (cancelled) return;
        const { result, cached } = opened;
        const [preferences, session] = await Promise.all([
          displayState,
          openJournal(storageKey, workspace, cached, (error) => {
            if (cancelled) return;
            setBook(null);
            setFailure(error.message);
          }),
        ]);
        clearTimeout(timer);
        if (!cancelled) {
          setCover(null);
          setBook({ result, session, preferences });
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setCover(null);
          setFailure(error.message || t("Operation failed"));
        }
      });
    return () => {
      clearTimeout(timer);
      cancelled = true;
    };
  }, [attempt, storageKey, display]);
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
        display={display}
        displayState={book.preferences}
      />
    );
  if (!visible && !failure) return null;
  const label = percent === 100 ? t("Preparing chapters…") : t("Opening book…");
  return (
    <main className="opening-book">
      <Button variant="ghost" onClick={back}>
        <ArrowLeft />
        {t("Back to bookshelf")}
      </Button>
      <section aria-live="polite">
        {!failure && <BrandLoadingMark />}
        {cover && !failure && (
          <img
            className="opening-cover"
            src={cover}
            alt=""
            decoding="async"
            hidden
            onLoad={(event) => { event.currentTarget.hidden = false; }}
            onError={() => setCover(null)}
          />
        )}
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
            <progress aria-label={label} max={100} value={percent || undefined} />
            <small className="brand-loading-label">{label}</small>
          </>
        )}
      </section>
    </main>
  );
}
