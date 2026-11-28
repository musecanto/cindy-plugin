const notice = document.querySelector("#status");
async function accounts() {
  const response = await fetch("/oauth");
  if (!response.ok) throw new Error("无法读取账号列表");
  const list = await response.json();
  const panel = document.querySelector("#accounts");
  panel.replaceChildren();
  for (const account of list.find((entry) => entry.key === "account")
    ?.accounts || []) {
    const row = document.createElement("div");
    row.textContent =
      account.label +
      (account.isDefault ? " · 当前账号" : "") +
      (account.status === "expired" ? " · 需重连" : "");
    panel.append(row);
    function action(label, path, options) {
      const button = document.createElement("button");
      button.textContent = label;
      button.addEventListener("click", () =>
        run(async () => {
          const res = await fetch(path, options);
          if (!res.ok) throw new Error("账号操作失败");
        }),
      );
      row.append(button);
    }
    if (!account.isDefault)
      action("设为当前账号", "/oauth/account/default", {
        method: "POST",
        body: JSON.stringify({ accountId: account.id }),
      });
    action(
      "断开本机连接",
      "/oauth/account/accounts/" + encodeURIComponent(account.id),
      { method: "DELETE" },
    );
  }
}
async function run(action) {
  notice.textContent = "正在处理…";
  document
    .querySelectorAll("button")
    .forEach((button) => (button.disabled = true));
  try {
    await action();
    await accounts();
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    document
      .querySelectorAll("button")
      .forEach((button) => (button.disabled = false));
  }
}
function connect(write) {
  return run(async () => {
    const scopes = ["offline_access", "mcp:read"];
    if (write) scopes.push("mcp:write");
    const response = await fetch("/oauth/account/connect", {
      method: "POST",
      body: JSON.stringify({ scopes }),
    });
    const result = await response.json();
    if (!response.ok || !result.ok)
      throw new Error(result.detail || result.error || "授权失败，请重试。");
  });
}
document.querySelector("#read").addEventListener("click", () => connect(false));
document.querySelector("#write").addEventListener("click", () => connect(true));
accounts().catch((error) => {
  notice.textContent = error.message;
});
