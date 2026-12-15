import { t } from "../../i18n/runtime.js";

export async function changeAccount(path, method, body) {
  const response = await fetch("/oauth/account/" + path, {
    method,
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (response.status === 204) return;
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false) {
    const message = result.detail || result.error || t("The account operation failed. Try again.");
    throw Object.assign(new Error(message), { code: result.error });
  }
  return result;
}

export const setDefaultAccount = (accountId) => changeAccount("default", "POST", { accountId });

export async function connectAccount(write) {
  const scopes = ["offline_access", "mcp:read"];
  if (write) scopes.push("mcp:write");
  const result = await changeAccount("connect", "POST", { scopes });
  if (result?.account?.id && !result.account.isDefault) await setDefaultAccount(result.account.id);
}
