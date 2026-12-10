import { test as base, chromium, expect, type BrowserContext, type Page } from '@playwright/test';
import { build } from 'vite';
import { cp, mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';

const test = base.extend<{
  foundation: { page: Page; context: BrowserContext; restart: () => Promise<Page> };
}>({
  foundation: async ({ headless }, use) => {
    const directory = await mkdtemp(path.join(tmpdir(), 'fillin-media-foundation-'));
    let context: BrowserContext | undefined;
    try {
      const extension = path.join(directory, 'extension');
      await cp(path.resolve(__dirname, '../dist'), extension, { recursive: true });
      const bundled = await build({
        configFile: false,
        logLevel: 'error',
        build: {
          write: false,
          minify: false,
          lib: {
            entry: path.join(__dirname, 'media-foundation-entry.ts'),
            name: 'Foundation',
            formats: ['iife'],
          },
        },
      });
      const outputs = Array.isArray(bundled) ? bundled : [bundled];
      if (!('output' in outputs[0])) throw new Error('Expected a bundled foundation entry');
      const script = outputs[0].output.find((item) => item.type === 'chunk');
      if (!script || script.type !== 'chunk') throw new Error('Missing foundation entry');
      await writeFile(path.join(extension, 'media-foundation.js'), script.code);
      await writeFile(
        path.join(extension, 'media-foundation.html'),
        '<!doctype html><meta charset="utf-8"><body><script defer src="media-foundation.js"></script>'
      );
      const launch = async () => {
        context = await chromium.launchPersistentContext(path.join(directory, 'profile'), {
          channel: 'chromium',
          headless,
          args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
        });
        const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
        const page = await context.newPage();
        await page.goto(new URL('media-foundation.html', worker.url()).href);
        await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
        return page;
      };
      const page = await launch();
      await use({
        page,
        context: context!,
        restart: async () => {
          await context!.close();
          return launch();
        },
      });
    } finally {
      await context?.close();
      await rm(directory, { recursive: true, force: true });
    }
  },
});

const run = <T = unknown>(page: Page, source: string) => page.evaluate<T>(`(${source})()`);

test('Gmail media fixtures: round-trip synthetic PNG, JPEG and animated GIF through the real backup reader', async ({ foundation }, testInfo) => {
  const pack = await run<{ bytes: number[]; snippets: {trigger: string}[]; assets: {mime: string; frameCount: number}[] }>(foundation.page, '() => foundation.createGmailTestPack()');
  expect(pack.snippets).toHaveLength(5);
  expect(pack.assets.map(asset => asset.mime)).toEqual(['image/png', 'image/jpeg', 'image/gif']);
  expect(pack.assets[2].frameCount).toBe(2);
  const file = testInfo.outputPath('fillin-gmail-media-test.zip');
  await writeFile(file, Buffer.from(pack.bytes));
  await testInfo.attach('synthetic-gmail-test-pack', { path: file, contentType: 'application/zip' });
  if (process.env.FILLIN_GMAIL_TEST_PACK === '1') await writeFile('/private/tmp/fillin-gmail-media-test.zip', Buffer.from(pack.bytes));
});

test('recovery controls: retained GIF, pin and edit history restore byte-exactly after full browser restart', async ({ foundation }) => {
  const saved = await run<{ id: string; hash: string }>(foundation.page, `async () => {
    const f = foundation;
    const first = await f.media.save({ trigger: '/recover', filename: 'recover.gif', caption: 'Original caption' }, await f.file('gif'));
    await f.text.setPinned(first.id, true);
    const edited = await f.media.save({ trigger: '/recover', filename: 'recover.gif', caption: 'Edited caption' }, undefined, { id: first.id, expectedUpdatedAt: first.updatedAt });
    await f.text.deleteSnippet(edited.id, edited.updatedAt);
    return { id: first.id, hash: first.assetId };
  }`);
  const reopened = await foundation.restart();
  const restored = await run<{ id: string; hash: string; pinned: boolean; reason: string }>(reopened, `async () => {
    const f = foundation, before = await f.recoveryActions.list();
    const trash = before.entries.find(entry => entry.kind === 'trash');
    const active = await f.recoveryActions.restore(trash.id, { trigger: '/recover' });
    const original = (await f.recoveryActions.list()).entries.find(entry => entry.kind === 'history');
    await f.recoveryActions.restore(original.id, { trigger: '/recover', expectedUpdatedAt: active.updatedAt });
    const state = await f.recoveryActions.list();
    return { id: active.id, hash: await f.mediaHash((await f.assets.read(active.assetId)).original), pinned: Object.hasOwn(state.pins, active.id), reason: state.entries.find(entry => entry.reason === 'restored').reason };
  }`);
  expect(restored).toEqual({ id: saved.id, hash: saved.hash, pinned: true, reason: 'restored' });
});

test('daily use foundation: pins and bounded recent deduplication survive full browser restart', async ({ foundation }) => {
  const source = await foundation.page.evaluate(async () => {
    const f = (globalThis as any).foundation;
    const source = await f.text.createSnippet('/restart', 'Saved');
    await f.text.setPinned(source.id, true);
    await f.recent.record({ id: source.id, updatedAt: source.updatedAt, eventId: 'before-restart', generation: 'initial' });
    return source;
  });
  const reopened = await foundation.restart();
  const result = await reopened.evaluate(async source => {
    const f = (globalThis as any).foundation;
    const replay = await f.recent.record({ id: source.id, updatedAt: source.updatedAt, eventId: 'before-restart', generation: 'initial' });
    return { pins: await f.text.getPins(), recent: await f.recent.get(), replay };
  }, source);
  expect(Object.keys(result.pins)).toEqual([source.id]);
  expect(result.recent.items.map((item: {id: string}) => item.id)).toEqual([source.id]);
  expect(result.replay).toBe(false);
});

test('media foundation: real validated originals and thumbnails survive full browser restart', async ({
  foundation,
}) => {
  const before = await run(
    foundation.page,
    `async () => {
    const { media, file, assets, mediaHash, text } = foundation;
    await text.createSnippet('/text', 'Existing text');
    const results = [];
    for (const format of ['png', 'jpeg', 'gif']) {
      const snippet = await media.save({ trigger: '/' + format, filename: format + '.wrong', caption: '<literal> {{name}}' }, await file(format));
      const record = await assets.read(snippet.assetId);
      const poster = await createImageBitmap(record.thumbnail);
      results.push({ id: snippet.id, hash: await mediaHash(record.original), poster: [poster.width, poster.height], mime: record.original.type });
      poster.close();
    }
    return results;
  }`
  );
  const page = await foundation.restart();
  const after = await run(
    page,
    `async () => {
    const { snippets, assets, mediaHash } = foundation;
    const results = [];
    for (const snippet of (await snippets.getAll()).filter(s => s.kind === 'media')) {
      const record = await assets.read(snippet.assetId);
      const poster = await createImageBitmap(record.thumbnail);
      results.push({ id: snippet.id, hash: await mediaHash(record.original), poster: [poster.width, poster.height], mime: record.original.type }); poster.close();
    }
    return results;
  }`
  );
  expect(after).toEqual(before);
  expect(await run(page, 'async () => foundation.media.reconcile()')).toMatchObject({
    unavailable: [],
    orphaned: 0,
  });
  expect(
    await run(
      page,
      'async () => (await foundation.snippets.getAll()).find(s => s.trigger === "/text").content'
    )
  ).toBe('Existing text');
});

test('media foundation: interrupted metadata commit preserves old originals and cleans only aged orphans', async ({
  foundation,
}) => {
  const result = (await run(
    foundation.page,
    `async () => {
    const { media, snippets, assets, file, setNow } = foundation;
    const original = await media.save({ trigger: '/image', filename: 'first.png' }, await file('png'));
    const save = snippets.save.bind(snippets); snippets.save = async () => { throw new Error('Simulated commit failure'); };
    let failed = false;
    try { await media.save({ trigger: '/image', filename: 'replacement.jpg' }, await file('jpeg'), { id: original.id, expectedUpdatedAt: original.updatedAt }); }
    catch { failed = true; }
    snippets.save = save;
    const before = await media.reconcile(); const immediate = await media.cleanup();
    setNow(Date.now() + 2 * 86400000);
    const cleaned = await media.cleanup();
    return { failed, before, immediate, cleaned, library: await snippets.getAll(), originalExists: !!await assets.read(original.assetId) };
  }`
  )) as { library: { originalFilename: string }[] };
  expect(result).toMatchObject({
    failed: true,
    before: { unavailable: [], orphaned: 1 },
    immediate: 0,
    cleaned: 1,
    originalExists: true,
  });
  expect(result.library).toHaveLength(1);
  expect(result.library[0].originalFilename).toBe('first.png');
});

test('media foundation: real transactions abort duplicate writes; snapshots protect shared originals', async ({
  foundation,
}) => {
  const result = await run(
    foundation.page,
    `async () => {
    const { media, assets, text, file, setNow } = foundation;
    const a = await media.save({ trigger: '/first', filename: 'image.png' }, await file('png'));
    const b = await media.save({ trigger: '/second', filename: 'image.png' }, await file('png'));
    const record = await assets.read(a.assetId); let duplicateRejected = false;
    try { await assets.stage(record); } catch { duplicateRejected = true; }
    setNow(Date.now() + 2 * 86400000);
    const during = await media.withSnapshot(async snapshot => {
      await text.deleteSnippet(a.id); await text.deleteSnippet(b.id);
      return { cleaned: await media.cleanup(), bytes: snapshot.assets.get(a.assetId).original.size };
    });
    const after = await media.cleanup(); setNow(Date.now() + 35 * 86400000);
    return { duplicateRejected, inventory: (await assets.inventory()).length, during, after, expired: await media.cleanup() };
  }`
  );
  expect(result).toMatchObject({
    duplicateRejected: true,
    inventory: 1,
    during: { cleaned: 0 },
    after: 0,
    expired: 1,
  });
});

test('media foundation: headers, checksums, animation budgets, decode and cancellation validate before saving', async ({
  foundation,
}) => {
  const result = await run<string[]>(
    foundation.page,
    `async () => {
    const { prepareMedia, file } = foundation;
    const png = new Uint8Array(await (await file('png')).arrayBuffer()); png[20] ^= 1;
    const gif = new Uint8Array(await (await file('gif')).arrayBuffer()); gif[6] = 255; gif[7] = 255;
    const failures = [];
    for (const candidate of [new Blob([png], { type: 'image/png' }), new Blob([gif], { type: 'image/gif' }),
      new Blob(['<svg></svg>'], { type: 'image/svg+xml' }), new Blob([await file('png')], { type: 'image/gif' }),
      (await file('gif')).slice(0, 40)]) {
      try { await prepareMedia(candidate); failures.push('accepted'); } catch { failures.push('rejected'); }
    }
    const controller = new AbortController(); controller.abort();
    try { await prepareMedia(await file('png'), controller.signal); failures.push('accepted'); } catch { failures.push('rejected'); }
    return failures;
  }`
  );
  expect(result).toEqual(Array(6).fill('rejected'));
});

test('media foundation: text and media writes across extension tabs share one lock', async ({
  foundation,
}) => {
  const other = await foundation.context.newPage();
  await other.goto(foundation.page.url());
  await expect(other.locator('body')).toHaveAttribute('data-ready', 'true');
  const results = await Promise.allSettled([
    run(
      foundation.page,
      'async () => foundation.media.save({ trigger: "/same", filename: "image.png" }, await foundation.file("png"))'
    ),
    run(other, 'async () => foundation.text.createSnippet("/same", "Text")'),
  ]);
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(
    await run(foundation.page, 'async () => (await foundation.snippets.getAll()).length')
  ).toBe(1);
});

test('recovery foundation: legacy reads are unchanged and version-1 media survives explicit migration', async ({
  foundation,
}) => {
  const result = (await run(
    foundation.page,
    `async () => {
    const original = await foundation.prepareMedia(await foundation.file('gif'));
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('fillin-media-v1', 1);
      request.onupgradeneeded = () => { request.result.createObjectStore('assets', { keyPath: 'assetId' }); request.result.createObjectStore('leases', { keyPath: 'id' }); };
      request.onsuccess = () => { const db = request.result, tx = db.transaction('assets', 'readwrite'); tx.objectStore('assets').put({ ...original, createdAt: 1 }); tx.oncomplete = () => { db.close(); resolve(); }; tx.onabort = () => reject(tx.error); };
    });
    const legacy = [{ id: 'old', trigger: '/old', content: 'Keep original', createdAt: 1, updatedAt: 1 }];
    await chrome.storage.local.set({ fillin_snippets: legacy });
    await foundation.snippets.getAll();
    const untouched = (await chrome.storage.local.get('fillin_snippets')).fillin_snippets;
    await foundation.snippets.migrate();
    return { untouched, state: await foundation.snippets.getState(), originalHash: await foundation.mediaHash((await foundation.assets.read(original.assetId)).original), expected: original.assetId };
  }`
  )) as { originalHash: string; expected: string };
  expect(result).toMatchObject({
    untouched: [{ id: 'old' }],
    state: { libraryVersion: 1, revision: 1, snippets: [{ content: 'Keep original' }] },
  });
  expect(result.originalHash).toBe(result.expected);
});

test('recovery foundation: prepared-but-uncommitted changes roll back after a full browser restart', async ({
  foundation,
}) => {
  await run(
    foundation.page,
    `async () => {
    const snippet = await foundation.text.createSnippet('/saved', 'Original');
    foundation.snippets.io.write = async () => { throw new Error('Interrupted before canonical write'); };
    try { await foundation.text.updateSnippet(snippet.id, { content: 'Wrong' }, snippet.updatedAt); } catch {}
    if (!(await foundation.recovery.read()).pending) throw new Error('Expected a durable preparation');
  }`
  );
  const page = await foundation.restart();
  const result = await run(
    page,
    `async () => {
    await foundation.snippets.retryRecovery();
    return { library: await foundation.snippets.getAll(), recovery: await foundation.recovery.read() };
  }`
  );
  expect(result).toMatchObject({ library: [{ content: 'Original' }], recovery: { entries: [] } });
});

test('recovery foundation: an acknowledged commit survives a failed finalisation and full restart', async ({
  foundation,
}) => {
  await run(
    foundation.page,
    `async () => {
    const snippet = await foundation.text.createSnippet('/saved', 'Original');
    const write = foundation.recovery.write.bind(foundation.recovery);
    foundation.recovery.write = async state => { if (!state.pending) throw new Error('Interrupted finalisation'); return write(state); };
    await foundation.text.updateSnippet(snippet.id, { content: 'Committed' }, snippet.updatedAt);
    const pending = await foundation.recovery.read(); if (!pending.pending) throw new Error('Missing prepared recovery evidence');
  }`
  );
  const page = await foundation.restart();
  const result = await run(
    page,
    `async () => {
    await foundation.snippets.retryRecovery();
    return { library: await foundation.snippets.getAll(), recovery: await foundation.recovery.read() };
  }`
  );
  expect(result).toMatchObject({
    library: [{ content: 'Committed' }],
    recovery: { entries: [{ kind: 'history', snippet: { content: 'Original' } }] },
  });
});

test('recovery foundation: journal write denial preserves the current library and browser restart loses nothing', async ({
  foundation,
}) => {
  await run(
    foundation.page,
    `async () => {
    const snippet = await foundation.text.createSnippet('/saved', 'Original');
    foundation.recovery.write = async () => { throw new Error('Recovery quota denied'); };
    let failed = false; try { await foundation.text.deleteSnippet(snippet.id); } catch { failed = true; }
    if (!failed) throw new Error('Deletion should fail before its canonical write');
  }`
  );
  const page = await foundation.restart();
  expect(await run(page, 'async () => (await foundation.snippets.getAll())[0].content')).toBe(
    'Original'
  );
});

test('recovery foundation: history and trash protect exact GIF originals until their retention expires', async ({
  foundation,
}) => {
  const identity = await run(
    foundation.page,
    `async () => {
    const first = await foundation.media.save({ trigger: '/visual', filename: 'original.gif' }, await foundation.file('gif'));
    const second = await foundation.media.save({ trigger: '/visual', filename: 'replacement.png' }, await foundation.file('png'), { id: first.id, expectedUpdatedAt: first.updatedAt });
    await foundation.text.deleteSnippet(second.id, second.updatedAt);
    foundation.setNow(Date.now() + 2 * 86400000);
    if (await foundation.media.cleanup() !== 0) throw new Error('Recovery originals were collected too early');
    return first.assetId;
  }`
  );
  const page = await foundation.restart();
  const result = await run(
    page,
    `async () => {
    const record = await foundation.assets.read('${identity}');
    const retained = await foundation.mediaHash(record.original);
    foundation.setNow(Date.now() + 35 * 86400000);
    return { retained, collected: await foundation.media.cleanup() };
  }`
  );
  expect(result).toEqual({ retained: identity, collected: 2 });
});

test('recovery foundation: stale text writes from separate extension pages cannot overwrite a newer version', async ({
  foundation,
}) => {
  const identity = (await run(
    foundation.page,
    'async () => foundation.text.createSnippet("/saved", "Original")'
  )) as { id: string; updatedAt: number };
  const other = await foundation.context.newPage();
  await other.goto(foundation.page.url());
  await expect(other.locator('body')).toHaveAttribute('data-ready', 'true');
  const results = await Promise.allSettled([
    run(
      foundation.page,
      `async () => foundation.text.updateSnippet('${identity.id}', { content: 'First' }, ${identity.updatedAt})`
    ),
    run(
      other,
      `async () => foundation.text.updateSnippet('${identity.id}', { content: 'Second' }, ${identity.updatedAt})`
    ),
  ]);
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  const state = (await run(foundation.page, 'async () => foundation.recovery.read()')) as {
    entries: unknown[];
  };
  expect(state.entries).toHaveLength(1);
});

test('recovery foundation: blocked database upgrade preserves version-1 files and succeeds after the old tab releases it', async ({
  foundation,
}) => {
  const result = (await run(
    foundation.page,
    `async () => {
    const original = await foundation.prepareMedia(await foundation.file('gif'));
    const old = await new Promise((resolve, reject) => {
      const request = indexedDB.open('fillin-media-v1', 1);
      request.onupgradeneeded = () => { request.result.createObjectStore('assets', { keyPath: 'assetId' }); request.result.createObjectStore('leases', { keyPath: 'id' }); };
      request.onsuccess = () => { const db = request.result, tx = db.transaction('assets', 'readwrite'); tx.objectStore('assets').put({ ...original, createdAt: 1 }); tx.oncomplete = () => resolve(db); tx.onabort = () => reject(tx.error); };
    });
    let blocked = '';
    try { await foundation.snippets.migrate(); } catch (error) { blocked = error.message; }
    const versionBefore = old.version; old.close();
    await foundation.snippets.migrate();
    return { blocked, versionBefore, expected: original.assetId, actual: await foundation.mediaHash((await foundation.assets.read(original.assetId)).original) };
  }`
  )) as { expected: string; actual: string };
  expect(result).toMatchObject({
    versionBefore: 1,
    blocked: expect.stringContaining('Close older Fillin tabs'),
  });
  expect(result.actual).toBe(result.expected);
});
