import { ArrowUpRight, BookOpen, Feather, LoaderCircle, PenLine, ShieldCheck } from "lucide-react";
import { Button } from "./components/button";
import { t } from "../../i18n/runtime.js";

export function MuseCantoWebsiteLink() {
  return (
    <a className="musecanto-website" href="https://musecanto.com/">
      {t("MuseCanto website")}
      <ArrowUpRight size={14} aria-hidden="true" />
    </a>
  );
}

function AccessOption({ icon: Icon, title, description, primary, onClick, busy }) {
  const id = primary ? "account-read" : "account-write";
  return (
    <Button
      className="account-access"
      variant="outline"
      data-primary={primary || undefined}
      aria-labelledby={id}
      aria-describedby={id + "-description"}
      disabled={busy}
      onClick={onClick}
    >
      <span className="account-access-icon" aria-hidden="true"><Icon /></span>
      <span className="account-access-copy">
        <strong id={id}>{title}</strong>
        <span id={id + "-description"}>{description}</span>
      </span>
      <ArrowUpRight className="account-access-arrow" aria-hidden="true" />
    </Button>
  );
}

export function AccountGate({ state, connect, check, busy, error }) {
  const expired = state === "expired";
  const title = expired ? t("Reconnect to MuseCanto") : t("Connect to MuseCanto");
  if (!connect) {
    return (
      <section className="account-gate" aria-labelledby="account-gate-title" aria-busy={busy}>
        <div className="account-gate-mark" aria-hidden="true"><Feather /></div>
        <h1 id="account-gate-title">{title}</h1>
        <p>{t("Open MuseCanto from Cindy’s sidebar to connect your account, then return here.")}</p>
        <Button variant="outline" size="sm" onClick={check} disabled={busy}>
          {t("Check connection")}
        </Button>
      </section>
    );
  }

  return (
    <section className="account-gate account-gate-desk" aria-labelledby="account-gate-title">
      <header className="account-gate-intro">
        <div className="account-gate-mark"><img src="icon.png" alt="" width="52" height="52" /></div>
        <div>
          <h1 id="account-gate-title">{title}</h1>
          <p>{expired
            ? t("Your authorization expired. Reconnect to open your writing desk.")
            : t("Choose access for your musecanto.com account.")}</p>
        </div>
      </header>
      <div className="account-gate-actions" aria-busy={busy}>
        <AccessOption
          icon={BookOpen}
          title={t("Connect read-only")}
          description={t("Browse articles, references, and books.")}
          primary busy={busy} onClick={() => connect(false)}
        />
        <AccessOption
          icon={PenLine}
          title={t("Connect with writing access")}
          description={t("Also save reviewed edits and sync reading progress.")}
          busy={busy} onClick={() => connect(true)}
        />
      </div>
      {error && (
        <p className="account-gate-feedback" role={error.cancelled ? "status" : "alert"}>
          {error.cancelled
            ? t("Connection cancelled. You can try again here.")
            : t("Could not connect your account. Try again.")}
        </p>
      )}
      <footer className="account-gate-footer">
        <div className="account-gate-browser" role="status">
          {busy ? (
            <><LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              {t("Waiting for authorization in your browser…")}</>
          ) : (
            <><ShieldCheck aria-hidden="true" />{t("Authorize in your browser")}</>
          )}
        </div>
        <MuseCantoWebsiteLink />
      </footer>
    </section>
  );
}
