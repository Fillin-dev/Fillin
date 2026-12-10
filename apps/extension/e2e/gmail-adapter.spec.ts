import { test, expect } from "./fixtures";
import { upgradeFixtureLibrary } from "./library-fixture";

// Local contract fixture only. Live Gmail outcomes are documented separately.
test.beforeEach(async ({ extensionWorker, page }) => {
  await extensionWorker.evaluate(() =>
    chrome.storage.local.set({
      fillin_first_use: "done",
      fillin_snippets: [
        {
          id: "hello",
          trigger: "/hello",
          content: "Hello there!",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "lines",
          trigger: "/lines",
          content: "First\nSecond 🐴",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    }),
  );
  await upgradeFixtureLibrary(extensionWorker);
  await page.route("https://mail.google.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="en"><body><h1>Local Gmail adapter contract</h1><input aria-label="Subject"><input aria-label="Password" type="password"><section aria-label="Compose A"><div contenteditable="true" role="textbox" aria-label="Message Body"></div></section><section aria-label="Compose B"><div contenteditable="true" role="textbox" aria-label="Message Body"></div></section><div contenteditable="true" role="textbox" aria-label="Other editor"></div></body></html>',
    }),
  );
  await page.goto("https://mail.google.com/mail/u/0/");
  await expect(async () => {
    const palette = page.locator("#fillin-command-palette-host");
    if (await palette.isVisible()) {
      await palette.locator("input").press("Escape");
      await expect(palette).toBeHidden();
    }
    await page
      .getByRole("textbox", { name: "Message Body", exact: true })
      .first()
      .click();
    await page.keyboard.press("Control+Shift+K");
    await expect(
      page
        .locator("#fillin-command-palette-host")
        .getByText("/hello", { exact: true }),
    ).toBeVisible({ timeout: 500 });
    await palette.locator("input").press("Escape");
    await expect(palette).toBeHidden();
  }).toPass();
});

test("Gmail contract: trigger replacement is one native undo/redo step with cursor and suffix intact", async ({
  page,
}) => {
  const field = page
    .getByRole("textbox", { name: "Message Body", exact: true })
    .first();
  await field.pressSequentially("Before /hello after");
  for (let n = 0; n < 6; n++) await field.press("ArrowLeft");
  await field.press("Control+Space");
  await expect(field).toHaveText("Before Hello there! after");
  await field.press("ControlOrMeta+z");
  await expect(field).toHaveText("Before /hello after");
  await field.press("ControlOrMeta+Shift+z");
  await expect(field).toHaveText("Before Hello there! after");
  await field.pressSequentially("|");
  await expect(field).toHaveText("Before Hello there!| after");
});

test("Gmail contract: multiline insertion preserves formatting and the other compose, with native undo", async ({
  page,
}) => {
  const fields = page.getByRole("textbox", {
    name: "Message Body",
    exact: true,
  });
  await fields.nth(1).fill("Keep separate");
  await fields.first().fill("Before /lines after");
  await fields.first().evaluate((element) => {
    element.innerHTML = "<b>Before</b> /lines <i>after</i>";
    const range = document.createRange();
    range.setStart(element.childNodes[1], 7);
    range.collapse(true);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await fields.first().press("Control+Space");
  await expect(fields.first()).toHaveText(/Before.*First.*Second 🐴.*after/s);
  await expect(fields.first().locator("b")).toHaveText("Before");
  await expect(fields.first().locator("i")).toHaveText("after");
  await expect(fields.nth(1)).toHaveText("Keep separate");
  await fields.first().press("ControlOrMeta+z");
  await expect(fields.first()).toHaveText("Before /lines after");
});

test("Gmail contract: non-body, protected and removed compose fields are excluded", async ({
  page,
}) => {
  for (const name of ["Subject", "Password", "Other editor"]) {
    const field = page.getByLabel(name, { exact: true });
    await field.fill("/hello");
    await field.press("Control+Space");
    if (name === "Other editor") await expect(field).toHaveText("/hello");
    else await expect(field).toHaveValue("/hello");
  }
  const body = page
    .getByRole("textbox", { name: "Message Body", exact: true })
    .first();
  await body.fill("/hello");
  await body.evaluate((element) =>
    element.setAttribute("aria-readonly", "true"),
  );
  await body.press("Control+Space");
  await expect(body).toHaveText("/hello");
});

test("Gmail contract: palette insertion into an empty compose uses native editing and can undo", async ({
  page,
}) => {
  const body = page
    .getByRole("textbox", { name: "Message Body", exact: true })
    .first();
  await body.click();
  await body.press("Control+Shift+K");
  const input = page.locator("#fillin-command-palette-host input");
  await input.fill("/hello");
  await input.press("Enter");
  await expect(body).toHaveText("Hello there!");
  await body.press("ControlOrMeta+z");
  await expect(body).toHaveText("");
});

test("Gmail contract: the exact expansion uses browser history before a host undo shortcut", async ({
  page,
}) => {
  // Reproduce the observed distinction: Gmail's own shortcut history can discard
  // more than the extension replacement even when native browser undo is intact.
  await page.evaluate(() => {
    document.addEventListener(
      "keydown",
      (event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "z" &&
          !event.shiftKey
        ) {
          const body = (event.target as Element).closest(
            '[aria-label="Message Body"]',
          );
          if (body) {
            event.preventDefault();
            body.textContent = "B";
          }
        }
      },
      true,
    );
  });
  const body = page
    .getByRole("textbox", { name: "Message Body", exact: true })
    .first();
  await body.pressSequentially("Before /hello after");
  for (let i = 0; i < 6; i++) await body.press("ArrowLeft");
  await body.press("Control+Space");
  await expect(body).toHaveText("Before Hello there! after");
  await body.press("ControlOrMeta+z");
  await expect(body).toHaveText("Before /hello after");
  await body.press("ControlOrMeta+y");
  await expect(body).toHaveText("Before Hello there! after");
  // Once the draft differs, the host keeps ownership of ordinary typing undo.
  await body.pressSequentially("new typing");
  await body.press("ControlOrMeta+z");
  await expect(body).toHaveText("B");
});
