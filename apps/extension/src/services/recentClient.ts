import {
  RECENT_KEY,
  parseRecent,
  type RecentEvent,
} from '../storage/recentActivity';
import { readLocalValue } from '../storage/localValue';
import { requestStorageUpdate } from '../storage/storageUpdates';

/** Content scripts never import the library writer or recovery database. */
export const recentClient = {
  async get() {
    return parseRecent(await readLocalValue(RECENT_KEY));
  },
  async record(event: RecentEvent): Promise<boolean> {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage)
      return false;
    return requestStorageUpdate({
      type: 'FILLIN_STORAGE_UPDATE',
      operation: 'recordRecent',
      event,
    });
  },
};
