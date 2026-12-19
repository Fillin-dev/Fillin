import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import type {
  Snippet,
  MediaSnippet,
  RecoveryState,
} from '@fillin/shared';
import { JournaledLibrary } from '../storage/JournaledLibrary';
import { IndexedDbMediaAssetRepository } from '../storage/MediaAssetRepository';
import type { RecoveryStore } from '../storage/RecoveryStore';
import { RecoveryService } from './RecoveryService';
import { SnippetService } from '../services/SnippetService';
import { mediaHash, type PreparedMedia } from '../media/prepareMedia';
import type { AssetRecord } from '../storage/MediaAssetRepository';

it('does not consume records if journal preparation or permanent-removal commit fails', async () => {
  await text.deleteSnippet('one', 1);
  const entry = (await recovery.list()).entries[0],
    before = structuredClone(raw);
  const write = vi
    .spyOn(journal, 'write')
    .mockRejectedValue(new Error('Journal quota'));
  await expect(recovery.restore(entry.id, { trigger: '/one' })).rejects.toThrow(
    'Journal quota',
  );
  expect(raw).toEqual(before);
  write.mockRestore();
  denyCanonical = true;
  await expect(recovery.remove([entry.id])).rejects.toThrow('Canonical quota');
  expect(raw).toEqual(before);
  denyCanonical = false;
  expect(
    (await recovery.list()).entries.some((record) => record.id === entry.id),
  ).toBe(true);
});

it('never resurrects purged records after a committed removal with failed finalisation', async () => {
  await text.deleteSnippet('one', 1);
  const ids = (await recovery.list()).entries.map((entry) => entry.id);
  const write = journal.write.bind(journal);
  let calls = 0;
  vi.spyOn(journal, 'write').mockImplementation(async (state) => {
    if (++calls === 2) throw new Error('Interrupted finalisation');
    await write(state);
  });
  await expect(recovery.remove(ids)).resolves.toBeUndefined();
  expect(stored.pending).toBeDefined();
  expect((await recovery.list()).entries).toEqual([]);
  expect(stored.pending).toBeUndefined();
});

it('blocks restoration that would exceed active media quota without consuming trash', async () => {
  const media = await visual();
  await library.save([media]);
  await text.deleteSnippet(media.id, 1);
  const entry = (await recovery.list()).entries.find(
    (entry) => entry.snippet.id === media.id,
  )!;
  await library.save(
    Array.from({ length: 5 }, (_, index) => ({
      ...media,
      id: 'full' + index,
      trigger: '/full' + index,
      assetId: String(index).repeat(64),
      byteSize: 10 * 1024 * 1024,
    })),
  );
  const before = structuredClone(raw);
  await expect(
    recovery.restore(entry.id, { trigger: '/visual' }),
  ).rejects.toThrow('active 50 MiB');
  expect(raw).toEqual(before);
  expect(
    (await recovery.list()).entries.some((record) => record.id === entry.id),
  ).toBe(true);
});

it('repairs a damaged matching original only from an explicitly prepared replacement', async () => {
  const media = await visual();
  await library.save([media]);
  await text.deleteSnippet(media.id, 1);
  const entry = (await recovery.list()).entries.find(
    (entry) => entry.snippet.id === media.id,
  )!;
  const original = (await assets.read(media.assetId))!;
  const read = assets.read.bind(assets);
  const corrupted: AssetRecord = {
    ...original,
    original: new Blob(['corrupt bytes!'], { type: 'image/png' }),
  };
  const spy = vi
    .spyOn(assets, 'read')
    .mockImplementation(async (id) =>
      id === media.assetId ? corrupted : read(id),
    );
  await expect(
    recovery.restore(entry.id, { trigger: '/visual' }),
  ).rejects.toThrow('missing or damaged');
  const repair = vi.spyOn(assets, 'restore');
  await recovery.restore(entry.id, {
    trigger: '/visual',
    replacement: new File([original.original], 'repaired.png', {
      type: 'image/png',
    }),
  });
  expect(repair).toHaveBeenCalledTimes(1);
  spy.mockRestore();
  expect(await mediaHash((await assets.read(media.assetId))!.original)).toBe(
    media.assetId,
  );
});

let raw: unknown,
  stored: RecoveryState,
  now: number,
  library: JournaledLibrary,
  recovery: RecoveryService,
  text: SnippetService,
  assets: IndexedDbMediaAssetRepository,
  journal: RecoveryStore;
let denyCanonical = false;
const make = (id = 'one', content = 'Original'): Snippet => ({
  id,
  trigger: '/' + id,
  content,
  createdAt: 1,
  updatedAt: 1,
});
const prepare = async (file: Blob): Promise<PreparedMedia> => ({
  assetId: await mediaHash(file),
  original: file,
  thumbnail: new Blob(['poster'], { type: 'image/png' }),
  mime: 'image/png',
  byteSize: file.size,
  width: 1,
  height: 1,
  frameCount: 1,
});
async function visual(): Promise<MediaSnippet> {
  const file = new Blob(['original image'], { type: 'image/png' });
  const prepared = await prepare(file);
  await assets.stage({ ...prepared, createdAt: 1 });
  const { assetId, mime, byteSize, width, height, frameCount } = prepared;
  const descriptor = { assetId, mime, byteSize, width, height, frameCount };
  return {
    ...descriptor,
    kind: 'media',
    mediaVersion: 1,
    id: 'visual',
    trigger: '/visual',
    content: '',
    originalFilename: 'image.png',
    caption: 'Instructions',
    alt: 'Diagram',
    createdAt: 1,
    updatedAt: 1,
  };
}
beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  now = 1_000;
  raw = [make()];
  stored = { id: 'state', version: 1, entries: [] };
  denyCanonical = false;
  journal = {
    read: async () => structuredClone(stored),
    write: async (state) => {
      stored = structuredClone(state);
    },
  };
  library = new JournaledLibrary(
    {
      read: async () => structuredClone(raw),
      write: async (value) => {
        if (denyCanonical) throw new Error('Canonical quota');
        raw = structuredClone(value);
      },
    },
    journal,
    () => now,
  );
  assets = new IndexedDbMediaAssetRepository();
  recovery = new RecoveryService(library, assets, () => now, prepare);
  text = new SnippetService(library);
  await library.migrate();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('undo restores the exact deleted identity, pin and history with a fresh revision', async () => {
  await text.setPinned('one', true);
  const edited = await text.updateSnippet('one', { content: 'Edited' }, 1);
  await text.deleteSnippet('one', edited.updatedAt);
  const restored = await recovery.undoDeletion('one', edited.updatedAt);
  expect(restored).toMatchObject({
    id: 'one',
    content: 'Edited',
    createdAt: 1,
  });
  expect(restored.updatedAt).toBeGreaterThan(edited.updatedAt);
  const state = await recovery.list();
  expect(state.entries.map((entry) => entry.kind)).toEqual(['history']);
  expect(Object.hasOwn(state.pins, 'one')).toBe(true);
  await expect(recovery.undoDeletion('one', edited.updatedAt)).rejects.toThrow(
    'no longer',
  );
});
it('requires a free shortcut and never replaces its occupant during trash restore', async () => {
  await text.deleteSnippet('one', 1);
  const entry = (await recovery.list()).entries[0];
  const occupied = await text.createSnippet('/one', 'New occupant');
  await expect(recovery.restore(entry.id, { trigger: '/one' })).rejects.toThrow(
    'already in use',
  );
  expect((await recovery.list()).entries).toHaveLength(1);
  await recovery.restore(entry.id, { trigger: '/renamed' });
  expect(
    (await library.getAll()).find((snippet) => snippet.id === occupied.id),
  ).toEqual(occupied);
});
it('requires reviewed new identity for an occupied ID and does not merge unrelated histories', async () => {
  await text.updateSnippet('one', { content: 'Earlier edit' }, 1);
  const current = (await library.getAll())[0];
  await text.deleteSnippet('one', current.updatedAt);
  const entry = (await recovery.list()).entries.find(
    (entry) => entry.kind === 'trash',
  )!;
  await library.save([make('one', 'Unrelated occupant')]);
  await expect(
    recovery.restore(entry.id, { trigger: '/copy' }),
  ).rejects.toThrow('identity is occupied');
  const restored = await recovery.restore(entry.id, {
    trigger: '/copy',
    newIdentity: true,
  });
  expect(restored.id).not.toBe('one');
  expect(
    (await library.getAll()).find((snippet) => snippet.id === 'one')?.content,
  ).toBe('Unrelated occupant');
  expect(
    (await recovery.list()).entries.every(
      (entry) => entry.snippet.id !== restored.id,
    ),
  ).toBe(true);
});
it('restoring a version records the current version and can itself be reversed', async () => {
  await text.updateSnippet(
    'one',
    { content: 'New', tags: ['work'], templateVersion: 1 },
    1,
  );
  const first = await recovery.list(),
    entry = first.entries[0],
    current = first.snippets[0];
  const restored = await recovery.restore(entry.id, {
    trigger: '/restored',
    expectedUpdatedAt: current.updatedAt,
  });
  expect(restored).toMatchObject({ content: 'Original', trigger: '/restored' });
  expect(restored.updatedAt).toBeGreaterThan(current.updatedAt);
  const undo = (await recovery.list()).entries.find(
    (entry) => entry.reason === 'restored',
  )!;
  const reversed = await recovery.restore(undo.id, {
    trigger: '/one',
    expectedUpdatedAt: restored.updatedAt,
  });
  expect(reversed).toMatchObject({
    content: 'New',
    tags: ['work'],
    templateVersion: 1,
  });
});
it('rejects stale version restoration after another window edits or deletes the active record', async () => {
  await text.updateSnippet('one', { content: 'New' }, 1);
  const before = await recovery.list(),
    entry = before.entries[0];
  await text.updateSnippet(
    'one',
    { content: 'Newer' },
    before.snippets[0].updatedAt,
  );
  const unchanged = structuredClone(raw);
  await expect(
    recovery.restore(entry.id, {
      trigger: '/one',
      expectedUpdatedAt: before.snippets[0].updatedAt,
    }),
  ).rejects.toThrow('changed');
  expect(raw).toEqual(unchanged);
  await text.deleteSnippet('one');
  await expect(
    recovery.restore(entry.id, {
      trigger: '/one',
      expectedUpdatedAt: before.snippets[0].updatedAt,
    }),
  ).rejects.toThrow('removed');
});
it('expired recovery is unavailable on reopening and maintenance prunes only expired records', async () => {
  await text.deleteSnippet('one', 1);
  const entry = (await recovery.list()).entries[0];
  now = entry.expiresAt;
  expect((await recovery.list()).entries).toEqual([]);
  await expect(recovery.restore(entry.id, { trigger: '/one' })).rejects.toThrow(
    'expired',
  );
  await recovery.maintain();
  expect(stored.entries).toEqual([]);
});
it('permanently removes only reviewed IDs and preserves versions created after confirmation', async () => {
  await text.updateSnippet('one', { content: 'Version two' }, 1);
  const reviewed = (await recovery.list()).entries.map((entry) => entry.id);
  await text.updateSnippet('one', { content: 'Version three' });
  await recovery.remove(reviewed);
  expect((await recovery.list()).entries).toHaveLength(1);
  expect((await recovery.list()).entries[0].snippet.content).toBe(
    'Version two',
  );
  expect((await library.getAll())[0].content).toBe('Version three');
  await expect(recovery.remove(reviewed)).rejects.toThrow('changed');
});
it('preserves trash and originals on a denied canonical restoration write', async () => {
  const media = await visual();
  await library.save([media]);
  await text.deleteSnippet(media.id, media.updatedAt);
  const entry = (await recovery.list()).entries.find(
    (entry) => entry.snippet.id === media.id,
  )!;
  const before = structuredClone(raw);
  denyCanonical = true;
  await expect(
    recovery.restore(entry.id, { trigger: media.trigger }),
  ).rejects.toThrow('Canonical quota');
  expect(raw).toEqual(before);
  expect(await assets.read(media.assetId)).toBeDefined();
  denyCanonical = false;
  expect(
    (await recovery.list()).entries.some((record) => record.id === entry.id),
  ).toBe(true);
});
it('reports a committed restoration as success when finalisation fails and recovers on reopening', async () => {
  await text.deleteSnippet('one', 1);
  const entry = (await recovery.list()).entries[0];
  const write = journal.write.bind(journal);
  let calls = 0;
  vi.spyOn(journal, 'write').mockImplementation(async (state) => {
    if (++calls === 2) throw new Error('Finalisation quota');
    await write(state);
  });
  await expect(
    recovery.restore(entry.id, { trigger: '/one' }),
  ).resolves.toMatchObject({ id: 'one' });
  expect((await library.getAll())[0].content).toBe('Original');
  expect(stored.pending).toBeDefined();
  expect((await recovery.list()).entries).toEqual([]);
  expect(stored.pending).toBeUndefined();
});
it('preserves a missing original in trash until a verified replacement is chosen', async () => {
  const media = await visual();
  await library.save([media]);
  await text.deleteSnippet(media.id, 1);
  const entry = (await recovery.list()).entries.find(
    (entry) => entry.snippet.id === media.id,
  )!;
  now += 2 * 86400_000;
  await assets.collect([], now, now);
  await expect(
    recovery.restore(entry.id, { trigger: '/visual' }),
  ).rejects.toThrow('missing or damaged');
  expect(
    (await recovery.list()).entries.some((record) => record.id === entry.id),
  ).toBe(true);
  const replacement = new File(['replacement bytes'], 'replacement.png', {
    type: 'image/png',
  });
  const restored = await recovery.restore(entry.id, {
    trigger: '/visual',
    replacement,
  });
  expect(restored).toMatchObject({
    kind: 'media',
    caption: media.caption,
    alt: media.alt,
    originalFilename: 'replacement.png',
  });
  if (restored.kind !== 'media') throw new Error('Expected media');
  expect(restored.assetId).not.toBe(media.assetId);
  expect(await mediaHash((await assets.read(restored.assetId))!.original)).toBe(
    restored.assetId,
  );
});
it('restores historical media byte-for-byte while preserving the current original as history', async () => {
  const media = await visual();
  await library.save([media]);
  await library.save([{ ...media, caption: 'Changed caption', updatedAt: 2 }]);
  const entry = (await recovery.list()).entries.find(
    (entry) => entry.snippet.id === media.id,
  )!;
  await recovery.restore(entry.id, {
    trigger: '/visual',
    expectedUpdatedAt: 2,
  });
  expect(
    (await library.getAll()).find((snippet) => snippet.id === media.id),
  ).toMatchObject({ caption: 'Instructions', assetId: media.assetId });
  expect(await mediaHash((await assets.read(media.assetId))!.original)).toBe(
    media.assetId,
  );
  expect(
    (await recovery.list()).entries.some(
      (record) =>
        record.reason === 'restored' &&
        record.snippet.kind === 'media' &&
        record.snippet.caption === 'Changed caption',
    ),
  ).toBe(true);
});
it('permanent removal and cleanup retain shared originals and active export leases', async () => {
  const media = await visual(),
    copy = { ...media, id: 'copy', trigger: '/copy' };
  await library.save([media, copy]);
  await text.deleteSnippet(media.id, 1);
  await recovery.remove(
    (await recovery.list()).entries.map((entry) => entry.id),
  );
  now += 2 * 86400_000;
  await recovery.maintain();
  expect(await assets.read(media.assetId)).toBeDefined();
  await text.deleteSnippet(copy.id, 1);
  await recovery.remove(
    (await recovery.list()).entries.map((entry) => entry.id),
  );
  await assets.pin({
    id: 'export',
    assetIds: [media.assetId],
    expiresAt: now + 1000,
  });
  await recovery.maintain();
  expect(await assets.read(media.assetId)).toBeDefined();
  now += 1001;
  await recovery.maintain();
  expect(await assets.read(media.assetId)).toBeUndefined();
});
it('reclaims full metadata storage only after reviewed trash removal', async () => {
  await library.save([
    make('a', 'a'.repeat(720_000)),
    make('b', 'b'.repeat(720_000)),
    make('c', 'c'.repeat(720_000)),
  ]);
  await text.deleteSnippet('a', 1);
  await text.deleteSnippet('b', 1);
  const before = structuredClone(raw);
  await expect(text.deleteSnippet('c', 1)).rejects.toThrow(
    'Recovery storage is full',
  );
  expect(raw).toEqual(before);
  const entry = (await recovery.list()).entries.find(
    (entry) => entry.snippet.id === 'a',
  )!;
  await recovery.remove([entry.id]);
  await text.deleteSnippet('c', 1);
  expect(
    (await recovery.list()).entries
      .filter((entry) => entry.kind === 'trash')
      .map((entry) => entry.snippet.id)
      .sort(),
  ).toEqual(['b', 'c', 'one']);
});
it('does not consume recovery records when replacement preparation fails or is cancelled', async () => {
  const media = await visual();
  await library.save([media]);
  await text.deleteSnippet(media.id, 1);
  const entry = (await recovery.list()).entries.find(
    (entry) => entry.snippet.id === media.id,
  )!;
  const fail = new RecoveryService(
    library,
    assets,
    () => now,
    async () => {
      throw new Error('Invalid replacement');
    },
  );
  await expect(
    fail.restore(entry.id, {
      trigger: '/visual',
      replacement: new File(['bad'], 'bad.png'),
    }),
  ).rejects.toThrow('Invalid replacement');
  const abort = new AbortController();
  abort.abort();
  await expect(
    recovery.restore(entry.id, { trigger: '/visual', signal: abort.signal }),
  ).rejects.toThrow('cancelled');
  expect(
    (await recovery.list()).entries.some((record) => record.id === entry.id),
  ).toBe(true);
});
