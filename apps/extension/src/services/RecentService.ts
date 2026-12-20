import type { SnippetRepository } from '../storage/SnippetRepository';
import { snippetRepository } from '../storage/repository';
import { readLocalValue, writeLocalValue } from '../storage/localValue';
import { requestStorageUpdate } from '../storage/storageUpdates';
import { withSnippetWriteLock } from '../storage/withSnippetWriteLock';
import {
  RECENT_KEY,
  parseRecent,
  isRecentEvent,
  type RecentEvent,
  type RecentState,
} from '../storage/recentActivity';
export {
  RECENT_KEY,
  parseRecent,
  type RecentEvent,
  type RecentState,
  type RecentItem,
} from '../storage/recentActivity';

/** Worker-owned updates; no URLs, answers or inserted text are persisted. */
export class RecentService {
  constructor(
    private writer = false,
    private repository: SnippetRepository = snippetRepository,
    private now = () => Date.now(),
  ) {}
  async get(): Promise<RecentState> {
    return parseRecent(await readLocalValue(RECENT_KEY));
  }
  async record(event: RecentEvent): Promise<boolean> {
    if (!isRecentEvent(event))
      throw new Error('Invalid recent activity event.');
    if (!this.writer && typeof chrome !== 'undefined' && chrome.storage?.local)
      return requestStorageUpdate({
        type: 'FILLIN_STORAGE_UPDATE',
        operation: 'recordRecent',
        event,
      });
    return withSnippetWriteLock(async () => {
      const state = await this.get();
      if (
        event.generation !== state.generation ||
        state.eventIds.includes(event.eventId)
      )
        return false;
      const active = await this.repository.getAll();
      if (
        !active.some(
          (snippet) =>
            snippet.id === event.id && snippet.updatedAt === event.updatedAt,
        )
      )
        return false;
      const ids = new Set(active.map((snippet) => snippet.id));
      const usedAt = Math.max(
        this.now(),
        ...state.items.map((item) => item.usedAt + 1),
      );
      const items = [
        { id: event.id, updatedAt: event.updatedAt, usedAt },
        ...state.items.filter(
          (item) => item.id !== event.id && ids.has(item.id),
        ),
      ].slice(0, 50);
      await writeLocalValue(RECENT_KEY, {
        ...state,
        items,
        eventIds: [...state.eventIds, event.eventId].slice(-200),
      });
      return true;
    });
  }
  async clear(): Promise<void> {
    if (!this.writer && typeof chrome !== 'undefined' && chrome.storage?.local)
      return requestStorageUpdate({
        type: 'FILLIN_STORAGE_UPDATE',
        operation: 'clearRecent',
      });
    return withSnippetWriteLock(async () => {
      await this.get();
      await writeLocalValue(RECENT_KEY, {
        version: 1,
        generation: crypto.randomUUID(),
        items: [],
        eventIds: [],
      });
    });
  }
}
export const recentService = new RecentService();
