import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { zipSync, strToU8 } from "fflate";
import { openPlugin } from "./host.js";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

async function fits(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

function epubFixture() {
  const text = "<p>Along the river the pine trees shook.</p>".repeat(90);
  const files = {
    mimetype: "application/epub+zip",
    "META-INF/container.xml":
      '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
    "OPS/book.opf":
      '<package><metadata><title>Summer on the lake · A long title for narrow windows</title><creator>Writer</creator></metadata><manifest><item id="toc" properties="nav" href="nav.xhtml"/><item id="a" href="pages/a.xhtml"/><item id="b" href="pages/b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
    "OPS/nav.xhtml":
      '<html><body><nav role="doc-toc"><ol><li><a href="pages/a.xhtml">Opening</a></li><li><a href="pages/b.xhtml#start">The lake</a></li></ol></nav></body></html>',
    "OPS/pages/a.xhtml":
      '<html><body><script>window.unsafe=1</script><img src="https://example.invalid/tracking.png"/><a href="javascript:void(0)">unsafe</a><a href="../pages/b.xhtml#start">Next chapter</a></body></html>',
    "OPS/pages/b.xhtml":
      '<html><body><h1 id="start" onclick="window.unsafe=1">The lake</h1>' +
      text +
      "</body></html>",
  };
  return Buffer.from(
    zipSync(
      Object.fromEntries(Object.entries(files).map(([name, value]) => [name, strToU8(value)])),
      { level: 0 },
    ),
  );
}
async function openReference(page, options = {}) {
  await page.evaluate(({ epub, options }) => Object.assign(window.demo, { epub, ...options }), {
    epub: epubFixture().toString("base64"),
    options,
  });
  await page.getByRole("tab").last().click();
  await page.locator(".epub-card").click();
  await page.locator(".typeset").waitFor();
}
test("legacy journals require a merge and retry interrupted writes after reopening", async (t) => {
  const p = await openPlugin(browser, { surface: "desk", width: 1240 });
  t.after(() => p.close());
  await p.evaluate(() => {
    const key = "musecanto.reference." + JSON.stringify(["author", "personal", "epub"]);
    const position = { index: 1, ratio: 0, percent: 10, chapter: "The lake" };
    const note = {
      index: 1,
      ratio: 0,
      percent: 10,
      title: "The lake",
      start: 8,
      quote: "Along",
      comment: "from local",
      id: "local",
    };
    localStorage.setItem(key, JSON.stringify({ ...position, marks: [], journal: true }));
    localStorage.setItem(key + ".notes", JSON.stringify([note]));
    sessionStorage.setItem(
      "cloud:personal:epub",
      JSON.stringify({
        revision: 2,
        marks: [],
        position,
        notes: [{ ...note, id: "web", start: 14, quote: "the", comment: "from web" }],
      }),
    );
  });
  await openReference(p);
  await p.getByText("from local").waitFor();
  assert.equal(
    await p.evaluate(() => demo.calls.filter((c) => c.name === "save_reading").length),
    0,
  );
  assert.equal(
    await p.evaluate(() => getComputedStyle(document.body).backgroundColor),
    "rgba(0, 0, 0, 0)",
  );
  await p.getByLabel("Merge local records").click();
  await p.getByText("from web").waitFor();
  await p.locator(".reading-sync.synced").waitFor();
  assert.equal(await p.locator("mark[data-note]").count(), 2);
  await p.evaluate(() => (demo.syncError = true));
  await p.getByLabel("Edit note").first().click();
  await p.getByLabel("Your thoughts").fill("unsent changes");
  await p.getByText("Save note").click();
  await p.locator(".reading-sync.offline").waitFor();
  await p.reload();
  await openReference(p);
  await p.getByText("unsent changes").waitFor();
  await p.locator(".reading-sync.synced").waitFor();
  const remote = await p.evaluate(() => JSON.parse(sessionStorage.getItem("cloud:personal:epub")));
  assert.deepEqual(
    remote.notes.map((n) => n.comment),
    ["unsent changes", "from web"],
  );
  await p.evaluate(() => {
    const key = "cloud:personal:epub";
    const cloud = JSON.parse(sessionStorage.getItem(key));
    cloud.revision++;
    cloud.notes.shift();
    sessionStorage.setItem(key, JSON.stringify(cloud));
    window.dispatchEvent(new Event("focus"));
  });
  await p.getByText("unsent changes").waitFor({ state: "detached" });
  assert.equal(await p.locator("mark[data-note]").count(), 1);
});
test("EPUB cards open directly, sanitize markup and restore progress and bookmarks", async (t) => {
  const page = await openPlugin(browser, { surface: "desk", width: 320, theme: "dark" });
  t.after(() => page.close());
  await openReference(page);
  assert.equal(await page.locator("input[type=file],.shelf-open").count(), 0);
  assert.equal(await page.locator(".typeset script,.typeset img,.typeset [onclick]").count(), 0);
  assert.equal(await page.locator(".typeset a").count(), 1);
  await page.locator(".typeset a").click();
  await page.locator(".typeset h1").click();
  assert.equal(await page.evaluate(() => window.unsafe), undefined);
  await page.locator(".folio-page").evaluate((el) => (el.scrollTop = 960));
  await page.waitForFunction(() => document.querySelector("footer progress").value > 5);
  await page.getByLabel("Add bookmark").click();
  await fits(page);
  await page.reload();
  await openReference(page);
  await page.getByLabel("Remove bookmark").waitFor();
  assert.ok(Math.abs((await page.locator(".folio-page").evaluate((el) => el.scrollTop)) - 960) < 3);
  await page.keyboard.press("ArrowLeft");
  await page.locator(".typeset a").waitFor();
  await page.getByLabel("Contents", { exact: true }).click();
  await page.getByText("Bookmarks · 1").click();
  await page.locator(".book-contents nav button").click();
  await page.locator(".typeset h1").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".epub-card").waitFor();
  assert.match(await page.locator(".epub-card").textContent(), /Continue reading/);
  assert.equal(await page.evaluate(async () => (await indexedDB.databases()).length), 0);
});
test("a failed EPUB request can retry or return to references", async (t) => {
  const page = await openPlugin(browser, { surface: "desk" });
  t.after(() => page.close());
  await page.evaluate((data) => (window.demo.epub = data), epubFixture().toString("base64"));
  await page.getByRole("tab").last().click();
  await page.locator(".epub-card").waitFor();
  await page.evaluate(() => (window.demo.fail = true));
  await page.locator(".epub-card").click();
  await page.getByRole("alert").waitFor();
  await page.getByText("Retry").click();
  await page.locator(".typeset").waitFor();
  await page.getByLabel("Back to references").click();
  await page.locator(".epub-card").waitFor();
});
test("multi-paragraph highlights and comments persist in read-only mode, jump and edit", async (t) => {
  const page = await openPlugin(browser, { surface: "desk", width: 1280 });
  t.after(() => page.close());
  const prepare = async () => {
    await page.addInitScript(() =>
      window.addEventListener("DOMContentLoaded", () => {
        window.demo.readOnly = true;
      }),
    );
    await page.reload();
    await openReference(page);
  };
  await prepare();
  await page.locator(".typeset a").click();
  await page.locator(".typeset p").nth(42).scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const paragraphs = document.querySelectorAll(".typeset p");
    getSelection().setBaseAndExtent(paragraphs[42].firstChild, 10, paragraphs[43].firstChild, 15);
  });
  await page.getByText("Add note", { exact: true }).click();
  await page.getByLabel("Your thoughts").fill("Revisit the lake");
  await page.reload();
  await openReference(page);
  assert.equal(await page.getByLabel("Your thoughts").inputValue(), "Revisit the lake");
  await page.getByText("Save note").click();
  await page.locator(".jump-note").waitFor();
  assert.equal(await page.locator("mark[data-note]").count(), 2);
  await page
    .locator(".typeset p")
    .nth(46)
    .evaluate((el) => getSelection().selectAllChildren(el));
  await page.getByText("Highlight", { exact: true }).click();
  await page.locator(".jump-note").nth(1).waitFor();
  assert.equal(
    await page.evaluate(() => window.demo.calls.some((c) => c.name === "propose_material")),
    false,
  );
  await page.reload();
  await openReference(page);
  await page.getByText("Revisit the lake").waitFor();
  assert.equal(await page.locator("mark[data-note]").count(), 3);
  assert.equal(await page.locator(".typeset p").nth(42).locator("mark").count(), 1);
  await page.getByLabel("Previous section").click();
  await page.getByText("Revisit the lake").click();
  await page.locator(".note-focus").first().waitFor();
  assert.ok(await page.locator(".folio-page").evaluate((el) => el.scrollTop > 100));
  await page.getByLabel("Find in notes and excerpts").fill("Revisit");
  await page.getByLabel("Edit note").click();
  await page.getByLabel("Your thoughts").fill("Updated comment");
  await page.getByText("Save note").click();
  await page.getByText("Updated comment").waitFor();
  await page.getByLabel("Delete note").first().click();
  await page.getByText("Confirm delete").click();
  await page.reload();
  await openReference(page);
  assert.equal(await page.locator("mark[data-note]").count(), 1);
  await page.reload();
  await openReference(page, { material: { kind: "epub", id: "different", title: "Another ID" } });
  await page.locator(".typeset a").click();
  await page.locator(".typeset p").first().waitFor();
  assert.equal(await page.locator("mark[data-note]").count(), 0);
  await fits(page);
});
test("narrow EPUB note panel and highlights survive reopening without exposing book data", async (t) => {
  const page = await openPlugin(browser, {
    surface: "desk",
    width: 320,
    height: 620,
    locale: "zh-CN",
  });
  t.after(() => page.close());
  await openReference(page);
  await page.locator(".typeset a").click();
  await page
    .locator(".typeset p")
    .first()
    .evaluate((el) => getSelection().selectAllChildren(el));
  await page.getByText("写笔记", { exact: true }).click();
  await page.getByLabel("我的想法").fill("保留想法");
  await page.getByText("保存笔记").click();
  await page.locator(".jump-note").waitFor();
  await fits(page);
  await page.locator(".jump-note").click();
  await page.locator(".book-notes").waitFor({ state: "detached" });
  await page.getByLabel("返回素材库").click();
  await page.locator(".epub-card").click();
  await page.locator(".typeset mark[data-note]").click();
  await page.getByText("保留想法").waitFor();
  await page.getByLabel("目录", { exact: true }).click();
  assert.equal(await page.locator(".book-notes").count(), 0);
  assert.equal(
    await page.evaluate(() => Object.values(localStorage).some((value) => value.includes("UEsDB"))),
    false,
  );
  await fits(page);
});
test("read a private EPUB, navigate by title and save an excerpt after review", async (t) => {
  const page = await openPlugin(browser, { surface: "desk", width: 1020 });
  t.after(() => page.close());
  await page.evaluate((data) => (window.demo.epub = data), epubFixture().toString("base64"));
  await page.getByRole("tab").last().click();
  await page.locator(".epub-card").click();
  await page.getByLabel("Find a chapter").fill("lake");
  await page.locator(".book-contents nav button").click();
  await page.getByRole("button", { name: "Search book text" }).click();
  await page.getByRole("searchbox", { name: "Search book text" }).fill("pine trees");
  await page.locator(".book-contents nav button").nth(48).click();
  assert.equal(await page.locator(".typeset mark").textContent(), "pine trees");
  assert.ok(await page.locator(".folio-page").evaluate((el) => el.scrollTop > 100));
  await page
    .locator(".typeset p")
    .first()
    .evaluate((el) => getSelection().selectAllChildren(el));
  await page.getByText("Review excerpt").click();
  await page.locator(".clipping .review").waitFor();
  assert.equal(await page.evaluate(() => window.demo.calls.at(-1).name), "propose_material");
  assert.match(await page.locator(".review").textContent(), /pine trees/);
  await page.getByText("Save reference", { exact: true }).click();
  await page.locator(".clipping .receipt").waitFor();
  assert.equal(await page.evaluate(() => window.demo.calls.at(-1).name), "confirm_save");
  await page.reload();
  await openReference(page);
  await page.locator("mark[data-note]").waitFor();
  await fits(page);
});
const libraries = [
  { id: "essays", name: "Essays", emoji: "⛩️" },
  { id: "tech", name: "Tech", emoji: "👩🏽‍💻" },
  { id: "empty", name: "No icon", emoji: null },
  { id: "legacy", name: "Legacy" },
  { id: "invalid", name: "Invalid", emoji: "not an icon" },
];
const stories = Array.from({ length: 10 }, (_, i) => [
  "Street " + i + " · " + "日记".repeat(28),
  "Excerpt",
]);

test("library glyphs, book fallback and low-profile focus styles", async (t) => {
  const page = await openPlugin(browser, {
    surface: "desk",
    width: 1150,
    libraries,
    stories,
    theme: "dark",
  });
  t.after(() => page.close());
  assert.equal(await page.locator("#picker-library .library-emoji").textContent(), "⛩️");
  assert.equal(await page.locator(".story .library-emoji").first().textContent(), "⛩️");
  await page.locator("#picker-library").press("Enter");
  await page.locator('[role="option"]:focus').waitFor();
  assert.deepEqual(await page.locator('[role="option"] .library-emoji').allTextContents(), [
    "⛩️",
    "👩🏽‍💻",
  ]);
  assert.equal(await page.locator('[role="option"] .lucide-book-open').count(), 3);
  const focusStyles = (el) => [getComputedStyle(el).outlineStyle, getComputedStyle(el).boxShadow];
  assert.deepEqual(await page.locator('[role="option"]:focus').evaluate(focusStyles), [
    "none",
    "none",
  ]);
  await page.getByRole("option").nth(1).click();
  await page.waitForFunction(
    () => document.querySelector("#picker-library .library-emoji")?.textContent === "👩🏽‍💻",
  );
  const input = page.locator("#article-search");
  await input.focus();
  assert.deepEqual(await input.evaluate(focusStyles), ["none", "none"]);
  await fits(page);
});

test("compact picker bounds, independent scrolling and returning to the same result", async (t) => {
  const page = await openPlugin(browser, {
    surface: "picker",
    width: 408,
    height: 900,
    theme: "dark",
    locale: "zh-CN",
    libraries,
    stories,
    pending: true,
    maxHeight: 365,
  });
  t.after(() => page.close());
  await page.locator(".loading").waitFor();
  const area = await page.locator("main").boundingBox();
  const spinner = await page.locator(".loading svg").boundingBox();
  for (const [axis, size] of [["x", "width"], ["y", "height"]]) {
    assert.ok(Math.abs(spinner[axis] + spinner[size] / 2 - area[axis] - area[size] / 2) < 1);
  }
  assert.equal(await page.locator('[data-slot="skeleton"]').count(), 0);
  assert.ok((await page.locator("main").boundingBox()).height < 110);
  assert.equal(await page.locator(".compact-head").count(), 0);
  await page.evaluate(() => {
    window.demo.pending = false;
    window.demo.resume();
  });
  const list = page.locator(".picker-results");
  await list.waitFor();
  assert.ok((await page.locator("main").boundingBox()).height <= 365);
  assert.equal(await page.locator("#picker-library .library-emoji").textContent(), "⛩️");
  const search = await page.locator("#article-search").boundingBox();
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
  assert.equal((await page.locator("#article-search").boundingBox()).y, search.y);
  const scroll = await list.evaluate((el) => el.scrollTop);
  assert.ok(scroll > 0);
  await page.locator(".read-row").last().click();
  await page.locator(".reading-bar #nav button").click();
  assert.equal(await list.evaluate((el) => el.scrollTop), scroll);
  assert.ok(
    await page
      .locator(".read-row")
      .last()
      .evaluate((el) => el === document.activeElement),
  );
  await fits(page);
});

test("references preserve the existing document, support multiple articles and recover from a locked input", async (t) => {
  const page = await openPlugin(browser, {
    surface: "picker", width: 320, stories: [["Same title"], ["Same title"]],
  });
  t.after(() => page.close());
  const original = {
    type: "paragraph",
    content: [
      { type: "text", text: "Existing text ".repeat(10000) },
      { type: "mentionChip", attrs: { kind: "file", path: "notes.txt", label: "notes" } },
    ],
  };
  await page.evaluate((paragraph) => {
    window.demo.draft = { type: "doc", content: [paragraph] };
    window.demo.locked = true;
  }, original);
  await page.locator(".read-row").first().click();
  await page.locator(".reading-bar .cite").click();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator('.cite[data-added="true"]').count(), 0);
  await page.evaluate(() => (window.demo.locked = false));
  await page.locator("#retry").click();
  await page.locator('.cite[data-added="true"]').waitFor();
  await page.locator(".reading-bar #nav button").click();
  await page.locator(".cite").last().click();
  await page.locator('.cite[data-added="true"]').nth(1).waitFor();
  const { draft, calls } = await page.evaluate(() => window.demo);
  assert.deepEqual(draft.content[0], original);
  assert.equal(draft.content.length, 3);
  assert.notEqual(draft.content[1].content[0].attrs.path, draft.content[2].content[0].attrs.path);
  assert.ok(calls.some(({ args }) => args.offset === 128000 && args.revision === "1"));
  assert.doesNotMatch(JSON.stringify(calls), /Existing text|remember_article|bind_article/);
});

test("new chat insertion explains @mc, updates the choice and stays visible in a long preview", async (t) => {
  const name = '春天 <img src=x> & "Sun"'.repeat(10);
  const page = await openPlugin(browser, {
    surface: "start-picker", width: 320, locale: "zh-CN", theme: "dark",
    stories: [[name], ["第二篇"], ...Array.from({ length: 8 }, (_, i) => ["稿件" + i])],
  });
  t.after(() => page.close());
  const buttons = page.locator(".cite");
  const guide = page.locator(".mention-guide");
  const title = guide.locator(".guide-title");
  assert.equal(await buttons.first().textContent(), "插入");
  assert.equal(await guide.count(), 0);
  await buttons.last().click();
  assert.equal(await title.textContent(), "稿件7");
  assert.match(await guide.textContent(), /新对话仅支持 @ 引用/);
  assert.equal(await guide.locator("kbd").textContent(), "@mc");
  assert.equal(await page.locator('[data-added="true"]').count(), 0);
  await buttons.first().click();
  assert.equal(await title.textContent(), name);
  assert.equal(await guide.locator("img").count(), 0);
  assert.equal(await page.locator('[data-guiding="true"]').count(), 1);
  await fits(page);
  await guide.getByRole("button", { name: "关闭" }).click();
  assert.equal(await guide.count(), 0);
  await page.evaluate(() => { window.demo.markdown = "很长的正文。".repeat(300); });
  await page.locator(".read-row").nth(1).click();
  await page.locator(".reader").waitFor();
  await page.locator("main").evaluate((main) => main.scrollTop = 800);
  await page.locator(".reading-bar .cite").click();
  assert.equal(await title.textContent(), "第二篇");
  assert.ok(await guide.evaluate((el) => {
    const box = el.getBoundingClientRect(), main = el.closest("main");
    return main.scrollTop > 0 && box.top >= 0 && box.bottom <= main.getBoundingClientRect().bottom;
  }));
  const calls = await page.evaluate(() => window.demo.calls);
  assert.deepEqual(calls.map((c) => c.name), [
    "article_picker", "prefer_article", "prefer_article", "read_article", "prefer_article",
  ]);
  assert.deepEqual(calls.at(-1).args, { userId: "author", organizationSlug: "personal", documentId: "article-1" });
  await fits(page);
});

test("new chat insertion offers retry when the choice cannot be prioritized", async (t) => {
  const page = await openPlugin(browser, { surface: "start-picker", width: 320 });
  t.after(() => page.close());
  await page.locator(".cite").waitFor();
  await page.evaluate(() => { window.demo.fail = true; });
  await page.locator(".cite").click();
  await page.locator("#retry").waitFor();
  assert.equal(await page.locator(".mention-guide").count(), 0);
  await page.locator("#retry").click();
  assert.match(await page.locator(".mention-guide").textContent(), /New chats only support @ references/);
  await fits(page);
});

test("an existing task without draft access suggests @ without calling it a new chat", async (t) => {
  const page = await openPlugin(browser, { surface: "picker" });
  t.after(() => page.close());
  await page.locator(".cite").waitFor();
  await page.evaluate(() => {
    window.demo.noDraft = true;
    window.app.onhostcontextchanged();
  });
  await page.locator(".read-row").click();
  await page.locator(".reader .cite").click();
  assert.match(await page.locator(".mention-guide").textContent(), /Use @ in this input/);
  assert.deepEqual(await page.evaluate(() => window.demo.calls.map((c) => c.name)), [
    "article_picker", "read_article", "prefer_article",
  ]);
});

test("a reference card requires a separate click to change the editing target", async (t) => {
  const page = await openPlugin(browser, { surface: "article", width: 320 });
  t.after(() => page.close());
  await page.locator("#references").waitFor();
  await page.evaluate(() => window.app.ontoolresult({
    structuredContent: {
      kind: "reference",
      userId: "author",
      organizationSlug: "editorial-studio",
      article: { ...window.demo.article, organizationSlug: "editorial-studio", id: "cited" },
    },
  }));
  const use = page.getByRole("button", { name: "Use in this task" });
  await use.waitFor();
  assert.equal(await page.locator("#references").count(), 0);
  assert.equal(await page.evaluate(() => window.demo.calls.length), 1);
  await use.click();
  await page.locator(".receipt").waitFor();
  assert.deepEqual(await page.evaluate(() => window.demo.calls.at(-1)), {
    name: "bind_article",
    args: { organizationSlug: "editorial-studio", documentId: "cited", userId: "author" },
  });
});

for (const surface of ["desk", "picker", "article"]) {
  test("long article keeps navigation and reading progress visible · " + surface, async (t) => {
    const page = await openPlugin(browser, {
      surface,
      width: surface === "desk" ? 1100 : 320,
      height: 500,
      libraries,
      theme: "dark",
    });
    t.after(() => page.close());
    await page.evaluate(() => {
      window.demo.markdown = "## Section\n\nThe long way home.\n\n".repeat(55);
    });
    await page
      .locator(
        surface === "desk"
          ? ".story h2 button"
          : surface === "picker"
            ? ".read-row"
            : "#read-article",
      )
      .click();
    await page.locator(".prose").waitFor();
    await page.evaluate(() => {
      (document.querySelector(".quick") || document.scrollingElement).scrollTop = 700;
    });
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector(".reading-title")).opacity === "1",
    );
    const bar = page.locator(".reading-bar");
    assert.ok(Math.abs((await bar.boundingBox()).y) < 1);
    const progress = await bar.evaluate(
      (el) => new DOMMatrix(getComputedStyle(el, "::after").transform).a,
    );
    assert.ok(progress > 0 && progress < 1);
    await page.getByRole("button", { name: "Markdown source" }).click();
    await page.locator(".reader .manuscript").waitFor();
    await fits(page);
    await bar.locator("#nav button").click();
    await bar.waitFor({ state: "detached" });
  });
}

for (const options of [
  { locale: "zh-CN", theme: "light", width: 640 },
  { locale: "zh-CN", theme: "dark", width: 320 },
  { locale: "en", theme: "light", width: 320 },
  { locale: "en", theme: "dark", width: 640 },
]) {
  const label = Object.values(options).join(" / ");
  test("desk reading, local stars and references · " + label, async (t) => {
    const page = await openPlugin(browser, { ...options, surface: "desk" });
    t.after(() => page.close());
    await page.locator(".feature").waitFor();
    await fits(page);
    await page.locator(".story [aria-pressed]").click();
    await page.reload();
    await page.getByRole("tab").nth(1).click();
    await page.locator(".story [aria-pressed=true]").waitFor();
    await page.locator(".story h2 button").click();
    await page.locator(".prose").waitFor();
    await fits(page);
    await page.locator(".reading-bar #nav button").click();
    await page.getByRole("tab").last().click();
    await page.locator(".material").waitFor();
    await fits(page);
    await page.getByRole("tab").first().click();
    await page.locator(".layout-switch button").last().click();
    await page.locator(".stories.list").waitFor();
    await fits(page);
  });
  test("workspace preferences and keyboard navigation · " + label, async (t) => {
    const page = await openPlugin(browser, { ...options, surface: "settings" });
    t.after(() => page.close());
    const trigger = page.getByRole("combobox");
    await trigger.press("Enter");
    await page.getByRole("listbox").waitFor();
    assert.equal(await page.getByRole("option", { selected: true }).count(), 1);
    await page.keyboard.press("End");
    await page.keyboard.press("Escape");
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("musecanto.workspace.author")),
      null,
    );
    await trigger.press("ArrowDown");
    await page.getByRole("listbox").waitFor();
    await page.keyboard.press("End");
    await page.locator('[role="option"]:focus').last().waitFor();
    await page.waitForFunction(
      () =>
        document.activeElement?.textContent.includes("editorial-studio") &&
        document.activeElement?.role === "option",
    );
    await page.keyboard.press("Enter");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("musecanto.workspace.author")),
      "editorial-studio",
    );
    await page.reload();
    await trigger.click();
    assert.match(
      await page.getByRole("option", { selected: true }).textContent(),
      /editorial-studio/,
    );
    await page.getByRole("option").first().click();
    assert.equal(
      await page.evaluate(() => localStorage.getItem("musecanto.workspace.author")),
      null,
    );
    await trigger.click();
    await page.keyboard.press("Escape");
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    await page.locator(".connect").click();
    await page.locator("#write").waitFor();
    await fits(page);
  });
  test("browse, search, retry and cite from the list and preview · " + label, async (t) => {
    const page = await openPlugin(browser, { ...options, surface: "picker" });
    t.after(() => page.close());
    const spaces = page.locator("#picker-workspace"),
      books = page.locator("#picker-library");
    await spaces.click();
    await page.getByRole("option").last().click();
    await page.waitForFunction(
      () => window.demo.calls.at(-1)?.args.organizationSlug === "editorial-studio",
    );
    assert.equal(await spaces.evaluate((el) => el === document.activeElement), true);
    await books.press("ArrowDown");
    await page.getByRole("listbox").waitFor();
    await page.keyboard.press(options.locale === "en" ? "f" : "End");
    await page.waitForFunction(
      () => document.activeElement === [...document.querySelectorAll('[role="option"]')].at(-1),
    );
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.demo.calls.at(-1)?.args.bookId === "notes");
    await page.locator("#article-search").fill("missing");
    await page.locator("#article-search").press("Enter");
    await page.locator(".empty").waitFor();
    await page.evaluate(() => (window.demo.fail = true));
    await page.locator("form button[type=button]").click();
    await page.locator("#retry").click();
    await page.locator(".result .choose").click();
    await page.locator('.cite[data-added="true"]').waitFor();
    const [chip] = await page.evaluate(() => window.demo.draft.content[0].content);
    assert.equal(chip.type, "mentionChip");
    assert.equal(chip.attrs.kind, "plugin-resource");
    assert.equal(chip.attrs.label, await page.locator(".read-row strong").textContent());
    assert.ok(chip.attrs.path.startsWith("cindy://plugin-resource/musecanto/resolve_article/"));
    const id = chip.attrs.path.split("/").at(-1);
    assert.deepEqual(JSON.parse(Buffer.from(id, "base64url")), ["author", "editorial-studio", "draft"]);
    const read = page.locator(".read-row");
    await read.click();
    await page.locator(".reader .prose").waitFor();
    assert.equal(await page.locator(".reader .prose em").count(), 0);
    await page.locator(".reader .line button").click();
    const manuscript = page.locator(".reader .manuscript");
    await manuscript.waitFor();
    assert.equal(await manuscript.textContent(), "# A quiet morning\n\n<em>Original text</em>");
    assert.equal(await manuscript.locator("em").count(), 0);
    assert.deepEqual(await page.evaluate(() => window.demo.calls.at(-1)), {
      name: "read_article",
      args: { organizationSlug: "editorial-studio", documentId: "draft", userId: "author" },
    });
    const cite = page.locator(".reading-bar .cite");
    assert.ok(await cite.evaluate((el) => el.scrollHeight <= el.clientHeight));
    await cite.click();
    await page.waitForFunction(() => window.demo.calls.at(-1).args.mode === "read");
    assert.equal(await page.evaluate(() => window.demo.draft.content.length), 1);
    await fits(page);
    await page
      .getByRole("button", {
        name: options.locale === "en" ? "Back to article details" : "返回稿件信息",
      })
      .click();
    assert.equal(await read.evaluate((el) => el === document.activeElement), true);
    await fits(page);
  });
  test("attached material and revision controls · " + label, async (t) => {
    const page = await openPlugin(browser, { ...options, surface: "article" });
    t.after(() => page.close());
    await page.evaluate(() => (window.demo.markdown = ""));
    await page.locator("#read-article").click();
    await page.locator(".reader .empty").waitFor();
    await page.locator(".reader .actions button").click();
    assert.equal(
      await page.evaluate(() => window.demo.openedUrl),
      "https://musecanto.com/dashboard/personal/books/essays/draft",
    );
    await page.locator("#nav button").click();
    await page.locator("#references").click();
    await page.locator(".material").waitFor();
    await page.evaluate(() =>
      window.app.ontoolresult({
        structuredContent: {
          kind: "proposal",
          label: "Apply",
          proposalId: "review-1",
          diff: { line: 2, before: "first line", after: "second line" },
        },
      }),
    );
    await page.locator(".diff").waitFor();
    assert.equal(await page.locator(".after pre").textContent(), "second line");
    await fits(page);
    await page.locator(".sheet .primary").click();
    await page.locator(".receipt").waitFor();
    assert.equal(await page.evaluate(() => window.demo.calls.at(-1).args.proposalId), "review-1");
  });
}

test("task references require a preview before attaching to the bound article", async (t) => {
  const page = await openPlugin(browser, { surface: "article", width: 320 });
  t.after(() => page.close());
  await page.locator("#references").click();
  await page.getByRole("button", { name: "Choose from references" }).click();
  await page.getByRole("button", { name: "Preview attachment" }).click();
  await page.locator(".review").waitFor();
  await fits(page);
  assert.deepEqual(await page.evaluate(() => window.demo.calls.at(-1)), {
    name: "propose_material",
    args: { organizationSlug: "personal", documentId: "draft", materialId: "note" },
  });
  await page.getByRole("button", { name: "Attach existing reference" }).click();
  await page.locator(".receipt").waitFor();
  assert.equal(await page.evaluate(() => window.demo.calls.at(-1).args.proposalId), "note-review");
});

test("desk autosaves locally, restores the draft and asks for explicit review", async (t) => {
  const page = await openPlugin(browser, { surface: "desk", width: 1100 });
  t.after(() => page.close());
  await page.getByRole("button", { name: "New draft" }).click();
  await page.getByLabel("Article title").fill("My draft");
  await page.getByLabel("Article body").fill("A line of text");
  await page.reload();
  await page.getByRole("button", { name: "Resume draft" }).click();
  assert.equal(await page.getByLabel("Article body").inputValue(), "A line of text");
  await page.getByRole("button", { name: "Preview before saving" }).click();
  await page.locator(".preview").waitFor();
  assert.deepEqual(await page.evaluate(() => window.demo.calls.map((c) => c.name)), [
    "article_picker",
    "propose_article",
  ]);
  await page.getByRole("button", { name: "Create article" }).click();
  await page.locator(".receipt").waitFor();
  assert.deepEqual(await page.evaluate(() => window.demo.calls.at(-1)), {
    name: "confirm_save",
    args: { userId: "author", proposalId: "draft-review" },
  });
  assert.equal(
    await page.evaluate(() =>
      Object.keys(localStorage).some((k) => k.startsWith("musecanto.draft.")),
    ),
    false,
  );
});

test("long workspace names remain readable and selectable by touch", async (t) => {
  const page = await openPlugin(browser, { surface: "picker", width: 320, touch: true });
  t.after(() => page.close());
  await page.locator(".result").waitFor();
  await page.evaluate(() => {
    const organizations = Array.from({ length: 24 }, (_, index) => ({
      slug: "workspace-" + index,
      name: "International editorial workspace " + index + " · " + "x".repeat(65),
    }));
    window.app.ontoolresult({
      structuredContent: { kind: "picker", userId: "author", organizations, books: [], items: [] },
    });
  });
  await page.getByRole("combobox").tap();
  await fits(page);
  const list = page.locator("[data-radix-select-viewport]");
  assert.ok(await list.evaluate((el) => el.scrollHeight > el.clientHeight));
  await page.getByRole("option").last().tap();
  await page.waitForFunction(
    () => window.demo.calls.at(-1)?.args.organizationSlug === "workspace-23",
  );
});

test("a failed library change leaves the visible selection intact", async (t) => {
  const page = await openPlugin(browser, { surface: "picker" });
  t.after(() => page.close());
  const trigger = page.locator("#picker-library");
  await trigger.click();
  await page.evaluate(() => (window.demo.fail = true));
  await page.getByRole("option").last().click();
  await page.locator("#retry").waitFor();
  assert.equal(await trigger.textContent(), "Essays");
  await page.locator("#retry").click();
  await page.waitForFunction(
    () => document.querySelector("#picker-library").textContent === "Field notes",
  );
});
