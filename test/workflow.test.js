import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixture } from "./fixture.js";

const draft = { organizationSlug: "team", name: "Draft", markdown: "New body" };
it("localizes a pending preview and its replayed receipt without altering the draft or repeating a save", async () => {
  const f = fixture();
  const { proposalId } = (await f.call("propose_article", draft)).structuredContent;
  await f.updateContext({ uiLocale: "zh-CN" });
  const { pending } = (await f.call("task_overview")).structuredContent;
  assert.partialDeepStrictEqual(pending, {
    proposalId, label: "创建并绑定新稿", destination: "内容收件箱", title: draft.name, text: draft.markdown,
  });
  assert.equal(f.writes.length, 0);
  const save = async () => (await f.call("confirm_save", { proposalId })).structuredContent;
  assert.equal((await save()).label, "创建并绑定新稿");
  await f.updateContext({ uiLocale: "en" });
  assert.partialDeepStrictEqual(await save(), {
    label: "Create and use article", destination: "Content inbox",
  });
  assert.equal(f.writes.length, 1);
});

it("checks a platform draft against the live catalog and forwards its key only after confirmation", async () => {
  for (const channel of ["知乎", "zhihu", "Zhihu"]) {
    const f = fixture();
    const preview = (await f.call("propose_article", { ...draft, channel })).structuredContent;
    assert.equal(preview.platform.key, "zhihu");
    assert.equal(f.writes.length, 0);
    await f.call("confirm_save", { proposalId: preview.proposalId });
    assert.equal(f.writes[0].input.channel, "zhihu");
    assert.equal(Object.hasOwn(f.writes[0].input, "emoji"), false);
    assert.equal(Object.hasOwn(f.writes[0].input, "icon"), false);
  }
  const f = fixture();
  assert.equal((await f.call("propose_article", { ...draft, channel: "missing" })).isError, true);
  assert.equal(f.writes.length, 0);
});

describe("Desk navigation", () => {
  const resume = { resume: true, allowCache: true };
  const refresh = { resume: true, background: true, userId: "author" };
  async function warmDesk() {
    const f = fixture();
    f.storage.set("musecanto.navigation.author", JSON.stringify({
      defaultSlug: "personal", organizationSlug: "team", bookId: "inbox", tab: "articles", offset: 0,
    }));
    assert.equal((await f.desk("article_picker", resume)).result.organizationSlug, "team");
    f.requests.length = 0;
    return f;
  }

  it("ages the resident snapshot without extending its lifetime on a visit", async () => {
    const f = await warmDesk();
    f.options.now += 29_999;
    assert.equal((await f.desk("article_picker", resume)).result.cached.stale, false);
    f.options.now++;
    assert.equal((await f.desk("article_picker", resume)).result.cached.stale, true);
    assert.deepEqual(f.requests, []);
    f.options.now += 270_000;
    assert.equal((await f.desk("article_picker", resume)).result.cached, undefined);
    assert.equal(f.requests.at(-1).params.name, "list_documents");
    f.boot();
    assert.equal((await f.desk("article_picker", resume)).result.cached, undefined);
  });

  it("never reuses the last account's content after disconnect, account or workspace changes", async () => {
    const f = await warmDesk();
    f.options.disconnected = true;
    assert.equal((await f.desk("article_picker", resume)).resetDesk, true);
    assert.deepEqual(f.requests, []);
    f.options.disconnected = false;
    assert.equal((await f.desk("article_picker", resume)).result.cached, undefined);
    f.storage.set("musecanto.workspace.author", "team");
    assert.equal((await f.desk("article_picker", resume)).result.cached, undefined);
    f.options.accountId = "changed";
    f.options.userId = "someone-else";
    const { result } = await f.desk("article_picker", resume);
    assert.equal(result.userId, "someone-else");
    assert.equal(result.organizationSlug, "personal");
    assert.equal(result.cached, undefined);
  });

  it("shares an in-flight refresh and keeps a newer foreground selection", { timeout: 5000 }, async () => {
    const f = await warmDesk();
    const gate = Promise.withResolvers();
    const started = Promise.withResolvers();
    f.options.beforeRequest = async (_, params) => {
      if (params?.name === "list_documents" && params.arguments.organizationSlug === "team") {
        started.resolve();
        await gate.promise;
      }
    };
    const first = f.desk("article_picker", refresh);
    await started.promise;
    const second = f.desk("article_picker", refresh);
    await new Promise(setImmediate);
    assert.equal((await f.desk("article_picker", resume)).result.organizationSlug, "team");
    const latest = await f.desk("article_picker", { userId: "author", organizationSlug: "personal" });
    assert.equal(latest.result.organizationSlug, "personal");
    gate.resolve();
    await Promise.all([first, second]);
    assert.equal(f.requests.filter((r) => r.method === "initialize").length, 2);
    f.storage.set("musecanto.navigation.author", JSON.stringify({
      defaultSlug: "personal", organizationSlug: "personal", bookId: "inbox", tab: "articles", offset: 0,
    }));
    assert.ok((await f.desk("article_picker", resume)).result.cached);
  });

  it("invalidates the snapshot on denied access and after a confirmed write", async () => {
    const f = await warmDesk();
    f.options.accessDenied = true;
    assert.equal((await f.desk("article_picker", refresh)).resetDesk, true);
    assert.equal((await f.desk("article_picker", resume)).resetDesk, true);
    f.options.accessDenied = false;
    await f.desk("article_picker", resume);
    const { result } = await f.desk("propose_article", { ...draft, userId: "author", bookId: "inbox" });
    assert.equal((await f.desk("article_picker", resume)).result.pending.proposalId, result.proposalId);
    assert.equal(f.writes.length, 0);
    await f.desk("confirm_save", { userId: "author", proposalId: result.proposalId });
    assert.equal((await f.desk("article_picker", resume)).result.cached, undefined);
    assert.equal(f.writes.length, 1);
  });

  it("resumes only the current user's desk and keeps the composer independent", async () => {
    const f = fixture();
    const saved = {
      defaultSlug: "personal", organizationSlug: "team", bookId: "inbox", tab: "stars",
      query: "private query", offset: 10,
    };
    f.storage.set("musecanto.navigation.author", JSON.stringify(saved));
    const resume = async () => (await f.desk("article_picker", { resume: true })).result;
    assert.partialDeepStrictEqual(await resume(), {
      navigation: { ...saved, tab: "articles" }, organizationSlug: "team", offset: 10,
    });
    assert.partialDeepStrictEqual(f.requests.at(-1).params, {
      name: "search_documents", arguments: { organizationSlug: "team", query: saved.query, offset: 10 },
    });
    f.requests.length = 0;
    assert.equal((await f.call("article_picker")).structuredContent.organizationSlug, "personal");
    f.options.userId = "different";
    assert.equal((await resume()).organizationSlug, "personal");
    assert.doesNotMatch(JSON.stringify(f.requests), /private query/);
    f.options.userId = "author";
    f.storage.set("musecanto.workspace.author", "team");
    assert.equal((await resume()).navigation, undefined);
  });

  it("drops stale, inaccessible and malformed selections before sending a search", async () => {
    const f = fixture();
    const key = "musecanto.navigation.author";
    const saved = { defaultSlug: "personal", organizationSlug: "team", tab: "articles", query: "private" };
    for (const value of ["{", ...[{ organizationSlug: "blocked" }, { bookId: "removed" }, { offset: -1 }]
      .map((change) => JSON.stringify({ ...saved, ...change }))]) {
      f.storage.set(key, value);
      const { result } = await f.desk("article_picker", { resume: true });
      assert.equal(result.navigation, undefined);
      assert.equal(result.bookId, "inbox");
      assert.equal(result.offset, 0);
    }
    assert.doesNotMatch(JSON.stringify(f.requests), /private|blocked|removed/);
  });
});

describe("Resident reading and picker caches", () => {
  const book = {
    userId: "author", organizationSlug: "team", ebookId: "epub", version: "v1", offset: 0,
  };
  const resume = { cache: "resume" };
  const selection = {
    userId: "author", organizationSlug: "team", bookId: "inbox", query: "search term", offset: 10,
  };

  it("serves only complete downloads of the same file and never persists the archive", async () => {
    const f = fixture();
    f.options.epub = Buffer.from("0123456789abcdef");
    const read = async (args = {}) => (await f.desk("read_epub", { ...book, ...args })).result;
    await read({ downloadId: "aborted" });
    assert.equal((await read({ downloadId: "next" })).cached, undefined);
    await read({ downloadId: "next", offset: 9 });
    f.requests.length = 0;
    const hit = await read({ downloadId: "reopen" });
    assert.equal(hit.cached, true);
    assert.deepEqual(Buffer.concat(hit.chunks.map((c) => Buffer.from(c.data, "base64"))), f.options.epub);
    assert.deepEqual(f.requests, []);
    assert.doesNotMatch(JSON.stringify([...f.storage]), /MDEy|0123456789/);
    assert.equal((await read({ retry: true })).cached, undefined);
    assert.ok(f.requests.some((r) => r.params?.name === "read_ebook_chunk"));
  });

  it("invalidates EPUB data by account, workspace, material, version, access and age", async () => {
    for (const change of [{ ebookId: "other" }, { organizationSlug: "personal" }, { version: "v2" }]) {
      const f = fixture();
      await f.desk("read_epub", book);
      assert.equal((await f.desk("read_epub", { ...book, ...change })).result.cached, undefined);
    }
    const f = fixture();
    await f.desk("read_epub", book);
    f.options.now += 5 * 60_000;
    assert.equal((await f.desk("read_epub", book)).result.cached, undefined);
    f.options.accountId = "different-account";
    assert.equal((await f.desk("read_epub", book)).result.cached, undefined);
    f.options.disconnected = true;
    assert.equal((await f.desk("read_epub", book)).resetDesk, true);
  });

  it("isolates picker queries by task and uses a hard deadline for workspace metadata", async () => {
    const f = fixture();
    const pick = async (session, args = resume) => (await f.call("article_picker", args, session)).structuredContent;
    await pick("a", { ...selection, cache: "select" });
    assert.equal((await pick("b")).organizationSlug, "personal");
    assert.equal((await pick("")).query, undefined);
    f.requests.length = 0;
    assert.partialDeepStrictEqual(await pick("a"), { ...selection, stale: false });
    assert.deepEqual(f.requests, []);
    f.options.now += 31_000;
    assert.equal((await pick("a")).stale, true);
    await pick("a", { ...selection, cache: "refresh" });
    assert.deepEqual(f.requests.filter((r) => r.method === "tools/call").map((r) => r.params.name),
      ["whoami", "search_documents"]);
    f.options.now += 269_000;
    assert.equal((await pick("a")).query, undefined);
    assert.ok(f.requests.some((r) => r.params?.name === "list_books"));
    f.storage.set("musecanto.workspace.author", "team");
    assert.equal((await pick("a")).defaultSlug, "team");
    f.options.accountId = "other-account";
    f.options.userId = "other-user";
    assert.equal((await pick("a")).userId, "other-user");
    f.options.disconnected = true;
    assert.equal((await f.call("article_picker", resume, "a")).structuredContent.accessLost, true);
  });

  it("does not let a late picker refresh replace a new selection", { timeout: 5000 }, async () => {
    const f = fixture();
    await f.call("article_picker", resume);
    const started = Promise.withResolvers(), gate = Promise.withResolvers();
    f.options.beforeRequest = async (_, params) => {
      if (params?.name === "list_documents") { started.resolve(); await gate.promise; }
    };
    const refresh = f.call("article_picker", { cache: "refresh", userId: "author", organizationSlug: "personal" });
    await started.promise;
    await f.call("article_picker", { ...selection, cache: "select" });
    gate.resolve();
    await refresh;
    assert.partialDeepStrictEqual((await f.call("article_picker", resume)).structuredContent, selection);
  });
});

describe("Cindy @ references", () => {
  const suggestions = async (f, query = "") =>
    (await f.call("complete_articles", { trigger: "@", query }, "")).structuredContent.items;
  const article = (id, name) => ({ type: "document", id, name, bookId: "inbox" });
  const target = { userId: "author", organizationSlug: "team", documentId: "second" };

  it("prefers the chosen row without a task or network, resolves its code after restart and checks accounts", async () => {
    const f = fixture();
    f.options.articles = [article("first", "同名"), article("second", "同名")];
    await f.call("article_picker", { organizationSlug: "team" }, "");
    f.requests.length = 0;
    const initial = await suggestions(f);
    assert.equal(initial.length, 2);
    assert.notEqual(initial[0].label, initial[1].label);
    assert.notEqual(initial[0].id, initial[1].id);
    assert.equal((await f.call("prefer_article", target, "")).structuredContent.kind, "preferred");
    assert.equal((await suggestions(f))[0].id, initial[1].id);
    const only = await suggestions(f, "mc");
    assert.equal(only.length, 1);
    assert.equal(only[0].id, initial[1].id);
    assert.match(only[0].label, /^MC · 同名/);
    assert.deepEqual(f.requests, []);
    const [, query] = only[0].insertText.match(/^@MuseCanto《同名》\[(mc-[a-f0-9]+)\] $/);
    assert.doesNotMatch(JSON.stringify([...f.storage]), /同名|Old text|candidate|binding/);
    f.options.now += 5 * 60 * 1000;
    assert.equal((await suggestions(f, "mc")).length, 2);
    f.boot();
    f.options.articles[1].name = "改名后";
    f.options.write = false;
    assert.partialDeepStrictEqual((await f.call("resolve_article", { query })).structuredContent, {
      kind: "reference", article: { id: "second", name: "改名后", organizationSlug: "team" },
    });
    f.options.userId = "other";
    assert.match((await f.call("resolve_article", { query })).content[0].text, /account has changed/);
    f.storage.clear();
    assert.match((await f.call("resolve_article", { query })).content[0].text, /Invalid article reference/);
    assert.deepEqual(f.writes, []);
  });

  it("filters ordinary queries locally, limits results and sends only explicit searches upstream", async () => {
    const f = fixture();
    f.options.articles = [
      { type: "folder", name: "Folder", id: "directory" },
      article("one", "Alpha\n" + "长".repeat(300)), article("one", "Duplicate"),
      ...Array.from({ length: 10 }, (_, i) => article(String(i), "Draft " + i)),
    ];
    assert.deepEqual(await suggestions(f, "private-file"), []);
    assert.equal(f.requests.length, 0);
    const recent = await suggestions(f);
    assert.equal(recent.length, 8);
    assert.ok(recent.every((item) => item.label.length <= 200 && item.id.length <= 64));
    assert.doesNotMatch(JSON.stringify(recent), /Duplicate|Folder/);
    assert.doesNotMatch(recent[0].insertText, /[\r\n]/);
    f.requests.length = 0;
    assert.deepEqual(await suggestions(f, "ALPHA"), recent.slice(0, 1));
    assert.deepEqual(await suggestions(f, "some-contact"), []);
    assert.equal(f.requests.length, 0);
    await suggestions(f, "mc:春天");
    assert.partialDeepStrictEqual(f.requests.at(-1).params, {
      name: "search_documents", arguments: { query: "春天", organizationSlug: "personal" },
    });
  });

  it("silently drops unavailable or switched accounts and refuses an invalid choice", async () => {
    const f = fixture();
    await f.call("article_picker", {}, "");
    assert.ok((await f.call("prefer_article", target, "")).isError);
    f.options.disconnected = true;
    assert.deepEqual(await suggestions(f), []);
    f.options.disconnected = false;
    f.options.accountId = "another";
    f.options.userId = "other";
    f.options.articles = [article("other", "Another article")];
    assert.deepEqual(await suggestions(f, "draft"), []);
    assert.match((await suggestions(f, "mc"))[0].label, /Another article/);
    assert.equal((await f.call("prefer_article", target, "")).isError, true);
  });
});

describe("Cindy article workflow", () => {
  it("resolves a reference read-only without replacing the editing target or pending work", async () => {
    const f = fixture();
    await f.call("bind_article", { userId: "author", organizationSlug: "team", documentId: "doc" });
    await f.call("propose_article", draft);
    const before = [...f.storage];
    f.options.write = false;
    const query = Buffer.from(JSON.stringify(["author", "个人", "doc"])).toString("base64url");
    const result = await f.call("resolve_article", { query });
    assert.partialDeepStrictEqual(result.structuredContent, {
      kind: "reference", article: { id: "doc", organizationSlug: "个人" }, markdown: "Old text",
    });
    assert.ok((await f.call("resolve_article", { query: "bad" })).isError);
    f.options.userId = "other";
    assert.match((await f.call("resolve_article", { query })).content[0].text, /account has changed/);
    assert.deepEqual([...f.storage], before);
    assert.deepEqual(f.writes, []);
  });
  it("binds reading writes to the desk account, workspace and material", async () => {
    const f = fixture();
    const target = { userId: "author", organizationSlug: "team", ebookId: "epub" };
    const args = {
      ...target,
      requestId: "reading-operation",
      patch: {
        expectedRevision: 0,
        position: { index: 1, ratio: 0, percent: 5, chapter: "One" },
        organizationSlug: "blocked",
        ebookId: "foreign",
      },
    };
    assert.equal((await f.desk("reading_state", target)).result.revision, 0);
    assert.ok((await f.call("save_reading", args)).isError);
    assert.ok((await f.desk("save_reading", { ...args, userId: "other" })).error);
    f.options.write = false;
    assert.ok((await f.desk("save_reading", args)).error);
    assert.equal(f.writes.length, 0);
    f.options.write = true;
    assert.ok((await f.desk("save_reading", args)).result.applied);
    assert.equal(f.writes[0].input.ebookId, "epub");
    assert.equal(f.writes[0].input.organizationSlug, "team");
    assert.equal(f.writes[0].input.idempotencyKey, args.requestId);
  });
  it("reads private EPUB batches and keeps excerpt reviews independent of article drafts", async () => {
    const f = fixture();
    const base = { userId: "author", organizationSlug: "team" };
    assert.equal((await f.desk("shelf_list", base)).result.items[0].id, "epub");
    assert.equal((await f.desk("shelf_item", {...base, ebookId: "epub"})).result.files[0].format, "azw3");
    assert.equal((await f.desk("shelf_notes", {...base, query: "lake"})).result.notes, true);
    const request = { ...base, ebookId: "epub", offset: 0 };
    const read = await f.desk("read_epub", request);
    assert.equal(
      read.result.chunks.map((chunk) => Buffer.from(chunk.data, "base64").toString()).join(""),
      "example",
    );
    assert.ok((await f.desk("read_epub", { ...request, userId: "other" })).error);
    const pending = await f.desk("propose_material", {
      ...base,
      text: "Short excerpt",
      location: {
        ebookId: "epub",
        noteId: "passage",
        index: 2,
        start: 256,
        ratio: 0.2,
        percent: 25,
        title: "Chapter",
      },
      title: "Title · Chapter",
    });
    assert.ok(pending.result.excerpt);
    assert.equal((await f.desk("article_picker")).result.pending.location.start, 256);
    assert.ok((await f.desk("propose_article", { ...base, ...draft, bookId: "inbox" })).error);
    assert.equal(f.writes.length, 0);
    await f.desk("confirm_save", { ...base, proposalId: pending.result.proposalId });
    assert.equal(f.writes[0].tool, "create_ebook_excerpt");
    assert.equal(f.writes[0].input.quote, "Short excerpt");
    assert.equal(f.writes[0].input.ebookId, "epub");
    assert.equal(f.writes[0].input.noteId, "passage");
    assert.equal(f.writes[0].input.documentId, undefined);
    assert.equal(f.writes[0].input.location, undefined);
    f.options.write = false;
    assert.ok((await f.desk("propose_material", { ...base, text: "Another" })).error);
  });
  it("refreshes the excerpt preview when choosing a draft and refuses the previous confirmation", async () => {
    const f = fixture();
    const scope = {userId:"author", organizationSlug:"team"};
    const first = await f.desk("propose_material", { ...scope, text:"Short excerpt", location:{ebookId:"ebook",noteId:"quote"} });
    const proposalId = first.result.proposalId;
    const next = await f.desk("excerpt_target",{...scope,proposalId,documentId:"doc"});
    assert.equal(next.result.documentId,"doc");
    assert.ok((await f.desk("confirm_save",{...scope,proposalId})).error);
    assert.equal(f.writes.length,0);
    await f.desk("confirm_save",{...scope,proposalId:next.result.proposalId});
    assert.equal(f.writes[0].input.documentId,"doc");
    assert.equal(f.writes[0].tool,"create_ebook_excerpt");
  });
  it("only offers attachment in the bound workspace and preserves a pending review", async () => {
    const f = fixture();
    const target = { organizationSlug: "team", documentId: "doc", userId: "author" };
    await f.call("bind_article", target);
    const list = async (organizationSlug) =>
      (await f.call("list_materials", { organizationSlug })).structuredContent;
    assert.equal((await list("personal")).target, null);
    assert.equal((await list("team")).target.id, "doc");
    const args = { organizationSlug: "team", documentId: "doc", materialId: "note" };
    const first = (await f.call("propose_material", args)).structuredContent;
    assert.equal((await list("team")).target, null);
    assert.ok((await f.call("propose_material", args)).isError);
    assert.equal(f.writes.length, 0);
    await f.call("confirm_save", { proposalId: first.proposalId });
    assert.equal(f.writes[0].tool, "attach_reference_material");
  });
  it("isolates desk previews and retries from task bindings and other accounts", async () => {
    const f = fixture();
    const user = { userId: "author", organizationSlug: "team" };
    const task = (await f.call("propose_article", draft)).structuredContent;
    const desk = await f.desk("propose_article", { ...user, ...draft, bookId: "inbox" });
    assert.equal(desk.result.destination, "Inbox");
    assert.equal(f.writes.length, 0);
    const confirm = { userId: user.userId, proposalId: desk.result.proposalId };
    assert.ok((await f.call("confirm_save", confirm)).isError);
    f.options.userId = "other";
    assert.ok((await f.desk("confirm_save", confirm)).error);
    assert.equal((await f.desk("article_picker")).result.pending, null);
    f.options.userId = "author";
    f.options.dropReply = true;
    assert.ok((await f.desk("confirm_save", confirm)).error);
    f.boot();
    assert.equal((await f.desk("article_picker")).result.pending.attempted, true);
    assert.equal((await f.desk("confirm_save", confirm)).result.kind, "saved");
    assert.equal((await f.desk("confirm_save", confirm)).result.kind, "saved");
    assert.deepEqual(
      f.writes.map((w) => w.input.idempotencyKey),
      [confirm.proposalId, confirm.proposalId],
    );
    const overview = (await f.call("task_overview")).structuredContent;
    assert.equal(overview.pending.proposalId, task.proposalId);
    assert.equal(overview.article, undefined);
  });
  it("allows desk reads and handoff without giving it task or read-only write access", async () => {
    const f = fixture();
    f.options.write = false;
    const target = { userId: "author", organizationSlug: "team", documentId: "doc" };
    assert.equal((await f.desk("article_picker")).result.writable, false);
    assert.equal((await f.desk("read_article", target)).result.markdown, "Old text");
    assert.equal((await f.desk("list_materials", target)).result.items[0].id, "note");
    assert.ok(
      (await f.desk("bind_article", { ...target, session_context: { session_id: "first" } })).error,
    );
    assert.ok((await f.desk("propose_article", { ...target, ...draft })).error);
    await f.desk("remember_article", target);
    assert.equal((await f.call("task_overview")).structuredContent.candidate.id, "doc");
    assert.equal(f.writes.length, 0);
  });
  it("opens the picker before a task exists and binds only after confirmation in a specific task", async () => {
    const f = fixture();
    assert.partialDeepStrictEqual((await f.call("article_picker", {}, "")).structuredContent, {
      kind: "picker",
      defaultSlug: "personal",
      organizationSlug: "personal",
      items: [{ name: "Draft" }],
    });
    const target = {
      userId: "author",
      documentId: "doc",
      organizationSlug: "personal",
    };
    assert.equal(
      (await f.call("remember_article", target, "")).structuredContent.kind,
      "candidate",
    );
    assert.equal((await f.call("bind_article", target, "")).isError, true);
    assert.equal((await f.call("current_article")).isError, true);
    assert.partialDeepStrictEqual((await f.call("task_overview")).structuredContent.candidate, {
      id: "doc",
    });
    assert.equal((await f.call("bind_article", target)).structuredContent.kind, "bound");
    assert.partialDeepStrictEqual((await f.call("task_overview", {}, "second")).structuredContent, {
      candidate: null,
    });
    assert.equal((await f.call("current_article", {}, "second")).isError, true);
    assert.equal(f.writes.length, 0);
  });
  it("honors a reader's preference and asks for a workspace when a legacy server returns several memberships", async () => {
    const f = fixture();
    f.options.personal = false;
    assert.equal((await f.call("article_picker")).structuredContent.defaultSlug, null);
    f.storage.set("musecanto.workspace.author", "team");
    assert.equal((await f.call("workspaces")).structuredContent.defaultSlug, "team");
    f.storage.set("musecanto.workspace.author", "blocked");
    assert.equal((await f.call("article_picker")).structuredContent.defaultSlug, null);
    assert.equal((await f.call("article_picker", { organizationSlug: "blocked" })).isError, true);
    f.options.userId = "another";
    assert.equal((await f.call("article_picker", { userId: "author" })).isError, true);
  });
  it("reads a multi-page article without a task or writing permission and leaves the candidate intact", async () => {
    const f = fixture();
    f.options.write = false;
    f.options.body = "Long article paragraph.\n".repeat(1000);
    const target = { userId: "author", documentId: "doc", organizationSlug: "personal" };
    await f.call("remember_article", target, "");
    const before = [...f.storage];
    assert.partialDeepStrictEqual((await f.call("read_article", target, "")).structuredContent, {
      kind: "reader",
      article: { id: "doc", organizationSlug: "personal", version: 3 },
      markdown: f.options.body,
    });
    assert.deepEqual([...f.storage], before);
    assert.equal(f.writes.length, 0);
    f.options.changedDuringRead = true;
    assert.match(
      (await f.call("read_article", target, "")).content[0].text,
      /changed while it was being read/,
    );
    f.options.changedDuringRead = false;
    f.options.body = "x".repeat(100001);
    assert.match((await f.call("read_article", target, "")).content[0].text, /too long to preview/);
    f.options.userId = "other";
    assert.match((await f.call("read_article", target, "")).content[0].text, /account has changed/);
  });
  it("retains a v0.1 task and pending preview across account changes and updates", async () => {
    const f = fixture();
    const preview = (await f.call("propose_article", draft)).structuredContent;
    const key = 'musecanto.binding.["author","first"]';
    f.storage.set("musecanto.task.first", f.storage.get(key) ?? "");
    f.storage.delete(key);
    f.options.userId = "other";
    assert.equal((await f.call("task_overview")).structuredContent.pending, null);
    f.options.userId = "author";
    assert.partialDeepStrictEqual((await f.call("task_overview")).structuredContent.pending, {
      proposalId: preview.proposalId,
    });
    assert.equal(f.storage.has("musecanto.task.first"), false);
  });
  it("reads a long article at one revision and attaches a previewed excerpt to the selected draft", async () => {
    const f = fixture();
    await f.call("bind_article", {
      organizationSlug: "team",
      documentId: "doc",
      userId: "author",
    });
    f.options.body = "x".repeat(20000) + "another page";
    assert.equal((await f.call("current_article")).structuredContent.markdown, f.options.body);
    f.options.changedDuringRead = true;
    assert.equal((await f.call("current_article")).isError, true);
    const args = {
      organizationSlug: "team",
      documentId: "doc",
      text: "An excerpt",
      sourceUrl: "https://example.org/note",
    };
    const preview = await f.call("propose_material", args);
    assert.equal(f.writes.length, 0);
    const result = await f.call("confirm_save", {
      proposalId: preview.structuredContent.proposalId,
    });
    assert.equal(result.structuredContent.resourceId, "material");
    assert.partialDeepStrictEqual(f.writes[0], {
      tool: "create_reference_material",
      input: {
        documentId: "doc",
        organizationSlug: "team",
        material: { text: args.text, sourceUrl: args.sourceUrl },
      },
    });
  });
  it("recovers an interrupted creation with the original key and keeps bindings scoped to the user and task", async () => {
    const f = fixture();
    const preview = await f.call("propose_article", draft);
    assert.ok(!preview.isError);
    const confirm = { proposalId: preview.structuredContent.proposalId };
    assert.equal(f.writes.length, 0);
    f.options.dropReply = true;
    assert.equal((await f.call("confirm_save", confirm)).isError, true);
    f.boot();
    f.options.json = true;
    assert.equal((await f.call("confirm_save", confirm)).structuredContent.kind, "saved");
    await f.call("confirm_save", confirm);
    assert.deepEqual(
      f.writes.map((x) => x.input.idempotencyKey),
      [confirm.proposalId, confirm.proposalId],
    );
    assert.equal((await f.call("current_article")).structuredContent.markdown, "Old text");
    assert.equal((await f.call("current_article", {}, "second")).isError, true);
    f.options.userId = "other";
    assert.equal((await f.call("current_article")).isError, true);
  });
  it("keeps rich content read-only, rejects stale revisions and consumes conflicted previews", async () => {
    const f = fixture();
    await f.call("bind_article", {
      organizationSlug: "team",
      documentId: "doc",
      userId: "author",
    });
    const edit = { documentId: "doc", baseRevision: 3, markdown: "New" };
    f.options.editable = false;
    assert.equal((await f.call("propose_revision", edit)).isError, true);
    f.options.editable = true;
    assert.equal((await f.call("propose_revision", { ...edit, baseRevision: 2 })).isError, true);
    const preview = (await f.call("propose_revision", edit)).structuredContent;
    assert.deepEqual(preview.diff, { line: 1, before: "Old text", after: "New" });
    f.options.conflict = true;
    const confirm = { proposalId: preview.proposalId };
    assert.match((await f.call("confirm_save", confirm)).content[0].text, /DOCUMENT_CONFLICT/);
    assert.match((await f.call("confirm_save", confirm)).content[0].text, /no longer available/);
    f.options.write = false;
    assert.equal((await f.call("propose_article", draft)).isError, true);
    assert.equal(f.writes.length, 0);
  });
});
