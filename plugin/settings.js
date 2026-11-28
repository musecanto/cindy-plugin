const notice = document.querySelector("#status");
const panel = document.querySelector("#accounts");
const workspace = document.querySelector("#workspace");
const connections = document.querySelector("#connections");
let busy = false;

function element(parent, tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  parent.append(node);
  return node;
}
async function change(path, method, body) {
  const response = await fetch(path, {
    method,
    ...(body && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (response.status === 204) return;
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false)
    throw new Error(result.detail || result.error || "账号操作失败，请重试。");
  return result;
}
async function readProfile(accountId) {
  const wake = await fetch("/wake");
  if (!wake.ok) throw new Error("无法启动插件，请刷新重试。");
  const channel = new BroadcastChannel("musecanto.settings");
  const id = crypto.randomUUID();
  const request = channel.postMessage.bind(channel, {
    type: "profile",
    id,
    accountId,
  });
  let retry, timeout;
  try {
    return await new Promise((resolve, reject) => {
      channel.addEventListener("message", ({ data }) => {
        if (data?.id !== id) return;
        clearInterval(retry);
        if (data.type === "result") {
          if (data.error) reject(new Error(data.error));
          else resolve(data.profile);
        }
      });
      retry = setInterval(request, 450);
      timeout = setTimeout(
        () => reject(new Error("账号信息加载超时，请刷新重试。")),
        30000,
      );
      request();
    });
  } finally {
    clearInterval(retry);
    clearTimeout(timeout);
    channel.close();
  }
}
function addAction(row, text, action) {
  const button = element(row, "button", text);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}
async function accounts() {
  workspace.replaceChildren();
  const response = await fetch("/oauth");
  if (!response.ok) throw new Error("无法读取账号列表，请刷新重试。");
  const list =
    (await response.json()).find((entry) => entry.key === "account")
      ?.accounts || [];
  panel.replaceChildren();
  connections.open = !list.length;
  if (!list.length) {
    element(panel, "p", "尚未连接账号");
    return;
  }
  let current;
  for (const account of list) {
    const row = element(panel, "div");
    row.className = "account";
    const info = element(row, "div");
    const label =
      typeof account.label === "string" && account.label !== "null"
        ? account.label.trim()
        : "";
    const title = element(
      info,
      "strong",
      label ||
        localStorage.getItem("musecanto.account-name." + account.id) ||
        (account.isDefault
          ? "MuseCanto 账号"
          : "MuseCanto 账号 · " + account.id.slice(-6)),
    );
    const status = element(
      info,
      "small",
      [
        account.isDefault ? "默认账号" : "备用账号",
        account.status === "expired" ? "授权已过期" : "已连接",
      ].join(" · "),
    );
    if (account.isDefault && account.status === "connected")
      current = { account, title, status };
    if (!account.isDefault)
      addAction(
        row,
        "设为默认",
        () =>
          void run(() =>
            change("/oauth/account/default", "POST", { accountId: account.id }),
          ),
      );
    const disconnect = addAction(row, "断开", () => {
      disconnect.hidden = true;
      const confirm = element(row, "span");
      confirm.className = "actions";
      addAction(
        confirm,
        "确认断开本机连接",
        () =>
          void run(async () => {
            await change(
              "/oauth/account/accounts/" + encodeURIComponent(account.id),
              "DELETE",
            );
            localStorage.removeItem("musecanto.account-name." + account.id);
          }),
      );
      addAction(confirm, "取消", () => {
        confirm.remove();
        disconnect.hidden = false;
        disconnect.focus();
      });
    });
  }
  if (!current) {
    connections.open = true;
    return;
  }
  const profile = await readProfile(current.account.id);
  current.title.textContent = profile.user.name || current.title.textContent;
  if (profile.user.name)
    localStorage.setItem(
      "musecanto.account-name." + current.account.id,
      profile.user.name,
    );
  current.status.textContent =
    "默认账号 · " +
    (profile.scopes.includes("mcp:write") ? "创作权限" : "只读权限");
  if (!profile.organizations.length) {
    element(workspace, "p", "此账号还没有可读工作区。");
    return;
  }
  const label = element(workspace, "label", "默认工作区");
  const select = element(label, "select");
  select.setAttribute("aria-label", "默认工作区");
  const auto = element(select, "option", "自动（个人或唯一工作区）");
  auto.value = "";
  for (const org of profile.organizations)
    element(select, "option", org.name + " · " + org.slug).value = org.slug;
  const key = "musecanto.workspace." + profile.user.id;
  select.value = profile.defaultSlug || "";
  select.addEventListener("change", () => {
    if (select.value) localStorage.setItem(key, select.value);
    else localStorage.removeItem(key);
    notice.textContent = "已保存，将用于下次选稿。";
  });
}
async function run(action) {
  if (busy) return;
  busy = true;
  document.querySelector("#controls").disabled = true;
  document.body.setAttribute("aria-busy", "true");
  notice.textContent = action ? "正在处理账号连接…" : "正在读取账号与工作区…";
  try {
    if (action) await action();
    await accounts();
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message || "请刷新后重试。";
  } finally {
    busy = false;
    document.querySelector("#controls").disabled = false;
    document.body.removeAttribute("aria-busy");
  }
}
function connect(write) {
  const scopes = ["offline_access", "mcp:read"];
  if (write) scopes.push("mcp:write");
  return run(async () => {
    const result = await change("/oauth/account/connect", "POST", { scopes });
    if (result?.account?.id && !result.account.isDefault)
      await change("/oauth/account/default", "POST", {
        accountId: result.account.id,
      });
  });
}
document.querySelector("#refresh").addEventListener("click", () => void run());
document
  .querySelector("#read")
  .addEventListener("click", () => void connect(false));
document
  .querySelector("#write")
  .addEventListener("click", () => void connect(true));
void run();
