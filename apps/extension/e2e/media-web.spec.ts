import { upgradeFixtureLibrary } from './library-fixture';
import { test, expect, waitForExtension } from './fixtures';
import path from 'node:path';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ extensionWorker, context, extensionId }) => {
  await extensionWorker.evaluate(() =>
    chrome.storage.local.set({
      fillin_first_use: 'done',
      fillin_snippets: [
        {
          id: 'email',
          trigger: '/email',
          content: 'hello@example.com',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    }),
  );
  await upgradeFixtureLibrary(extensionWorker);
  const editor = await context.newPage();
  await editor.goto(
    `chrome-extension://${extensionId}/src/media/editor/index.html`,
  );
  await editor.getByLabel('Shortcut', { exact: true }).fill('/setup');
  await editor.getByLabel('Caption optional').fill('Follow <these> steps.');
  await editor
    .getByLabel('Choose image or GIF')
    .setInputFiles(path.resolve(__dirname, '../public/icon48.png'));
  await expect(
    editor.getByRole('button', { name: 'Save image', exact: true }),
  ).toBeEnabled();
  await editor.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(
    editor.getByText(
      'Saved on this device. Your shortcut is ready to try in practice.',
    ),
  ).toBeVisible();
  await editor.close();
});

test('visual daily use: duplicate a GIF by reference, replace the copy, and retain original bytes', async ({
  popup,
  context,
  extensionWorker,
  extensionId,
}) => {
  const source = await context.newPage();
  const original = await extensionWorker.evaluate(async () =>
    (
      await chrome.storage.local.get('fillin_snippets')
    ).fillin_snippets.snippets.find(
      (snippet: { trigger: string }) => snippet.trigger === '/setup',
    ),
  );
  await source.goto(
    `chrome-extension://${extensionId}/src/media/editor/index.html?id=${original.id}`,
  );
  const gif = Buffer.from(
    '47494638396101000100800000ff00000000ff21ff0b4e45545343415045322e30030100000021f904000a0000002c000000000100010000020244010021f904000a0000002c00000000010001000002024c01003b',
    'hex',
  );
  await source
    .getByLabel('Choose image or GIF')
    .setInputFiles({
      name: 'reaction.gif',
      mimeType: 'image/gif',
      buffer: gif,
    });
  await expect(
    source.getByRole('button', { name: 'Save image', exact: true }),
  ).toBeEnabled();
  await source.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(
    source.getByText(
      'Saved on this device. Your shortcut is ready to try in practice.',
    ),
  ).toBeVisible();
  const openDuplicate = async () => {
    const row = popup
      .locator('.snippet-card')
      .filter({
        has: popup.getByRole('button', { name: '/setup', exact: true }),
      });
    const opened = context.waitForEvent('page');
    await row.locator('summary').press('Enter');
    await row.getByRole('button', { name: 'Duplicate', exact: true }).click();
    return opened;
  };
  const cancelled = await openDuplicate();
  await expect(cancelled.getByLabel('Shortcut', { exact: true })).toHaveValue(
    '/setup-copy',
  );
  await cancelled.close();
  expect(
    await extensionWorker.evaluate(
      async () =>
        (await chrome.storage.local.get('fillin_snippets')).fillin_snippets
          .snippets.length,
    ),
  ).toBe(2);
  const copy = await openDuplicate();
  await source.getByLabel('Caption optional').fill('Newer source caption');
  await source.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(
    copy.getByText(
      'The source changed or was removed. Your draft is preserved. If removed, restore the source or choose a replacement file.',
    ),
  ).toBeVisible();
  await expect(copy.getByLabel('Caption optional')).toHaveValue(
    'Follow <these> steps.',
  );
  await expect(
    copy.getByRole('button', { name: 'Save image', exact: true }),
  ).toBeDisabled();
  await copy
    .getByRole('checkbox', {
      name: 'Keep my captured draft as a separate snippet',
    })
    .check();
  await expect(
    copy.getByRole('button', { name: 'Save image', exact: true }),
  ).toBeEnabled();
  await copy.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(
    copy.getByText(
      'Saved on this device. Your shortcut is ready to try in practice.',
    ),
  ).toBeVisible();
  const before = await extensionWorker.evaluate(
    async () =>
      (await chrome.storage.local.get('fillin_snippets')).fillin_snippets
        .snippets,
  );
  expect(
    before.find(
      (snippet: { trigger: string }) => snippet.trigger === '/setup-copy',
    ).assetId,
  ).toBe(
    before.find((snippet: { trigger: string }) => snippet.trigger === '/setup')
      .assetId,
  );
  expect(
    before.find((snippet: { trigger: string }) => snippet.trigger === '/setup')
      .caption,
  ).toBe('Newer source caption');
  await copy
    .getByLabel('Choose image or GIF')
    .setInputFiles(path.resolve(__dirname, '../public/icon48.png'));
  await expect(
    copy.getByRole('button', { name: 'Save image', exact: true }),
  ).toBeEnabled();
  await copy.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(
    copy.getByText(
      'Saved on this device. Your shortcut is ready to try in practice.',
    ),
  ).toBeVisible();
  const proof = await extensionWorker.evaluate(async () => {
    const library = (await chrome.storage.local.get('fillin_snippets'))
      .fillin_snippets;
    const source = library.snippets.find(
      (snippet: { trigger: string }) => snippet.trigger === '/setup',
    );
    const copy = library.snippets.find(
      (snippet: { trigger: string }) => snippet.trigger === '/setup-copy',
    );
    const original: Blob = await new Promise((resolve, reject) => {
      const open = indexedDB.open('fillin-media-v1', 2);
      open.onsuccess = () => {
        const db = open.result,
          tx = db.transaction('assets'),
          request = tx.objectStore('assets').get(source.assetId);
        request.onsuccess = () => resolve(request.result.original);
        tx.oncomplete = () => db.close();
        tx.onerror = () => reject(tx.error);
      };
      open.onerror = () => reject(open.error);
    });
    const hash = Array.from(
      new Uint8Array(
        await crypto.subtle.digest('SHA-256', await original.arrayBuffer()),
      ),
    )
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    return { same: hash === source.assetId, source, copy, pins: library.pins };
  });
  expect(proof.same).toBe(true);
  expect(proof.source.mime).toBe('image/gif');
  expect(proof.copy.assetId).not.toBe(proof.source.assetId);
  expect(proof.pins).toEqual({});
});

test('visual daily use: practice and cancelled previews do not count, confirmed website insertion does', async ({
  page,
  context,
  extensionWorker,
  extensionId,
}) => {
  const snippet = await extensionWorker.evaluate(async () =>
    (
      await chrome.storage.local.get('fillin_snippets')
    ).fillin_snippets.snippets.find(
      (snippet: { trigger: string }) => snippet.trigger === '/setup',
    ),
  );
  const editor = await context.newPage();
  await editor.goto(
    `chrome-extension://${extensionId}/src/media/editor/index.html?id=${snippet.id}`,
  );
  await editor
    .getByRole('button', { name: 'Try /setup in practice', exact: false })
    .click();
  const practice = editor.getByRole('textbox', { name: 'Practice field' });
  await practice.fill('/setup');
  await practice.press('Control+Space');
  await editor
    .getByRole('dialog', { name: '/setup', exact: true })
    .getByRole('button', { name: 'Insert image + caption', exact: true })
    .click();
  expect(
    await extensionWorker.evaluate(
      async () =>
        (await chrome.storage.local.get('fillin_recent_activity'))
          .fillin_recent_activity,
    ),
  ).toBeUndefined();
  await page.goto('/');
  await page.bringToFront();
  await waitForExtension(page);
  const field = page.locator('#editor');
  await field.fill('/setup');
  await field.press('Control+Space');
  const host = page.locator('#fillin-media-host');
  await host.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(
    await extensionWorker.evaluate(
      async () =>
        (await chrome.storage.local.get('fillin_recent_activity'))
          .fillin_recent_activity,
    ),
  ).toBeUndefined();
  await field.press('Control+Space');
  await host.getByRole('button', { name: 'Insert image', exact: true }).click();
  await expect
    .poll(() =>
      extensionWorker.evaluate(async () =>
        (
          await chrome.storage.local.get('fillin_recent_activity')
        ).fillin_recent_activity?.items.map((item: { id: string }) => item.id),
      ),
    )
    .toEqual([snippet.id]);
});

test('media web: confirmed rich insertion preserves text, focus, caption and undo', async ({
  page,
  extensionWorker,
}) => {
  await page.goto('/');
  await page.bringToFront();
  await waitForExtension(page);
  const field = page.locator('#editor');
  await field.pressSequentially('Before /setup after');
  for (let i = 0; i < 6; i++) await field.press('ArrowLeft');
  await field.press('Control+Space');
  const host = page.locator('#fillin-media-host');
  await expect(
    host.getByRole('button', { name: 'Insert image', exact: true }),
  ).toBeEnabled();
  await expect(field.locator('img')).toHaveCount(0);
  await host.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(field).toHaveText('Before /setup after');
  await expect(field).toBeFocused();
  await field.press('Control+Space');
  await host.getByRole('button', { name: 'Insert image', exact: true }).click();
  await expect(host).toHaveCount(0);
  await expect(field.locator('img')).toHaveCount(1);
  await expect(field).toBeFocused();
  await page.keyboard.type('!');
  await expect(field).toHaveText('Before Follow <these> steps.! after');
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(field).toHaveText('Before /setup after');
  await expect(field.locator('img')).toHaveCount(0);
  expect(
    (
      await extensionWorker.evaluate(() =>
        chrome.storage.local.get('fillin_stats'),
      )
    ).fillin_stats,
  ).toBeUndefined();
});

test('media web: text fields keep triggers and offer byte-exact original downloads', async ({
  page,
}) => {
  await page.goto('/');
  await page.bringToFront();
  await waitForExtension(page);
  const input = page.getByLabel('Text input', { exact: true });
  await input.fill('/setup');
  await input.press('Control+Space');
  const host = page.locator('#fillin-media-host');
  await expect(
    host.getByRole('button', { name: 'Download original' }),
  ).toBeEnabled();
  await expect(
    host.getByRole('button', { name: 'Insert image', exact: true }),
  ).toHaveCount(0);
  const downloading = page.waitForEvent('download');
  await host.getByRole('button', { name: 'Download original' }).click();
  expect(await readFile((await (await downloading).path())!)).toEqual(
    await readFile(path.resolve(__dirname, '../public/icon48.png')),
  );
  await expect(host.getByRole('status')).toContainText('download requested');
  await expect(input).toHaveValue('/setup');
});

test('media web: palette and opt-in suggestions open media previews', async ({
  page,
  extensionWorker,
}) => {
  await page.goto('/');
  await page.bringToFront();
  await waitForExtension(page);
  const field = page.locator('#editor');
  await field.fill('Before ');
  await field.press('End');
  await page.keyboard.press('Control+Shift+K');
  const palette = page.locator('#fillin-command-palette-host');
  await palette.locator('input').fill('/setup');
  await palette.locator('input').press('Enter');
  const host = page.locator('#fillin-media-host');
  await expect(
    host.getByRole('button', { name: 'Insert image', exact: true }),
  ).toBeEnabled();
  await host.getByRole('button', { name: 'Cancel', exact: true }).click();
  await extensionWorker.evaluate(() =>
    chrome.storage.local.set({ fillin_suggestions_enabled: true }),
  );
  await field.fill('/set');
  const suggestions = page.locator('#fillin-suggestions-host');
  await expect(
    suggestions.getByRole('button', { name: 'Insert /setup' }),
  ).toBeVisible();
  await suggestions.getByRole('button', { name: 'Insert /setup' }).click();
  await expect(
    host.getByRole('button', { name: 'Insert image', exact: true }),
  ).toBeEnabled();
  await host.getByRole('button', { name: 'Insert image', exact: true }).click();
  await expect(field.locator('img')).toHaveCount(1);
  await expect(field).toHaveText('Follow <these> steps.');
});

test('media web: protected and blocked fields are excluded; stale targets and managed editors are safe', async ({
  page,
  extensionWorker,
}) => {
  await page.goto('/');
  await page.bringToFront();
  await waitForExtension(page);
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('/setup');
  await password.press('Control+Space');
  await expect(page.locator('#fillin-media-host')).toHaveCount(0);
  await expect(password).toHaveValue('/setup');
  const field = page.locator('#editor');
  await field.fill('/setup');
  await field.press('Control+Space');
  const host = page.locator('#fillin-media-host');
  await expect(
    host.getByRole('button', { name: 'Insert image', exact: true }),
  ).toBeEnabled();
  await field.evaluate((element) => {
    element.textContent = 'Changed';
  });
  await host.getByRole('button', { name: 'Insert image', exact: true }).click();
  await expect(host.getByRole('alert')).toContainText('changed');
  await expect(field).toHaveText('Changed');
  await host.getByRole('button', { name: 'Cancel', exact: true }).click();
  await field.evaluate((element) => element.classList.add('ProseMirror'));
  await field.fill('/setup');
  await field.press('Control+Space');
  await expect(
    host.getByRole('button', { name: 'Download original' }),
  ).toBeEnabled();
  await expect(
    host.getByRole('button', { name: 'Insert image', exact: true }),
  ).toHaveCount(0);
  await extensionWorker.evaluate(() =>
    chrome.storage.local.set({ fillin_blacklist: ['127.0.0.1'] }),
  );
  await expect(host).toHaveCount(0);
  await field.press('Control+Space');
  await expect(host).toHaveCount(0);
  await expect(field).toHaveText('/setup');
});

test('media web: page scripts cannot trigger previews or confirm insertion', async ({
  page,
}) => {
  await page.goto('/');
  await page.bringToFront();
  await waitForExtension(page);
  const field = page.locator('#editor');
  await field.fill('/setup');
  await field.evaluate((element) =>
    element.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        ctrlKey: true,
        bubbles: true,
      }),
    ),
  );
  await expect(page.locator('#fillin-media-host')).toHaveCount(0);
  await field.press('Control+Space');
  const host = page.locator('#fillin-media-host');
  const insert = host.getByRole('button', {
    name: 'Insert image',
    exact: true,
  });
  await expect(insert).toBeEnabled();
  await insert.evaluate((element) => (element as HTMLButtonElement).click());
  await expect(field.locator('img')).toHaveCount(0);
  await expect(field).toHaveText('/setup');
  await insert.click();
  await expect(field.locator('img')).toHaveCount(1);
});

test('media web: restrictive page policies preserve the trigger and report blocked clipboard writes', async ({
  page,
}) => {
  await page.goto('/restricted');
  await page.bringToFront();
  await waitForExtension(page);
  const field = page.locator('#editor');
  await field.fill('/setup');
  await field.press('Control+Space');
  const host = page.locator('#fillin-media-host');
  await expect(host).toBeVisible();
  await expect(
    host.getByRole('button', { name: 'Copy caption', exact: true }),
  ).toBeEnabled();
  await host.getByRole('button', { name: 'Copy caption', exact: true }).click();
  await expect(host.getByRole('alert')).not.toBeEmpty();
  await expect(host.getByRole('alert')).not.toContainText('Caption copied');
  await expect(field).toHaveText('/setup');
  await expect(field.locator('img')).toHaveCount(0);
});
