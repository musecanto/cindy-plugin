import { t } from "../../i18n/runtime.js";
import { emptyReading, readingSession, reconcile } from "./reading-sync";

// Only reading metadata and explicit annotations are retained. The EPUB stays in memory.
export const readingKey = ({ userId, organizationSlug }, item) =>
  "musecanto.ebook." + JSON.stringify([userId, organizationSlug, item.id]);
function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
export function position(key) {
  const saved = read(key, null);
  return saved &&
    Number.isInteger(saved.index) &&
    Number.isFinite(saved.ratio) &&
    Array.isArray(saved.marks)
    ? saved
    : { index: 0, ratio: 0, percent: 0, marks: [] };
}
export function remember(key, state) {
  localStorage.setItem(key, JSON.stringify(state));
}
export function annotations(key) {
  const saved = read(key + ".notes", []);
  return Array.isArray(saved) ? saved : [];
}
export function saveAnnotations(key, notes) {
  if (notes.length) localStorage.setItem(key + ".notes", JSON.stringify(notes));
  else localStorage.removeItem(key + ".notes");
}
export function readDraft(key) {
  return read(key + ".draft", null);
}
export function saveDraft(key, draft) {
  if (draft) localStorage.setItem(key + ".draft", JSON.stringify(draft));
  else localStorage.removeItem(key + ".draft");
}
// An excerpt can also be confirmed from the desk after the reader closes.
export function retainExcerpt(scope, proposal) {
  const location = proposal.location;
  if (!location?.ebookId || !proposal.text) return;
  const key = readingKey(
    { ...scope, organizationSlug: proposal.organizationSlug },
    { id: location.ebookId },
  );
  const notes = annotations(key);
  const { index, start, ratio, percent, title } = location;
  if (notes.some((n) => n.index === index && n.start === start && n.quote === proposal.text))
    return notes;
  const next = [
    {
      id: location.noteId || proposal.proposalId,
      index,
      start,
      ratio,
      percent,
      title,
      quote: proposal.text,
      comment: "",
    },
    ...notes,
  ];
  const checkpoint = read(key + ".checkpoint", null);
  if (checkpoint && !checkpoint.dirty) {
    const { index, ratio, percent, chapter, marks } = position(key);
    remember(key + ".checkpoint", {
      ...checkpoint,
      dirty: true,
      base: {
        revision: checkpoint.revision,
        notes,
        marks,
        position: chapter ? { index, ratio, percent, chapter } : null,
      },
    });
  }
  saveAnnotations(key, next);
  return next;
}
// A separate checkpoint records what this device last received. Old journals
// have no checkpoint and require an explicit merge before the first upload.
export async function openJournal(key, workspace, resume = false, onAccessLost) {
  const saved = position(key),
    notes = annotations(key);
  const cached = {
    revision: 0,
    notes,
    marks: saved.marks,
    position: saved.chapter
      ? { index: saved.index, ratio: saved.ratio, percent: saved.percent, chapter: saved.chapter }
      : null,
  };
  const checkpoint = read(key + ".checkpoint", null);
  const legacy = !checkpoint && (notes.length || cached.marks.length || cached.position);
  const readRemote = async () => {
    try {
      return await workspace.read();
    } catch (error) {
      if (error.resetDesk) onAccessLost?.(error);
      throw error;
    }
  };
  const remote = resume ? null : await readRemote().catch((error) => {
    if (error.resetDesk) throw error;
    return null;
  });
  let consentRequired = !!legacy;
  let base = checkpoint?.base || emptyReading(),
    local = cached,
    status = "synced";
  if (!workspace.canSync) {
    status = "local";
    if (!legacy && remote && !checkpoint?.dirty) {
      base = remote;
      local = remote;
    }
  } else if (legacy) {
    status = "merge";
  } else if (!remote) {
    status = resume ? "saving" : "offline";
    if (checkpoint && !checkpoint.dirty) base = { ...cached, revision: checkpoint.revision };
  } else {
    if (checkpoint?.dirty) {
      const merged = reconcile(base, cached, remote);
      local = merged.state;
      status = merged.conflict ? "conflict" : "saving";
    } else local = remote;
    base = remote;
  }
  let lastNotes = notes;
  function persist(before, state, dirty) {
    const previous = position(key);
    const snap = { ...previous, ...state.position, marks: state.marks };
    if (state.notes !== lastNotes) {
      saveAnnotations(key, state.notes);
      lastNotes = state.notes;
    }
    remember(key, snap);
    if (!workspace.canSync) {
      if (dirty) localStorage.removeItem(key + ".checkpoint");
      return;
    }
    if (consentRequired) return;
    remember(key + ".checkpoint", {
      dirty,
      revision: before.revision,
      ...(dirty && { base: before }),
    });
  }
  const channel = readingSession(
    {
      ...workspace,
      read: async () => {
        const remote = await readRemote();
        consentRequired = false;
        return remote;
      },
      persist,
    },
    base,
    local,
    status,
  );
  if (remote && !legacy) {
    try {
      persist(base, local, !!checkpoint?.dirty);
    } catch {
      throw new Error(t("Local save failed. Keep this page open."));
    }
  }
  return {
    ...channel,
    needsConsent: () => consentRequired,
    // Start only after BookReader subscribes, so a fast pull cannot be missed.
    resume: resume && (() => {
      if (workspace.canSync && !consentRequired) return channel.flush(true);
      // Local and legacy notes must never upload implicitly.
      return readRemote().catch(() => {});
    }),
  };
}
export function cardReading(key, item) {
  const saved = position(key),
    checkpoint = read(key + ".checkpoint", null);
  const remote = item.reading;
  if (remote && !checkpoint?.dirty && remote.revision > (checkpoint?.revision || 0))
    return { saved: { ...saved, ...remote.position }, count: remote.noteCount };
  return { saved, count: annotations(key).length };
}
export function materialTitle(item) {
  return item.title || item.files?.[0]?.name || t("Bookshelf");
}
