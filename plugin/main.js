const endpoint = "https://mcp.musecanto.com/mcp";
const protocol = "2025-11-25";
const replayWindow = 24 * 60 * 60 * 1000;
const tasks = new Map();

function required(value, name, max = 200) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error("请检查字段 " + name + "（最多 " + max + " 个字符）。");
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
  const reply = messages.find(
    (message) => message.jsonrpc === "2.0" && message.id === id,
  );
  if (!reply || reply.error || !reply.result)
    throw new Error("MuseCanto 未返回完整的操作结果。请核对连接后重试。");
  return reply.result;
}

async function connect(callId, expectedAccountId) {
  const accountResponse = await fetch("/oauth");
  if (!accountResponse.ok) throw new Error("无法读取 Cindy 账号设置。");
  const secrets = await accountResponse.json();
  const account = secrets
    .find((item) => item.key === "account")
    ?.accounts.find((item) => item.isDefault);
  if (expectedAccountId && expectedAccountId !== account?.id)
    throw new Error("默认账号已切换，请刷新账号信息。");
  if (account?.status !== "connected")
    throw new Error("请先在插件设置中连接 MuseCanto 账号。");
  async function request(method, params, notify = false) {
    const id = crypto.randomUUID();
    const response = await cindy.fetch({
      ...(callId && { callId }),
      authAccount: account.id,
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
      throw new Error(response.message || "连接 MuseCanto 失败，请重试。");
    if (response.status === 401)
      throw new Error("授权已失效，请重新连接 MuseCanto。");
    if (response.status === 403)
      throw new Error("MuseCanto 拒绝访问，请核对授权范围和工作区成员资格。");
    if (response.truncated || response.status < 200 || response.status >= 300)
      throw new Error(
        "MuseCanto 请求未完成（HTTP " +
          response.status +
          "）。请稍后重试同一操作。",
      );
    if (!notify) return rpcReply(response.body, id);
  }
  const init = await request("initialize", {
    protocolVersion: protocol,
    capabilities: {},
    clientInfo: { name: "MuseCanto for Cindy", version: "0.2.0" },
  });
  if (init.protocolVersion !== protocol)
    throw new Error("MuseCanto MCP 协议版本不兼容。");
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
          "DOCUMENT_CONFLICT：原稿已有新版本，请重新读稿、合并差异并重新确认。",
        );
      const error = new Error(
        [
          detail?.code,
          detail?.message || "MuseCanto 操作失败，请检查权限和目标。",
          detail?.requestId,
        ]
          .filter(Boolean)
          .join(" · "),
      );
      error.code = detail?.code;
      error.definitive = Boolean(
        detail?.code &&
        !["INTERNAL_ERROR", "OPERATION_FAILED", "EXECUTION_TIMEOUT"].includes(
          detail.code,
        ),
      );
      throw error;
    }
    if (!result.structuredContent)
      throw new Error("MuseCanto 返回的数据不完整。");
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
      throw new Error("列表加载不完整，请重试。");
    offset = page.nextOffset;
  }
}

async function workspaceProfile(call, identity) {
  const organizations = (await listAll(call, "list_organizations")).filter(
    (item) => item.canRead,
  );
  const preferred = localStorage.getItem(
    "musecanto.workspace." + identity.user.id,
  );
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
    if (
      data?.type !== "profile" ||
      typeof data.id !== "string" ||
      !data.accountId
    )
      return;
    reply({ id: data.id, type: "received" });
    if (requests.has(data.id)) return;
    requests.add(data.id);
    try {
      const call = await connect(undefined, data.accountId);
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

function articleLocation(resource, organizationSlug) {
  return {
    id: resource.id,
    name: resource.name,
    organizationSlug,
    book: resource.bookName || resource.bookSlug,
    url: resource.url,
    version: resource.version,
  };
}

async function readArticle(call, organizationSlug, documentId, full) {
  const read = (offset) =>
    call("get_document", {
      organizationSlug,
      documentId,
      offset,
      length: full ? 20000 : 1,
      ...(full && offset === 0 && { checkMarkdownRoundTrip: true }),
    });
  let page = await read(0);
  const article = page.resource;
  if (article.type !== "document" || !Number.isInteger(article.version))
    throw new Error("请选择普通文章作为当前稿件。");
  if (!full) return article;
  if (article.totalLength > 100000)
    throw new Error("这篇稿件超过整稿修订上限，请在 MuseCanto 网页中编辑。");
  let markdown = article.markdown;
  while (page.nextOffset !== null) {
    if (
      !markdown.length ||
      page.nextOffset !== markdown.length ||
      markdown.length >= article.totalLength
    )
      throw new Error("稿件分页不完整，请重新读稿。");
    page = await read(page.nextOffset);
    if (
      page.resource.id !== article.id ||
      page.resource.version !== article.version ||
      !page.resource.markdown
    )
      throw new Error("读取期间原稿已变化，请重新读稿。");
    markdown += page.resource.markdown;
  }
  if (markdown.length !== article.totalLength)
    throw new Error("稿件内容不完整，请重新读稿。");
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

async function handle(msg, session) {
  const args = msg.args;
  const call = await connect(msg.callId);
  const identity = await call("whoami", {});
  const userId = identity.user.id;
  const candidateKey = "musecanto.candidate." + userId;
  if (args.userId && args.userId !== userId)
    throw new Error("账号已切换，请重新打开选稿页。");
  if (msg.tool === "article_picker") {
    const profile = await workspaceProfile(call, identity);
    const slug = args.organizationSlug ?? profile.defaultSlug;
    const org = profile.organizations.find((item) => item.slug === slug);
    if (args.organizationSlug && !org)
      throw new Error("已失去这个工作区的访问权限，请重新选稿。");
    const books = org
      ? await listAll(call, "list_books", { organizationSlug: org.slug })
      : [];
    const book = args.bookId
      ? books.find((item) => item.id === args.bookId)
      : books[0];
    if (args.bookId && !book)
      throw new Error("这个知识库已不可用，请重新选稿。");
    const query = args.query?.trim();
    const offset = args.offset ?? 0;
    const paging = { organizationSlug: slug, offset, limit: 10 };
    const page =
      query && org
        ? await call("search_documents", { ...paging, query })
        : book
          ? await call("list_documents", { ...paging, bookId: book.id })
          : { items: [], nextOffset: null };
    return {
      kind: "picker",
      userId,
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
  if (msg.tool === "remember_article") {
    required(args.userId, "账号");
    const slug = required(args.organizationSlug, "工作区");
    const article = articleLocation(
      await readArticle(call, slug, required(args.documentId, "稿件"), false),
      slug,
    );
    localStorage.setItem(candidateKey, JSON.stringify(article));
    return { kind: "candidate", article, userId };
  }
  if (!session)
    throw new Error(
      "先在 Cindy 发送第一条消息，再从任务标题栏打开「当前稿件」。",
    );
  const legacyKey = "musecanto.task." + session;
  const key = "musecanto.binding." + JSON.stringify([userId, session]);
  let state = JSON.parse(localStorage.getItem(key) || "null");
  if (!state) {
    const legacy = JSON.parse(localStorage.getItem(legacyKey) || "null");
    state = legacy?.userId === userId ? legacy : { userId };
    localStorage.setItem(key, JSON.stringify(state));
    if (state === legacy) localStorage.removeItem(legacyKey);
  }
  const persist = () => localStorage.setItem(key, JSON.stringify(state));
  const current = state.article;
  const space = args.organizationSlug;
  const checkCurrent = (id) => {
    if (
      !current ||
      (id && id !== current.id) ||
      (space && space !== current.organizationSlug)
    )
      throw new Error("当前任务的稿件已变化或尚未选定，请重新选择。");
    return current;
  };
  const readCurrent = async (full) => {
    const target = checkCurrent();
    try {
      return await readArticle(call, target.organizationSlug, target.id, full);
    } catch (error) {
      if (
        [
          "RESOURCE_NOT_FOUND",
          "organization:error.cannotAccess",
          "MCP_READ_NOT_ALLOWED",
        ].includes(error.code)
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
      throw new Error("当前连接为只读，请在插件设置中选择创作授权。");
  };
  const show = (kind, fields) => ({ kind, userId, ...fields });
  function propose(tool, input, preview) {
    checkWritable();
    if (state.pending?.attempted && !state.pending.receipt)
      throw new Error("上一次保存结果待核对，请先从当前稿件页重试原操作。");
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
      const { organizations, defaultSlug } = await workspaceProfile(
        call,
        identity,
      );
      const offset = args.offset ?? 0;
      return show("workspaces", {
        items: organizations.slice(offset, offset + 20),
        nextOffset: offset + 20 < organizations.length ? offset + 20 : null,
        defaultSlug,
      });
    }
    case "task_overview": {
      const target =
        current &&
        articleLocation(await readCurrent(false), current.organizationSlug);
      const pending = state.pending;
      return show("overview", {
        article: target,
        candidate: JSON.parse(localStorage.getItem(candidateKey) || "null"),
        pending:
          pending && !pending.receipt
            ? {
                proposalId: pending.id,
                attempted: pending.attempted,
                ...pending.preview,
              }
            : null,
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
      if (args.userId !== userId) throw new Error("账号已切换，请重新搜索。");
      if (state.pending && !state.pending.receipt)
        throw new Error(
          "当前稿件还有待确认的预览，请先保存或关闭预览，再切换稿件。",
        );
      const article = await readArticle(
        call,
        required(space, "organizationSlug"),
        required(args.documentId, "documentId"),
        false,
      );
      state.article = articleLocation(article, space);
      const candidate = JSON.parse(
        localStorage.getItem(candidateKey) || "null",
      );
      if (candidate?.id === article.id && candidate.organizationSlug === space)
        localStorage.removeItem(candidateKey);
      delete state.pending;
      persist();
      return show("bound", { article: state.article });
    }
    case "current_article": {
      const article = await readCurrent(true);
      return show("article", {
        article: articleLocation(article, current.organizationSlug),
        markdown: article.markdown,
        editable: article.markdownRoundTrips === true,
      });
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
        : "内容收件箱";
      return propose("create_document", input, {
        label: "创建并绑定新稿",
        organizationSlug: space,
        title: name,
        destination,
        text: markdown,
      });
    }
    case "propose_revision": {
      checkCurrent(required(args.documentId, "documentId"));
      const article = await readCurrent(true);
      if (article.version !== args.baseRevision)
        throw new Error("DOCUMENT_CONFLICT：请基于最新版本重新生成修改。");
      if (article.markdownRoundTrips !== true)
        throw new Error("原稿的格式尚未确认可无损写回，请保留原稿并另存新稿。");
      const markdown = required(args.markdown, "markdown", 100000);
      if (markdown === article.markdown) throw new Error("稿件内容没有变化。");
      return propose(
        "update_document",
        {
          organizationSlug: current.organizationSlug,
          documentId: article.id,
          baseRevision: article.version,
          markdown,
        },
        {
          label: "采用修改",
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
        destination: target?.name || "我的素材库",
      };
      if (args.materialId) {
        if (!target) throw new Error("请选择要关联素材的文章。");
        const { resource } = await call("get_reference_material", {
          organizationSlug: space,
          materialId: args.materialId,
        });
        return propose(
          "attach_reference_material",
          { ...input, materialId: resource.id },
          {
            ...preview,
            label: "关联已有素材",
            title: resource.title || resource.kind,
            text: resource.text || resource.sourceUrl,
          },
        );
      }
      const sourceUrl = args.sourceUrl;
      if (
        sourceUrl &&
        !["https:", "http:"].includes(new URL(sourceUrl).protocol)
      )
        throw new Error("请输入 HTTP(S) 来源网址。");
      if (!sourceUrl && !args.text) throw new Error("请提供摘录或链接。");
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
          label: target ? "保存并关联素材" : "收藏素材",
          title: args.title,
          text: args.text,
          sourceUrl,
        },
      );
    }
    case "dismiss_preview": {
      if (state.pending?.id !== args.proposalId)
        throw new Error("此预览已失效。");
      delete state.pending;
      persist();
      return show("overview", { article: current });
    }
    case "confirm_save": {
      checkWritable();
      const p = state.pending;
      if (!p || p.id !== args.proposalId)
        throw new Error("此预览已失效，请打开最新预览。");
      if (p.receipt) return p.receipt;
      if (Date.now() - p.time >= replayWindow) {
        delete state.pending;
        persist();
        throw new Error(
          "预览已过期，请先在 MuseCanto 核对结果，再发起新的操作。",
        );
      }
      if (p.boundId !== (current?.id ?? null))
        throw new Error("稿件已切换，请重新预览。");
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
      if (["create_document", "update_document"].includes(p.tool))
        state.article = articleLocation(
          result.resource,
          p.input.organizationSlug,
        );
      p.receipt = show("saved", {
        article: state.article,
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
      throw new Error("未知的 MuseCanto 操作。");
  }
}

cindy.onHostMessage(async (msg) => {
  if (msg.type !== "tool-call") return;
  const session = msg.args?.session_context?.session_id;
  let result;
  try {
    if (!session && !["article_picker", "remember_article"].includes(msg.tool))
      throw new Error("请先发送第一条消息，再打开当前任务的稿件。");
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
      content: [
        { type: "text", text: error.message || "MuseCanto 操作失败。" },
      ],
    };
  }
  await cindy.send({
    type: "tool-result",
    callId: msg.callId,
    ok: true,
    result,
  });
});
