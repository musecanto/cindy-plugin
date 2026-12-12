import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyReading,
  emptyReading,
  readingSession,
  reconcile,
} from "../plugin/ui/reading-sync.js";
const position = { index: 8, percent: 34, chapter: "North", ratio: 0.33 };
const note = {
  id: "one",
  index: 8,
  start: 9,
  ratio: 0.33,
  percent: 34,
  title: "North",
  quote: "Field",
  comment: "First",
};
const base = { ...emptyReading(), notes: [note], revision: 1, position };
test("concurrent edits survive, stale deletes never remove an edited note", () => {
  const remote = applyReading(base, { notes: [{ ...note, comment: "Web" }] });
  const merged = reconcile(base, { ...base, notes: [{ ...note, comment: "Cindy" }] }, remote);
  assert.equal(merged.conflict, true);
  assert.deepEqual(
    merged.state.notes.map((n) => n.comment),
    ["Cindy", "Web"],
  );
  assert.notEqual(merged.state.notes[0].id, note.id);
  assert.deepEqual(reconcile(base, { ...base, notes: [] }, remote).state, remote);
  assert.equal(reconcile(base, base, { ...remote, notes: [] }).state.notes.length, 0);
});
test("rebase a rejected position update and keep the remote note", async () => {
  let cloud = applyReading(base, { notes: [{ ...note, id: "two" }] });
  const writes = [];
  const channel = readingSession(
    {
      read: async () => cloud,
      write: async (patch) => {
        writes.push(patch);
        if (cloud.revision !== patch.expectedRevision)
          return { applied: false, revision: cloud.revision };
        cloud = applyReading(cloud, patch);
        return { applied: true, revision: cloud.revision };
      },
      persist() {},
    },
    base,
    base,
  );
  await channel.flush();
  assert.equal(writes.length, 0);
  channel.change({ position: { ...position, ratio: 0.7 } });
  await channel.flush();
  assert.equal(cloud.position.ratio, 0.7);
  assert.equal(channel.snapshot().state.notes.length, 2);
  assert.deepEqual(
    writes.map((p) => p.expectedRevision),
    [1, 2],
  );
  assert.ok(writes.every((p) => !p.notes));
});
test("local journal import is explicit, idempotent and splits long Chinese quotations into bounded requests", async () => {
  let cloud = base;
  const writes = [];
  const journal = {
    ...base,
    revision: 0,
    position: { ...position, index: 0 },
    notes: [
      note,
      ...Array.from({ length: 40 }, (_, i) => ({
        ...note,
        id: String(i),
        quote: "字".repeat(10000),
      })),
    ],
  };
  const channel = readingSession(
    {
      read: async () => cloud,
      write: async (patch) => {
        writes.push(patch);
        cloud = applyReading(cloud, patch);
        return { applied: true, revision: cloud.revision };
      },
      persist() {},
    },
    emptyReading(),
    journal,
    "merge",
  );
  await channel.flush(true);
  assert.equal(writes.length, 0);
  await channel.sync();
  await channel.sync();
  assert.equal(cloud.notes.length, 41);
  assert.deepEqual(cloud.position, position);
  assert.ok(
    writes.length > 1 && writes.every((p) => Buffer.byteLength(JSON.stringify(p)) < 160001),
  );
});
