import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";

const runtime = readFileSync(new URL("../dist/plugin/main.js", import.meta.url), "utf8");

/** An isolated host and public MCP wire fixture. All state belongs to one test. */
export function fixture(consumers = []) {
  const storage = new Map();
  const requests = [];
  const writes = [];
  const readerPreferences = new Map();
  const controls = [];
  const localeEvents = [];
  const channels = new Map();
  const callbacks = new Map();
  class Channel {
    constructor(name) {
      this.name = name;
    }
    addEventListener(_, fn) {
      channels.set(this.name, fn);
    }
    postMessage(data) {
      if (this.name === "musecanto.locale") localeEvents.push(structuredClone(data));
      if (data.type === "result") {
        callbacks.get(data.id)(structuredClone(data));
        callbacks.delete(data.id);
      }
    }
  }
  const options = {
    accountId: "host-account",
    now: Date.now(),
    userId: "author",
    write: true,
    personal: true,
    body: "Old text",
    editable: true,
    json: false,
    locale: "en",
  };
  const article = {
    id: "doc",
    name: "Draft",
    type: "document",
    bookId: "inbox",
    bookSlug: "inbox",
    url: "https://musecanto.com/dashboard/team/books/inbox/draft",
  };
  let receive, reply;
  function toolResult(name, input) {
    switch (name) {
      case "whoami":
        return {
          user: { id: options.userId, name: "Author" },
          scopes: options.write ? ["mcp:read", "mcp:write"] : ["mcp:read"],
        };
      case "list_organizations":
        return {
          items: ["team", "personal", "blocked"].map((slug) => ({
            slug,
            name: slug,
            canRead: slug !== "blocked",
            isPersonal: options.personal && slug === "personal",
          })),
          nextOffset: null,
        };
      case "list_books":
        return { items: [{ id: "inbox", name: "Inbox" }], nextOffset: null };
      case "get_book":
        return { resource: { id: "inbox", name: "Inbox" } };
      case "get_ebook":
        return { id: input.ebookId, title: "example", files: [{format:"azw3"}], renditionId:"r1" };
      case "search_ebook_notes":
        return { items: [], nextOffset: null };
      case "list_ebooks":
        return {
          items: [{ id: "epub", title: "example", files: [{format: "epub"}], renditionId: options.updatedAt || "r1" }],
          nextOffset: null,
        };
      case "list_reference_materials":
        return { items: [{ id: "note", title: "Field notes" }], nextOffset: null };
      case "get_ebook_reading":
        return options.reading ?? { position: null, revision: 0, notes: [], marks: [] };
      case "get_ebook_reader_preferences":
        return readerPreferences.get(options.userId) ?? {};
      case "update_ebook_reader_preferences": {
        const patch = Object.fromEntries(Object.entries(input).filter(
          ([key, value]) => key !== "idempotencyKey" && value !== undefined,
        ));
        const saved = { ...readerPreferences.get(options.userId), ...patch };
        readerPreferences.set(options.userId, saved);
        return saved;
      }
      case "update_ebook_reading":
        writes.push({ tool: name, input });
        return { applied: true, revision: 1 };
      case "read_ebook_chunk": {
        const bytes = options.epub ?? Buffer.from("example");
        return {
          offset: input.offset,
          size: bytes.length,
          data: bytes
            .subarray(input.offset, input.offset + (options.chunkSize ?? 3))
            .toString("base64"),
        };
      }
      case "get_reference_material":
        return { resource: { id: "note", title: "Field notes", text: "Excerpt" } };
      case "list_documents":
      case "search_documents":
        return { items: options.articles || [article], nextOffset: null };
      case "get_document": {
        const end = input.offset + input.length;
        return {
          resource: {
            ...article,
            ...options.articles?.find((item) => item.id === input.documentId),
            version: options.changedDuringRead && input.offset ? 4 : 3,
            markdown: options.body.slice(input.offset, end),
            totalLength: options.body.length,
            markdownRoundTrips: options.editable,
          },
          nextOffset: end < options.body.length ? end : null,
        };
      }
      case "list_publish_platforms":
        assert.equal(input.contentKind, "document");
        return { items: [{ key: "zhihu", name: "知乎", nameEn: "Zhihu" }] };
      case "create_document":
      case "update_document":
      case "create_ebook_excerpt":
      case "create_reference_material":
      case "attach_reference_material":
        writes.push({ tool: name, input });
        return {
          resource:
            ["create_ebook_excerpt", "create_reference_material"].includes(name) ? { id: "material" } : { ...article, version: 4 },
        };
      default:
        throw Error("Unexpected MCP tool: " + name);
    }
  }
  async function transport(request) {
    assert.equal(request.authAccount, options.accountId);
    assert.equal(request.url, "https://mcp.musecanto.com/mcp");
    assert.equal(request.method, "POST");
    const { method, params, id } = JSON.parse(request.body);
    requests.push({ method, params });
    if (options.beforeRequest) await options.beforeRequest(method, params);
    if (options.accessDenied) return { ok: false, status: 403 };
    if (method === "notifications/initialized") return { ok: true, status: 202 };
    let result;
    if (method === "initialize") result = { protocolVersion: params.protocolVersion };
    else {
      assert.equal(method, "tools/call");
      if (params.name === "update_document" && options.conflict)
        result = {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ code: "DOCUMENT_CONFLICT" }) }],
        };
      else result = { structuredContent: toolResult(params.name, params.arguments) };
      if (params.name === "create_document" && options.dropReply) {
        options.dropReply = false;
        return { ok: false, message: "Disconnected" };
      }
    }
    const payload = JSON.stringify({ jsonrpc: "2.0", id, result });
    return {
      ok: true,
      status: 200,
      body: options.json ? payload : "event: message\ndata: " + payload + "\n\n",
    };
  }
  function boot() {
    runInNewContext(runtime, {
      Date: class extends Date {
        static now() { return options.now; }
      },
      BroadcastChannel: Channel,
      setTimeout: (callback, ms) => setTimeout(callback, ms).unref(),
      clearTimeout,
      atob,
      TextDecoder,
      URL,
      crypto: { randomUUID },
      localStorage: {
        getItem: (key) => storage.get(key),
        setItem: (key, value) => storage.set(key, value),
        removeItem: (key) => storage.delete(key),
      },
      fetch: async (path) => {
        assert.equal(path, "/oauth");
        return Response.json([
          {
            key: "account",
            accounts: options.disconnected ? [] : [{
              id: options.accountId,
              status: options.expired ? "expired" : "connected",
              isDefault: true,
            }],
          },
        ]);
      },
      cindy: {
        ping: async () => ({ ok: true, nativeUiConsumers: consumers }),
        ui: {
          hasConsumers: (id, target) => consumers.some((c) =>
            c.id === id && c.sessionId === target.sessionId && c.clientId === target.clientId),
          updateContribution: async (id, build, target) => {
            controls.push(structuredClone({ id, ...build(), ...target }));
            return { ok: true, observed: true };
          },
        },
        onHostMessage: (fn) => {
          receive = fn;
        },
        request: async () => ({ context: { uiLocale: options.locale } }),
        fetch: transport,
        send: async (msg) => {
          reply = structuredClone(msg.result);
        },
      },
    });
  }
  boot();
  return {
    storage,
    requests,
    writes,
    controls,
    localeEvents,
    updateContext: (context) => receive({ type: "host-context-changed", ok: true, context }),
    updateConsumers(next) {
      consumers = next;
      return receive({ type: "ui-consumers", consumers });
    },
    options,
    boot,
    desk: (tool, args = {}) =>
      new Promise((resolve) => {
        const id = randomUUID();
        callbacks.set(id, resolve);
        channels.get("musecanto.desk")({ data: { type: "request", id, tool, args } });
      }),
    call: async (tool, args = {}, session = "first") => {
      await receive({
        type: "tool-call",
        tool,
        callId: randomUUID(),
        args: { ...args, session_context: { session_id: session } },
      });
      return { structuredContent: {}, ...reply };
    },
  };
}
