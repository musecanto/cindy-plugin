import { ArrowUpRight, Feather, KeyRound, LoaderCircle } from "lucide-react";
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

export function AccountGate({ state, connect, check, busy, error }) {
  const expired = state === "expired";
  return (
    <section className="account-gate" aria-labelledby="account-gate-title" aria-busy={busy}>
      <div className="account-gate-mark" aria-hidden="true">
        {connect ? <img src="icon.png" alt="" width="56" height="56" /> : <Feather />}
      </div>
      <h1 id="account-gate-title">
        {expired ? t("Reconnect to MuseCanto") : t("Connect to MuseCanto")}
      </h1>
      <p>
        {connect
          ? expired
            ? t("Your authorization expired. Reconnect to open your writing desk.")
            : t("Connect your musecanto.com account to open your articles, references and bookshelf in Cindy.")
          : t("Open MuseCanto from Cindy’s sidebar to connect your account, then return here.")}
      </p>
      {connect ? (
        <div className="account-gate-actions">
          <Button onClick={() => connect(false)} disabled={busy}>
            <KeyRound />
            {t("Connect read-only")}
          </Button>
          <Button variant="outline" onClick={() => connect(true)} disabled={busy}>
            {t("Connect with writing access")}
            <ArrowUpRight />
          </Button>
        </div>
      ) : (
        <Button variant="outline" size="sm" onClick={check} disabled={busy}>
          {t("Check connection")}
        </Button>
      )}
      {busy && connect && (
        <div className="account-gate-feedback" role="status">
          <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          {t("Waiting for authorization in your browser…")}
        </div>
      )}
      {error && (
        <p className="account-gate-feedback" role={error.cancelled ? "status" : "alert"}>
          {error.cancelled
            ? t("Connection cancelled. You can try again here.")
            : t("Could not connect your account. Try again.")}
        </p>
      )}
      {connect && <MuseCantoWebsiteLink />}
    </section>
  );
}
