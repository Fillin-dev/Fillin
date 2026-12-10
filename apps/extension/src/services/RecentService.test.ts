import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { RecentService, RECENT_KEY, parseRecent } from './RecentService';
import { InMemoryRepository } from '../storage/InMemoryRepository';
import { orderLibrary, duplicateTrigger } from './libraryViews';
import type { Snippet } from '@fillin/shared';

const snippet = (id: string): Snippet => ({
  id,
  trigger: '/' + id,
  content: 'Saved',
  updatedAt: 1,
  createdAt: 1,
});
let repository: InMemoryRepository, recent: RecentService;
const event = (
  id = 'one',
  eventId = crypto.randomUUID(),
  generation = 'initial',
) => ({ id, updatedAt: 1, eventId, generation });
beforeEach(async () => {
  localStorage.clear();
  repository = new InMemoryRepository();
  await repository.save([snippet('one'), snippet('two')]);
  recent = new RecentService(true, repository, () => 100);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('confirmed recent activity', () => {
  it('serializes independent clients, deduplicates events and preserves recency', async () => {
    const other = new RecentService(true, repository, () => 100);
    const one = event(),
      two = event('two');
    await Promise.all([
      recent.record(one),
      other.record(two),
      recent.record(one),
    ]);
    const state = await recent.get();
    expect(state.items.map((item) => item.id)).toEqual(['two', 'one']);
    expect(state.eventIds).toHaveLength(2);
    expect(state.items[0].usedAt).toBeGreaterThan(state.items[1].usedAt);
    expect(Object.keys(state.items[0]).sort()).toEqual([
      'id',
      'updatedAt',
      'usedAt',
    ]);
  });
  it('clear wins against a previously captured event, including after a client restart', async () => {
    const pending = event();
    await recent.record(event('two'));
    await recent.clear();
    const restarted = new RecentService(true, repository);
    expect(await restarted.record(pending)).toBe(false);
    expect((await restarted.get()).items).toEqual([]);
    const generation = (await restarted.get()).generation;
    expect(
      await restarted.record(event('one', crypto.randomUUID(), generation)),
    ).toBe(true);
  });
  it('ignores stale versions and removed identities without manufacturing activity', async () => {
    expect(await recent.record({ ...event(), updatedAt: 2 })).toBe(false);
    await repository.save([]);
    expect(await recent.record(event())).toBe(false);
    expect(localStorage.getItem(RECENT_KEY)).toBeNull();
  });
  it('bounds the activity list and deduplication ledger', async () => {
    await repository.save(
      Array.from({ length: 60 }, (_, index) => snippet('id' + index)),
    );
    for (let index = 0; index < 210; index++)
      await recent.record(event('id' + (index % 60)));
    expect((await recent.get()).items).toHaveLength(50);
    expect((await recent.get()).eventIds).toHaveLength(200);
  });
  it('preserves malformed or future state on record and clear', async () => {
    for (const value of [
      { version: 99 },
      { version: 1, generation: 'x', items: [], eventIds: [], url: 'private' },
      {
        version: 1,
        generation: 'x',
        items: [{ id: 'one', updatedAt: 1, usedAt: -1 }],
        eventIds: [],
      },
    ]) {
      localStorage.setItem(RECENT_KEY, JSON.stringify(value));
      const before = localStorage.getItem(RECENT_KEY);
      await expect(recent.record(event())).rejects.toThrow();
      await expect(recent.clear()).rejects.toThrow();
      expect(localStorage.getItem(RECENT_KEY)).toBe(before);
    }
  });
  it('keeps previous activity when a write or library read fails', async () => {
    await recent.record(event());
    const before = localStorage.getItem(RECENT_KEY);
    repository.shouldFail = true;
    await expect(recent.record(event('two'))).rejects.toThrow();
    repository.shouldFail = false;
    const storage = localStorage;
    vi.stubGlobal('localStorage', {
      getItem: storage.getItem.bind(storage),
      setItem: () => {
        throw new Error('Quota');
      },
    });
    await expect(recent.record(event('two'))).rejects.toThrow('Quota');
    await expect(recent.clear()).rejects.toThrow('Quota');
    expect(localStorage.getItem(RECENT_KEY)).toBe(before);
  });
  it('rejects malformed event payloads and duplicate saved identities', async () => {
    await expect(recent.record({ ...event(), eventId: '' })).rejects.toThrow(
      'Invalid',
    );
    expect(() =>
      parseRecent({
        version: 1,
        generation: 'initial',
        items: [
          { id: 'one', updatedAt: 1, usedAt: 1 },
          { id: 'one', updatedAt: 1, usedAt: 1 },
        ],
        eventIds: [],
      }),
    ).toThrow();
  });
});
describe('daily library views', () => {
  it('pins deterministically without changing recent order or the source array', () => {
    const all = [snippet('one'), snippet('two'), snippet('three')];
    const pins = { two: 20, three: 30 };
    expect(orderLibrary(all, pins, [], 'all').map((item) => item.id)).toEqual([
      'three',
      'two',
      'one',
    ]);
    expect(
      orderLibrary(all, pins, [], 'pinned').map((item) => item.id),
    ).toEqual(['three', 'two']);
    expect(
      orderLibrary(
        all,
        pins,
        [
          { id: 'one', updatedAt: 1, usedAt: 3 },
          { id: 'two', updatedAt: 1, usedAt: 2 },
          { id: 'deleted', updatedAt: 1, usedAt: 5 },
        ],
        'recent',
      ).map((item) => item.id),
    ).toEqual(['one', 'two']);
    expect(all.map((item) => item.id)).toEqual(['one', 'two', 'three']);
  });
  it('suggests unique bounded copy triggers without prefix ambiguity', () => {
    expect(
      duplicateTrigger('/one', [snippet('one-copy'), snippet('one-copy-2')]),
    ).toBe('/one-copy-3');
    expect(duplicateTrigger('/' + 'a'.repeat(300), []).length).toBe(128);
  });
  it('limits Recent to 20 active identities in a 500-item library', () => {
    const all = Array.from({ length: 500 }, (_, index) =>
      snippet('id' + index),
    );
    const items = all
      .slice(0, 50)
      .map((item, index) => ({ id: item.id, updatedAt: 1, usedAt: index }));
    expect(orderLibrary(all, {}, items, 'recent')).toHaveLength(20);
    expect(orderLibrary(all, {}, items, 'recent')[0].id).toBe('id49');
  });
});
