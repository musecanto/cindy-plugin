import { setLocale, t } from "../../i18n/runtime.js";

export async function hostLocale() {
  try {
    const { context } = await (await fetch("/app-context")).json();
    setLocale(context?.uiLocale ?? context?.locale);
  } catch {
    setLocale("en");
  }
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
        if (data.error) reject(Object.assign(new Error(data.error), { resetDesk: data.resetDesk }));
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
