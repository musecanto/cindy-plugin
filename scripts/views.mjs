import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");
const manifest = JSON.parse(read("plugin/ghost.json"));
// Keep the desk and the sandboxed article view on the same trusted image origin.
const article = manifest.mcpApps.ui.resources.find((view) => view.uri === "ui://musecanto/article");
const [assetOrigin] = article.csp.resourceDomains;
if (article.csp.resourceDomains.length !== 1 || !manifest.network.hosts.some((host) => assetOrigin === "https://" + host))
  throw new Error("The article view needs one HTTPS asset origin listed in network.hosts.");
const stage = "dist/plugin/";
mkdirSync(stage + "ui");
const css = execFileSync(
  process.execPath,
  ["node_modules/@tailwindcss/cli/dist/index.mjs", "-i", "plugin/ui/theme.css", "--minify"],
  { encoding: "utf8" },
);
writeFileSync(stage + "theme.css", css);
const libs = new Set();
for (const name of ["desk", "settings", "card"]) {
  const card = name === "card";
  const { outputFiles, metafile } = await build({
    entryPoints: ["plugin/ui/" + name + ".jsx"],
    bundle: true,
    write: false,
    metafile: true,
    minify: true,
    target: "chrome120",
    jsx: "automatic",
    format: card ? "esm" : "iife",
    external: ["@modelcontextprotocol/ext-apps"],
    legalComments: "inline",
    define: {
      __VERSION__: JSON.stringify(manifest.version),
      __ARTICLE_ASSET_ORIGIN__: JSON.stringify(assetOrigin),
    },
    plugins: [
      {
        name: "locale",
        setup(builder) {
          builder.onLoad({ filter: /i18n[\\/]runtime\.js$/ }, () => ({
            contents:
              read("i18n/runtime.js").replace("/* @translations */ {}", () =>
                read("i18n/zh-CN.json"),
              ) + "\nexport { t, plural, actionLabel, destinationLabel, setHostLocale, locale };",
          }));
        },
      },
    ],
  });
  for (const path of Object.keys(metafile.inputs)) {
    const lib = path.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/);
    if (lib) libs.add(lib[0]);
  }
  const js = outputFiles[0].text;
  if (!card) writeFileSync(stage + name + ".js", js);
  const style = card ? "<style>" + css + "</style>" : '<link rel="stylesheet" href="theme.css">';
  const script = card
    ? '<script type="module">' + js + "</script>"
    : '<script src="' + name + '.js"></script>';
  writeFileSync(
    stage + (card ? "ui/page.html" : name + ".html"),
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MuseCanto</title>' +
      style +
      '</head><body><div id="root"></div>' +
      script +
      "</body></html>",
  );
}
const notices = [read("plugin/ui/components/LICENSE")];
for (const lib of [...libs].sort()) {
  const license = readdirSync(lib).find((name) => /^licen[cs]e(\.|$)/i.test(name));
  if (license) notices.push(lib.slice(13) + "\n" + read(lib + "/" + license));
}
writeFileSync(stage + "THIRD_PARTY_NOTICES.txt", notices.join("\n\n"));
