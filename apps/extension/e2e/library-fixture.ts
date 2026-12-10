import type { Worker } from '@playwright/test';

/** Test-data seeding only. Production mutations must use the journaled repository.
 * Existing fixtures supply arrays; install their canonical checkpoint using real
 * Chrome storage and IDB transactions without replacing either browser API.
 */
export async function upgradeFixtureLibrary(worker: Worker) {
  await worker.evaluate(async () => {
    const { fillin_snippets: raw } = await chrome.storage.local.get('fillin_snippets');
    if (
      raw !== undefined &&
      !Array.isArray(raw) &&
      (!raw || typeof raw !== 'object' || !('libraryVersion' in raw))
    )
      return;
    const value =
      Array.isArray(raw) || raw === undefined
        ? {
            libraryVersion: 1,
            revision: 1,
            lastMutationId: crypto.randomUUID(),
            snippets: raw ?? [],
            pins: {},
          }
        : raw;
    const canonical = JSON.stringify(value, (_key, current) =>
      current && typeof current === 'object' && !Array.isArray(current)
        ? Object.fromEntries(
            Object.keys(current)
              .sort()
              .map((key) => [key, current[key]])
          )
        : current
    );
    const libraryHash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical)))
    )
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('fillin-media-v1', 2);
      request.onupgradeneeded = () => {
        for (const [name, keyPath] of [
          ['assets', 'assetId'],
          ['leases', 'id'],
          ['recovery', 'id'],
        ])
          if (!request.result.objectStoreNames.contains(name))
            request.result.createObjectStore(name, { keyPath });
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result,
          tx = db.transaction('recovery', 'readwrite'),
          store = tx.objectStore('recovery'),
          read = store.get('state');
        read.onsuccess = () =>
          store.put({ id: 'state', version: 1, entries: read.result?.entries ?? [], libraryHash });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      };
    });
    await chrome.storage.local.set({ fillin_snippets: value });
  });
}
