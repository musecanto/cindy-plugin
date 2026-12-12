/* @include-i18n */
const endpoint = "https://mcp.musecanto.com/mcp";
const protocol = "2025-11-25";
const replayWindow = 24 * 60 * 60 * 1000;
const tasks = new Map();

function required(value, name, max = 200) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(t("Check {field} (maximum {max} characters).", { field: name, max }));
  }
  return value;
}

function rpcReply(body, id) {
  const raw = body.trimStart();
  const messages = raw.startsWith("{")
    ? [JSON.parse(raw)]
    : raw
        .replace(/\r\n/g, "\n")
        .split(/\n\n+/)
        .flatMap((event) => {
          const data = event
            .split("\n")
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trimStart())
            .join("\n");
          return data ? [JSON.parse(data)] : [];
        });
  const reply = messages.find((message) => message.jsonrpc === "2.0" && message.id === id);
  if (!reply || reply.error || !reply.result)
    throw new Error(
      t("MuseCanto returned an incomplete result. Check the connection and try again."),
    );
  return reply.result;
}

async function activeAccount(expectedAccountId) {
  const accountResponse = await fetch("/oauth");
  if (!accountResponse.ok) throw new Error(t("Could not load the Cindy account settings."));
  const secrets = await accountResponse.json();
  const account = secrets
    .find((item) => item.key === "account")
    ?.accounts.find((item) => item.isDefault);
  if (expectedAccountId && expectedAccountId !== account?.id)
    throw new Error(t("The default account has changed. Refresh the account details."));
  if (account?.status !== "connected")
    throw new Error(t("Connect your MuseCanto account in the plugin settings first."));
  return account.id;
}

async function connect(callId, accountId) {
  async function request(method, params, notify = false) {
    const id = crypto.randomUUID();
    const response = await cindy.fetch({
      ...(callId && { callId }),
      authAccount: accountId,
      url: endpoint,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": protocol,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        ...(notify ? {} : { id }),
        method,
        params,
      }),
    });
    if (!response.ok)
      throw new Error(response.message || t("Could not connect to MuseCanto. Try again."));
    if (response.status === 401)
      throw new Error(t("Your authorization has expired. Reconnect to MuseCanto."));
    if (response.status === 403)
      throw new Error(t("Access denied. Check your permissions and workspace membership."));
    if (response.truncated || response.status < 200 || response.status >= 300)
      throw new Error(
        t(
          "MuseCanto could not complete the request (HTTP {status}). Retry the same operation later.",
          { status: response.status },
        ),
      );
    if (!notify) return rpcReply(response.body, id);
  }
  const init = await request("initialize", {
    protocolVersion: protocol,
    capabilities: {},
    clientInfo: { name: "MuseCanto for Cindy", version: "0.9.0" },
  });
  if (init.protocolVersion !== protocol)
    throw new Error(t("This MuseCanto MCP protocol version is unsupported."));
  await request("notifications/initialized", {}, true);
  return async (name, args) => {
    const result = await request("tools/call", { name, arguments: args });
    if (result.isError) {
      let detail;
      try {
        detail = JSON.parse(result.content?.[0]?.text);
      } catch {
        /* Unstructured upstream error */
      }
      if (detail?.code === "DOCUMENT_CONFLICT")
        throw new Error(
          t(
            "DOCUMENT_CONFLICT: The article has changed. Read the latest revision, reconcile the edits, and review again.",
          ),
        );
      const error = new Error(
        [
          detail?.code,
          detail?.message || t("The operation failed. Check your permissions and the destination."),
          detail?.requestId,
        ]
          .filter(Boolean)
          .join(" · "),
      );
      error.code = detail?.code;
      error.definitive = Boolean(
        detail?.code &&
        !["INTERNAL_ERROR", "OPERATION_FAILED", "EXECUTION_TIMEOUT"].includes(detail.code),
      );
      throw error;
    }
    if (!result.structuredContent) throw new Error(t("MuseCanto returned incomplete data."));
    return result.structuredContent;
  };
}

async function listAll(call, tool, args = {}) {
  const items = [];
  let offset = 0;
  for (;;) {
    const page = await call(tool, { ...args, offset, limit: 50 });
    items.push(...page.items);
    if (page.nextOffset == null) return items;
    if (!Number.isInteger(page.nextOffset) || page.nextOffset <= offset)
      throw new Error(t("The list was incomplete. Try again."));
    offset = page.nextOffset;
  }
}

async function workspaceProfile(call, identity) {
  const organizations = (await listAll(call, "list_organizations")).filter((item) => item.canRead);
  const preferred = localStorage.getItem("musecanto.workspace." + identity.user.id);
  const selected =
    organizations.find((org) => org.slug === preferred) ||
    organizations.find((org) => org.isPersonal) ||
    (organizations.length === 1 ? organizations[0] : null);
  return { organizations, defaultSlug: selected?.slug ?? null };
}

// The settings webview and the runtime share this plugin's origin. Only return
// display metadata for the host-selected account; OAuth tokens stay in Cindy.
if (typeof BroadcastChannel !== "undefined") {
  const channel = new BroadcastChannel("musecanto.settings");
  const reply = channel.postMessage.bind(channel);
  const requests = new Set();
  channel.addEventListener("message", async ({ data }) => {
    if (data?.type !== "profile" || typeof data.id !== "string" || !data.accountId) return;
    reply({ id: data.id, type: "received" });
    if (requests.has(data.id)) return;
    requests.add(data.id);
    try {
      const call = await connect(undefined, await activeAccount(data.accountId));
      const identity = await call("whoami", {});
      const profile = {
        user: identity.user,
        scopes: identity.scopes,
        ...(await workspaceProfile(call, identity)),
      };
      reply({ type: "result", id: data.id, profile });
    } catch (error) {
      reply({
        type: "result",
        id: data.id,
        error: error.message,
      });
    } finally {
      requests.delete(data.id);
    }
  });
}

// Keep only picker metadata in memory. A completion has a two-second deadline
// and must not queue behind a long read or save in the same task.
const suggestionLifetime = 5 * 60 * 1000;
let recentPage, preferred;
function articleRows(accountId, userId, organizationSlug, items, books = []) {
  return items.filter((item) => item.type === "document" && item.id).map((item) => ({
    accountId, userId, organizationSlug, documentId: item.id,
    name: item.name,
    updatedAt: item.updatedAt,
    book: books.find((book) => book.id === item.bookId)?.name || item.bookSlug,
  }));
}

function currentSuggestions(accountId) {
  const valid = (entry) => entry?.accountId === accountId && entry.expires > Date.now();
  if (!valid(preferred)) preferred = undefined;
  if (!valid(recentPage)) recentPage = undefined;
  return [...(preferred ? [preferred] : []), ...(recentPage?.rows || [])];
}

// Cindy inserts plain text for @ completions. Keep opaque codes stable across
// restarts without putting account IDs or article bodies into the message.
const codesKey = "musecanto.mentionCodes";
function completionItems(rows, prefix = "") {
  if (!rows.length) return [];
  const codes = new Map(JSON.parse(localStorage.getItem(codesKey) || "[]"));
  const byTarget = new Map([...codes].map(([code, target]) => [target, code]));
  const items = [];
  const labels = new Map();
  const clean = (s, max) => {
    const text = (s || "").replace(/[\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, " ").trim();
    return text.length <= max ? text : text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
  };
  for (const row of rows) {
    const target = JSON.stringify([row.userId, row.organizationSlug, row.documentId]);
    let id = byTarget.get(target);
    if (!id) {
      do {
        id = "mc-" + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
      } while (codes.has(id));
    }
    if (items.some((item) => item.id === id)) continue;
    codes.delete(id);
    codes.set(id, target);
    byTarget.set(target, id);
    const title = clean(row.name, 108) || t("Article");
    // Cindy scores the visible label with the plugin name appended. Long fuzzy
    // matches can score below zero and disappear from the menu.
    const location = clean([row.book, row.organizationSlug].filter(Boolean).join(" · "), 20);
    const label = prefix + clean(title, 38) + " · " + location;
    const safeTitle = title.replaceAll("[", "［").replaceAll("]", "］");
    const item = { id, label, insertText: "@MuseCanto《" + safeTitle + "》[" + id + "] " };
    items.push(item);
    if (!labels.has(label)) labels.set(label, []);
    labels.get(label).push({ item, date: row.updatedAt?.slice(0, 10) });
    if (items.length === 8) break;
  }
  for (const group of labels.values()) {
    if (group.length < 2) continue;
    for (const { item, date } of group) {
      const uniqueDate = date && group.filter((entry) => entry.date === date).length === 1;
      item.label += " · " + (uniqueDate ? date : item.id.slice(-6));
    }
  }
  localStorage.setItem(codesKey, JSON.stringify([...codes].slice(-2048)));
  return items;
}

async function completeArticles({ args, callId }) {
  const query = args.query;
  if (args.trigger !== "@" || typeof query !== "string" || query.length > 203) return [];
  const accountId = await activeAccount();
  const rows = currentSuggestions(accountId);
  const shortcut = /^mc$/i.test(query);
  const prefix = shortcut ? "MC · " : "";
  const search = /^mc[:：](.+)$/i.exec(query)?.[1]?.trim();
  // Ordinary @ queries may be filenames or contacts. Never send them to the service.
  if (!search && query && !shortcut) {
    const keyword = query.toLowerCase();
    return completionItems(rows.filter((row) => row.name?.toLowerCase().includes(keyword)));
  }
  if (!search && rows.length) {
    // Cindy sorts nonempty queries. Offer just the chosen article for @mc.
    return completionItems(shortcut && preferred ? [preferred] : rows, prefix);
  }
  const call = await connect(callId, accountId);
  const identity = await call("whoami", {});
  const userId = identity.user.id;
  const selected = rows.find((row) => row.userId === userId)?.organizationSlug;
  // Searching a recently opened workspace needs no second workspace listing.
  // MuseCanto checks access on the search itself.
  const organizationSlug = selected || (await workspaceProfile(call, identity)).defaultSlug;
  if (!organizationSlug) return [];
  const paging = { organizationSlug, offset: 0, limit: 10 };
  let page, books;
  if (search) page = await call("search_documents", { ...paging, query: search });
  else {
    books = (await call("list_books", { organizationSlug, offset: 0, limit: 1 })).items;
    if (!books.length) return [];
    page = await call("list_documents", { ...paging, bookId: books[0].id });
  }
  await activeAccount(accountId);
  const results = articleRows(accountId, userId, organizationSlug, page.items, books);
  if (!search && !recentPage)
    recentPage = { accountId, userId, rows: results, expires: Date.now() + suggestionLifetime };
  return completionItems(results, prefix);
}

// Resource IDs locate documents. Access still comes from the active OAuth connection.
function referenceTarget(query) {
  try {
    const id = required(query, t("Article"), 256);
    let parts;
    if (id.startsWith("mc-")) {
      const codes = new Map(JSON.parse(localStorage.getItem(codesKey) || "[]"));
      parts = JSON.parse(codes.get(id));
    } else {
      const binary = atob(id.replaceAll("-", "+").replaceAll("_", "/"));
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      parts = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    }
    if (!Array.isArray(parts) || parts.length !== 3) throw new Error();
    const [userId, organizationSlug, documentId] = parts;
    return { userId, organizationSlug, documentId };
  } catch {
    throw new Error(t("Invalid article reference. Insert it again from MuseCanto."));
  }
}

function articleLocation(resource, organizationSlug) {
  return {
    id: resource.id,
    name: resource.name,
    organizationSlug,
    book: resource.bookName || resource.bookSlug,
    bookId: resource.bookId,
    url: resource.url,
    version: resource.version,
  };
}

async function readArticle(call, organizationSlug, documentId, mode = "summary") {
  const full = mode !== "summary";
  const read = (offset) =>
    call("get_document", {
      organizationSlug,
      documentId,
      offset,
      length: full ? 20000 : 1,
      ...(mode === "revision" && offset === 0 && { checkMarkdownRoundTrip: true }),
    });
  let page = await read(0);
  const article = page.resource;
  if (article.type !== "document" || !Number.isInteger(article.version))
    throw new Error(t("Select a regular article for this task."));
  if (!full) return article;
  if (article.totalLength > 100000) {
    const message =
      mode === "reader"
        ? t("This article is too long to preview here. Read it in MuseCanto.")
        : t("This article exceeds the revision size limit. Edit it in MuseCanto.");
    throw new Error(message);
  }
  let markdown = article.markdown;
  while (page.nextOffset !== null) {
    if (
      !markdown.length ||
      page.nextOffset !== markdown.length ||
      markdown.length >= article.totalLength
    )
      throw new Error(t("The article pages were incomplete. Read the article again."));
    page = await read(page.nextOffset);
    if (
      page.resource.id !== article.id ||
      page.resource.version !== article.version ||
      !page.resource.markdown
    )
      throw new Error(t("The article changed while it was being read. Read it again."));
    markdown += page.resource.markdown;
  }
  if (markdown.length !== article.totalLength)
    throw new Error(t("The article content was incomplete. Read it again."));
  return { ...article, markdown };
}

function changePreview(before, after) {
  const a = before.split("\n"),
    b = after.split("\n");
  let start = 0,
    end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - end - 1] === b[b.length - end - 1]
  )
    end++;
  return {
    line: start + 1,
    before: a.slice(start, a.length - end).join("\n"),
    after: b.slice(start, b.length - end).join("\n"),
  };
}

function pendingPreview(pending) {
  return pending && !pending.receipt
    ? { proposalId: pending.id, attempted: pending.attempted, ...pending.preview }
    : null;
}

async function handle(msg, session, desk = false) {
  const args = msg.args;
  const accountId = await activeAccount();
  if (msg.tool === "prefer_article") {
    const row = currentSuggestions(accountId).find((item) => item.userId === args.userId &&
      item.organizationSlug === args.organizationSlug && item.documentId === args.documentId);
    if (row) {
      preferred = { ...row, expires: Date.now() + suggestionLifetime };
      return { kind: "preferred" };
    }
  }
  const call = await connect(msg.callId, accountId);
  const identity = await call("whoami", {});
  const userId = identity.user.id;
  if (preferred?.userId !== userId) preferred = undefined;
  if (recentPage?.userId !== userId) recentPage = undefined;
  const candidateKey = "musecanto.candidate." + userId;
  const deskKey = "musecanto.desk." + userId;
  if (args.userId && args.userId !== userId)
    throw new Error(t("The account has changed. Reopen the article picker."));
  if (msg.tool === "article_picker") {
    const profile = await workspaceProfile(call, identity);
    const slug = args.organizationSlug ?? profile.defaultSlug;
    const org = profile.organizations.find((item) => item.slug === slug);
    if (args.organizationSlug && !org)
      throw new Error(t("You no longer have access to this workspace. Choose another workspace."));
    const books = org ? await listAll(call, "list_books", { organizationSlug: org.slug }) : [];
    const book = args.bookId ? books.find((item) => item.id === args.bookId) : books[0];
    if (args.bookId && !book)
      throw new Error(t("This library is unavailable. Choose another library."));
    const query = args.query?.trim();
    const offset = args.offset ?? 0;
    const paging = { organizationSlug: slug, offset, limit: 10 };
    const page =
      query && org
        ? await call("search_documents", { ...paging, query })
        : book
          ? await call("list_documents", { ...paging, bookId: book.id })
          : { items: [], nextOffset: null };
    if (!desk) {
      recentPage = {
        accountId, userId, expires: Date.now() + suggestionLifetime,
        rows: articleRows(accountId, userId, slug, page.items, books),
      };
    }
    return {
      kind: "picker",
      userId,
      ...(desk && {
        writable: identity.scopes.includes("mcp:write"),
        pending: pendingPreview(JSON.parse(localStorage.getItem(deskKey) || "null")?.pending),
      }),
      ...profile,
      organizationSlug: org?.slug,
      books,
      bookId: book?.id,
      query,
      offset,
      ...page,
      items: page.items.filter((item) => item.type === "document"),
    };
  }
  if (msg.tool === "prefer_article") {
    // A long preview or another picker may have displaced the original page.
    required(args.userId, t("Account"));
    const slug = required(args.organizationSlug, t("Workspace"));
    const resource = await readArticle(call, slug, required(args.documentId, t("Article")));
    if (resource.id !== args.documentId)
      throw new Error(t("The selected article has changed or is missing. Select it again."));
    await activeAccount(accountId);
    preferred = { ...articleRows(accountId, userId, slug, [resource])[0], expires: Date.now() + suggestionLifetime };
    return { kind: "preferred" };
  }
  if (msg.tool === "read_article" || msg.tool === "resolve_article") {
    const referenced = msg.tool === "resolve_article";
    const target = referenced ? referenceTarget(args.query) : args;
    if (required(target.userId, t("Account")) !== userId)
      throw new Error(t("The account has changed. Reopen the article picker."));
    const slug = required(target.organizationSlug, t("Workspace"));
    const documentId = required(target.documentId, t("Article"));
    const resource = await readArticle(call, slug, documentId, "reader");
    if (resource.id !== documentId)
      throw new Error(t("The selected article has changed or is missing. Select it again."));
    return {
      kind: referenced ? "reference" : "reader",
      ...(referenced && { userId, organizationSlug: slug }),
      article: articleLocation(resource, slug),
      markdown: resource.markdown,
    };
  }
  if (msg.tool === "remember_article") {
    required(args.userId, t("Account"));
    const slug = required(args.organizationSlug, t("Workspace"));
    const article = articleLocation(
      await readArticle(call, slug, required(args.documentId, t("Article"))),
      slug,
    );
    localStorage.setItem(candidateKey, JSON.stringify(article));
    return { kind: "candidate", article, userId };
  }
  if (!session && !desk)
    throw new Error(t("Send a message in Cindy, then open MuseCanto from the task header."));
  const legacyKey = "musecanto.task." + session;
  const key = desk ? deskKey : "musecanto.binding." + JSON.stringify([userId, session]);
  let state = JSON.parse(localStorage.getItem(key) || "null");
  if (!state) {
    const legacy = !desk && JSON.parse(localStorage.getItem(legacyKey) || "null");
    state = legacy?.userId === userId ? legacy : { userId };
    localStorage.setItem(key, JSON.stringify(state));
    if (state === legacy) localStorage.removeItem(legacyKey);
  }
  const persist = () => localStorage.setItem(key, JSON.stringify(state));
  const current = desk ? null : state.article;
  const space = args.organizationSlug;
  const checkCurrent = (id) => {
    if (!current || (id && id !== current.id) || (space && space !== current.organizationSlug))
      throw new Error(t("The selected article has changed or is missing. Select it again."));
    return current;
  };
  const readCurrent = async (mode) => {
    const target = checkCurrent();
    try {
      return await readArticle(call, target.organizationSlug, target.id, mode);
    } catch (error) {
      if (
        ["RESOURCE_NOT_FOUND", "organization:error.cannotAccess", "MCP_READ_NOT_ALLOWED"].includes(
          error.code,
        )
      ) {
        delete state.article;
        delete state.pending;
        persist();
      }
      throw error;
    }
  };
  const checkWritable = () => {
    if (!identity.scopes.includes("mcp:write"))
      throw new Error(
        t("This connection is read-only. Connect with writing access in the plugin settings."),
      );
  };
  const show = (kind, fields) => ({ kind, userId, ...fields });
  function propose(tool, input, preview) {
    checkWritable();
    if (desk && state.pending && !state.pending.receipt)
      throw new Error(t("Save or dismiss the pending preview first."));
    if (state.pending?.attempted && !state.pending.receipt)
      throw new Error(
        t("A save is awaiting confirmation. Retry that operation from MuseCanto first."),
      );
    const id = crypto.randomUUID();
    state.pending = {
      id,
      time: Date.now(),
      tool,
      input,
      preview,
      boundId: current?.id ?? null,
    };
    persist();
    return show("proposal", { proposalId: id, ...preview });
  }
  switch (msg.tool) {
    case "libraries": {
      const page = await call("list_books", {
        organizationSlug: required(space, "organizationSlug"),
        offset: args.offset ?? 0,
      });
      return show("libraries", { organizationSlug: space, ...page });
    }
    case "workspaces": {
      const { organizations, defaultSlug } = await workspaceProfile(call, identity);
      const offset = args.offset ?? 0;
      return show("workspaces", {
        items: organizations.slice(offset, offset + 20),
        nextOffset: offset + 20 < organizations.length ? offset + 20 : null,
        defaultSlug,
      });
    }
    case "task_overview": {
      const target = current && articleLocation(await readCurrent(), current.organizationSlug);
      const pending = state.pending;
      return show("overview", {
        article: target,
        candidate: JSON.parse(localStorage.getItem(candidateKey) || "null"),
        pending: pendingPreview(pending),
      });
    }
    case "find_articles": {
      const query = required(args.query, "query");
      const page = await call("search_documents", {
        organizationSlug: required(space, "organizationSlug"),
        query,
        offset: args.offset ?? 0,
      });
      return show("search", { ...page, organizationSlug: space, query });
    }
    case "bind_article": {
      if (args.userId !== userId) throw new Error(t("The account has changed. Search again."));
      if (state.pending && !state.pending.receipt)
        throw new Error(t("Save or dismiss the pending preview before switching articles."));
      const article = await readArticle(
        call,
        required(space, "organizationSlug"),
        required(args.documentId, "documentId"),
      );
      state.article = articleLocation(article, space);
      const candidate = JSON.parse(localStorage.getItem(candidateKey) || "null");
      if (candidate?.id === article.id && candidate.organizationSlug === space)
        localStorage.removeItem(candidateKey);
      delete state.pending;
      persist();
      return show("bound", { article: state.article });
    }
    case "current_article": {
      const article = await readCurrent("revision");
      return show("article", {
        article: articleLocation(article, current.organizationSlug),
        markdown: article.markdown,
        editable: article.markdownRoundTrips === true,
      });
    }
    case "reading_state":
    case "save_reading": {
      if (!desk) throw new Error(t("Unknown MuseCanto operation."));
      const target = {
        organizationSlug: required(space, "organizationSlug"),
        materialId: required(args.materialId, "materialId"),
      };
      if (msg.tool === "reading_state") return call("get_reference_reading", target);
      checkWritable();
      const { expectedRevision, position, marks, notes, deleteMarks, deleteNotes } = args.patch;
      return call("update_reference_reading", {
        ...target,
        expectedRevision,
        position,
        marks,
        notes,
        deleteMarks,
        deleteNotes,
        idempotencyKey: required(args.requestId, "requestId"),
      });
    }
    case "read_epub": {
      if (!desk) throw new Error(t("Unknown MuseCanto operation."));
      // Amortize MCP initialization across a bounded batch without caching credentials.
      const chunks = [];
      let start = args.offset;
      for (let i = 0; i < 3; i++) {
        const { offset, size, data } = await call("read_reference_epub", {
          organizationSlug: required(space, "organizationSlug"),
          materialId: required(args.materialId, "materialId"),
          offset: start,
        });
        if (
          offset !== start ||
          !Number.isSafeInteger(size) ||
          size > 50 * 1024 * 1024 ||
          typeof data !== "string" ||
          !data.length ||
          data.length > 3 * 1024 * 1024 ||
          data.length % 4
        )
          throw new Error(t("Incomplete EPUB download."));
        chunks.push({ offset, size, data });
        start += (data.length / 4) * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
        if (start >= size) break;
      }
      return { chunks };
    }
    case "list_materials": {
      const page = await call("list_reference_materials", {
        organizationSlug: required(space, "organizationSlug"),
        ...(args.attached && { documentId: checkCurrent().id }),
        query: args.query,
        offset: args.offset ?? 0,
      });
      return show("materials", {
        ...page,
        target:
          current?.organizationSlug === space &&
          identity.scopes.includes("mcp:write") &&
          (!state.pending || state.pending.receipt)
            ? current
            : null,
        organizationSlug: space,
        attached: args.attached,
        query: args.query,
      });
    }
    case "propose_article": {
      const name = required(args.name, "name", 150),
        markdown = required(args.markdown, "markdown", 100000);
      const input = {
        organizationSlug: required(space, "organizationSlug"),
        bookId: args.bookId,
        name,
        markdown,
      };
      const destination = args.bookId
        ? (
            await call("get_book", {
              organizationSlug: space,
              bookId: args.bookId,
            })
          ).resource.name
        : t("Content inbox");
      return propose("create_document", input, {
        label: desk ? t("Create article") : t("Create and use article"),
        organizationSlug: space,
        title: name,
        destination,
        text: markdown,
      });
    }
    case "propose_revision": {
      checkCurrent(required(args.documentId, "documentId"));
      const article = await readCurrent("revision");
      if (article.version !== args.baseRevision)
        throw new Error(t("DOCUMENT_CONFLICT: Generate the changes from the latest revision."));
      if (article.markdownRoundTrips !== true)
        throw new Error(
          t("The original formatting may be lost. Save the changes as a new article."),
        );
      const markdown = required(args.markdown, "markdown", 100000);
      if (markdown === article.markdown) throw new Error(t("The article has no changes."));
      return propose(
        "update_document",
        {
          organizationSlug: current.organizationSlug,
          documentId: article.id,
          baseRevision: article.version,
          markdown,
        },
        {
          label: t("Apply changes"),
          organizationSlug: current.organizationSlug,
          title: article.name,
          version: article.version,
          diff: changePreview(article.markdown, markdown),
        },
      );
    }
    case "propose_material": {
      required(space, "organizationSlug");
      const target = args.documentId ? checkCurrent(args.documentId) : null;
      const input = { organizationSlug: space, documentId: target?.id };
      const preview = {
        organizationSlug: space,
        destination: target?.name || t("My references"),
      };
      if (args.materialId) {
        if (state.pending && !state.pending.receipt)
          throw new Error(t("Save or dismiss the pending preview first."));
        if (!target) throw new Error(t("Select the article to attach the reference to."));
        const { resource } = await call("get_reference_material", {
          organizationSlug: space,
          materialId: args.materialId,
        });
        return propose(
          "attach_reference_material",
          { ...input, materialId: resource.id },
          {
            ...preview,
            label: t("Attach existing reference"),
            title: resource.title || resource.epubName || resource.kind,
            text: resource.text || resource.sourceUrl,
          },
        );
      }
      const sourceUrl = args.sourceUrl;
      if (sourceUrl && !["https:", "http:"].includes(new URL(sourceUrl).protocol))
        throw new Error(t("Enter an HTTP or HTTPS source URL."));
      if (!sourceUrl && !args.text) throw new Error(t("Provide an excerpt or a link."));
      const material = {
        kind: args.text ? "text" : "link",
        title: args.title,
        sourceUrl,
        text: args.text && required(args.text, "text", 10000),
      };
      return propose(
        "create_reference_material",
        { ...input, material },
        {
          ...preview,
          ...(desk && { excerpt: true, location: args.location }),
          label: target ? t("Save and attach reference") : t("Save reference"),
          title: args.title,
          text: args.text,
          sourceUrl,
        },
      );
    }
    case "dismiss_preview": {
      if (state.pending?.id !== args.proposalId)
        throw new Error(t("This preview is no longer available."));
      delete state.pending;
      persist();
      return show("overview", { article: current });
    }
    case "confirm_save": {
      checkWritable();
      const p = state.pending;
      if (!p || p.id !== args.proposalId)
        throw new Error(t("This preview is no longer available. Open the latest preview."));
      if (p.receipt) return p.receipt;
      if (Date.now() - p.time >= replayWindow) {
        delete state.pending;
        persist();
        throw new Error(
          t("This preview has expired. Verify the result in MuseCanto before starting again."),
        );
      }
      if (p.boundId !== (current?.id ?? null))
        throw new Error(t("The selected article has changed. Review the preview again."));
      p.attempted = true;
      persist();
      let result;
      try {
        result = await call(p.tool, { ...p.input, idempotencyKey: p.id });
      } catch (error) {
        if (error.definitive || error.message.startsWith("DOCUMENT_CONFLICT")) {
          delete state.pending;
          persist();
        }
        throw error;
      }
      const savedArticle = ["create_document", "update_document"].includes(p.tool)
        ? articleLocation(result.resource, p.input.organizationSlug)
        : current;
      if (!desk && savedArticle) state.article = savedArticle;
      p.receipt = show("saved", {
        article: savedArticle,
        label: p.preview.label,
        destination: p.preview.destination,
        organizationSlug: p.input.organizationSlug,
        resourceId: result.resource?.id || p.input.materialId,
      });
      delete p.input;
      delete p.preview;
      persist();
      return p.receipt;
    }
    default:
      throw new Error(t("Unknown MuseCanto operation."));
  }
}

const localeReady = cindy
  .request({ kind: "app-context" })
  .then((result) => setLocale(result.context?.uiLocale ?? result.context?.locale))
  .catch(() => {});

// A mainView has no task context. Never accept a session, callId or arbitrary
// backend operation from a page. Reuse the same authorization and save receipts.
if (typeof BroadcastChannel !== "undefined") {
  const desk = new BroadcastChannel("musecanto.desk");
  const allowed = new Set([
    "article_picker",
    "read_article",
    "remember_article",
    "list_materials",
    "read_epub",
    "reading_state",
    "save_reading",
    "propose_material",
    "propose_article",
    "confirm_save",
    "dismiss_preview",
  ]);
  const recent = new Set();
  let queue = Promise.resolve();
  desk.addEventListener("message", ({ data }) => {
    if (data?.type !== "request" || typeof data.id !== "string") return;
    const { id, tool, args } = data;
    desk.postMessage({ id, type: "received" });
    if (recent.has(id)) return;
    recent.add(id);
    if (recent.size > 100) recent.delete(recent.values().next().value);
    queue = queue.then(async () => {
      try {
        await localeReady;
        if (!allowed.has(tool)) throw new Error(t("Unknown MuseCanto operation."));
        if (tool !== "article_picker") required(args.userId, t("Account"));
        const result = await handle({ tool, args }, null, true);
        desk.postMessage({ id, type: "result", result });
      } catch (error) {
        desk.postMessage({ id, type: "result", error: error.message || t("Operation failed") });
      }
    });
  });
}

// A task view fails before its page loads when there is no session. Keep the
// global picker as the startup default and switch each mounted toolbar independently.
function updatePickers(consumers = []) {
  if (!cindy.ui?.updateContribution) return;
  for (const { id, sessionId, clientId } of consumers) {
    if (id !== "start-browse" && id !== "browse") continue;
    const target = { sessionId: sessionId ?? null, ...(clientId && { clientId }) };
    // Keep the global fallback when only one control fits the host's subscription limit.
    const useTask = !!sessionId && cindy.ui.hasConsumers("browse", target);
    const visible = id === "browse" ? useTask : !useTask;
    cindy.ui.updateContribution(id, () => ({ visible }), target).catch(() => {});
  }
}

let receivedConsumers = false;
cindy.onHostMessage(async (msg) => {
  if (msg.type === "ui-consumers") {
    receivedConsumers = true;
    updatePickers(msg.consumers);
    return;
  }
  if (msg.type === "host-context-changed") {
    setLocale(msg.context?.uiLocale ?? msg.context?.locale);
    return;
  }
  await localeReady;
  if (msg.type !== "tool-call") return;
  if (msg.tool === "complete_articles") {
    const items = await completeArticles(msg).catch(() => []);
    return cindy.send({
      type: "tool-result", callId: msg.callId, ok: true,
      result: { structuredContent: { items }, content: [] },
    });
  }
  const session = msg.args?.session_context?.session_id;
  let result;
  try {
    if (!session && !["article_picker", "prefer_article", "remember_article", "read_article"].includes(msg.tool))
      throw new Error(t("Send the first message, then open the article for this task."));
    const previous = tasks.get(session) || Promise.resolve();
    const operation = previous.catch(() => {}).then(() => handle(msg, session));
    tasks.set(session, operation);
    let data;
    try {
      data = await operation;
    } finally {
      if (tasks.get(session) === operation) tasks.delete(session);
    }
    result = {
      structuredContent: data,
      content: [{ type: "text", text: JSON.stringify(data) }],
    };
  } catch (error) {
    result = {
      isError: true,
      content: [{ type: "text", text: error.message || t("The MuseCanto operation failed.") }],
    };
  }
  await cindy.send({
    type: "tool-result",
    callId: msg.callId,
    ok: true,
    result,
  });
});

// On activation the composer may already be mounted. A live update takes
// precedence over a slower initial handshake.
cindy.ping?.()
  .then(({ nativeUiConsumers }) => {
    if (!receivedConsumers) updatePickers(nativeUiConsumers);
  })
  .catch(() => {});
