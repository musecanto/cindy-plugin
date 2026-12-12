// Store chapter-relative character offsets. Repeated quotes, inline emphasis and
// the DOM splits introduced by search highlights must all resolve consistently.
export function selectedPassage(root, selection) {
  if (!root || !selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  const raw = range.toString(),
    quote = raw.trim();
  if (!quote) return null;
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length + raw.length - raw.trimStart().length;
  return { quote, start };
}

export function markPassages(content, notes, focusId) {
  if (!notes.length) return;
  const text = content.textContent;
  const spans = notes
    .filter((n) => text.slice(n.start, n.start + n.quote.length) === n.quote)
    .map((n) => ({ ...n, end: n.start + n.quote.length }))
    .sort((a, b) => a.start - b.start);
  // Collect nodes before splitting them so marks may overlap across paragraphs.
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let node,
    offset = 0;
  while ((node = walker.nextNode())) {
    const end = offset + node.length;
    if (node.length) nodes.push({ node, offset, end });
    offset = end;
  }
  let target,
    first = 0;
  for (const { node, offset, end } of nodes) {
    while (first < spans.length && spans[first].end <= offset) first++;
    if (first === spans.length) break;
    if (spans[first].start >= end) continue;
    const active = [];
    for (let i = first; i < spans.length && spans[i].start < end; i++) {
      if (spans[i].end > offset) active.push(spans[i]);
    }
    // Each run is wrapped once even when multiple annotations overlap.
    const edges = [
      ...new Set([
        offset,
        end,
        ...active.flatMap((s) => [Math.max(offset, s.start), Math.min(end, s.end)]),
      ]),
    ].sort((a, b) => a - b);
    const replacement = document.createDocumentFragment();
    for (let j = 1; j < edges.length; j++) {
      const start = edges[j - 1],
        stop = edges[j];
      const value = node.data.slice(start - offset, stop - offset);
      const covering = active.filter((s) => s.start <= start && s.end >= stop);
      if (!covering.length) {
        replacement.append(value);
        continue;
      }
      const note = covering.find((s) => s.id === focusId) || covering[0];
      const mark = document.createElement("mark");
      mark.dataset.note = note.id;
      mark.textContent = value;
      if (note.id === focusId) {
        target ??= mark;
        mark.className = "note-focus";
      }
      replacement.append(mark);
    }
    node.replaceWith(replacement);
  }
  return target;
}
