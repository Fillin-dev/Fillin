import { test, expect } from './fixtures';
import { upgradeFixtureLibrary } from './library-fixture';

// Experiments only. Nothing in this file is a shipped adapter or Gmail support claim.
test.beforeEach(async ({ extensionWorker, page }) => {
  await extensionWorker.evaluate(async () => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({
      fillin_first_use: 'done',
      fillin_snippets: [
        {
          id: 'email',
          trigger: '/email',
          content: 'test@example.com',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
  });
  await upgradeFixtureLibrary(extensionWorker);
  await page.goto('/managed-editor-feasibility');
  // Wait for the actual installed extension before using the hotkey.
  await expect(async () => {
    await page.getByLabel('Message A', { exact: true }).click();
    await page.keyboard.press('Control+Shift+K');
    await expect(
      page
        .locator('#fillin-command-palette-host')
        .getByText('/email', { exact: true }),
    ).toBeVisible({ timeout: 500 });
    await page.keyboard.press('Escape');
  }).toPass();
});

test.afterEach(async ({ page }, testInfo) => {
  await testInfo.attach('local-experiment-environment', {
    body: JSON.stringify({
      scope: 'Local fixture only; not Gmail verification',
      userAgent: await page.evaluate(() => navigator.userAgent),
    }),
    contentType: 'application/json',
  });
});

test('feasibility: a visible DOM replacement can be rejected by the persisted editor model', async ({
  page,
}) => {
  const field = page.getByLabel('Message A', { exact: true });
  await field.fill('/email');
  await expect(page.getByLabel('Saved model A')).toHaveText('/email');
  await field.press('Control+Space');
  await expect(field).toHaveText('test@example.com');
  await expect(page.getByLabel('Saved model A')).toHaveText('/email');
  expect(
    await page.evaluate(() =>
      (window as any).fixtureEvents.some(
        (event: any) => event.type === 'input' && !event.trusted,
      ),
    ),
  ).toBe(true);
  await page.reload();
  await expect(field).toHaveText('/email');
});

test('feasibility: a browser insertText candidate retains surrounding formatting and persists only in the chosen compose', async ({
  page,
}) => {
  const a = page.getByLabel('Message A', { exact: true }),
    b = page.getByLabel('Message B', { exact: true });
  await a.fill('Before /email after');
  await b.fill('Keep this separate');
  const result = await a.evaluate((element) => {
    element.focus();
    element.innerHTML = '<strong>Before</strong> /email <em>after</em>';
    const node = element.childNodes[1];
    const range = document.createRange();
    range.setStart(node, 1);
    range.setEnd(node, 7);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    return document.execCommand(
      'insertText',
      false,
      'First line\nSecond line 🐴',
    );
  });
  expect(result).toBe(true);
  await expect(a).toHaveText(/Before.*First line.*Second line 🐴.*after/s);
  await expect(a.locator('strong')).toHaveText('Before');
  await expect(a.locator('em')).toHaveText('after');
  await expect(b).toHaveText('Keep this separate');
  const saved = await page.getByLabel('Saved model A').innerText();
  expect(saved).toContain('Second line 🐴');
  await page.reload();
  await expect(a).toHaveText(/Before.*First line.*Second line 🐴.*after/s);
  await expect(a.locator('strong')).toHaveText('Before');
  await expect(a.locator('em')).toHaveText('after');
  await expect(b).toHaveText('Keep this separate');
});

test('feasibility: native text editing has an undo event accepted by the fixture', async ({
  page,
}) => {
  const field = page.getByLabel('Message A', { exact: true });
  await field.pressSequentially('Before /email after');
  await field.evaluate((element) => {
    element.focus();
    const range = document.createRange();
    range.setStart(element.firstChild!, 7);
    range.setEnd(element.firstChild!, 13);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand('insertText', false, 'Expanded');
  });
  await expect(field).toHaveText('Before Expanded after');
  await field.press('ControlOrMeta+z');
  await expect(field).toHaveText('Before /email after');
  await expect(page.getByLabel('Saved model A')).toContainText('/email');
});

test('feasibility: synthetic paste is not a browser paste or evidence of media ingestion', async ({
  page,
}) => {
  const field = page.getByLabel('Message A', { exact: true });
  await field.fill('Unchanged');
  const trusted = await field.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(['fake fixture bytes'], 'test.png', { type: 'image/png' }),
    );
    const event = new ClipboardEvent('paste', {
      clipboardData: transfer,
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(event);
    return event.isTrusted;
  });
  expect(trusted).toBe(false);
  await expect(field).toHaveText('Unchanged');
  await expect(page.getByLabel('Saved model A')).toHaveText('Unchanged');
});

test('feasibility: a locally displayed image is not proof that the application saved it', async ({
  page,
}) => {
  const field = page.getByLabel('Message A', { exact: true });
  await field.fill('Caption ');
  await field.evaluate((element) => {
    element.focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand(
      'insertHTML',
      false,
      '<img alt="Synthetic fixture" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==">',
    );
  });
  await expect(field.locator('img')).toHaveCount(1);
  await expect(page.getByLabel('Saved model A')).not.toContainText('<img');
  await page.reload();
  await expect(field.locator('img')).toHaveCount(0);
});
