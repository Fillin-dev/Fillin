import { recoveryStateSchema, RECOVERY_LIMITS, type RecoveryState } from '@fillin/shared';
import { openMediaDatabase } from './mediaDatabase';

export interface RecoveryStore {
  read(): Promise<RecoveryState>;
  write(state: RecoveryState): Promise<void>;
}
function bounded(state: RecoveryState): RecoveryState {
  for (const entries of [state.entries, state.pending?.entries ?? []]) {
    if (new TextEncoder().encode(JSON.stringify(entries)).length > RECOVERY_LIMITS.metadataBytes)
      throw new Error(
        'Recovery metadata exceeds its supported limit. Changes and cleanup are paused.'
      );
  }
  return state;
}
export class IndexedDbRecoveryStore implements RecoveryStore {
  private async transaction<T>(
    mode: IDBTransactionMode,
    enqueue: (store: IDBObjectStore, result: (value: T) => void) => void
  ): Promise<T> {
    const db = await openMediaDatabase();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction('recovery', mode);
        let value: T;
        tx.oncomplete = () => resolve(value);
        tx.onabort = tx.onerror = () =>
          reject(new Error('Could not save recovery records. Your current library is preserved.'));
        try {
          enqueue(tx.objectStore('recovery'), (next) => {
            value = next;
          });
        } catch (error) {
          tx.abort();
          reject(error);
        }
      });
    } finally {
      db.close();
    }
  }
  async read(): Promise<RecoveryState> {
    const value = await this.transaction<unknown>('readonly', (store, result) => {
      const request = store.get('state');
      request.onsuccess = () => result(request.result);
    });
    if (value === undefined) return { id: 'state', version: 1, entries: [] };
    const parsed = recoveryStateSchema.safeParse(value);
    if (!parsed.success)
      throw new Error(
        'Recovery records are damaged or use a newer format. Your current library is preserved; changes and cleanup are paused.'
      );
    return bounded(parsed.data);
  }
  async write(state: RecoveryState): Promise<void> {
    const parsed = bounded(recoveryStateSchema.parse(state));
    await this.transaction<void>('readwrite', (store) => {
      store.put(parsed);
    });
  }
}
