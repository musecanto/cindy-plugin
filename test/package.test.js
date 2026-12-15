import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { transformSync } from "esbuild";
import { fixture } from "./fixture.js";

const base = new URL("../dist/plugin/", import.meta.url);
const read = (name) => readFileSync(new URL(name, base), "utf8");
const manifest = JSON.parse(read("ghost.json"));

test("the installed package contains every declared entry, view, locale and guide", () => {
  const ui = manifest.mcpApps.ui;
  const paths = [
    manifest.entry,
    manifest.settingsHtml,
    manifest.mainView.html,
    manifest.mainView.navIcon,
    "theme.css",
    "desk.js",
    "settings.js",
    manifest.icon,
    ...Object.values(manifest.locales),
    ...Object.values(manifest.readme),
    ...ui.resources.map((view) => view.file),
  ];
  for (const path of paths) assert.ok(existsSync(new URL(path, base)), path);
  for (const [id, position, scope] of [
    ["start-browse", "composer.toolbar", "global"],
    ["browse", "composer.toolbar", "task"],
    ["current", "session.header", "task"],
  ]) {
    const contribution = manifest.mcpApps.host.contributions.find((item) => item.id === id);
    assert.equal(contribution.position, position);
    if (position === "composer.toolbar") {
      assert.equal(contribution.presentation, "popover");
      assert.equal(contribution.title, "✎ MuseCanto");
    }
    const view = manifest.mcpApps.host.views.find((item) => item.id === contribution.view);
    assert.equal(view.scope, scope);
    assert.ok(ui.resources.some((resource) => resource.uri === view.resourceUri));
  }
  const completion = manifest.mcpApps.host.contributions.find((item) => item.position === "composer.completion");
  assert.equal(completion.trigger, "@");
  assert.equal(completion.tool, "complete_articles");
  assert.equal(ui.tools.complete_articles.resourceUri, undefined);
  for (const name of ["bind_article", "confirm_save", "read_article", "complete_articles", "prefer_article"])
    assert.deepEqual(ui.tools[name].visibility, ["app"]);
  assert.deepEqual(manifest.mcpApps.host.capabilities, ["draft"]);
  assert.deepEqual(ui.tools.resolve_article.visibility, ["model"]);
  const oauth = manifest.network.secrets[0].oauth;
  assert.equal(oauth.clientId, "https://musecanto.com/integrations/cindy-client.json");
  assert.equal(oauth.redirectPort, 43827);
  assert.ok(oauth.pkce);
});

test("one usable picker per composer before and after the first message", async () => {
  const { views, contributions } = manifest.mcpApps.host;
  const buttons = contributions.filter((item) => item.position === "composer.toolbar");
  assert.equal(manifest.launch, "resident");
  const interests = (sessionId) => buttons.map(({ id }) => ({ id, sessionId }));
  const visible = (sessionId, controls) =>
    buttons.filter((button) => {
      const last = controls.findLast((c) => c.sessionId === sessionId && c.id === button.id);
      return last?.visible ?? button.visible ?? true;
    }).map((button) => views.find((v) => v.id === button.view).scope);
  assert.deepEqual(visible(null, []), ["global"]);
  const f = fixture([...interests(null), ...interests("existing")]);
  await new Promise(setImmediate);
  assert.deepEqual(visible(null, f.controls), ["global"]);
  assert.deepEqual(visible("existing", f.controls), ["task"]);
  await f.updateConsumers([...interests("new"), { id: "current", sessionId: "new" }]);
  assert.deepEqual(visible("new", f.controls), ["task"]);
  await f.updateConsumers([{ id: "start-browse", sessionId: "partial" }]);
  assert.deepEqual(visible("partial", f.controls), ["global"]);
  assert.ok(f.controls.every((c) => c.id !== "current"));
  assert.equal(f.storage.size, 0);
  assert.equal(f.writes.length, 0);
});

test("live toolbar changes take precedence over a late startup snapshot", async () => {
  const f = fixture([{ id: "browse", sessionId: "old" }]);
  await f.updateConsumers([{ id: "start-browse", sessionId: null }]);
  await new Promise(setImmediate);
  assert.deepEqual(f.controls, [{ id: "start-browse", sessionId: null, visible: true }]);
});

function keys(value, path = "") {
  if (typeof value === "string") return [path];
  return Object.entries(value)
    .flatMap(([key, child]) => keys(child, path + "/" + key))
    .sort();
}

test("manifest translations follow the English schema and cover every tool", () => {
  const english = JSON.parse(read(manifest.locales.en));
  const chinese = JSON.parse(read(manifest.locales["zh-CN"]));
  assert.deepEqual(keys(english), keys(chinese));
  assert.deepEqual(
    Object.keys(english.tools).sort(),
    manifest.tools.map((tool) => tool.name).sort(),
  );
  for (const tool of manifest.tools)
    assert.equal(english.tools[tool.name].description, tool.description);
});

test("interface messages have matching translations and no unused entries", () => {
  const translated = JSON.parse(
    readFileSync(new URL("../i18n/zh-CN.json", import.meta.url), "utf8"),
  );
  const used = new Set();
  const views = readdirSync(new URL("../plugin/ui/", import.meta.url), { recursive: true })
    .filter((name) => /\.[jt]sx?$/.test(name));
  for (const file of ["i18n/runtime.js", "plugin/main.js", ...views.map((name) => "plugin/ui/" + name)]) {
    const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
    const check = (message) => {
      assert.ok(translated[message]?.trim(), file + ": " + message);
      used.add(message);
    };
    for (const match of source.matchAll(/\bt\(\s*"([^"\n]+)"/g)) check(match[1]);
    for (const match of source.matchAll(/\bplural\([^,]+,\s*"([^"]+)",\s*"([^"]+)"/g)) {
      check(match[1]);
      check(match[2]);
    }
  }
  assert.deepEqual(Object.keys(translated).filter((key) => !used.has(key)), []);
  const slots = (value) => Array.from(value.matchAll(/\{\w+\}/g), (match) => match[0]).sort();
  for (const [source, translation] of Object.entries(translated))
    assert.deepEqual(slots(source), slots(translation), source);
});

test("JSX text and accessible names use translated messages", () => {
  const base = new URL("../plugin/ui/", import.meta.url);
  const literals = new Set(["MuseCanto", "Ctrl K", "@mc", "Aa"]);
  for (const file of readdirSync(base, { recursive: true }).filter((name) => /\.[jt]sx$/.test(name))) {
    // Normalize JSX children and literal attributes to props before inspecting them.
    const source = readFileSync(new URL(file, base), "utf8");
    const { code } = transformSync(source, { loader: "tsx", jsx: "automatic", charset: "utf8" });
    const props = /(?:\bchildren|\btitle|\balt|\bplaceholder|"aria-label"|\blabel):\s*(?:\[\s*)?"([^"\n]+)"/g;
    for (const [, text] of code.matchAll(props)) {
      if (/\p{L}/u.test(text)) assert.ok(literals.has(text.trim()), file + ": " + text);
    }
  }
});

test("tool errors follow the host language with an English fallback", async () => {
  const f = fixture();
  const english = (await f.call("current_article", {}, "")).content[0].text;
  assert.match(english, /Send the first message/);
  f.options.locale = "zh-Hans";
  f.boot();
  assert.match((await f.call("current_article", {}, "")).content[0].text, /发送|消息/);
  f.options.locale = "fr";
  f.boot();
  assert.equal((await f.call("current_article", {}, "")).content[0].text, english);
});

test("live language changes override initial context and signal pages without account data", async () => {
  const f = fixture();
  const error = async () => (await f.call("current_article", {}, "")).content[0].text;
  await f.updateContext({ uiLocale: "zh-CN", locale: "en", organization: { id: "private" } });
  assert.match(await error(), /消息/);
  assert.deepEqual(f.localeEvents, [{ type: "locale-changed" }]);
  await f.updateContext({ uiLocale: "fr", locale: "zh-CN" });
  assert.match(await error(), /Send the first message/);
  await f.updateContext({ locale: "zh-CN" });
  assert.match(await error(), /消息/);
  await f.updateContext({});
  assert.match(await error(), /Send the first message/);
  assert.equal(f.writes.length, 0);
});
