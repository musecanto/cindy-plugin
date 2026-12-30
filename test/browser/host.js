import { readFile } from "node:fs/promises";

const base = new URL("../../dist/plugin/", import.meta.url);
const files = new Map([
  ["/settings", ["settings.html", "text/html"]],
  ["/picker", ["ui/page.html", "text/html"]],
  ["/start-picker", ["ui/page.html", "text/html"]],
  ["/article", ["ui/page.html", "text/html"]],
  ["/desk", ["desk.html", "text/html"]],
  ["/theme.css", ["theme.css", "text/css"]],
  ["/desk.js", ["desk.js", "application/javascript"]],
  ["/settings.js", ["settings.js", "application/javascript"]],
]);

export async function openPlugin(
  browser,
  {
    surface,
    locale = "en",
    theme = "light",
    width = 640,
    height = 760,
    touch = false,
    stories,
    libraries,
    maxHeight,
    pending,
    epub,
    runtime,
    setup,
  },
) {
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: theme,
    hasTouch: touch,
  });
  page.setDefaultTimeout(5000);
  const zh = locale === "zh-CN";
  const organizations = [
    { slug: "personal", isPersonal: true, name: zh ? "个人工作区" : "Personal workspace" },
    { slug: "editorial-studio", name: zh ? "编辑部" : "Editorial studio" },
  ];
  const books = libraries ?? [
    { id: "essays", name: zh ? "随笔集" : "Essays" },
    { id: "notes", name: zh ? "田野笔记" : "Field notes" },
  ];
  const article = {
    id: "draft",
    type: "document",
    name: zh ? "在春天重读一座城市" : "Reading a city in spring",
    organizationSlug: "personal",
    book: books[0].name,
    bookId: "essays",
    version: 3,
    updatedAt: "2026-04-12T12:00:00Z",
    excerpt: zh
      ? "清晨的街巷安静下来，旧书店比往常早开了一小时。"
      : "The bookshop opened an hour early, while the streets were still quiet.",
    url: "https://musecanto.com/dashboard/personal/books/essays/draft",
  };
  await page.addInitScript(
    (config) => {
      window.demo = {
        ...config,
        calls: [],
        fail: false,
        markdown: "# A quiet morning\n\n<em>Original text</em>",
      };
      const channel = new BroadcastChannel("musecanto.settings");
      channel.onmessage = ({ data }) => {
        if (data.type === "profile")
          channel.postMessage({
            type: "result",
            id: data.id,
            profile: {
              user: { id: "author", name: config.locale === "zh-CN" ? "林舟" : "Alex Chen" },
              scopes: ["mcp:write"],
              organizations: config.organizations,
            },
          });
      };
    },
    { locale, theme, surface, organizations, books, article, stories, maxHeight, pending, epub, setup },
  );
  if (runtime && (surface === "picker" || surface === "start-picker")) {
    await page.exposeFunction("residentPicker", (name, args) =>
      runtime.call(name, args, surface === "picker" ? "task" : ""),
    );
  }
  if (surface === "desk") {
    if (runtime) {
      // Keep the real bundled runtime alive across webview destruction and recreation.
      await page.exposeFunction("residentDesk", (tool, args, storage) => {
        for (const [key, value] of Object.entries(storage)) {
          if (key.startsWith("musecanto.navigation.")) runtime.storage.set(key, value);
        }
        return runtime.desk(tool, args);
      });
    }
    await page.addInitScript({ content: App.toString() + "; window.deskApi = new App()" });
    await page.addInitScript(() => {
      const desk = new BroadcastChannel("musecanto.desk");
      desk.onmessage = async ({ data }) => {
        if (data.type !== "request") return;
        desk.postMessage({ type: "received", id: data.id });
        if (window.residentDesk) {
          const reply = await window.residentDesk(data.tool, data.args, { ...localStorage });
          desk.postMessage({ ...reply, id: data.id });
          return;
        }
        const result = await window.deskApi.callServerTool({
          name: data.tool,
          arguments: data.args,
        });
        desk.postMessage({
          type: "result",
          id: data.id,
          result: result.structuredContent,
          error: result.content?.[0].text,
        });
      };
    });
  }
  await page.route("https://plugin.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/icon.png")
      return route.fulfill({
        contentType: "image/png",
        body: await readFile(new URL("icon.png", base)),
      });
    if (path === "/app-context") return route.fulfill({ json: { context: { uiLocale: locale } } });
    if (path === "/wake") return route.fulfill({ status: 204 });
    if (path === "/oauth")
      return route.fulfill({
        json: [
          { key: "account", accounts: [{ id: "author", isDefault: true, status: "connected" }] },
        ],
      });
    if (path === "/sdk.js")
      return route.fulfill({
        contentType: "application/javascript",
        body: "export " + App.toString(),
      });
    const [file, type] = files.get(path) ?? [];
    if (!file) return route.fulfill({ status: 404 });
    let body = await readFile(new URL(file, base), "utf8");
    if (type === "text/html")
      body = body.replace("<head>", "<head><style>:root{color-scheme:" + theme + "}</style>");
    if (file === "ui/page.html")
      body = body.replace('"@modelcontextprotocol/ext-apps"', '"/sdk.js"');
    return route.fulfill({ contentType: type, body });
  });
  await page.goto("https://plugin.test/" + surface);
  return page;
}

// Runs inside the isolated browser page in place of the host SDK.
class App {
  constructor() {
    window.app = this;
  }
  async connect() {}
  getHostContext() {
    const { theme, locale, surface } = window.demo;
    return {
      theme,
      locale,
      containerDimensions: { maxHeight: window.demo.maxHeight },
      cindy: {
        source: { viewId: surface, sessionId: surface === "start-picker" ? null : "task" },
        capabilities: window.demo.noDraft ? [] : ["draft"],
      },
    };
  }
  async updateModelContext() {}
  async openLink({ url }) {
    window.demo.openedUrl = url;
  }
  async callServerTool({ name, arguments: args }) {
    const d = window.demo;
    d.calls.push({ name, args });
    if (d.setup && (name === "article_picker" || name === "task_overview")) {
      return { isError: true, content: [{ type: "text", text: JSON.stringify({
        ok: false,
        errorCode: "SETUP_REQUIRED",
        message: "该插件尚未完成设置，请在 Cindy Desktop 中完成配置后重试。",
        setup: { state: "required", revision: 1, groups: [{
          id: "manifest:1", mode: "any_of", items: [{
            ref: "secret:account", kind: "oauth", label: "MuseCanto", state: d.setup,
            actions: [{ id: "oauth_connect:secret:account", kind: "oauth_connect" }],
          }],
        }] },
      }) }] };
    }
    if (window.residentPicker && name !== "cindy.ui.draft") return window.residentPicker(name, args);
    if (d.pending)
      await new Promise((resolve) => {
        d.resume = resolve;
      });
    if (d.fail === true || d.fail === name) {
      d.fail = false;
      return { isError: true, content: [{ text: "Temporary connection error" }] };
    }
    const article = d.article;
    switch (name) {
      case "cindy.ui.draft": {
        const reply = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
        const revision = String(d.revision || 1);
        if (args.mode === "read") {
          const json = JSON.stringify(d.draft || null);
          const end = args.offset + 128000;
          return reply({
            revision,
            chunk: json.slice(args.offset, end),
            nextOffset: end < json.length ? end : null,
          });
        }
        if (d.locked || args.mode !== "append" || !args.document) return { isError: true };
        d.draft ??= { type: "doc", content: [] };
        d.draft.content.push(...args.document.content);
        d.revision = Number(revision) + 1;
        return reply({ revision: String(d.revision) });
      }
      case "article_picker": {
        const navigation = args.resume && JSON.parse(localStorage.getItem("musecanto.navigation.author"));
        if (navigation) args = navigation;
        return {
          structuredContent: {
            kind: "picker",
            navigation,
            userId: "author",
            organizations: d.organizations,
            organizationSlug: args.organizationSlug ?? "personal",
            defaultSlug: "personal",
            books: d.books,
            bookId: args.bookId ?? "essays",
            items: args.query
              ? []
              : d.stories?.map(([name, excerpt], i) => ({
                  ...article,
                  name,
                  excerpt,
                  id: "article-" + i,
                  publishStatus: i % 3 === 2 ? "published" : "draft",
                  updatedAt: new Date(2026, 10, 22 - i * 2).toISOString(),
                })) || [article],
            writable: !d.readOnly,
            offset: args.offset ?? 0,
            nextOffset: !args.offset && d.moreArticles ? 10 : null,
            query: args.query,
            pending: d.proposal,
          },
        };
      }
      case "prefer_article":
        return { structuredContent: { kind: "preferred" } };
      case "remember_article":
        return { structuredContent: { kind: "candidate", article, userId: "author" } };
      case "bind_article":
      case "read_article":
        return {
          structuredContent: {
            kind: name === "bind_article" ? "bound" : "reader",
            userId: "author",
            article: {
              ...article,
              id: args.documentId,
              organizationSlug: args.organizationSlug,
              name: d.stories?.[Number(args.documentId.split("-").at(-1))]?.[0] ?? article.name,
            },
            markdown: d.markdown,
          },
        };
      case "task_overview":
        return { structuredContent: { kind: "overview", article, userId: "author" } };
      case "reading_state":
      case "save_reading": {
        const key = "cloud:" + args.organizationSlug + ":" + args.ebookId;
        const current = JSON.parse(sessionStorage.getItem(key)) || {
          revision: 0,
          notes: [],
          marks: [],
          position: null,
        };
        if (name === "reading_state") return { structuredContent: current };
        if (d.syncError) return { content: [{ text: "offline" }] };
        const patch = args.patch;
        if (patch.expectedRevision !== current.revision)
          return { structuredContent: { applied: false, revision: current.revision } };
        current.position = patch.position || current.position;
        current.notes = [
          ...(patch.notes || []),
          ...current.notes.filter(
            (n) =>
              !patch.deleteNotes?.includes(n.id) &&
              !patch.notes?.some((other) => other.id === n.id),
          ),
        ];
        current.marks = [
          ...current.marks.filter(
            (m) => !patch.deleteMarks?.some((x) => x.ratio === m.ratio && x.index === m.index),
          ),
          ...(patch.marks || []),
        ];
        current.revision++;
        sessionStorage.setItem(key, JSON.stringify(current));
        return { structuredContent: { applied: true, revision: current.revision } };
      }
      case "reader_preferences":
      case "save_reader_preferences": {
        const key = "cloud:reader-preferences:" + args.userId;
        const current = JSON.parse(sessionStorage.getItem(key)) || {};
        if (name === "reader_preferences") return { structuredContent: current };
        const saved = { ...current, ...args.patch };
        sessionStorage.setItem(key, JSON.stringify(saved));
        return { structuredContent: saved };
      }
      case "read_epub": {
        const raw = atob(d.epub);
        const part = raw.slice(args.offset, args.offset + (d.chunkSize || 512));
        return {
          structuredContent: {
            chunks: [{ data: btoa(part), offset: args.offset, size: raw.length }],
          },
        };
      }
      case "shelf_list":
        return {structuredContent:{items: d.epub ? [d.material || {id:"epub",files:[{format:"epub"}],title:"example",renditionId:"r1"}] : [],nextOffset:null}};
      case "shelf_item":
        if (d.material && d.material.id !== args.ebookId) return { isError: true, content: [{ text: "Removed" }] };
        return {structuredContent:d.material || {id:"epub",title:"example",renditionId:"r1",files:[{format:"epub"}]}};
      case "shelf_notes": {
        const state = JSON.parse(sessionStorage.getItem("cloud:" + args.organizationSlug + ":epub"));
        const notes = (state?.notes || []).filter(n => !args.query || n.comment.includes(args.query));
        return {structuredContent:{items: notes.map(note => ({ ebookId: "epub", title: "example", note })),nextOffset:null}};
      }
      case "list_materials":
        return {
          structuredContent: {
            kind: "materials",
            query: args.query,
            attached: args.attached,
            organizationSlug: args.organizationSlug,
            target: article,
            items: [{ id: "note", title: "Walk along the canal", preview: "Field notes" }],
          },
        };
      case "propose_material":
        if (args.text)
          return {
            structuredContent: {
              excerpt: true,
              location: args.location,
              label: "Save reference",
              text: args.text,
              organizationSlug: args.organizationSlug,
              title: args.title,
              proposalId: "clip",
            },
          };
        return {
          structuredContent: {
            kind: "proposal",
            proposalId: "note-review",
            label: "Attach existing reference",
            destination: article.name,
            title: "Walk along the canal",
          },
        };
      case "propose_article":
        return {
          structuredContent: {
            kind: "proposal",
            proposalId: "draft-review",
            action: "create",
            label: "Create article",
            organizationSlug: args.organizationSlug,
            title: args.name,
            text: args.markdown,
          },
        };
      case "confirm_save":
        return { structuredContent: { kind: "saved", label: "Saved", article } };
      default:
        throw Error(name);
    }
  }
}
