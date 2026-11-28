/* @include-i18n */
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
    throw new Error(result.detail || result.error || t("The account operation failed. Try again."));
  return result;
}
async function readProfile(accountId) {
  const wake = await fetch("/wake");
  if (!wake.ok) throw new Error(t("Could not start the plugin. Refresh to try again."));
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
        () => reject(new Error(t("Loading the account took too long. Refresh to try again."))),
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
  if (!response.ok) throw new Error(t("Could not load the account list. Refresh to try again."));
  const list = (await response.json()).find((entry) => entry.key === "account")?.accounts || [];
  panel.replaceChildren();
  connections.open = !list.length;
  if (!list.length) {
    element(panel, "p", t("No accounts connected"));
    return;
  }
  let current;
  for (const account of list) {
    const row = element(panel, "div");
    row.className = "account";
    const avatar = element(row, "span");
    avatar.className = "avatar";
    avatar.setAttribute("aria-hidden", "true");
    const info = element(row, "div");
    const actions = element(row, "div");
    actions.className = "actions";
    const label =
      typeof account.label === "string" && account.label !== "null" ? account.label.trim() : "";
    const title = element(
      info,
      "strong",
      label ||
        localStorage.getItem("musecanto.account-name." + account.id) ||
        (account.isDefault
          ? t("MuseCanto account")
          : t("MuseCanto account · {id}", { id: account.id.slice(-6) })),
    );
    avatar.textContent = Array.from(title.textContent.trim())[0]?.toLocaleUpperCase();
    const status = element(
      info,
      "small",
      [
        account.isDefault ? t("Default account") : t("Other account"),
        account.status === "expired" ? t("Authorization expired") : t("Connected"),
      ].join(" · "),
    );
    if (account.isDefault && account.status === "connected")
      current = { account, title, status, avatar };
    if (!account.isDefault)
      addAction(
        actions,
        t("Set as default"),
        () => void run(() => change("/oauth/account/default", "POST", { accountId: account.id })),
      );
    const disconnect = addAction(actions, t("Disconnect"), () => {
      disconnect.hidden = true;
      const confirm = element(actions, "span");
      confirm.className = "actions";
      addAction(
        confirm,
        t("Confirm disconnect on this device"),
        () =>
          void run(async () => {
            await change("/oauth/account/accounts/" + encodeURIComponent(account.id), "DELETE");
            localStorage.removeItem("musecanto.account-name." + account.id);
          }),
      );
      const cancel = addAction(confirm, t("Cancel"), () => {
        confirm.remove();
        disconnect.hidden = false;
        disconnect.focus();
      });
      cancel.focus();
    });
    disconnect.className = "quiet";
  }
  if (!current) {
    connections.open = true;
    return;
  }
  const profile = await readProfile(current.account.id);
  current.title.textContent = profile.user.name || current.title.textContent;
  current.avatar.textContent = Array.from(current.title.textContent.trim())[0]?.toLocaleUpperCase();
  if (profile.user.name)
    localStorage.setItem("musecanto.account-name." + current.account.id, profile.user.name);
  current.status.textContent = t("Default account · {access}", {
    access: profile.scopes.includes("mcp:write") ? t("Writing access") : t("Read-only access"),
  });
  if (!profile.organizations.length) {
    element(workspace, "p", t("This account has no readable workspaces."));
    return;
  }
  const key = "musecanto.workspace." + profile.user.id;
  const preferred = localStorage.getItem(key);
  const automatic =
    profile.organizations.find((org) => org.isPersonal) ??
    (profile.organizations.length === 1 ? profile.organizations[0] : null);
  choiceField(workspace, {
    id: "default-workspace",
    label: t("Default workspace"),
    value: profile.organizations.some((org) => org.slug === preferred) ? preferred : "",
    options: [
      {
        value: "",
        label: automatic
          ? t("Automatic · {workspace}", { workspace: automatic.name })
          : t("Automatic"),
        detail: t("Use your personal or only readable workspace."),
      },
      ...profile.organizations.map((org) => ({
        value: org.slug,
        label: org.name,
        detail: org.slug,
      })),
    ],
    choose(value) {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      notice.dataset.state = "success";
      notice.textContent = t("Saved. This workspace will be used next time you choose an article.");
      return true;
    },
  });
}
async function run(action) {
  if (busy) return;
  busy = true;
  document.querySelector("#controls").disabled = true;
  document.body.setAttribute("aria-busy", "true");
  notice.dataset.state = "loading";
  notice.textContent = action
    ? t("Updating the connection…")
    : t("Loading account and workspaces…");
  try {
    if (action) await action();
    await accounts();
    notice.textContent = "";
  } catch (error) {
    notice.dataset.state = "error";
    notice.textContent = error.message || t("Refresh to try again.");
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
document.querySelector("#read").addEventListener("click", () => void connect(false));
document.querySelector("#write").addEventListener("click", () => void connect(true));
async function initializeSettings() {
  try {
    const { context } = await (await fetch("/app-context")).json();
    setLocale(context?.uiLocale ?? context?.locale);
  } catch {
    /* English is the fallback when host language is unavailable. */
  }
  localizePage();
  await run();
}
void initializeSettings();
