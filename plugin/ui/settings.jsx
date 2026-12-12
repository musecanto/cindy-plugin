import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Building2,
  ChevronDown,
  KeyRound,
  ShieldCheck,
  Unplug,
  UsersRound,
  PenLine,
  RefreshCw,
  UserPlus,
} from "lucide-react";
import { Button } from "./components/button";
import { Notice, Choice, IconButton, Receipt, useRequest } from "./common";
import { askRuntime, hostLocale } from "./bridge";
import { t, locale } from "../../i18n/runtime.js";

async function change(path, method, body) {
  const response = await fetch("/oauth/account/" + path, {
    method,
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (response.status === 204) return;
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false)
    throw new Error(result.detail || result.error || t("The account operation failed. Try again."));
  return result;
}
const setDefault = (accountId) => change("default", "POST", { accountId });
function Settings() {
  const op = useRequest();
  const [accounts, setAccounts] = useState();
  const [profile, setProfile] = useState();
  const [selected, setSelected] = useState("");
  const [removing, setRemoving] = useState();
  const [saved, setSaved] = useState(false);
  const [expanded, setExpanded] = useState(false);
  function refresh(action) {
    op.run(async () => {
      setSaved(false);
      setRemoving(null);
      if (action) await action();
      const response = await fetch("/oauth");
      if (!response.ok)
        throw new Error(t("Could not load the account list. Refresh to try again."));
      const list = (await response.json()).find((entry) => entry.key === "account")?.accounts || [];
      setAccounts(list);
      setProfile(null);
      const current = list.find((a) => a.isDefault && a.status === "connected");
      setExpanded(!current);
      if (!current) return;
      const result = await askRuntime("musecanto.settings", {
        type: "profile",
        accountId: current.id,
      });
      if (result.user.name)
        localStorage.setItem("musecanto.account-name." + current.id, result.user.name);
      const preferred = localStorage.getItem("musecanto.workspace." + result.user.id);
      setSelected(result.organizations.some((o) => o.slug === preferred) ? preferred : "");
      setProfile(result);
    });
  }
  useEffect(() => refresh(), []);
  function connect(write) {
    refresh(async () => {
      const scopes = ["offline_access", "mcp:read"];
      if (write) scopes.push("mcp:write");
      const result = await change("connect", "POST", { scopes });
      if (result?.account?.id && !result.account.isDefault) await setDefault(result.account.id);
    });
  }
  const orgs = profile?.organizations || [];
  const automatic = orgs.find((o) => o.isPersonal) || (orgs.length === 1 ? orgs[0] : null);
  const autoKey = "_" + orgs.map((o) => o.slug).join("_");
  function choose(value) {
    const key = "musecanto.workspace." + profile.user.id;
    if (value === autoKey) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    setSelected(value === autoKey ? "" : value);
    setSaved(true);
  }
  return (
    <main className="settings compact" aria-busy={op.busy}>
      <header className="compact-head">
        <h1>
          <UsersRound />
          {t("Account and workspace")}
        </h1>
        <IconButton label={t("Refresh")} disabled={op.busy} onClick={() => refresh()}>
          <RefreshCw />
        </IconButton>
      </header>
      <Notice
        {...op}
        initial={!accounts}
        error={op.error && { ...op.error, retry: () => refresh() }}
      />
      <div className="account-group">
        {accounts?.map((a) => {
          const active = a.isDefault && profile;
          const name =
            active?.user?.name ||
            (a.label !== "null" && a.label?.trim()) ||
            localStorage.getItem("musecanto.account-name." + a.id) ||
            (a.isDefault
              ? t("MuseCanto account")
              : t("MuseCanto account · {id}", { id: a.id.slice(-6) }));
          return (
            <section key={a.id} className="account">
              <div className="avatar" data-connected={a.status === "connected"}>
                {Array.from(name)[0]?.toUpperCase()}
              </div>
              <div className="account-info">
                <strong>{name}</strong>
                {a.isDefault && <span>{t("Default account")}</span>}
                <small>
                  <ShieldCheck size={14} />
                  {active
                    ? profile.scopes.includes("mcp:write")
                      ? t("Writing access")
                      : t("Read-only access")
                    : a.status === "expired"
                      ? t("Authorization expired")
                      : t("Connected")}
                </small>
              </div>
              <div className="actions">
                {!a.isDefault && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={op.busy}
                    onClick={() => refresh(() => setDefault(a.id))}
                  >
                    {t("Set as default")}
                  </Button>
                )}
                {removing === a.id ? (
                  <>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={op.busy}
                      onClick={() =>
                        refresh(async () => {
                          await change("accounts/" + encodeURIComponent(a.id), "DELETE");
                          localStorage.removeItem("musecanto.account-name." + a.id);
                        })
                      }
                    >
                      {t("Confirm disconnect on this device")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(null)}>
                      {t("Cancel")}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={op.busy}
                    onClick={() => setRemoving(a.id)}
                  >
                    <Unplug />
                    {t("Disconnect")}
                  </Button>
                )}
              </div>
            </section>
          );
        })}
        {accounts?.length === 0 && <p>{t("No accounts connected")}</p>}
        {profile &&
          (orgs.length ? (
            <div className="preference">
              <label htmlFor="default-workspace">{t("Default workspace")}</label>
              <Choice
                id="default-workspace"
                label={t("Default workspace")}
                value={selected || autoKey}
                choose={choose}
                disabled={op.busy}
                icon={Building2}
                options={[
                  {
                    value: autoKey,
                    label: automatic
                      ? t("Automatic · {workspace}", { workspace: automatic.name })
                      : t("Automatic"),
                    detail: t("Use your personal or only readable workspace."),
                  },
                  ...orgs.map((o) => ({ value: o.slug, label: o.name, detail: o.slug })),
                ]}
              />
              {saved && (
                <Receipt>
                  {t("Saved. This workspace will be used next time you choose an article.")}
                </Receipt>
              )}
            </div>
          ) : (
            <p>{t("This account has no readable workspaces.")}</p>
          ))}
      </div>
      <div className="account-more">
        <Button
          variant="ghost"
          className="connect"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <UserPlus />
          {accounts?.length ? t("Add another account") : t("Connect a MuseCanto account")}
          <ChevronDown />
        </Button>
        {expanded && (
          <>
            <p className="hint">
              {t(
                "Read-only access lets you browse. Writing access also lets you save changes and references after review.",
              )}
            </p>
            <div className="actions">
              <Button id="read" variant="outline" disabled={op.busy} onClick={() => connect(false)}>
                <KeyRound />
                {t("Connect read-only")}
              </Button>
              <Button id="write" disabled={op.busy} onClick={() => connect(true)}>
                <PenLine />
                {t("Connect with writing access")}
              </Button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
hostLocale().then(() => {
  document.documentElement.lang = locale;
  createRoot(document.getElementById("root")).render(<Settings />);
});
