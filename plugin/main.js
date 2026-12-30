/* @include-i18n */
const endpoint = "https://mcp.musecanto.com/mcp";
const protocol = "2025-11-25";
const replayWindow = 24 * 60 * 60 * 1000;
const tasks = new Map();
const deskFreshMs = 30_000;
const deskExpiryMs = 5 * 60_000;
let deskCache, expiryTimer;
const pickers = new Map();
let epubCache, epubTimer;

function clearBook() {
  epubCache = undefined;
  if (epubTimer != null) clearTimeout(epubTimer);
  epubTimer = undefined;
}

function sameBook(accountId, args) {
  const book = epubCache;
  if (!book) return false;
  const age = Date.now() - book.time;
  if (age < 0 || age >= deskExpiryMs) {
    clearBook();
    return false;
  }
  return book.accountId === accountId && book.userId === args.userId &&
    book.organizationSlug === args.organizationSlug && book.ebookId === args.ebookId &&
    book.version === args.version;
}

// Keep just one compressed book. Each batch must continue the same download;
// a partial or interrupted transfer can never be served as a complete book.
function rememberBook(accountId, args, chunks) {
  if (args.offset === 0) {
    clearBook();
    const { userId, organizationSlug, ebookId, version, downloadId } = args;
    epubCache = {
      accountId, userId, organizationSlug, ebookId, version, downloadId,
      size: chunks[0].size, offset: 0, time: Date.now(), chunks: [],
    };
    epubTimer = setTimeout(clearBook, deskExpiryMs);
  }
  if (!sameBook(accountId, args) || args.downloadId !== epubCache.downloadId) return;
  for (const chunk of chunks) {
    if (epubCache.offset !== chunk.offset || epubCache.size !== chunk.size) {
      clearBook();
      return;
    }
    epubCache.chunks.push(chunk);
    epubCache.offset += chunkLength(chunk.data);
  }
}

function chunkLength(data) {
  return (data.length / 4) * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
}

function forgetPicker(session) {
  const entry = pickers.get(session);
  if (entry) clearTimeout(entry.timer);
  pickers.delete(session);
}

function clearResults() {
  clearDesk();
  clearBook();
  for (const session of pickers.keys()) forgetPicker(session);
  recentPage = preferred = undefined;
}

function clearDesk() {
  deskCache = undefined;
  if (expiryTimer != null) clearTimeout(expiryTimer);
  expiryTimer = undefined;
}

function accessError(message, accountSetup) {
  clearResults();
  return Object.assign(new Error(message), { resetDesk: true, accountSetup });
}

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
  if (account?.scopeStale || [deskCache, epubCache, ...pickers.values(), recentPage, preferred]
    .some((entry) => entry && entry.accountId !== account?.id)) clearResults();
  if (expectedAccountId && expectedAccountId !== account?.id)
    throw accessError(t("The default account has changed. Refresh the account details."));
  if (account?.status === "expired")
    throw accessError(t("Your authorization has expired. Reconnect to MuseCanto."), "expired");
  if (account?.status !== "connected")
    throw accessError(t("Connect your MuseCanto account in the plugin settings first."), "missing");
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
    if (response.status === 401)
      throw accessError(t("Your authorization has expired. Reconnect to MuseCanto."), "expired");
    if (response.status === 403)
      throw accessError(t("Access denied. Check your permissions and workspace membership."));
    if (!response.ok)
      throw new Error(response.message || t("Could not connect to MuseCanto. Try again."));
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
    clientInfo: { name: "MuseCanto for Cindy", version: "0.11.1" },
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
      if (error.code === "RESOURCE_NOT_FOUND" || error.code === "EBOOK_NOT_FOUND") {
        clearResults();
        error.missing = true;
      }
      if (["organization:error.cannotAccess", "MCP_READ_NOT_ALLOWED"].includes(error.code)) {
        clearResults();
        error.resetDesk = true;
      }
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

async function currentIdentity(call) {
  const identity = await call("whoami", {});
  if ([deskCache?.picker, epubCache, ...pickers.values(), recentPage, preferred]
    .some((entry) => entry && entry.userId !== identity.user.id)) clearResults();
  return identity;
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

// Only restore locations that belong to this user's readable workspaces.
function deskLocation(userId, profile) {
  try {
    const saved = JSON.parse(localStorage.getItem("musecanto.navigation." + userId));
    if (
      saved?.defaultSlug === profile.defaultSlug &&
      profile.organizations.some((org) => org.slug === saved.organizationSlug) &&
      ["articles", "stars", "refs", "shelf"].includes(saved.tab) &&
      [saved.query, saved.refsQuery, saved.shelfQuery].every((q) => q == null || (typeof q === "string" && q.length <= 200)) &&
      [saved.offset, saved.refsOffset, saved.shelfOffset].every((n) => n == null || (Number.isInteger(n) && n >= 0 && n <= 100000))
    ) {
      // Older versions may have saved the removed Stars tab.
      return saved.tab === "stars" ? { ...saved, tab: "articles" } : saved;
    }
  } catch {
    // Invalid or unavailable storage should never block opening the desk.
  }
}

// One resident snapshot, never written to disk. Only a fresh picker extends its lifetime.
function rememberDesk(accountId, args, result) {
  if (result.kind === "picker") {
    clearDesk();
    if (!result.organizationSlug) return;
    const { navigation, pending, ...picker } = result;
    deskCache = {
      accountId, picker, time: Date.now(),
      preference: localStorage.getItem("musecanto.workspace." + picker.userId),
    };
    expiryTimer = setTimeout(clearDesk, deskExpiryMs);
    return;
  }
  const cache = deskCache;
  if (!cache || cache.accountId !== accountId || cache.picker.userId !== args.userId ||
      cache.picker.organizationSlug !== args.organizationSlug) return;
  if (result.kind === "reader") deskCache = { ...cache, reader: result };
  if (result.kind === "materials") {
    const previous = cache.materials;
    const offset = args.offset ?? 0;
    if (offset && (previous?.nextOffset !== offset || previous.query !== result.query)) return;
    const items = offset ? previous.items.concat(result.items) : result.items;
    const materials = items.length <= 500 ? { ...result, items, offset } : undefined;
    deskCache = { ...cache, materials };
  }
}

function resumeDesk(accountId) {
  const cache = deskCache;
  if (!cache || accountId !== cache.accountId) return;
  const age = Date.now() - cache.time;
  const { picker, reader, materials } = cache;
  if (age < 0 || age >= deskExpiryMs ||
      localStorage.getItem("musecanto.workspace." + picker.userId) !== cache.preference) {
    clearDesk();
    return;
  }
  const saved = deskLocation(picker.userId, picker);
  if (!saved || saved.organizationSlug !== picker.organizationSlug || saved.bookId !== picker.bookId ||
      saved.query !== picker.query || saved.offset !== picker.offset) return;
  const reading = saved.view === "reader";
  const refs = saved.tab === "refs";
  if (reading && (!reader || reader.article.id !== saved.documentId)) return;
  if (refs && (!materials || materials.query !== saved.refsQuery || materials.offset !== saved.refsOffset)) return;
  const pending = pendingPreview(JSON.parse(localStorage.getItem("musecanto.desk." + picker.userId) || "null")?.pending);
  return {
    ...picker, navigation: saved, pending,
    cached: {
      stale: age >= deskFreshMs,
      reader: reading ? reader : undefined,
      materials: refs ? materials : undefined,
    },
  };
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
      const identity = await currentIdentity(call);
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
  const identity = await currentIdentity(call);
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

function localizedOperation(operation) {
  return {
    ...operation,
    label: actionLabel(operation),
    ...(operation.defaultDestination && { destination: destinationLabel(operation) }),
  };
}

function pendingPreview(pending) {
  return pending && !pending.receipt
    ? { proposalId: pending.id, attempted: pending.attempted, ...localizedOperation(pending.preview) }
    : null;
}

// Retain only the most recent picker page for each open task. New chats share
// a separate global picker. Never cache a draft, an insertion or a selected target.
function rememberPicker(session, accountId, page, metadataTime = Date.now()) {
  forgetPicker(session);
  if (pickers.size >= 8) forgetPicker(pickers.keys().next().value);
  pickers.set(session, {
    accountId, userId: page.userId, page, time: Date.now(), metadataTime,
    preference: localStorage.getItem("musecanto.workspace." + page.userId),
    timer: setTimeout(() => forgetPicker(session), Math.max(0, metadataTime + deskExpiryMs - Date.now())),
  });
}

function usePickerRows(accountId, page) {
  recentPage = {
    accountId, userId: page.userId, expires: Date.now() + suggestionLifetime,
    rows: articleRows(accountId, page.userId, page.organizationSlug, page.items, page.books),
  };
}

function cachedPicker(session, accountId) {
  const entry = pickers.get(session);
  if (!entry) return;
  const age = Date.now() - entry.time;
  if (entry.accountId !== accountId || age < 0 || Date.now() - entry.metadataTime >= deskExpiryMs ||
      entry.preference !== localStorage.getItem("musecanto.workspace." + entry.userId)) {
    forgetPicker(session);
    return;
  }
  usePickerRows(accountId, entry.page);
  return { ...entry.page, stale: age >= deskFreshMs };
}

async function handle(msg, session, desk = false, deskAccount) {
  const args = msg.args;
  const accountId = deskAccount ?? await activeAccount();
  const pickerMode = !desk && msg.tool === "article_picker" && args.cache;
  if (pickerMode === "resume") {
    const cached = cachedPicker(session, accountId);
    if (cached) return cached;
  }
  const previousPicker = pickerMode && pickers.get(session);
  if (msg.tool === "prefer_article") {
    const row = currentSuggestions(accountId).find((item) => item.userId === args.userId &&
      item.organizationSlug === args.organizationSlug && item.documentId === args.documentId);
    if (row) {
      preferred = { ...row, expires: Date.now() + suggestionLifetime };
      return { kind: "preferred" };
    }
  }
  const call = await connect(msg.callId, accountId);
  const identity = await currentIdentity(call);
  const userId = identity.user.id;
  const candidateKey = "musecanto.candidate." + userId;
  const deskKey = "musecanto.desk." + userId;
  if (args.userId && args.userId !== userId)
    throw accessError(t("The account has changed. Reopen the article picker."));
  const checkWritable = () => {
    if (!identity.scopes.includes("mcp:write"))
      throw new Error(
        t("This connection is read-only. Connect with writing access in the plugin settings."),
      );
  };
  if (desk && msg.tool === "reader_preferences")
    return call("get_ebook_reader_preferences", {});
  if (desk && msg.tool === "save_reader_preferences") {
    checkWritable();
    const { contentsOpen, header } = args.patch;
    return call("update_ebook_reader_preferences", {
      contentsOpen,
      header,
      idempotencyKey: required(args.requestId, "requestId"),
    });
  }
  if (msg.tool === "article_picker") {
    // Refresh only the visible page while its workspace and library catalog are
    // still valid. Page changes must not extend the catalog's maximum lifetime.
    const catalog = previousPicker && previousPicker === pickers.get(session) &&
      previousPicker.userId === userId && previousPicker.page.organizationSlug === args.organizationSlug &&
      previousPicker.page.books.length > 0 &&
      previousPicker.preference === localStorage.getItem("musecanto.workspace." + userId) &&
      Date.now() - previousPicker.metadataTime < deskExpiryMs && previousPicker.page;
    const profile = catalog
      ? { organizations: catalog.organizations, defaultSlug: catalog.defaultSlug }
      : await workspaceProfile(call, identity);
    let navigation = desk && args.resume ? deskLocation(userId, profile) : undefined;
    const slug = navigation?.organizationSlug ?? args.organizationSlug ?? profile.defaultSlug;
    const org = profile.organizations.find((item) => item.slug === slug);
    if (args.organizationSlug && !org)
      throw accessError(t("You no longer have access to this workspace. Choose another workspace."));
    const books = catalog?.books ?? (org ? await listAll(call, "list_books", { organizationSlug: org.slug }) : []);
    if (navigation?.bookId && !books.some((item) => item.id === navigation.bookId))
      navigation = undefined;
    const bookId = navigation?.bookId ?? args.bookId;
    const book = bookId ? books.find((item) => item.id === bookId) : books[0];
    if (args.bookId && !book)
      throw accessError(t("This library is unavailable. Choose another library."));
    const query = (navigation?.query ?? args.query)?.trim();
    const offset = navigation?.offset ?? args.offset ?? 0;
    const paging = { organizationSlug: slug, offset, limit: 10 };
    const page =
      query && org
        ? await call("search_documents", { ...paging, query })
        : book
          ? await call("list_documents", { ...paging, bookId: book.id })
          : { items: [], nextOffset: null };
    const result = {
      kind: "picker",
      userId,
      ...(desk && {
        navigation,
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
    if (!desk) {
      await activeAccount(accountId);
      if (pickerMode !== "refresh" || (previousPicker && previousPicker === pickers.get(session))) {
        usePickerRows(accountId, result);
        if (pickerMode)
          rememberPicker(session, accountId, result, catalog ? previousPicker.metadataTime : undefined);
      }
    }
    return result;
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
  const show = (kind, fields) => ({ kind, userId, ...fields });
  function propose(tool, input, preview) {
    checkWritable();
    preview = localizedOperation(preview);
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
    case "shelf_item":
    case "shelf_list":
    case "shelf_notes": {
      if (!desk) throw new Error(t("Unknown MuseCanto operation."));
      const organizationSlug = required(space, "organizationSlug");
      if (msg.tool === "shelf_item") return call("get_ebook", { organizationSlug, ebookId: required(args.ebookId, "ebookId") });
      const notes = msg.tool === "shelf_notes";
      const page = await call(notes ? "search_ebook_notes" : "list_ebooks", {
        organizationSlug, query: args.query, offset: args.offset ?? 0, limit: 20,
      });
      return { ...page, query: args.query, notes, organizationSlug };
    }
    case "reading_state":
    case "save_reading": {
      if (!desk) throw new Error(t("Unknown MuseCanto operation."));
      const target = {
        organizationSlug: required(space, "organizationSlug"),
        ebookId: required(args.ebookId, "ebookId"),
      };
      if (msg.tool === "reading_state") return call("get_ebook_reading", target);
      checkWritable();
      const { expectedRevision, position, marks, notes, deleteMarks, deleteNotes } = args.patch;
      return call("update_ebook_reading", {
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
        const { offset, size, data } = await call("read_ebook_chunk", {
          organizationSlug: required(space, "organizationSlug"),
          ebookId: required(args.ebookId, "ebookId"),
          offset: start,
        });
        if (
          offset !== start ||
          !Number.isSafeInteger(size) ||
          size <= 0 ||
          size > 50 * 1024 * 1024 ||
          typeof data !== "string" ||
          !data.length ||
          data.length > 3 * 1024 * 1024 ||
          data.length % 4 ||
          start + chunkLength(data) > size
        )
          throw new Error(t("Incomplete EPUB download."));
        chunks.push({ offset, size, data });
        start += chunkLength(data);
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
      let platform;
      if (args.channel !== undefined) {
        const key = required(args.channel, "channel", 80).trim().toLowerCase();
        const { items } = await call("list_publish_platforms", { contentKind: "document" });
        const matches = items.filter((item) =>
          [item.name, item.nameEn].some((name) => name?.toLowerCase() === key),
        );
        const target = items.find((item) => item.key === key) ?? (matches.length === 1 && matches[0]);
        if (!target)
          throw new Error(t("Choose an available article platform: {keys}", {
            keys: items.map((item) => item.key).join(", "),
          }));
        input.channel = target.key;
        platform = { key: target.key, name: target.name, nameEn: target.nameEn };
      }
      const destination = args.bookId
        ? (
            await call("get_book", {
              organizationSlug: space,
              bookId: args.bookId,
            })
          ).resource.name
        : undefined;
      return propose("create_document", input, {
        action: desk ? "create" : "createAndUse",
        ...(!args.bookId && { defaultDestination: "inbox" }),
        organizationSlug: space,
        title: name,
        ...(platform && { platform }),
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
          action: "revise",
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
        destination: target?.name,
        ...(!target?.name && { defaultDestination: "references" }),
      };
      if (desk && args.location?.ebookId && args.location.noteId) {
        const { ebookId, noteId } = args.location;
        return propose("create_ebook_excerpt", {
          ...input, ebookId, noteId, quote: args.text, comment: args.comment ?? "",
          ...(args.selection && { selection: args.selection }),
        }, {
          ...preview, excerpt: true, location: args.location, action: "save",
          title: args.title, text: args.text, comment: args.comment,
        });
      }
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
            action: "attach",
            title: resource.title || resource.kind,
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
          action: target ? "saveAndAttach" : "save",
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
    case "excerpt_target": {
      checkWritable();
      const pending = state.pending;
      if (!desk || pending?.tool !== "create_ebook_excerpt" || pending.id !== args.proposalId ||
          pending.attempted || pending.receipt || pending.input.organizationSlug !== space)
        throw new Error(t("This preview is no longer available. Open the latest preview."));
      const article = args.documentId ? await readArticle(call, space, args.documentId) : null;
      pending.id = crypto.randomUUID();
      pending.input.documentId = article?.id;
      pending.preview.defaultDestination = article?.name ? undefined : "references";
      pending.preview.destination = article?.name || t("My references");
      pending.preview.documentId = article?.id;
      persist();
      return pendingPreview(pending);
    }
    case "confirm_save": {
      checkWritable();
      const p = state.pending;
      if (!p || p.id !== args.proposalId)
        throw new Error(t("This preview is no longer available. Open the latest preview."));
      if (p.receipt) return localizedOperation(p.receipt);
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
      clearResults();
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
        action: p.preview.action,
        label: actionLabel(p.preview),
        defaultDestination: p.preview.defaultDestination,
        destination: destinationLabel(p.preview),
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

const localeChannel = typeof BroadcastChannel !== "undefined"
  ? new BroadcastChannel("musecanto.locale")
  : null;
let receivedContext = false;
const localeReady = cindy
  .request({ kind: "app-context" })
  .then((result) => {
    if (!receivedContext) setHostLocale(result.context);
  })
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
    "shelf_list",
    "shelf_item",
    "shelf_notes",
    "excerpt_target",
    "read_epub",
    "reader_preferences",
    "save_reader_preferences",
    "reading_state",
    "save_reading",
    "propose_material",
    "propose_article",
    "confirm_save",
    "dismiss_preview",
  ]);
  const recent = new Set();
  const cacheable = new Set(["article_picker", "read_article", "list_materials"]);
  let queue = Promise.resolve();
  let preferencesQueue = Promise.resolve();
  let background;
  async function runDesk(tool, args) {
    if (!allowed.has(tool)) throw new Error(t("Unknown MuseCanto operation."));
    if (tool !== "article_picker") required(args.userId, t("Account"));
    const accountId = await activeAccount();
    const previous = deskCache;
    const result = await handle({ tool, args }, null, true, accountId);
    if (tool === "read_epub") {
      await activeAccount(accountId);
      rememberBook(accountId, args, result.chunks);
    }
    if (cacheable.has(tool)) {
      await activeAccount(accountId);
      if (!args.background || previous === deskCache) rememberDesk(accountId, args, result);
    }
    return result;
  }
  desk.addEventListener("message", async ({ data }) => {
    if (data?.type !== "request" || typeof data.id !== "string") return;
    const { id, tool, args } = data;
    desk.postMessage({ id, type: "received" });
    if (recent.has(id)) return;
    recent.add(id);
    if (recent.size > 100) recent.delete(recent.values().next().value);
    try {
      await localeReady;
      // A local cache hit must not wait behind an earlier network request.
      let result;
      if (tool === "article_picker" && args.resume && args.allowCache && !args.background && deskCache)
        result = resumeDesk(await activeAccount());
      if (tool === "read_epub" && args.offset === 0 && !args.retry && epubCache &&
          sameBook(await activeAccount(), args) && epubCache.offset === epubCache.size)
        result = { chunks: epubCache.chunks, cached: true };
      if (args.background && cacheable.has(tool)) {
        // Never put an interactive request behind a speculative refresh. Share an
        // identical refresh across fast remounts, rechecking the local account first.
        const accountId = await activeAccount();
        const location = localStorage.getItem("musecanto.navigation." + args.userId);
        const key = JSON.stringify([accountId, tool, args, location]);
        if (!background || background.key !== key || background.cache !== deskCache)
          background = { key, cache: deskCache, operation: runDesk(tool, args) };
        const job = background;
        try {
          result = await job.operation;
        } finally {
          if (background === job) background = undefined;
        }
      } else if (tool === "reader_preferences" || tool === "save_reader_preferences") {
        // Reading progress sync can be slow and is independent of display preferences.
        const operation = preferencesQueue.then(() => runDesk(tool, args));
        preferencesQueue = operation.catch(() => {});
        result = await operation;
      } else if (!result) {
        const operation = queue.then(() => runDesk(tool, args));
        queue = operation.catch(() => {});
        result = await operation;
      }
      desk.postMessage({ id, type: "result", result });
    } catch (error) {
      desk.postMessage({
        id, type: "result", error: error.message || t("Operation failed"),
        resetDesk: error.resetDesk || (tool === "reading_state" && error.missing),
        ...(error.accountSetup && { accountSetup: error.accountSetup }),
      });
    }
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
    receivedContext = true;
    setHostLocale(msg.context);
    // Pages read their own context. Never broadcast host or account details.
    localeChannel?.postMessage({ type: "locale-changed" });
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
    const refreshing = msg.tool === "article_picker" && msg.args.cache === "refresh";
    const previous = tasks.get(session) || Promise.resolve();
    const operation = previous.catch(() => {}).then(() => handle(msg, session));
    if (!refreshing) tasks.set(session, operation);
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
      ...((error.accountSetup || (msg.tool === "article_picker" && (error.resetDesk || error.missing))) && {
        structuredContent: {
          accessLost: true,
          ...(error.accountSetup && { accountSetup: error.accountSetup }),
        },
      }),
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
