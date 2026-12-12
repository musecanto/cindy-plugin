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
    await page.locator(".focused > button").click();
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
    await page.locator(".sheet").waitFor();
    assert.equal(await page.evaluate(() => window.demo.calls.at(-1).name), "remember_article");
    const read = page.getByRole("button", {
      name: options.locale === "en" ? "Read in Cindy" : "在 Cindy 阅读",
    });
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
      args: { organizationSlug: "personal", documentId: "draft", userId: "author" },
    });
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
