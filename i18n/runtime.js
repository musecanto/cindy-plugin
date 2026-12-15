// This file and the locale catalog are embedded in each isolated Cindy surface at build time.
const translations = /* @translations */ {};
let locale = "en";
function setLocale(value) {
  locale = /^(zh(?:-CN|-SG|-Hans(?:-.*)?)?)$/i.test(value || "") ? "zh-CN" : "en";
}
function setHostLocale(context) {
  setLocale(context?.uiLocale ?? context?.locale);
}
function t(message, values = {}) {
  const text = locale === "zh-CN" ? (translations[message] ?? message) : message;
  return text.replace(/\{(\w+)\}/g, (token, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : token,
  );
}
const englishPlurals = new Intl.PluralRules("en");
function plural(count, one, other) {
  const message = englishPlurals.select(count) === "one" ? one : other;
  return t(message, { count: count.toLocaleString(locale) });
}
// Keep the original label in tool results for older clients. Open previews and
// receipts can render the action again without translating titles or content.
function actionLabel({ action, label }) {
  switch (action) {
    case "create": return t("Create article");
    case "createAndUse": return t("Create and use article");
    case "revise": return t("Apply changes");
    case "attach": return t("Attach existing reference");
    case "saveAndAttach": return t("Save and attach reference");
    case "save": return t("Save reference");
    default: return label;
  }
}
function destinationLabel({ defaultDestination, destination }) {
  if (defaultDestination === "inbox") return t("Content inbox");
  if (defaultDestination === "references") return t("My references");
  return destination;
}
