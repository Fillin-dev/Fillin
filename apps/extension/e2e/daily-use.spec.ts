import {
  test,
  expect,
  openExtensionWindow,
  waitForExtension,
} from './fixtures';
import { upgradeFixtureLibrary } from './library-fixture';
import type { Page, Worker } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const card = (page: Page, trigger: string) =>
  page
    .locator('.snippet-card')
    .filter({ has: page.getByRole('button', { name: trigger, exact: true }) });
async function duplicate(page: Page, trigger: string) {
  const row = card(page, trigger);
  await row.locator('summary').press('Enter');
  await row.getByRole('button', { name: 'Duplicate', exact: true }).click();
}
const recentIds = (worker: Worker) =>
  worker.evaluate(
    async () =>
      (
        await chrome.storage.local.get('fillin_recent_activity')
      ).fillin_recent_activity?.items.map((item: { id: string }) => item.id) ??
      [],
  );

test('simultaneous website insertions retain both identities and replayed events do not move recency', async ({
  page,
  popup,
  context,
  extensionWorker,
}) => {
  const other = await context.newPage();
  await page.goto('/');
  await waitForExtension(page);
  await other.goto('/');
  await waitForExtension(other);
  const first = page.getByLabel('Multiline input'),
    second = other.getByLabel('Multiline input');
  await first.fill('/email');
  await second.fill('/inline');
  await Promise.all([
    first.press('Control+Space'),
    second.press('Control+Space'),
  ]);
  await expect(first).toHaveValue('test@example.com');
  await expect
    .poll(async () => (await recentIds(extensionWorker)).sort())
    .toEqual(['email', 'inline']);
  const before = await extensionWorker.evaluate(
    async () =>
      (await chrome.storage.local.get('fillin_recent_activity'))
        .fillin_recent_activity,
  );
  const response = await popup.evaluate(
    async (state) =>
      chrome.runtime.sendMessage({
        type: 'FILLIN_STORAGE_UPDATE',
        operation: 'recordRecent',
        event: {
          id: state.items[0].id,
          updatedAt: state.items[0].updatedAt,
          eventId: state.eventIds[0],
          generation: state.generation,
        },
      }),
    before,
  );
  expect(response).toEqual({ ok: true, value: false });
  expect(
    await extensionWorker.evaluate(
      async () =>
        (await chrome.storage.local.get('fillin_recent_activity'))
          .fillin_recent_activity,
    ),
  ).toEqual(before);
});
test.beforeEach(async ({ extensionWorker }) => {
  await extensionWorker.evaluate(async () => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({
      fillin_first_use: 'done',
      fillin_snippets: [
        {
          id: 'email',
          trigger: '/email',
          content: 'test@example.com',
          tags: ['work'],
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'reply',
          trigger: '/reply',
          content: 'Hi {{name}}, {{name}}{{cursor}}',
          tags: ['support'],
          templateVersion: 1,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'inline',
          trigger: '/inline',
          content: 'Hi {{name}}',
          templateVersion: 1,
          editAfterInsert: true,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
  });
  await upgradeFixtureLibrary(extensionWorker);
});

test('duplicate template drafts cancel safely, resolve concurrent collisions and keep the source intact', async ({
  popup,
  context,
  extensionWorker,
  extensionId,
}) => {
  await duplicate(popup, '/reply');
  await expect(popup.getByLabel('Shortcut', { exact: true })).toHaveValue(
    'reply-copy',
  );
  await expect(popup.getByLabel('Use template values')).toBeChecked();
  await expect(popup.getByLabel('Expanded text', { exact: true })).toHaveValue(
    'Hi {{name}}, {{name}}{{cursor}}',
  );
  await popup.getByRole('button', { name: 'Go back' }).click();
  expect(
    await extensionWorker.evaluate(
      async () =>
        (await chrome.storage.local.get('fillin_snippets')).fillin_snippets
          .snippets.length,
    ),
  ).toBe(3);
  const other = await openExtensionWindow(
    context,
    extensionWorker,
    extensionId,
  );
  await duplicate(popup, '/reply');
  await duplicate(other, '/reply');
  await popup
    .getByLabel('Expanded text', { exact: true })
    .fill('Changed {{name}}');
  await popup
    .getByRole('button', { name: 'Save Duplicate', exact: true })
    .click();
  await expect(
    other.getByRole('button', { name: 'Save Duplicate', exact: true }),
  ).toBeDisabled();
  await other.getByLabel('Shortcut', { exact: true }).fill('reply-copy-2');
  await other
    .getByRole('button', { name: 'Save Duplicate', exact: true })
    .click();
  await expect(
    other.getByRole('button', { name: 'Create Snippet', exact: true }),
  ).toBeVisible();
  const library = await extensionWorker.evaluate(
    async () =>
      (await chrome.storage.local.get('fillin_snippets')).fillin_snippets,
  );
  expect(
    library.snippets.find((snippet: { id: string }) => snippet.id === 'reply')
      .content,
  ).toBe('Hi {{name}}, {{name}}{{cursor}}');
  expect(library.snippets).toHaveLength(5);
  expect(Object.keys(library.pins)).toHaveLength(0);
});

test('a changed source requires a choice while preserving a duplicate draft', async ({
  popup,
  context,
  extensionWorker,
  extensionId,
}) => {
  const other = await openExtensionWindow(
    context,
    extensionWorker,
    extensionId,
  );
  await duplicate(popup, '/email');
  await popup
    .getByLabel('Expanded text', { exact: true })
    .fill('My separate draft');
  await card(other, '/email')
    .getByRole('button', { name: 'Edit snippet', exact: true })
    .click();
  await other.getByLabel('Expanded text', { exact: true }).fill('Newer source');
  await other
    .getByRole('button', { name: 'Update Snippet', exact: true })
    .click();
  await expect(
    popup.getByText(
      'The source changed or was removed. Your draft is preserved.',
    ),
  ).toBeVisible();
  await expect(popup.getByLabel('Expanded text', { exact: true })).toHaveValue(
    'My separate draft',
  );
  await expect(
    popup.getByRole('button', { name: 'Save Duplicate', exact: true }),
  ).toBeDisabled();
  await popup
    .getByRole('checkbox', {
      name: 'Keep my captured draft as a separate snippet',
    })
    .check();
  await popup
    .getByRole('button', { name: 'Save Duplicate', exact: true })
    .click();
  await expect(card(other, '/email-copy')).toContainText('My separate draft');
  await expect(card(other, '/email')).toContainText('Newer source');
});

test('pins synchronize across windows, intersect search and tags, and leave content revisions unchanged', async ({
  popup,
  context,
  extensionWorker,
  extensionId,
}, testInfo) => {
  const other = await openExtensionWindow(
    context,
    extensionWorker,
    extensionId,
  );
  await Promise.all([
    popup.getByRole('button', { name: 'Pin /email', exact: true }).click(),
    other.getByRole('button', { name: 'Pin /reply', exact: true }).click(),
  ]);
  await expect(
    popup.getByRole('button', { name: 'Unpin /reply', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await popup.getByRole('button', { name: 'Pinned', exact: true }).click();
  await expect(popup.locator('.snippet-card')).toHaveCount(2);
  await popup.getByRole('button', { name: '#work', exact: true }).click();
  await expect(popup.locator('.snippet-card')).toHaveCount(1);
  await popup.getByRole('searchbox').fill('missing');
  await expect(popup.locator('.snippet-card')).toHaveCount(0);
  await expect(popup.getByRole('heading', { name: 'No results', exact: true })).toBeVisible();
  await popup
    .getByRole('button', { name: 'Clear filters', exact: true })
    .first()
    .click();
  await expect(popup.locator('.snippet-card')).toHaveCount(3);
  const state = await extensionWorker.evaluate(
    async () =>
      (await chrome.storage.local.get('fillin_snippets')).fillin_snippets,
  );
  expect(
    state.snippets.every(
      (snippet: { updatedAt: number }) => snippet.updatedAt === 1,
    ),
  ).toBe(true);
  expect(Object.keys(state.pins)).toHaveLength(2);
  await popup.setViewportSize({ width: 400, height: 700 });
  await popup
    .locator('body')
    .screenshot({ path: testInfo.outputPath('daily-library.png') });
  await popup.locator('.snippet-card summary').first().press('Enter');
  await popup.locator('.snippet-card summary').first().press('Escape');
  await expect(popup.locator('.snippet-card summary').first()).toBeFocused();
  expect((await new AxeBuilder({ page: popup }).analyze()).violations).toEqual(
    [],
  );
});

test('all insertion entry points report confirmed use, including templates and inline fields', async ({
  popup,
  page,
  extensionWorker,
}) => {
  await page.goto('/');
  await waitForExtension(page);
  const field = page.getByLabel('Multiline input');
  await field.fill('/email');
  await field.press('Control+Space');
  await expect(field).toHaveValue('test@example.com');
  await expect.poll(() => recentIds(extensionWorker)).toEqual(['email']);
  await field.fill('');
  await field.press('Control+Shift+K');
  const palette = page.locator('#fillin-command-palette-host');
  await palette.locator('input').fill('/reply');
  await palette.locator('input').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Fill in snippet' });
  await dialog.getByLabel('Name', { exact: true }).fill('Private Answer');
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect
    .poll(() => recentIds(extensionWorker))
    .toEqual(['reply', 'email']);
  await popup
    .getByRole('checkbox', { name: 'Suggest shortcuts while typing' })
    .check();
  await field.fill('/ema');
  await page
    .getByRole('button', { name: 'Insert /email', exact: true })
    .click();
  await expect
    .poll(() => recentIds(extensionWorker))
    .toEqual(['email', 'reply']);
  await field.fill('/inline');
  await field.press('Control+Space');
  await expect
    .poll(() => recentIds(extensionWorker))
    .toEqual(['inline', 'email', 'reply']);
  await field.press('Escape');
  await popup.getByRole('button', { name: 'Recent', exact: true }).click();
  await expect(popup.locator('.snippet-card .snippet-trigger')).toHaveText([
    '/inline',
    '/email',
    '/reply',
  ]);
  await popup.reload();
  await popup.getByRole('button', { name: 'Recent', exact: true }).click();
  await expect(popup.locator('.snippet-card')).toHaveCount(3);
  const state = await extensionWorker.evaluate(
    async () =>
      (await chrome.storage.local.get('fillin_recent_activity'))
        .fillin_recent_activity,
  );
  expect(JSON.stringify(state)).not.toContain('Private Answer');
  expect(JSON.stringify(state)).not.toContain('http');
  expect(state.eventIds).toHaveLength(4);
});

test('clearing recent activity wins against an open template and excludes cancelled or protected attempts', async ({
  popup,
  page,
  extensionWorker,
}) => {
  await page.goto('/');
  await waitForExtension(page);
  const field = page.getByLabel('Multiline input');
  await field.fill('/email');
  await field.press('Control+Space');
  await expect.poll(() => recentIds(extensionWorker)).toEqual(['email']);
  await field.fill('/reply');
  await field.press('Control+Space');
  const dialog = page.getByRole('dialog', { name: 'Fill in snippet' });
  await expect(dialog).toBeVisible();
  await popup.getByRole('button', { name: 'Recent', exact: true }).click();
  await popup.getByRole('button', { name: 'Clear recent activity' }).click();
  await expect(popup.getByText('No recent insertions')).toBeVisible();
  await dialog.getByLabel('Name', { exact: true }).fill('Later');
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(field).toHaveValue('Hi Later, Later');
  expect(await recentIds(extensionWorker)).toEqual([]);
  await field.fill('/reply');
  await field.press('Control+Space');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('/email');
  await password.press('Control+Space');
  await expect(password).toHaveValue('/email');
  expect(await recentIds(extensionWorker)).toEqual([]);
  await field.fill('/email');
  await field.press('Control+Space');
  await expect.poll(() => recentIds(extensionWorker)).toEqual(['email']);
});

test('unreadable activity offers retry while All and insertion remain usable', async ({
  popup,
  page,
  extensionWorker,
}) => {
  await extensionWorker.evaluate(() =>
    chrome.storage.local.set({
      fillin_recent_activity: { version: 99, original: 'preserve' },
    }),
  );
  await popup.getByRole('button', { name: 'Recent', exact: true }).click();
  await expect(popup.getByRole('alert')).toContainText(
    'Could not read recent activity',
  );
  await popup
    .getByRole('button', { name: 'All snippets', exact: true })
    .click();
  await expect(popup.locator('.snippet-card')).toHaveCount(3);
  await page.goto('/');
  await waitForExtension(page);
  const field = page.getByLabel('Multiline input');
  await field.fill('/email');
  await field.press('Control+Space');
  await expect(field).toHaveValue('test@example.com');
  expect(
    await extensionWorker.evaluate(
      async () =>
        (await chrome.storage.local.get('fillin_recent_activity'))
          .fillin_recent_activity,
    ),
  ).toEqual({ version: 99, original: 'preserve' });
  await extensionWorker.evaluate(() =>
    chrome.storage.local.remove('fillin_recent_activity'),
  );
  await popup.getByRole('button', { name: 'Recent', exact: true }).click();
  await expect(popup.getByText('No recent insertions')).toBeVisible();
});

test('a 500-item library stays within the popup and filters a pinned item', async ({
  popup,
  extensionWorker,
}, testInfo) => {
  await extensionWorker.evaluate(async () =>
    chrome.storage.local.set({
      fillin_snippets: Array.from({ length: 500 }, (_, index) => ({
        id: 'item' + index,
        trigger: '/item' + index,
        content: 'Example ' + index,
        tags: [index % 2 ? 'work' : 'personal'],
        createdAt: 1,
        updatedAt: 1,
      })),
    }),
  );
  await upgradeFixtureLibrary(extensionWorker);
  await popup.reload();
  await expect(popup.locator('.snippet-card')).toHaveCount(500);
  const started = Date.now();
  await popup.getByRole('searchbox').fill('/item499');
  await expect(popup.locator('.snippet-card')).toHaveCount(1);
  await popup
    .getByRole('button', { name: 'Pin /item499', exact: true })
    .click();
  await popup.getByRole('button', { name: 'Pinned', exact: true }).click();
  await expect(popup.locator('.snippet-card')).toHaveCount(1);
  await popup.setViewportSize({ width: 400, height: 700 });
  expect(
    await popup.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await testInfo.attach('500-item-interaction', {
    body: JSON.stringify({ searchAndPinMilliseconds: Date.now() - started }),
    contentType: 'application/json',
  });
});
