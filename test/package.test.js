import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { test } from "node:test";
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
  for (const [position, scope] of [
    ["composer.toolbar", "global"],
    ["session.header", "task"],
  ]) {
    const contribution = manifest.mcpApps.host.contributions.find(
      (item) => item.position === position,
    );
    const view = manifest.mcpApps.host.views.find((item) => item.id === contribution.view);
    assert.equal(view.scope, scope);
    assert.ok(ui.resources.some((resource) => resource.uri === view.resourceUri));
  }
  for (const name of ["bind_article", "confirm_save", "read_article"])
    assert.deepEqual(ui.tools[name].visibility, ["app"]);
  const oauth = manifest.network.secrets[0].oauth;
  assert.equal(oauth.clientId, "https://musecanto.com/integrations/cindy-client.json");
  assert.equal(oauth.redirectPort, 43827);
  assert.ok(oauth.pkce);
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

test("all interface strings have a Simplified Chinese translation with the same placeholders", () => {
  const translated = JSON.parse(
    readFileSync(new URL("../i18n/zh-CN.json", import.meta.url), "utf8"),
  );
  const views = readdirSync(new URL("../plugin/ui/", import.meta.url)).filter((name) =>
    /\.jsx?$/.test(name),
  );
  for (const file of ["main.js", ...views.map((name) => "ui/" + name)]) {
    const source = readFileSync(new URL("../plugin/" + file, import.meta.url), "utf8");
    for (const match of source.matchAll(/(?:\bt\(\s*|data-i18n(?:-aria)?=)"([^"\n]+)"/g)) {
      assert.ok(translated[match[1]], file + ": " + match[1]);
    }
  }
  const slots = (value) => Array.from(value.matchAll(/\{\w+\}/g), (match) => match[0]).sort();
  for (const [source, translation] of Object.entries(translated))
    assert.deepEqual(slots(source), slots(translation), source);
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
