import { locale, setHostLocale, t } from "../../i18n/runtime.js";

// One subscription per page. Render into the same React root to retain open views and edits.
export function watchHostLocale(render) {
  const channel = new BroadcastChannel("musecanto.locale");
  let revision = 0;
  let rendered;
  async function refresh() {
    const request = ++revision;
    let context;
    try {
      const response = await fetch("/app-context", { cache: "no-store" });
      if (response.ok) context = (await response.json()).context;
    } catch {
      // A missing context uses English.
    }
    if (request !== revision) return;
    setHostLocale(context);
    if (rendered === locale) return;
    rendered = locale;
    document.documentElement.lang = locale;
    render();
  }
  channel.onmessage = ({ data }) => {
    if (data?.type === "locale-changed") refresh();
  };
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) channel.close();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) refresh();
  });
  refresh();
}

export async function askRuntime(channelName, payload) {
  const wake = await fetch("/wake");
  if (!wake.ok) throw new Error(t("Could not start the plugin. Refresh to try again."));
  const channel = new BroadcastChannel(channelName);
  const id = crypto.randomUUID();
  const send = () => channel.postMessage({ ...payload, id });
  let retry, timeout;
  try {
    return await new Promise((resolve, reject) => {
      channel.onmessage = ({ data }) => {
        if (data?.id !== id) return;
        clearInterval(retry);
        if (data.type !== "result") return;
        if (data.error) reject(Object.assign(new Error(data.error), {
          resetDesk: data.resetDesk,
          accountSetup: data.accountSetup,
        }));
        else resolve(data.result ?? data.profile);
      };
      retry = setInterval(send, 450);
      timeout = setTimeout(() => reject(new Error(t("The request timed out. Try again."))), 120000);
      send();
    });
  } finally {
    clearInterval(retry);
    clearTimeout(timeout);
    channel.close();
  }
}
