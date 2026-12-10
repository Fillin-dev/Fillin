import { test, expect, createSnippet, openExtensionWindow } from './fixtures';
import { upgradeFixtureLibrary } from './library-fixture';
import type { Page, BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';

const row = (page: Page, trigger: string) =>
  page
    .locator('.snippet-card')
    .filter({ has: page.getByRole('button', { name: trigger, exact: true }) });
async function remove(page: Page, trigger: string) {
  await row(page, trigger).locator('summary').press('Enter');
  await row(page, trigger)
    .getByRole('button', { name: 'Delete snippet', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Delete snippet?' });
  await expect(dialog).toContainText('Recently deleted for 30 days');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}
async function recoveryPage(
  popup: Page,
  context: BrowserContext,
  trigger?: string,
) {
  const opened = context.waitForEvent('page');
  if (trigger) {
    await row(popup, trigger).locator('summary').press('Enter');
    await row(popup, trigger)
      .getByRole('button', { name: 'Edit history', exact: true })
      .click();
  } else
    await popup
      .getByRole('button', { name: 'History and recovery', exact: true })
      .click();
  const page = await opened;
  await expect(
    page.getByRole('heading', { name: 'History & recovery', exact: true }),
  ).toBeVisible();
  return page;
}
async function edit(popup: Page, trigger: string, content: string) {
  await row(popup, trigger)
    .getByRole('button', { name: 'Edit snippet', exact: true })
    .click();
  await popup.getByLabel('Expanded text', { exact: true }).fill(content);
  await popup
    .getByRole('button', { name: 'Update Snippet', exact: true })
    .click();
  await expect(
    popup.getByRole('button', { name: 'Create Snippet', exact: true }),
  ).toBeVisible();
}
test.beforeEach(async ({ extensionWorker }) => {
  await extensionWorker.evaluate(async () => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({
      fillin_first_use: 'done',
      fillin_snippets: [
        {
          id: 'email',
          trigger: '/email',
          content: 'Original {{name}}',
          templateVersion: 1,
          tags: ['work'],
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'other',
          trigger: '/other',
          content: 'Other snippet',
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'rich',
          trigger: '/rich',
          content:
            '<b>Safe</b><script>window.recoveryExecuted=true</script><img src=x onerror="window.recoveryExecuted=true">',
          isHtml: true,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
  });

  await upgradeFixtureLibrary(extensionWorker);
});

test('a recovery read error disables an open restore review and retries without changing saved data', async ({
  popup,
  context,
  extensionWorker,
}) => {
  await remove(popup, '/email');
  const recovery = await recoveryPage(popup, context);
  await recovery.clock.install();
  await recovery.reload();
  await recovery
    .getByRole('button', { name: 'Restore snippet', exact: true })
    .click();
  const original = await extensionWorker.evaluate(
    async () =>
      new Promise<unknown>((resolve, reject) => {
        const open = indexedDB.open('fillin-media-v1', 2);
        let captured: unknown;
        open.onsuccess = () => {
          const db = open.result,
            tx = db.transaction('recovery', 'readwrite'),
            store = tx.objectStore('recovery'),
            read = store.get('state');
          read.onsuccess = () => {
            captured = read.result;
            store.put({ id: 'state', version: 99 });
          };
          tx.oncomplete = () => { db.close(); resolve(captured); };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  const before = await extensionWorker.evaluate(() =>
    chrome.storage.local.get('fillin_snippets'),
  );
  await recovery.clock.fastForward(30_001);
  const dialog = recovery.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText(
    'Recovery records are damaged',
  );
  await expect(
    dialog.getByRole('button', { name: 'Confirm restoration' }),
  ).toBeDisabled();
  expect(
    await extensionWorker.evaluate(() =>
      chrome.storage.local.get('fillin_snippets'),
    ),
  ).toEqual(before);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await extensionWorker.evaluate(
    async (original) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('fillin-media-v1', 2);
        open.onsuccess = () => {
          const db = open.result,
            tx = db.transaction('recovery', 'readwrite');
          tx.objectStore('recovery').put(original);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    original,
  );
  await recovery
    .getByRole('button', { name: 'Retry loading recovery', exact: true })
    .click();
  await expect(
    recovery.getByRole('button', { name: 'Restore snippet', exact: true }),
  ).toBeEnabled();
  await expect(recovery.locator('.recovery-record')).toHaveCount(1);
});

test('deletion offers ten-second undo with pins, then persists in Recently deleted with rename conflict handling', async ({
  popup,
  context,
  extensionWorker,
}) => {
  await popup.getByRole('button', { name: 'Pin /email', exact: true }).click();
  await expect(
    popup.getByRole('button', { name: 'Unpin /email', exact: true }),
  ).toBeVisible();
  await remove(popup, '/email');
  await expect(
    popup.getByRole('button', { name: 'Undo deletion', exact: true }),
  ).toBeVisible();
  await popup
    .getByRole('button', { name: 'Undo deletion', exact: true })
    .click();
  await expect(row(popup, '/email')).toBeVisible();
  await expect(
    popup.getByRole('button', { name: 'Unpin /email', exact: true }),
  ).toBeVisible();
  await popup.clock.install();
  await remove(popup, '/email');
  await popup.clock.fastForward(10_001);
  await expect(
    popup.getByRole('button', { name: 'Undo deletion', exact: true }),
  ).toHaveCount(0);
  const recovery = await recoveryPage(popup, context);
  const record = recovery.locator('.recovery-record');
  await expect(record).toContainText('/email');
  await expect(record).toContainText('Expires');
  await createSnippet(popup, 'email', 'New occupant');
  await record
    .getByRole('button', { name: 'Restore snippet', exact: true })
    .click();
  const review = recovery.getByRole('dialog', {
    name: 'Restore deleted snippet',
  });
  await expect(review).toContainText('This shortcut is already in use');
  await expect(
    review.getByRole('button', { name: 'Confirm restoration' }),
  ).toBeDisabled();
  await review.getByLabel('Shortcut to restore').fill('/restored-email');
  await review.getByRole('button', { name: 'Confirm restoration' }).click();
  await expect(review).toHaveCount(0);
  await expect(row(popup, '/restored-email')).toContainText(
    'Original {{name}}',
  );
  await expect(row(popup, '/email')).toContainText('New occupant');
  const state = await extensionWorker.evaluate(
    async () =>
      (await chrome.storage.local.get('fillin_snippets')).fillin_snippets,
  );
  expect(
    state.snippets.find((snippet: { id: string }) => snippet.id === 'email')
      .trigger,
  ).toBe('/restored-email');
  expect(Object.hasOwn(state.pins, 'email')).toBe(true);
});

test('history restore previews content, rejects a newer window revision and records a reversible restore', async ({
  popup,
  context,
  extensionWorker,
  extensionId,
}) => {
  await edit(popup, '/email', 'Version two {{name}}');
  const recovery = await recoveryPage(popup, context, '/email');
  await expect(recovery.locator('.recovery-record')).toHaveCount(1);
  await recovery
    .getByRole('button', { name: 'Review version', exact: true })
    .click();
  const review = recovery.getByRole('dialog', { name: 'Restore this version' });
  await expect(
    review.getByRole('region', { name: 'Current', exact: true }),
  ).toContainText('Version two');
  await expect(
    review.getByRole('region', { name: 'Version to restore', exact: true }),
  ).toContainText('Original');
  await review.getByLabel('Shortcut to restore').fill('/other');
  await expect(
    review.getByRole('button', { name: 'Confirm restoration' }),
  ).toBeDisabled();
  await review.getByLabel('Shortcut to restore').fill('/email');
  const other = await openExtensionWindow(
    context,
    extensionWorker,
    extensionId,
  );
  await edit(other, '/email', 'Newer window version {{name}}');
  await expect(
    review.getByText(
      'The current snippet changed in another window. Review it again.',
    ),
  ).toBeVisible();
  await expect(
    review.getByRole('button', { name: 'Confirm restoration' }),
  ).toBeDisabled();
  await review
    .getByRole('button', { name: 'Review latest current version' })
    .click();
  await expect(
    review.getByRole('region', { name: 'Current', exact: true }),
  ).toContainText('Newer window');
  await review.getByRole('button', { name: 'Confirm restoration' }).click();
  await expect(review).toHaveCount(0);
  await expect(row(other, '/email')).toContainText('Original {{name}}');
  const restoredHistory = recovery
    .locator('.recovery-record')
    .filter({ hasText: 'Restored version' });
  await restoredHistory
    .getByRole('button', { name: 'Review version', exact: true })
    .click();
  await review.getByRole('button', { name: 'Confirm restoration' }).click();
  await expect(row(other, '/email')).toContainText(
    'Newer window version {{name}}',
  );
});

test('clear history confirms a reviewed set while newer history and trash survive', async ({
  popup,
  context,
}) => {
  await edit(popup, '/email', 'Version two');
  await edit(popup, '/email', 'Version three');
  await remove(popup, '/other');
  const recovery = await recoveryPage(popup, context, '/email');
  await expect(recovery.locator('.recovery-record')).toHaveCount(2);
  await recovery
    .getByRole('button', { name: 'Clear edit history', exact: true })
    .click();
  let dialog = recovery.getByRole('dialog', { name: 'Clear edit history?' });
  await expect(dialog).toContainText('2 saved versions');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(recovery.locator('.recovery-record')).toHaveCount(2);
  await recovery
    .getByRole('button', { name: 'Clear edit history', exact: true })
    .click();
  await edit(popup, '/email', 'Version four');
  dialog = recovery.getByRole('dialog', { name: 'Clear edit history?' });
  await dialog
    .getByRole('button', {
      name: 'Permanently remove reviewed records',
      exact: true,
    })
    .click();
  await expect(recovery.locator('.recovery-record')).toHaveCount(1);
  await expect(recovery.locator('.recovery-record')).toContainText(
    'Version three',
  );
  await recovery
    .getByRole('button', { name: 'Recently deleted', exact: true })
    .click();
  await expect(recovery.locator('.recovery-record')).toContainText('/other');
  await expect(row(popup, '/email')).toContainText('Version four');
});

test('historical HTML stays inert and recovery remains accessible at narrow width', async ({
  popup,
  context,
}, testInfo) => {
  await edit(popup, '/rich', '<b>New version</b>');
  const recovery = await recoveryPage(popup, context, '/rich');
  await recovery.setViewportSize({ width: 390, height: 740 });
  await expect(recovery.locator('.recovery-record')).toHaveCount(1);
  await expect(recovery.locator('.recovery-record img')).toHaveCount(0);
  expect(
    await recovery.evaluate(
      () =>
        (window as unknown as { recoveryExecuted?: boolean }).recoveryExecuted,
    ),
  ).toBeUndefined();
  await recovery
    .getByRole('button', { name: 'Review version', exact: true })
    .click();
  const dialog = recovery.getByRole('dialog');
  await expect(
    dialog.getByRole('button', { name: 'Cancel', exact: true }),
  ).toBeFocused();
  await dialog.locator('summary').last().click();
  expect(
    await recovery.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page: recovery })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await recovery.screenshot({
    path: testInfo.outputPath('recovery-review-narrow.png'),
  });
  await recovery.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(
    recovery.getByRole('button', { name: 'Review version', exact: true }),
  ).toBeFocused();
});

test('permanent removal is confirmed, keeps active snippets, and does not include newer deletions', async ({
  popup,
  context,
}) => {
  await edit(popup, '/email', 'Edited before deletion');
  await remove(popup, '/email');
  const recovery = await recoveryPage(popup, context);
  await recovery
    .getByRole('button', { name: 'Empty trash', exact: true })
    .click();
  let dialog = recovery.getByRole('dialog');
  await expect(dialog).toContainText(
    '1 deleted snippet and 1 associated saved version',
  );
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(recovery.locator('.recovery-record')).toHaveCount(1);
  await recovery
    .getByRole('button', { name: 'Empty trash', exact: true })
    .click();
  await remove(popup, '/other');
  dialog = recovery.getByRole('dialog');
  await dialog
    .getByRole('button', {
      name: 'Permanently remove reviewed records',
      exact: true,
    })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(recovery.locator('.recovery-record')).toHaveCount(1);
  await expect(recovery.locator('.recovery-record')).toContainText('/other');
  await recovery
    .getByRole('button', { name: 'Edit history', exact: true })
    .click();
  await expect(recovery.locator('.recovery-record')).toHaveCount(0);
  await expect(row(popup, '/rich')).toBeVisible();
});

test('missing GIF original is preserved in trash, then restored only with a valid replacement', async ({
  popup,
  context,
  extensionId,
  extensionWorker,
}) => {
  const editor = await context.newPage();
  await editor.goto(
    `chrome-extension://${extensionId}/src/media/editor/index.html`,
  );
  await editor.getByLabel('Shortcut', { exact: true }).fill('/diagram');
  await editor.getByLabel('Caption optional').fill('Saved caption');
  const gif = Buffer.from(
    '47494638396101000100800000ff00000000ff21ff0b4e45545343415045322e30030100000021f904000a0000002c000000000100010000020244010021f904000a0000002c00000000010001000002024c01003b',
    'hex',
  );
  await editor
    .getByLabel('Choose image or GIF')
    .setInputFiles({ name: 'diagram.gif', mimeType: 'image/gif', buffer: gif });
  await editor.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(row(popup, '/diagram')).toBeVisible();
  await remove(popup, '/diagram');
  const recovery = await recoveryPage(popup, context);
  await extensionWorker.evaluate(async () => {
    const open = indexedDB.open('fillin-media-v1', 2);
    await new Promise<void>((resolve, reject) => {
      open.onsuccess = () => {
        const db = open.result,
          tx = db.transaction(['assets', 'recovery'], 'readwrite'),
          request = tx.objectStore('recovery').get('state');
        request.onsuccess = () =>
          tx
            .objectStore('assets')
            .delete(
              request.result.entries.find(
                (entry: { snippet: { trigger: string } }) =>
                  entry.snippet.trigger === '/diagram',
              ).snippet.assetId,
            );
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  });
  await recovery
    .getByRole('button', { name: 'Restore snippet', exact: true })
    .click();
  const dialog = recovery.getByRole('dialog', {
    name: 'Restore deleted snippet',
  });
  await dialog.getByRole('button', { name: 'Confirm restoration' }).click();
  await expect(dialog.getByRole('alert')).toContainText('missing or damaged');
  await expect(recovery.locator('.recovery-record')).toHaveCount(1);
  await dialog
    .getByLabel('Replacement file (only if needed)')
    .setInputFiles(path.resolve(__dirname, '../public/icon48.png'));
  await dialog.getByRole('button', { name: 'Confirm restoration' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(popup, '/diagram')).toContainText('Saved caption');
  const restored = await extensionWorker.evaluate(async () =>
    (
      await chrome.storage.local.get('fillin_snippets')
    ).fillin_snippets.snippets.find(
      (snippet: { trigger: string }) => snippet.trigger === '/diagram',
    ),
  );
  expect(restored.mime).toBe('image/png');
});

test('expired records disappear on reopening and storage maintenance removes only expired metadata', async ({
  popup,
  context,
  extensionId,
}) => {
  await remove(popup, '/email');
  const recovery = await context.newPage();
  await recovery.clock.install({ time: new Date(Date.now() + 31 * 86400_000) });
  await recovery.goto(
    `chrome-extension://${extensionId}/src/recovery/index.html?view=trash`,
  );
  await expect(recovery.getByText('Nothing in Recently deleted')).toBeVisible();
  await recovery.getByRole('button', { name: 'Storage', exact: true }).click();
  await expect(recovery.locator('dl')).toContainText('Expired records1');
  await recovery
    .getByRole('button', {
      name: 'Remove expired records & collect unused files',
      exact: true,
    })
    .click();
  await expect(recovery.getByRole('status')).toContainText(
    'Storage maintenance finished',
  );
  await expect(recovery.locator('dl')).toContainText('Expired records0');
  await expect(row(popup, '/other')).toBeVisible();
});
