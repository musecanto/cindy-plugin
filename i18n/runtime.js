// This file and the locale catalog are embedded in each isolated Cindy surface at build time.
const translations = /* @translations */ {};
let locale = "en";
function setLocale(value) {
  locale = /^(zh(?:-CN|-SG|-Hans(?:-.*)?)?)$/i.test(value || "") ? "zh-CN" : "en";
}
function t(message, values = {}) {
  const text = locale === "zh-CN" ? (translations[message] ?? message) : message;
  return text.replace(/\{(\w+)\}/g, (token, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : token,
  );
}
function localizePage() {
  document.documentElement.lang = locale;
  for (const node of document.querySelectorAll("[data-i18n]"))
    node.textContent = t(node.dataset.i18n);
  for (const node of document.querySelectorAll("[data-i18n-aria]"))
    node.setAttribute("aria-label", t(node.dataset.i18nAria));
}
