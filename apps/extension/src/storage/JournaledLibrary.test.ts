import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  initialLibrary,
  libraryEnvelopeSchema,
  RECOVERY_LIMITS,
  type RecoveryState,
  type Snippet,
  type LibraryEnvelope,
} from '@fillin/shared';
import { JournaledLibrary, type LibraryIO } from './JournaledLibrary';
import type { RecoveryStore } from './RecoveryStore';
import { IndexedDbRecoveryStore } from './RecoveryStore';
import { IndexedDbMediaAssetRepository } from './MediaAssetRepository';
import { validateSnippetLibrary } from './validateSnippetLibrary';

const snippet: Snippet = {
  id: 'one',
  trigger: '/one',
  content: 'Original',
  createdAt: 1,
  updatedAt: 1,
};
class MemoryRecovery implements RecoveryStore {
  state: RecoveryState = { id: 'state', version: 1, entries: [] };
  async read() {
    return structuredClone(this.state);
  }
  async write(state: RecoveryState) {
    this.state = structuredClone(state);
  }
}
describe('journaled library foundation', () => {
  let raw: unknown, recovery: MemoryRecovery, io: LibraryIO, library: JournaledLibrary, now: number;
  beforeEach(() => {
    raw = [snippet];
    recovery = new MemoryRecovery();
    now = 1000;
    io = {
      read: async () => structuredClone(raw),
      write: async (value) => {
        raw = structuredClone(value);
      },
    };
    library = new JournaledLibrary(io, recovery, () => now);
  });
  it('does not migrate on reads and requires explicit upgrade for an existing library', async () => {
    expect(await library.getAll()).toEqual([snippet]);
    expect(raw).toEqual([snippet]);
    await expect(library.save([])).rejects.toThrow('Enable recovery');
    expect(raw).toEqual([snippet]);
    await library.migrate();
    expect(libraryEnvelopeSchema.parse(raw).snippets).toEqual([snippet]);
    expect(recovery.state.entries).toEqual([]);
    expect(recovery.state.libraryHash).toBeDefined();
  });
  it('records previous text and deleted originals without putting history in canonical storage', async () => {
    await library.migrate();
    await library.save([{ ...snippet, content: 'New', updatedAt: 2 }]);
    expect(recovery.state.entries[0]).toMatchObject({ kind: 'history', snippet });
    await library.save([]);
    expect(recovery.state.entries.map((entry) => entry.kind)).toEqual(['history', 'trash']);
    expect(raw).not.toHaveProperty('entries');
    expect(await library.getAll()).toEqual([]);
  });
  it('survives storage key reordering when reconciling commit fingerprints', async () => {
    const sort = (value: unknown) =>
      JSON.parse(
        JSON.stringify(value, (_key, current) =>
          current && typeof current === 'object' && !Array.isArray(current)
            ? Object.fromEntries(
                Object.keys(current)
                  .sort()
                  .reverse()
                  .map((key) => [key, current[key]])
              )
            : current
        )
      );
    io.write = async (value) => {
      raw = sort(value);
    };
    await library.migrate();
    await library.save([{ ...snippet, content: 'Changed', updatedAt: 2 }]);
    expect((await library.getAll())[0].content).toBe('Changed');
    await new JournaledLibrary(io, recovery).retryRecovery();
    expect(recovery.state.pending).toBeUndefined();
  });
  it('fails before changing canonical data if journal preparation fails', async () => {
    await library.migrate();
    const before = structuredClone(raw);
    vi.spyOn(recovery, 'write').mockRejectedValueOnce(new Error('Journal quota'));
    await expect(library.save([])).rejects.toThrow('Journal quota');
    expect(raw).toEqual(before);
  });
  it('recovers a prepared but uncommitted operation after restart', async () => {
    await library.migrate();
    const before = structuredClone(raw),
      originalWrite = io.write;
    io.write = async () => {
      throw new Error('Canonical quota');
    };
    await expect(library.save([])).rejects.toThrow('Canonical quota');
    expect(raw).toEqual(before);
    expect(recovery.state.pending).toBeDefined();
    io.write = originalWrite;
    const restarted = new JournaledLibrary(io, recovery, () => now);
    await restarted.retryRecovery();
    expect(recovery.state.pending).toBeUndefined();
    expect(recovery.state.entries).toEqual([]);
    await restarted.save([]);
    expect(recovery.state.entries[0].kind).toBe('trash');
  });
  it('reports a committed save as success if finalisation fails and reconciles it on restart', async () => {
    await library.migrate();
    const write = recovery.write.bind(recovery);
    let calls = 0;
    vi.spyOn(recovery, 'write').mockImplementation(async (state) => {
      if (++calls === 2) throw new Error('Interrupted finalise');
      await write(state);
    });
    await expect(library.save([])).resolves.toBeUndefined();
    expect(await library.getAll()).toEqual([]);
    expect(recovery.state.pending).toBeDefined();
    const restarted = new JournaledLibrary(io, recovery, () => now);
    await restarted.retryRecovery();
    expect(recovery.state.pending).toBeUndefined();
    expect(recovery.state.entries).toHaveLength(1);
    expect((await library.getRecoveryStatus()).warning).toBe('');
  });
  it('does not permit another write to erase unresolved commit evidence', async () => {
    await library.migrate();
    const write = recovery.write.bind(recovery);
    vi.spyOn(recovery, 'write').mockImplementation(async (state) => {
      if (!state.pending) throw new Error('Cannot finalise');
      await write(state);
    });
    await library.save([]);
    const before = structuredClone(raw);
    await expect(library.save([snippet])).rejects.toThrow('Cannot finalise');
    expect(raw).toEqual(before);
  });
  it('fails closed on a mismatched or missing checkpoint while current export reads remain available', async () => {
    await library.migrate();
    recovery.state = { id: 'state', version: 1, entries: [] };
    expect(await library.getAll()).toEqual([snippet]);
    await expect(library.save([])).rejects.toThrow('checkpoint');
    await expect(library.recoveryRoots()).rejects.toThrow('checkpoint');
  });
  it('treats a lost write acknowledgement as success when the exact commit is visible', async () => {
    await library.migrate();
    io.write = async (value) => {
      raw = value;
      throw new Error('Lost acknowledgement');
    };
    await expect(library.save([])).resolves.toBeUndefined();
    expect(recovery.state.entries).toHaveLength(1);
  });
  it('bounds history by count and expiration without discarding the newest pre-change version', async () => {
    await library.migrate();
    for (let index = 0; index < 25; index++) {
      now++;
      await library.save([{ ...snippet, content: String(index), updatedAt: now }]);
    }
    expect(recovery.state.entries).toHaveLength(20);
    expect(recovery.state.entries.some((entry) => entry.snippet.content === '23')).toBe(true);
    now += 31 * 86400_000;
    await library.save([{ ...snippet, content: 'Latest', updatedAt: now }]);
    expect(recovery.state.entries).toHaveLength(1);
  });
  it('blocks over-budget metadata and trash operations without losing the old state', async () => {
    await library.migrate();
    const large = { ...snippet, content: 'x'.repeat(RECOVERY_LIMITS.metadataBytes) };
    await library.save([large]);
    const before = structuredClone(raw);
    await expect(library.save([])).rejects.toThrow('Recovery storage is full');
    expect(raw).toEqual(before);
  });
  it('preserves pins without making pin-only changes into content history', async () => {
    await library.migrate();
    await library.save([snippet], { pins: { one: now } });
    expect((raw as LibraryEnvelope).pins).toEqual({ one: now });
    expect(recovery.state.entries).toEqual([]);
    await library.save([]);
    expect(recovery.state.entries[0].pinnedAt).toBe(now);
  });
  it('refuses to silently evict unexpired trash when the count limit is reached', async () => {
    raw = [];
    const all = Array.from({ length: 101 }, (_, index) => ({
      ...snippet,
      id: `id-${index}`,
      trigger: `/id${index}`,
    }));
    await library.save(all);
    const before = structuredClone(raw);
    await expect(library.save([])).rejects.toThrow('Recently deleted is full');
    expect(raw).toEqual(before);
  });
  it('keeps the newest 20 historical versions even when saves share one clock tick', async () => {
    await library.migrate();
    for (let index = 0; index < 25; index++)
      await library.save([{ ...snippet, content: String(index), updatedAt: index + 2 }]);
    expect(recovery.state.entries).toHaveLength(20);
    expect(recovery.state.entries.some((entry) => entry.snippet.content === '23')).toBe(true);
  });
  it('bounds retained media separately from active originals without discarding recoverable files', async () => {
    raw = [];
    const visual = (index: number): Snippet => ({
      id: snippet.id,
      trigger: snippet.trigger,
      createdAt: snippet.createdAt,
      kind: 'media',
      mediaVersion: 1,
      content: '',
      assetId: index.toString(16).padStart(64, '0'),
      mime: 'image/png',
      byteSize: 10 * 1024 * 1024,
      width: 1,
      height: 1,
      frameCount: 1,
      originalFilename: 'image.png',
      caption: '',
      alt: '',
      updatedAt: index + 1,
    });
    await library.save([visual(0)]);
    for (let index = 1; index <= 5; index++) await library.save([visual(index)]);
    const before = structuredClone(raw);
    await expect(library.save([visual(6)])).rejects.toThrow('Recovery images exceed 50 MiB');
    expect(raw).toEqual(before);
    expect(await library.recoveryRoots()).toHaveLength(5);
  });
  it('retains deletion history for the trash retention period and excludes expired roots', async () => {
    await library.migrate();
    await library.save([{ ...snippet, content: 'Edited', updatedAt: 2 }]);
    now += 20 * 86400_000;
    await library.save([]);
    const history = recovery.state.entries.find((entry) => entry.kind === 'history')!;
    const trash = recovery.state.entries.find((entry) => entry.kind === 'trash')!;
    expect(history.expiresAt).toBe(trash.expiresAt);
  });
  it('rejects future envelopes and old array validators reject the upgraded state', async () => {
    await library.migrate();
    expect(Array.isArray(raw)).toBe(false);
    await expect(
      Promise.resolve().then(() =>
        validateSnippetLibrary({ ...(raw as object), libraryVersion: 2 })
      )
    ).rejects.toThrow('newer');
  });
});

it('upgrades the real IndexedDB stores and rejects malformed recovery data', async () => {
  const assets = new IndexedDbMediaAssetRepository(),
    recovery = new IndexedDbRecoveryStore();
  expect(await assets.inventory()).toEqual([]);
  await recovery.write({ id: 'state', version: 1, entries: [] });
  expect((await recovery.read()).entries).toEqual([]);
  await expect(recovery.write({ id: 'state', version: 99 } as never)).rejects.toThrow();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('fillin-media-v1', 2);
    request.onsuccess = () => {
      const db = request.result,
        tx = db.transaction('recovery', 'readwrite');
      tx.objectStore('recovery').put({ id: 'state', version: 99, entries: [] });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
    request.onerror = () => reject(request.error);
  });
  await expect(recovery.read()).rejects.toThrow('damaged or use a newer format');
});
