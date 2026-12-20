import { test, expect, createSnippet } from './fixtures';
import AdmZip from 'adm-zip';
import { readFile } from 'node:fs/promises';

test('recovery upgrade: existing library stays readable and backupable before explicit consent', async ({
  context,
  extensionWorker,
  extensionId,
}) => {
  const original = [
    { id: 'old', trigger: '/old', content: 'Preserve me', createdAt: 1, updatedAt: 1 },
  ];
  await extensionWorker.evaluate(
    (snippets) => chrome.storage.local.set({ fillin_first_use: 'done', fillin_snippets: snippets }),
    original
  );
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(popup.getByRole('heading', { name: 'Enable recovery storage' })).toBeVisible();
  expect(
    (await extensionWorker.evaluate(() => chrome.storage.local.get('fillin_snippets')))
      .fillin_snippets
  ).toEqual(original);
  const downloading = popup.waitForEvent('download');
  await popup.getByRole('button', { name: 'Export current library backup' }).click();
  const zip = new AdmZip(await readFile((await (await downloading).path())!));
  const manifest = JSON.parse(zip.readAsText('manifest.json'));
  expect(manifest.snippets).toEqual(original);
  expect(manifest.formatVersion).toBe(2);
  expect(
    (await extensionWorker.evaluate(() => chrome.storage.local.get('fillin_snippets')))
      .fillin_snippets
  ).toEqual(original);
  await popup.getByRole('button', { name: 'Enable recovery storage', exact: true }).click();
  await expect(popup.getByRole('button', { name: 'Create Snippet', exact: true })).toBeVisible();
  const migrated = (
    await extensionWorker.evaluate(() => chrome.storage.local.get('fillin_snippets'))
  ).fillin_snippets;
  expect(migrated).toMatchObject({ libraryVersion: 1, revision: 1, snippets: original });
  await createSnippet(popup, 'new', 'After upgrade');
  const saved = (await extensionWorker.evaluate(() => chrome.storage.local.get('fillin_snippets')))
    .fillin_snippets;
  expect(saved.snippets).toHaveLength(2);
  expect(saved.snippets.find((snippet: { id: string }) => snippet.id === 'old')).toEqual(
    original[0]
  );
});
