import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { openPlugin } from "./host.js";
import { fixture } from "../fixture.js";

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

async function switchLanguage(page, uiLocale) {
  await page.route("**/app-context", (route) => route.fulfill({ json: { context: { uiLocale } } }),
    { times: 1 });
  await page.evaluate(() => {
    const channel = new BroadcastChannel("musecanto.locale");
    channel.postMessage({ type: "locale-changed" });
    channel.close();
  });
  await page.waitForFunction((lang) => document.documentElement.lang === lang,
    uiLocale === "zh-CN" ? "zh-CN" : "en");
}

test("live language changes preserve draft text, focus and the pending preview at 320px", async (t) => {
  const page = await openPlugin(browser, { surface: "desk", width: 320, theme: "dark" });
  t.after(() => page.close());
  await page.getByRole("button", { name: "New draft" }).click();
  await page.getByText("0 characters", { exact: true }).waitFor();
  await page.getByLabel("Article title").fill("Save reference");
  await page.getByLabel("Article body").fill("雨");
  await page.getByText("1 character", { exact: true }).waitFor();
  await switchLanguage(page, "zh-CN");
  await page.getByText("1 字符", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("正文").inputValue(), "雨");
  assert.ok(await page.getByLabel("正文").evaluate((el) => el === document.activeElement));
  await page.getByLabel("正文").fill("雨".repeat(1000));
  await switchLanguage(page, "fr");
  await page.getByText("1,000 characters", { exact: true }).waitFor();
  await fits(page);
  await page.getByRole("button", { name: "Preview before saving" }).click();
  await page.getByRole("button", { name: "Create article" }).waitFor();
  await switchLanguage(page, "zh-CN");
  await page.getByRole("button", { name: "创建稿件" }).waitFor();
  assert.equal(await page.locator(".review h2").textContent(), "Save reference");
  assert.equal(await page.locator(".preview").textContent(), "雨".repeat(1000));
  assert.deepEqual(await page.evaluate(() => window.demo.calls.map((c) => c.name)), [
    "article_picker", "propose_article",
  ]);
});

test("live language changes retain expanded settings and the original account name", async (t) => {
  const page = await openPlugin(browser, { surface: "settings", width: 320, locale: "zh-CN" });
  t.after(() => page.close());
  assert.equal(await page.getByRole("link", { name: "MuseCanto 官网" }).getAttribute("href"),
    "https://musecanto.com/");
  await page.getByText("添加其他账号").click();
  await page.getByRole("button", { name: "只读连接" }).waitFor();
  await switchLanguage(page, "en");
  await page.getByText("Connect with writing access").waitFor();
  await page.getByText("Account and workspace").waitFor();
  await page.getByRole("link", { name: "MuseCanto website" }).waitFor();
  assert.equal(await page.locator(".account-info strong").textContent(), "林舟");
  await fits(page);
});

test("live language changes preserve unsubmitted desk and picker searches", async (t) => {
  for (const surface of ["desk", "picker"]) {
    const page = await openPlugin(browser, { surface, width: 320 });
    t.after(() => page.close());
    const input = page.locator("#article-search");
    await input.fill("Unsubmitted 搜索");
    if (surface === "desk") await switchLanguage(page, "zh-CN");
    else await page.evaluate(() => {
      window.demo.locale = "zh-CN";
      window.app.onhostcontextchanged();
    });
    await page.getByPlaceholder(/搜索/).waitFor();
    assert.equal(await input.inputValue(), "Unsubmitted 搜索");
    assert.equal(await page.evaluate(() => window.demo.calls.length), 1);
    await fits(page);
  }
});

test("live language changes keep the open book, reading position and search matches", async (t) => {
  const page = await openPlugin(browser, {
    surface: "desk", width: 1100, theme: "dark", epub: epubFixture().toString("base64"),
  });
  t.after(() => page.close());
  await page.evaluate(() => {
    window.demo.material = { id: "epub", title: "Bookshelf", renditionId: "r1",
      files: [{ format: "epub" }], reading: { revision: 1, noteCount: 1 } };
  });
  await page.getByRole("tab", { name: "Bookshelf" }).click();
  await page.getByText("1 note", { exact: true }).waitFor();
  await page.locator(".epub-card").click();
  await page.locator(".typeset a").click();
  await page.locator(".typeset h1").waitFor();
  const downloads = () => page.evaluate(() => window.demo.calls.filter((c) => c.name === "read_epub").length);
  const initialChunks = await downloads();
  const area = page.locator(".folio-page");
  await area.evaluate((el) => (el.scrollTop = 960));
  await page.waitForFunction(() => document.querySelector("footer progress").value > 5);
  await switchLanguage(page, "zh-CN");
  await page.getByLabel("添加书签").waitFor();
  assert.equal(await page.locator(".typeset h1").textContent(), "The lake");
  assert.ok(Math.abs((await area.evaluate((el) => el.scrollTop)) - 960) < 3);
  await switchLanguage(page, "en");
  await page.getByRole("button", { name: "Search book text" }).click();
  await page.getByRole("searchbox").fill("Next chapter");
  await page.getByText("1 match", { exact: true }).waitFor();
  await switchLanguage(page, "zh-CN");
  await page.getByText("找到 1 处匹配").waitFor();
  assert.equal(await page.getByRole("searchbox").inputValue(), "Next chapter");
  assert.equal(await downloads(), initialChunks);
});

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
async function openReference(page) {
  await page.getByRole("tab", { name: /^(Bookshelf|书架)$/ }).click();
  await page.locator(".epub-card").click();
  await page.locator(".typeset").waitFor();
}

for (const kind of ["EPUB 3", "EPUB 2", "guide page", "missing", "corrupt", "remote"]) {
  test("EPUB opening screen handles the " + kind + " cover", async (t) => {
    const runtime = fixture();
    const gate = Promise.withResolvers();
    t.after(() => gate.resolve());
    const streaming = kind === "EPUB 3";
    const page = await openPlugin(browser, { surface: "desk", runtime, width: 360, height: 420 });
    t.after(() => page.close());
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 200;
      canvas.height = 300;
      canvas.getContext("2d").fillRect(0, 0, 200, 300);
      return canvas.toDataURL();
    });
    const files = unzipSync(epubFixture());
    const href = kind === "remote" ? "https://example.invalid/front.png" : "images/front.png";
    let opf = strFromU8(files["OPS/book.opf"]);
    if (kind === "guide page") {
      opf = opf.replace("</package>", '<guide><reference type="cover" href="pages/front.xhtml"/></guide></package>');
      files["OPS/pages/front.xhtml"] = strToU8('<html><body><img src="../images/front.png"/></body></html>');
    } else if (kind !== "missing") {
      const prop = kind === "EPUB 2" ? "" : ' properties="cover-image"';
      if (!prop) opf = opf.replace("</metadata>", '<meta name="cover" content="front"/></metadata>');
      opf = opf.replace("</manifest>", '<item id="front" href="' + href + '"' + prop + '/></manifest>');
    }
    files["OPS/book.opf"] = strToU8(opf);
    files["OPS/images/front.png"] = kind === "corrupt" ? strToU8("broken") : Buffer.from(png.split(",")[1], "base64");
    // Leave a whole batch outstanding after the cover has arrived.
    files["OPS/tail.bin"] = [new Uint8Array(2048), { level: 0 }];
    runtime.options.epub = Buffer.from(zipSync(files));
    const batchEnd = runtime.options.epub.indexOf("OPS/tail.bin");
    runtime.options.chunkSize = streaming ? Math.ceil(batchEnd / 3) : 10000;
    runtime.options.beforeRequest = async (_, params) => {
      if (streaming ? params?.name === "read_ebook_chunk" && params.arguments.offset >= batchEnd
                    : params?.name === "get_ebook_reading") await gate.promise;
    };
    const images = [];
    page.on("request", (r) => {
      if (r.resourceType() === "image" && new URL(r.url()).origin !== "https://plugin.test") images.push(r.url());
    });
    await page.getByRole("tab", { name: "Bookshelf" }).click();
    await page.locator(".epub-card").click();
    const opening = page.locator(".opening-book section");
    await opening.waitFor();
    assert.equal(await opening.locator("h2").textContent(), "example");
    assert.equal(await opening.locator("progress").evaluate((el) => el.value < 100), streaming);
    assert.equal((await opening.locator("progress").boundingBox()).width, 96);
    const cover = opening.locator("img");
    const mark = opening.locator(".brand-loading-mark");
    if (["EPUB 3", "EPUB 2", "guide page"].includes(kind)) {
      await cover.waitFor();
      await mark.waitFor({ state: "hidden" });
      assert.equal(await cover.getAttribute("src"), png);
      const box = await cover.boundingBox();
      assert.ok(box.height <= 114 && Math.abs(box.width / box.height - 2 / 3) < 0.01);
    } else {
      await cover.waitFor({ state: "detached" });
      await mark.waitFor();
    }
    await fits(page);
    gate.resolve();
    await page.locator(".typeset").waitFor();
    assert.deepEqual(images, []);
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /data:image/);
  });
}

test("Cindy wallpaper shows through the ebook loading screen in both themes", async (t) => {
  const runtime = fixture();
  runtime.options.epub = epubFixture();
  const gate = Promise.withResolvers();
  t.after(() => gate.resolve());
  runtime.options.beforeRequest = async (_, params) => {
    if (params?.name === "get_ebook_reading") await gate.promise;
  };
  const page = await openPlugin(browser, { surface: "desk", runtime, width: 940 });
  t.after(() => page.close());
  await page.getByRole("tab", { name: "Bookshelf" }).click();
  await page.locator(".epub-card").click();
  const opening = page.locator(".opening-book");
  await opening.getByRole("progressbar").waitFor();

  const background = (selector) => page.locator(selector).evaluate((element) => {
    const { backgroundColor, backgroundImage } = getComputedStyle(element);
    return [backgroundColor, backgroundImage];
  });
  const transparent = "rgba(0, 0, 0, 0)";
  for (const [theme, width, color] of [
    ["light", 940, "rgb(243, 239, 231)"],
    ["dark", 320, "rgb(36, 32, 30)"],
  ]) {
    await page.setViewportSize({ width, height: 600 });
    await page.evaluate((scheme) => { document.documentElement.style.colorScheme = scheme; }, theme);
    const branded = await background("body");

    // Match the background-color override injected by Cindy's main view.
    const wallpaper = await page.addStyleTag({ content: "html, body { background-color: transparent !important; }" });
    assert.deepEqual(await background(".opening-book"), [transparent, "none"]);
    assert.deepEqual(await background(".opening-book section"), [transparent, "none"]);
    assert.deepEqual(await background("body"), [transparent, branded[1]]);
    await wallpaper.evaluate((style) => style.remove());
    assert.deepEqual(await background("body"), branded);
    assert.equal(branded[0], color);
    assert.match(branded[1], /^radial-gradient/);
  }
  gate.resolve();
  await page.locator(".typeset").waitFor();
});

test("resident EPUB restores before the cloud replies without downloading the book again", { timeout: 15000 }, async (t) => {
  const runtime = fixture();
  runtime.options.epub = epubFixture();
  runtime.options.chunkSize = 512;
  const page = await openPlugin(browser, { surface: "desk", runtime, width: 1200 });
  t.after(() => page.close());
  await openReference(page);
  assert.ok(runtime.requests.filter((r) => r.params?.name === "read_ebook_chunk").length > 3);
  await page.locator(".typeset a").click();
  await page.locator(".typeset h1").waitFor();
  await page.locator(".folio-page").evaluate((el) => (el.scrollTop = 400));
  await page.waitForFunction(() => document.querySelector("footer progress").value > 5);
  await page.goto("about:blank");
  runtime.requests.length = 0;
  const gate = Promise.withResolvers();
  t.after(() => gate.resolve());
  runtime.options.beforeRequest = async (_, params) => {
    if (params?.name === "get_ebook_reading") await gate.promise;
  };
  await page.goto("https://plugin.test/desk");
  await page.locator(".typeset h1").waitFor();
  assert.equal(await page.locator(".opening-book").count(), 0);
  assert.ok(await page.locator(".folio-page").evaluate((el) => Math.abs(el.scrollTop - 400) < 3));
  assert.equal(runtime.requests.some((r) => r.params?.name === "read_ebook_chunk"), false);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /UEsDB|pine trees/);
  gate.resolve();
  await page.locator(".reading-sync.synced").waitFor();
  assert.ok(runtime.requests.some((r) => r.params?.name === "get_ebook_reading"));
});

for (const surface of ["picker", "start-picker"]) {
  test(surface + " reuses its last page and reconciles additions, edits and deletions in place", { timeout: 15000 }, async (t) => {
    const runtime = fixture();
    const article = (id, name) => ({ id, name, type: "document", bookId: "inbox" });
    runtime.options.articles = [article("1", "Same"), article("2", "Old"), article("3", "Removed")];
    const page = await openPlugin(browser, { surface, runtime, width: 360, maxHeight: 390 });
    t.after(() => page.close());
    const rows = page.locator(".read-row strong");
    await rows.first().waitFor();
    await page.locator("#picker-workspace").click();
    await page.getByRole("option", { name: /^team/ }).click();
    await page.waitForFunction(() => document.querySelector("#picker-workspace").textContent.includes("team"));
    runtime.requests.length = 0;
    await page.reload();
    await rows.first().waitFor();
    assert.match(await page.locator("#picker-workspace").textContent(), /team/);
    assert.deepEqual(runtime.requests, []);
    runtime.options.now += 31_000;
    const gate = Promise.withResolvers();
    t.after(() => gate.resolve());
    runtime.options.beforeRequest = async (_, params) => {
      if (params?.name === "list_documents") await gate.promise;
    };
    runtime.options.articles = [article("4", "Added"), article("1", "Same"), article("2", "Renamed")];
    await page.reload();
    await rows.first().waitFor();
    assert.deepEqual(await rows.allTextContents(), ["Same", "Old", "Removed"]);
    await rows.first().evaluate((el) => (window.originalRow = el));
    await page.locator("#article-search").fill("not submitted");
    assert.equal(await page.locator(".progress,.loading").count(), 0);
    gate.resolve();
    await page.getByText("Renamed", { exact: true }).waitFor();
    assert.deepEqual(await rows.allTextContents(), ["Added", "Same", "Renamed"]);
    assert.ok(await rows.nth(1).evaluate((el) => el === window.originalRow));
    assert.equal(await page.locator("#article-search").inputValue(), "not submitted");
    assert.deepEqual(runtime.requests.filter((r) => r.method === "tools/call").map((r) => r.params.name),
      ["whoami", "list_documents"]);
    await page.reload();
    await page.getByText("Renamed", { exact: true }).waitFor();
    assert.equal(await rows.count(), 3);
  });
}
test("a revoked EPUB permission closes the restored reader and forces a fresh download", async (t) => {
  const runtime = fixture();
  runtime.options.epub = epubFixture();
  runtime.options.chunkSize = 10000;
  const page = await openPlugin(browser, { surface: "desk", runtime });
  t.after(() => page.close());
  await openReference(page);
  runtime.options.accessDenied = true;
  await page.reload();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator(".typeset").count(), 0);
  runtime.options.accessDenied = false;
  runtime.requests.length = 0;
  await page.getByText("Retry").click();
  await page.locator(".typeset").waitFor();
  assert.ok(runtime.requests.some((r) => r.params?.name === "read_ebook_chunk"));
});

test("a rejected picker refresh removes the old rows and allows a fresh retry", async (t) => {
  const runtime = fixture();
  const page = await openPlugin(browser, { surface: "start-picker", runtime });
  t.after(() => page.close());
  await page.locator(".read-row").waitFor();
  runtime.options.now += 31_000;
  runtime.options.accessDenied = true;
  await page.reload();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator(".read-row").count(), 0);
  runtime.options.accessDenied = false;
  runtime.options.articles = [{ id: "doc", name: "Restored", type: "document" }];
  await page.getByText("Retry").click();
  await page.getByText("Restored", { exact: true }).waitFor();
});

for (const [surface, setup, locale, theme] of [
  ["start-picker", "missing", "zh-CN", "light"],
  ["picker", "expired", "en", "dark"],
  ["article", "missing", "en", "light"],
]) {
  test(surface + " replaces Cindy Setup JSON with account guidance and checks again", async (t) => {
    const page = await openPlugin(browser, { surface, setup, locale, theme, width: 320, maxHeight: 390 });
    t.after(() => page.close());
    const gate = page.locator(".account-gate");
    await gate.getByRole("heading", {
      name: locale === "zh-CN" ? "连接 MuseCanto" :
        setup === "expired" ? "Reconnect to MuseCanto" : "Connect to MuseCanto",
    }).waitFor();
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.doesNotMatch(await page.locator("body").innerText(), /SETUP_REQUIRED|"revision"/);
    await fits(page);
    await page.evaluate(() => { window.demo.setup = null; });
    await gate.getByRole("button", { name: locale === "zh-CN" ? "检查连接" : "Check connection" }).click();
    await gate.waitFor({ state: "hidden" });
    if (surface !== "article") await page.locator(".read-row").first().waitFor();
    else await page.getByRole("heading", { name: "Current article" }).waitFor();
  });
}

test("the writing desk waits for authorization, recovers from cancellation and opens without a reload", async (t) => {
  const runtime = fixture();
  runtime.options.expired = true;
  const page = await openPlugin(browser, { surface: "desk", runtime, width: 320, theme: "dark" });
  t.after(() => page.close());
  const connect = page.getByRole("button", { name: "Connect read-only" });
  const writing = page.getByRole("button", { name: "Connect with writing access" });
  await page.getByRole("heading", { name: "Reconnect to MuseCanto" }).waitFor();
  assert.equal(await connect.getAttribute("aria-describedby"), "account-read-description");
  assert.equal(await writing.getAttribute("aria-describedby"), "account-write-description");
  assert.equal(await page.getByRole("link", { name: "MuseCanto website" }).getAttribute("href"),
    "https://musecanto.com/");
  assert.deepEqual(runtime.requests, []);
  await fits(page);
  const scopes = [];
  const cancellation = Promise.withResolvers();
  let attempts = 0;
  await page.route("**/oauth/account/connect", async (route) => {
    assert.equal(route.request().method(), "POST");
    scopes.push(route.request().postDataJSON().scopes);
    if (++attempts === 1) {
      await cancellation.promise;
      return route.fulfill({ json: { ok: false, error: "CANCELLED" } });
    }
    return route.fulfill({ json: { ok: true, account: { id: "writer", isDefault: false } } });
  });
  await page.route("**/oauth/account/default", async (route) => {
    assert.equal(route.request().postDataJSON().accountId, "writer");
    runtime.options.expired = false;
    runtime.options.accountId = "writer";
    return route.fulfill({ status: 204 });
  });
  await connect.click();
  await page.getByText("Waiting for authorization in your browser…").waitFor();
  assert.ok(await connect.isDisabled());
  assert.ok(await writing.isDisabled());
  cancellation.resolve();
  await page.getByText("Connection cancelled. You can try again here.").waitFor();
  await writing.click();
  await page.locator(".story").first().waitFor();
  assert.deepEqual(scopes, [["offline_access", "mcp:read"], ["offline_access", "mcp:read", "mcp:write"]]);
  assert.equal(await page.locator(".account-gate").count(), 0);
});

test("legacy journals require a merge and retry interrupted writes after reopening", async (t) => {
  const p = await openPlugin(browser, { surface: "desk", width: 1240, epub: epubFixture().toString("base64") });
  t.after(() => p.close());
  await p.evaluate(() => {
    const key = "musecanto.ebook." + JSON.stringify(["author", "personal", "epub"]);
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
test("the system book theme shares one surface across the toolbar, text and progress", async (t) => {
  const page = await openPlugin(browser, {
    surface: "desk", width: 920, height: 600, epub: epubFixture().toString("base64"),
  });
  t.after(() => page.close());
  // Cindy clears the main view's document background when it displays a wallpaper.
  await page.addStyleTag({ content: "html, body { background-color: transparent !important; }" });
  await openReference(page);
  const reader = page.locator(".folio");
  const bars = reader.locator(":scope > .folio-bar");
  const transparent = "rgba(0, 0, 0, 0)";
  const surfaces = () => bars.evaluateAll((elements) => elements.map((el) => {
    const style = getComputedStyle(el);
    return [style.backgroundColor, style.backdropFilter];
  }));
  await page.getByRole("button", { name: "Next section" }).click();
  await page.getByRole("button", { name: "Previous section" }).waitFor({ state: "visible" });
  for (const width of [920, 320]) {
    await page.setViewportSize({ width, height: 600 });
    assert.deepEqual(await surfaces(), [[transparent, "none"], [transparent, "none"]]);
    const positions = await bars.evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect().y));
    const scrolled = await page.locator(".folio-page").evaluate((el) => {
      el.scrollTop = 0;
      el.scrollTop = 300;
      return el.scrollTop;
    });
    assert.ok(scrolled > 0);
    assert.deepEqual(await bars.evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect().y)), positions);
  }
  await page.getByRole("button", { name: "Reading preferences" }).click();
  for (const theme of ["Parchment", "Night"]) {
    await page.getByRole("button", { name: theme, exact: true }).click();
    const canvas = await reader.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.notEqual(canvas, transparent);
    assert.deepEqual(await surfaces(), [[canvas, "none"], [canvas, "none"]]);
  }
});

test("EPUB sidebar keeps its controls fixed and scrolls along the divider", async (t) => {
  const files = unzipSync(epubFixture());
  const chapters = Array.from({ length: 45 }, (_, i) =>
    '<li><a href="pages/b.xhtml">Chapter ' + i + '</a></li>',
  );
  chapters.splice(28, 0, '<li><a href="pages/a.xhtml">Current chapter</a></li>');
  files["OPS/nav.xhtml"] = strToU8(
    '<html><body><nav><ol><li><a href="pages/b.xhtml">Part one</a><ol>' +
    chapters.join("") + '</ol></li></ol></nav></body></html>',
  );
  const page = await openPlugin(browser, {
    surface: "desk", width: 1020, height: 600, epub: Buffer.from(zipSync(files)).toString("base64"),
  });
  t.after(() => page.close());
  await openReference(page);
  const panel = page.locator(".book-contents");
  const list = panel.locator("nav");
  const current = list.locator("[aria-current]");
  await current.waitFor();
  const bounds = await list.boundingBox();
  const row = await current.boundingBox();
  assert.ok(row.y > bounds.y && row.y + row.height < bounds.y + bounds.height);
  assert.ok(await list.evaluate((el) => el.scrollTop > 0));
  const group = list.locator("button").first();
  assert.ok(await current.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft)) >
    await group.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft)));
  const field = panel.getByRole("searchbox");
  const initial = await field.boundingBox();
  await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  assert.deepEqual(await field.boundingBox(), initial);
  await page.getByLabel("Add bookmark").click();
  for (const width of [1020, 320]) {
    await page.setViewportSize({ width, height: 600 });
    for (const mode of ["Bookmarks", "Search book text", "Contents"]) {
      await panel.getByRole("button", { name: new RegExp("^" + mode) }).click();
      assert.ok(await list.evaluate((el) => {
        const aside = el.parentElement;
        const right = aside.getBoundingClientRect().right - parseFloat(getComputedStyle(aside).borderRightWidth);
        return Math.abs(el.getBoundingClientRect().right - right) < 1 && el.scrollWidth === el.clientWidth;
      }));
      assert.ok(await panel.evaluate((el) => el.scrollWidth === el.clientWidth));
    }
    await current.waitFor();
    assert.ok(await list.evaluate((el) => el.scrollTop > 0));
  }
});
test("reader navigation reveals the current section and keeps book searches separate", async (t) => {
  const chapters = [
    "晨光里的堤岸",
    "沿着河流出发",
    "穿过午后的松林",
    "湖畔的旧书店",
    "夏天的最后一班渡船",
    "夜航与星光",
  ];
  const nav =
    '<html><body><nav role="doc-toc"><ol><li><a href="pages/a.xhtml">序言</a></li><li><a href="pages/b.xhtml">第一卷　沿河而行</a><ol>' +
    chapters
      .map(
        (name, i) =>
          '<li><a href="pages/b.xhtml#place' +
          i +
          '">第' +
          (i + 1) +
          "章　" +
          name +
          "</a></li>",
      )
      .join("") +
    '</ol></li><li><a href="pages/b.xhtml#end">后记</a></li></ol></nav></body></html>';
  const text =
    "<html><body>" +
    chapters
      .map(
        (name, i) =>
          '<h1 id="place' +
          i +
          '">' +
          name +
          "</h1>" +
          "<p>到了清晨，窗外的水面泛起微光。远处的渡船缓慢靠岸，船尾划出的波纹在芦苇丛中散开。</p>".repeat(
            12,
          ),
      )
      .join("") +
    '<h1 id="end">后记</h1></body></html>';
  const files = unzipSync(epubFixture());
  files["OPS/nav.xhtml"] = strToU8(nav);
  files["OPS/pages/b.xhtml"] = strToU8(text);
  const page = await openPlugin(browser, {
    surface: "desk",
    width: 1180,
    height: 730,
    locale: "zh-CN",
    epub: Buffer.from(zipSync(files)).toString("base64"),
  });
  t.after(() => page.close());
  await page.evaluate(() => {
    window.demo.material = {
      id: "epub",
      title: "河岸手记：从晨光里的堤岸到夜航的最后一班渡船（沿河而行的四季旅行故事与自然观察笔记，收录作者手绘地图及未公开的书信）",
      renditionId: "r1",
      files: [{ format: "epub" }],
    };
  });
  await openReference(page);
  const panel = page.locator(".book-contents");
  await panel.getByText(/沿着河流出发/).click();
  const current = panel.locator("[aria-current=location]");
  await current.filter({ hasText: "沿着河流出发" }).waitFor();
  const header = page.getByRole("button", { name: "查看完整书名和章节" });
  const title = header.locator("strong");
  assert.ok(await title.evaluate((el) => el.scrollWidth > el.clientWidth));
  await header.click();
  const info = page.getByRole("dialog", { name: "查看完整书名和章节" });
  await info.waitFor();
  assert.match(await info.textContent(), /未公开的书信/);
  await page.keyboard.press("Escape");
  await info.waitFor({ state: "hidden" });
  const settings = page.getByLabel("阅读设置");
  await settings.click();
  const prefs = page.getByRole("dialog", { name: "阅读设置" });
  const choice = (name) => prefs.getByRole("button", { name, exact: true });
  await choice("暖纸").click();
  await choice("增大 · 字号").click();
  const size = prefs.getByRole("slider", { name: "字号" });
  await size.press("ArrowRight");
  assert.equal(await size.getAttribute("aria-valuenow"), "21");
  await choice("仅章节").click();
  await choice("完成").click();
  assert.match(await title.textContent(), /沿着河流出发/);
  await settings.click();
  await choice("隐藏").click();
  await page.keyboard.press("Escape");
  await prefs.waitFor({ state: "hidden" });
  assert.equal(await header.count(), 0);
  await settings.click();
  await choice("恢复默认").click();
  await choice("完成").click();
  assert.match(await title.textContent(), /未公开的书信/);
  await page.getByLabel("添加书签").click();
  await panel.getByText(/书签 · 1/).waitFor();
  await panel.getByRole("button", { name: /^收起/ }).click();
  assert.equal(await current.count(), 0);
  await panel.getByLabel("定位当前章节").click();
  await current.waitFor();
  await panel.getByRole("searchbox").fill("星光");
  assert.equal(await panel.locator("nav button").count(), 1);
  await panel.getByLabel("搜索全书正文").click();
  assert.equal(await panel.getByRole("searchbox").inputValue(), "星光");
  await panel.getByLabel("清除搜索").click();
  await panel.getByRole("searchbox").fill("清晨");
  await panel.locator("nav mark").first().waitFor();
  await fits(page);
});
test("EPUB cards open directly, sanitize markup and restore progress and bookmarks", async (t) => {
  const page = await openPlugin(browser, {
    surface: "desk", width: 320, theme: "dark", epub: epubFixture().toString("base64"),
  });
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
  const settings = page.getByLabel("Reading preferences");
  await settings.click();
  const dialog = page.getByRole("dialog", { name: "Reading preferences" });
  await dialog.getByRole("button", { name: "Chapter", exact: true }).click();
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
    0,
  );
  await dialog.getByRole("button", { name: "Done" }).click();
  await fits(page);
  await page.reload();
  await page.getByLabel("Remove bookmark").waitFor();
  assert.equal(
    await page.getByLabel("Show full title and chapter").textContent(),
    "The lake",
  );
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
test("ebook reader restores the sidebar and header from MuseCanto in a fresh desk", async (t) => {
  const runtime = fixture();
  runtime.options.epub = epubFixture();
  const page = await openPlugin(browser, { surface: "desk", runtime, width: 839 });
  t.after(() => page.close());
  await openReference(page);
  await page.getByLabel("Close panel").click();
  await page.getByLabel("Reading preferences").click();
  const dialog = page.getByRole("dialog", { name: "Reading preferences" });
  await dialog.getByRole("button", { name: "Hidden", exact: true }).click();
  await dialog.getByRole("button", { name: "Done" }).click();

  await page.getByLabel("Back to bookshelf").click();
  await page.locator(".epub-card").click();
  await page.locator(".typeset").waitFor();
  assert.equal(await page.locator(".book-contents").count(), 0);
  assert.equal(await page.getByLabel("Show full title and chapter").count(), 0);

  await page.close();
  runtime.storage.clear();
  runtime.boot();
  const reopened = await openPlugin(browser, { surface: "desk", runtime, width: 839 });
  t.after(() => reopened.close());
  await openReference(reopened);
  assert.equal(await reopened.locator(".book-contents").count(), 0);
  assert.equal(await reopened.getByLabel("Show full title and chapter").count(), 0);

  await reopened.setViewportSize({ width: 640, height: 760 });
  await reopened.getByLabel("Contents", { exact: true }).click();
  const panel = reopened.locator(".book-contents");
  await panel.getByRole("button", { name: "The lake" }).click();
  await panel.waitFor({ state: "hidden" });
  await reopened.getByLabel("Back to bookshelf").click();
  await reopened.locator(".epub-card").click();
  await panel.waitFor();
  assert.equal(await reopened.getByLabel("Show full title and chapter").count(), 0);

  runtime.options.beforeRequest = (_, params) => {
    if (params?.name === "update_ebook_reader_preferences") {
      runtime.options.beforeRequest = undefined;
      throw new Error("Temporary connection error");
    }
  };
  await reopened.getByLabel("Close panel").click();
  const error = reopened.getByRole("alert").filter({ hasText: "Could not save reading preferences." });
  await error.getByRole("button", { name: "Retry" }).click();
  await error.waitFor({ state: "hidden" });
  const saved = await runtime.desk("reader_preferences", { userId: "author" });
  assert.deepEqual(saved.result, { contentsOpen: false, header: "hidden" });
});
test("a failed EPUB request can retry or return to references", async (t) => {
  const page = await openPlugin(browser, { surface: "desk" });
  t.after(() => page.close());
  await page.evaluate((data) => (window.demo.epub = data), epubFixture().toString("base64"));
  await page.getByRole("tab", { name: "Bookshelf" }).click();
  await page.locator(".epub-card").waitFor();
  await page.evaluate(() => (window.demo.fail = true));
  await page.locator(".epub-card").click();
  await page.getByRole("alert").waitFor();
  await page.getByText("Retry").click();
  await page.locator(".typeset").waitFor();
  await page.getByLabel("Back to bookshelf").click();
  await page.locator(".epub-card").waitFor();
});
test("multi-paragraph highlights and comments persist in read-only mode, jump and edit", async (t) => {
  const page = await openPlugin(browser, { surface: "desk", width: 1280, epub: epubFixture().toString("base64") });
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
  await page.locator(".typeset").waitFor();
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
  await page.locator(".typeset").waitFor();
  assert.equal(await page.locator("mark[data-note]").count(), 1);
  await page.addInitScript(() => window.addEventListener("DOMContentLoaded", () => {
    window.demo.material = { files: [{ format: "azw3" }, { format: "mobi" }], renditionId: "r2", id: "different", title: "Another ID" };
  }));
  await page.reload();
  await page.getByText("AZW3 · MOBI").waitFor();
  await page.locator(".epub-card").click();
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
    epub: epubFixture().toString("base64"),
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
  await page.getByLabel("返回书架").click();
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
  const page = await openPlugin(browser, { surface: "desk", width: 1020, epub: epubFixture().toString("base64") });
  t.after(() => page.close());
  await page.getByRole("tab", { name: "Bookshelf" }).click();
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
  await page.locator("mark[data-note]").waitFor();
  await fits(page);
});
test("bookshelf finds a note across books and returns to its exact passage", async (t) => {
  const page = await openPlugin(browser, { surface: "desk", width: 1020, epub: epubFixture().toString("base64") });
  t.after(() => page.close());
  await openReference(page);
  await page.locator(".typeset a").click();
  await page.locator(".typeset p").nth(10).evaluate(el => getSelection().selectAllChildren(el));
  await page.getByText("Add note", {exact: true}).click();
  await page.getByLabel("Your thoughts").fill("A shelf observation");
  await page.getByText("Save note").click();
  await page.waitForFunction(() => window.demo.calls.some(c => c.name === "save_reading" && c.args.patch.notes?.length));
  await page.getByLabel("Back to bookshelf").click();
  await page.getByText("Reading notes", {exact:true}).click();
  await page.locator(".shelf-note").click();
  await page.locator(".typeset mark.note-focus").first().waitFor();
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

test("resident desk reopens lists, references and the reader without remote round trips", async (t) => {
  const runtime = fixture();
  const page = await openPlugin(browser, { surface: "desk", runtime });
  t.after(() => page.close());
  const revisit = async (selector) => {
    await page.locator(selector).waitFor();
    runtime.requests.length = 0;
    await page.goto("about:blank");
    await page.goto("https://plugin.test/desk");
    await page.locator(selector).waitFor();
    assert.deepEqual(runtime.requests, []);
    assert.equal(await page.locator(".loading,.progress").count(), 0);
  };
  await revisit(".story");
  await page.locator(".story h2 button").click();
  await revisit(".prose");
  assert.match(await page.locator(".prose").textContent(), /Old text/);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /Old text/);
  await page.locator(".reading-bar #nav button").click();
  await page.getByRole("tab").last().click();
  await revisit(".material");
  await page.getByLabel("Refresh", { exact: true }).click();
  await page.waitForFunction(() => document.querySelector("main").getAttribute("aria-busy") === "false");
  assert.equal(runtime.requests.at(-1).params.name, "list_reference_materials");
  await page.locator(".material").waitFor();
});

test("desk removes stale content on access loss and retries without the cache", async (t) => {
  const runtime = fixture();
  const page = await openPlugin(browser, { surface: "desk", runtime });
  t.after(() => page.close());
  await page.locator(".story").waitFor();
  runtime.options.now += 31_000;
  runtime.options.accessDenied = true;
  await page.reload();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator(".story").count(), 0);
  runtime.options.accessDenied = false;
  runtime.options.articles = [{ id: "doc", name: "After reconnecting", type: "document" }];
  await page.getByText("Retry").click();
  await page.getByText("After reconnecting", { exact: true }).waitFor();
});

for (const changeTab of [false, true]) {
  test("slow desk refresh " + (changeTab ? "respects newer navigation" : "updates visible results"), { timeout: 12000 }, async (t) => {
    const runtime = fixture();
    const page = await openPlugin(browser, { surface: "desk", runtime });
    t.after(() => page.close());
    await page.locator(".story").waitFor();
    runtime.options.now += 31_000;
    runtime.options.articles = [{ id: "doc", name: "Updated article", type: "document" }];
    const call = runtime.desk;
    const paused = Promise.withResolvers();
    const gate = Promise.withResolvers();
    const finished = Promise.withResolvers();
    runtime.desk = async (tool, args) => {
      if (!args.background) return call(tool, args);
      paused.resolve();
      await gate.promise;
      const result = await call(tool, args);
      finished.resolve();
      return result;
    };
    await page.reload();
    await page.locator(".story").waitFor();
    assert.equal(await page.locator(".story h2").textContent(), "Draft");
    assert.equal(await page.locator(".progress").count(), 0);
    await paused.promise;
    const references = page.getByRole("tab", { name: "References" });
    if (changeTab) await references.click();
    gate.resolve();
    await finished.promise;
    if (changeTab) {
      await page.locator(".material").waitFor();
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await references.getAttribute("aria-selected"), "true");
    } else {
      await page.getByText("Updated article", { exact: true }).waitFor();
    }
  });
}

test("desk resumes the selected workspace, library, page, reader and list position", async (t) => {
  const page = await openPlugin(browser, { surface: "desk", stories, width: 620, height: 420 });
  t.after(() => page.close());
  await page.locator("#picker-workspace").click();
  await page.getByRole("option").last().click();
  await page.evaluate(() => (window.demo.moreArticles = true));
  await page.locator("#picker-library").click();
  await page.getByRole("option").last().click();
  await page.getByText("Next page").click();
  await page.getByText("Previous page").waitFor();
  await page.locator(".story h2 button").last().click();
  await page.locator(".prose").waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("musecanto.navigation.author")));
  assert.ok(saved.listScroll > 100);
  assert.doesNotMatch(JSON.stringify(saved), /Street|Original text/);
  await page.addInitScript(() => window.addEventListener("DOMContentLoaded", () => {
    window.demo.markdown = "New content\n\n".repeat(80);
  }));
  await page.goto("about:blank");
  await page.goto("https://plugin.test/desk");
  await page.locator(".prose").waitFor();
  assert.match(await page.locator(".prose").textContent(), /New content/);
  assert.deepEqual(await page.evaluate(() => demo.calls.at(-1).args), {
    userId: "author", organizationSlug: "editorial-studio", documentId: "article-9",
  });
  await page.locator(".reading-page").evaluate((el) => el.scrollTo(0, 420));
  await page.reload();
  await page.waitForFunction(() => document.querySelector(".reading-page")?.scrollTop === 420);
  await page.locator(".reading-bar #nav button").click();
  await page.getByText("Previous page").waitFor();
  assert.equal(await page.evaluate(() => window.scrollY), saved.listScroll);
  assert.match(await page.locator("#picker-library").textContent(), /Field notes/);
  assert.match(await page.locator("#picker-workspace").textContent(), /Editorial studio/);
});

test("a failed restore keeps the list usable and retries the original article in source mode", async (t) => {
  const page = await openPlugin(browser, { surface: "desk" });
  t.after(() => page.close());
  await page.locator(".story h2 button").click();
  await page.getByLabel("Markdown source").click();
  await page.addInitScript(() => window.addEventListener("DOMContentLoaded", () => {
    window.demo.fail = "read_article";
  }));
  await page.reload();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator(".story h2 button").isEnabled(), true);
  await page.locator("#retry").click();
  await page.locator("pre.manuscript").waitFor();
  assert.equal(await page.evaluate(() => demo.calls.filter((c) => c.name === "read_article").length), 2);
});

test("desk restores submitted searches independently for references and articles", async (t) => {
  const page = await openPlugin(browser, { surface: "desk" });
  t.after(() => page.close());
  const search = page.locator("#article-search");
  await search.fill("spring");
  await search.press("Enter");
  await page.locator(".empty").waitFor();
  await page.getByRole("tab").last().click();
  await page.locator(".material").waitFor();
  await search.fill("canal");
  await search.press("Enter");
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("musecanto.navigation.author")).refsQuery === "canal");
  await page.reload();
  await page.locator(".material").waitFor();
  assert.equal(await search.inputValue(), "canal");
  await page.getByRole("tab").first().click();
  assert.equal(await search.inputValue(), "spring");
});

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

for (const [width, height, theme, locale, label] of [
  [1162, 835, "light", "en", "Loading…"],
  [1175, 422, "dark", "en", "Loading…"],
  [320, 520, "dark", "zh-CN", "正在加载…"],
]) {
  test("desk centers the branded startup at " + width + "x" + height, async (t) => {
    const page = await openPlugin(browser, { surface: "desk", width, height, theme, locale, pending: true });
    t.after(() => page.close());
    const loader = page.getByRole("status", { name: label });
    await loader.waitFor();
    const box = await loader.boundingBox();
    assert.ok(Math.abs(box.y + box.height / 2 - height / 2) < 1);
    assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 1);
    assert.equal(await loader.getByText("MuseCanto").count(), 1);
    assert.equal(await loader.getByText(label).count(), 1);
    const mark = loader.locator(".brand-loading-mark");
    assert.equal((await mark.boundingBox()).width, 64);
    const track = loader.locator(".brand-loading-track");
    const motion = () => track.evaluate((el) => getComputedStyle(el, "::after").animationName);
    const trackBox = await track.boundingBox();
    assert.equal(trackBox.width, 96);
    assert.equal(trackBox.height, 2);
    assert.equal(await motion(), "brand-loading-progress");
    assert.match(await page.evaluate(() => getComputedStyle(document.body).backgroundImage), /radial-gradient/);
    if (width === 320) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await motion(), "none");
    }
    assert.equal(await page.locator(".mast,.welcome,.landscape,.loading").count(), 0);
    await fits(page);
    await page.evaluate(() => { window.demo.pending = false; window.demo.resume(); });
    await page.locator(".mast").waitFor();
    assert.equal(await loader.count(), 0);
  });
}

test("desk startup replaces the brand loader with an error and can retry", async (t) => {
  const page = await openPlugin(browser, { surface: "desk", pending: true });
  t.after(() => page.close());
  const loader = page.getByRole("status", { name: "Loading…" });
  await loader.waitFor();
  await page.evaluate(() => {
    window.demo.pending = false;
    window.demo.fail = "article_picker";
    window.demo.resume();
  });
  await page.getByRole("alert").waitFor();
  assert.equal(await loader.count(), 0);
  await page.getByRole("button", { name: "Retry" }).click();
  await page.locator(".mast").waitFor();
  assert.equal(await page.getByRole("alert").count(), 0);
});

test("new chat picker keeps its opening height even with only one result", async (t) => {
  const page = await openPlugin(browser, { surface: "start-picker", width: 360, pending: true });
  t.after(() => page.close());
  await page.locator(".quick .loading").waitFor();
  const before = await page.locator("main").boundingBox();
  await page.waitForFunction(() => !!window.demo.resume);
  await page.evaluate(() => { window.demo.pending = false; window.demo.resume(); });
  await page.locator(".picker-results").waitFor();
  assert.equal(before.height, 448);
  assert.equal((await page.locator("main").boundingBox()).height, before.height);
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
  const loader = await page.locator(".loading .brand-loading").boundingBox();
  for (const [axis, size] of [["x", "width"], ["y", "height"]]) {
    assert.ok(Math.abs(loader[axis] + loader[size] / 2 - area[axis] - area[size] / 2) < 1);
  }
  assert.equal(await page.locator('[data-slot="skeleton"]').count(), 0);
  assert.equal(area.height, 365);
  assert.equal(await page.locator(".compact-head").count(), 0);
  await page.evaluate(() => {
    window.demo.pending = false;
    window.demo.resume();
  });
  const list = page.locator(".picker-results");
  await list.waitFor();
  assert.equal((await page.locator("main").boundingBox()).height, area.height);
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
  await page.locator(".reading-page").evaluate((el) => el.scrollTop = 800);
  await page.locator(".reading-bar .cite").click();
  assert.equal(await title.textContent(), "第二篇");
  assert.ok(await guide.evaluate((el) => {
    const box = el.getBoundingClientRect(), main = el.closest("main");
    return main.querySelector(".reading-page").scrollTop === 800 &&
      box.top >= 0 && box.bottom <= main.getBoundingClientRect().bottom;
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

test("article readers resolve MuseCanto images without rewriting Markdown or fetching other hosts", async (t) => {
  const origin = "https://assets.musecanto.com";
  const path = "/author/sv-books/2026_05_12_editorimg_example.png";
  const markdown = [
    '![Cover](' + path + ' "Spring")',
    "Inline ![Map](" + origin + "/org/books/map.png?v=2) here.",
    "![Missing](books/missing.png)",
    "![External](https://assets.musecanto.com.example.org/x.png)",
    "![Other](//example.org/x.png)",
    "![Unsafe](javascript:alert(1))",
  ].join("\n\n");
  for (const [surface, trigger, theme, locale] of [
    ["desk", ".story h2 button", "light", "en"],
    ["picker", ".read-row", "dark", "zh-CN"],
    ["article", "#read-article", "dark", "en"],
  ]) {
    const page = await openPlugin(browser, { surface, theme, locale, width: 320 });
    t.after(() => page.close());
    const requests = [];
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (request.resourceType() !== "image" || request.url() === "https://plugin.test/icon.png")
        return route.fallback();
      requests.push(request.url());
      if (request.url().endsWith("missing.png")) return route.fulfill({ status: 404 });
      return route.fulfill({ path: "plugin/icon.png", contentType: "image/png" });
    });
    await page.evaluate((text) => { window.demo.markdown = text; }, markdown);
    await page.locator(trigger).click();
    await page.locator(".prose em").filter({ hasText: "Missing" }).waitFor();
    const images = page.locator(".prose img");
    await images.evaluateAll((nodes) => Promise.all(nodes.map((img) => img.decode())));
    assert.equal(await images.count(), 2);
    assert.equal(await images.first().getAttribute("title"), "Spring");
    assert.deepEqual(requests.sort(), [
      origin + path,
      origin + "/books/missing.png",
      origin + "/org/books/map.png?v=2",
    ]);
    assert.deepEqual(await page.locator(".prose em").allTextContents(), ["Missing", "External", "Other", "Unsafe"]);
    await fits(page);
    await page.getByRole("button", { name: locale === "en" ? "Markdown source" : "Markdown 原文" }).click();
    assert.equal(await page.locator(".manuscript").textContent(), markdown);
  }
});

test("article wallpaper extends through the toolbar, formatted text and Markdown source", async (t) => {
  const title = "Along the river";
  const markdown = "# " + title + "\n\n## Morning\n\nA first line.\n\n# A different title\n\n" +
    "Across the water.\n\n".repeat(50);
  for (const [surface, theme, width] of [["desk", "light", 880], ["picker", "dark", 320]]) {
    const page = await openPlugin(browser, { surface, width, height: 560, theme, stories: [[title, "Excerpt"]] });
    t.after(() => page.close());
    await page.addStyleTag({ content: "html, body { background-color: transparent !important; }" });
    await page.evaluate((text) => { window.demo.markdown = text; }, markdown);
    await page.locator(surface === "desk" ? ".story h2 button" : ".read-row").click();
    await page.locator(".prose").waitFor();
    const bar = page.locator(".reading-bar");
    const background = (selector) => page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
    const transparent = "rgba(0, 0, 0, 0)";
    assert.match(await background("main"), /\/ 0\.12\)$/);
    for (const selector of [".reader", ".reading-bar", ".reading-page", ".reading-content", ".prose"]) {
      assert.equal(await background(selector), transparent, selector);
    }
    const toolbar = () => bar.evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.backgroundColor, style.backdropFilter, getComputedStyle(el, "::before").content];
    });
    assert.deepEqual(await toolbar(), [transparent, "none", "none"]);
    const viewport = page.locator(".reading-page");
    await viewport.evaluate((el) => el.scrollTo(0, 420));
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".reading-title")).opacity === "1");
    assert.deepEqual(await toolbar(), [transparent, "none", "none"]);
    assert.equal(await viewport.evaluate((el) => el.scrollTop), 420);
    const header = await bar.boundingBox();
    assert.equal((await viewport.boundingBox()).y, header.y + header.height);
    assert.deepEqual(await page.locator(".reader h1").allTextContents(), [title, "A different title"]);
    await page.getByRole("button", { name: "Markdown source" }).click();
    assert.equal(await page.locator(".manuscript").textContent(), markdown);
    assert.equal(await background(".manuscript"), transparent);
    await fits(page);
  }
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
    await page.keyboard.press("PageDown");
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector(".reading-title")).opacity === "1",
    );
    assert.ok(await page.locator(".reading-page").evaluate((el) => el.scrollTop > 0));
    const bar = page.locator(".reading-bar");
    assert.ok(Math.abs((await bar.boundingBox()).y) < 1);
    assert.equal(await page.evaluate(() => window.scrollY), 0);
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
  test("desk reading and references · " + label, async (t) => {
    const page = await openPlugin(browser, { ...options, surface: "desk" });
    t.after(() => page.close());
    await page.locator(".feature").waitFor();
    await fits(page);
    const zh = options.locale === "zh-CN";
    const tabs = page.getByRole("tab");
    assert.deepEqual(await tabs.allTextContents(), zh
      ? ["稿件库", "书架", "素材库"]
      : ["Articles", "Bookshelf", "References"]);
    assert.equal(await page.locator(".story [aria-pressed]").count(), 0);
    await page.locator(".story").getByRole("button", { name: zh ? "暂选此稿" : "Keep for a task" }).waitFor();
    await page.locator(".story h2 button").click();
    await page.locator(".prose").waitFor();
    await page.reload();
    await page.locator(".prose").waitFor();
    await fits(page);
    await page.locator(".reading-bar #nav button").click();
    assert.equal(await page.getByRole("tab", { name: zh ? "稿件库" : "Articles" }).getAttribute("aria-selected"), "true");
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
  await page.getByLabel("Article body").waitFor();
  assert.equal(await page.getByLabel("Article body").inputValue(), "A line of text");
  await page.getByRole("button", { name: "Preview before saving" }).click();
  await page.locator(".preview").waitFor();
  assert.deepEqual(await page.evaluate(() => window.demo.calls.map((c) => c.name)), [
    "article_picker",
    "propose_article",
  ]);
  await page.addInitScript(() => window.addEventListener("DOMContentLoaded", () => {
    window.demo.proposal = {
      proposalId: "draft-review", label: "Create article", organizationSlug: "personal",
      platform: { key: "zhihu", name: "知乎", nameEn: "Zhihu" },
      title: "My draft", text: "A line of text",
    };
  }));
  await page.reload();
  await page.locator(".preview").waitFor();
  await page.getByText("Article icon: Zhihu", { exact: false }).waitFor();
  assert.deepEqual(await page.evaluate(() => demo.calls.map((c) => c.name)), ["article_picker"]);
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
