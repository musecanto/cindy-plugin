import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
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

for (const options of [
  { locale: "zh-CN", theme: "light", width: 640 },
  { locale: "zh-CN", theme: "dark", width: 320 },
  { locale: "en", theme: "light", width: 320 },
  { locale: "en", theme: "dark", width: 640 },
]) {
  const label = Object.values(options).join(" / ");
  test("workspace preferences and keyboard navigation · " + label, async (t) => {
    const page = await openPlugin(browser, { ...options, surface: "settings" });
    t.after(() => page.close());
    const trigger = page.getByRole("combobox");
    await trigger.press("Enter");
    await page.getByRole("listbox").waitFor();
    assert.equal(await page.getByRole("option", { selected: true }).count(), 1);
    await trigger.press("End");
    await trigger.press("Escape");
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("musecanto.workspace.author")),
      null,
    );
    await trigger.press("ArrowDown");
    await trigger.press("End");
    await trigger.press("Enter");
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
    await trigger.press("Tab");
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    await page.locator("summary").click();
    await page.locator("#write").waitFor();
    await fits(page);
  });
  test("browse, search, retry and keep a candidate · " + label, async (t) => {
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
    await books.press(options.locale === "en" ? "f" : "End");
    await books.press("Enter");
    await page.waitForFunction(() => window.demo.calls.at(-1)?.args.bookId === "notes");
    await page.locator("#article-search").fill("missing");
    await page.locator("#article-search").press("Enter");
    await page.locator("main > p").waitFor();
    await page.evaluate(() => (window.demo.fail = true));
    await page.locator("form button[type=button]").click();
    await page.locator("#retry").click();
    await page.locator(".result button").click();
    await page.locator(".sheet").waitFor();
    assert.equal(await page.evaluate(() => window.demo.calls.at(-1).name), "remember_article");
    const read = page.getByRole("button", { name: options.locale === "en" ? "Read in Cindy" : "在 Cindy 阅读" });
    await read.click();
    const manuscript = page.locator(".reader .manuscript");
    await manuscript.waitFor();
    assert.equal(await manuscript.textContent(), "# A quiet morning\n\n<em>Original text</em>");
    assert.equal(await manuscript.locator("em").count(), 0);
    assert.deepEqual(await page.evaluate(() => window.demo.calls.at(-1)), {
      name: "read_article",
      args: { organizationSlug: "personal", documentId: "draft", userId: "author" },
    });
    await fits(page);
    await page.getByRole("button", { name: options.locale === "en" ? "Back to article details" : "返回稿件信息" }).click();
    assert.equal(await read.evaluate((el) => el === document.activeElement), true);
    await fits(page);
  });
  test("attached material and revision controls · " + label, async (t) => {
    const page = await openPlugin(browser, { ...options, surface: "article" });
    t.after(() => page.close());
    await page.evaluate(() => (window.demo.markdown = ""));
    await page.locator("#read-article").click();
    await page.locator(".reader .empty").waitFor();
    await page.locator(".reader button").click();
    assert.equal(await page.evaluate(() => window.demo.openedUrl), "https://musecanto.com/dashboard/personal/books/essays/draft");
    await page.locator("#nav button").click();
    await page.locator("main > button").click();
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
  const list = page.getByRole("listbox");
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
