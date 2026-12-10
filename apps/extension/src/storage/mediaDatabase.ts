export const MEDIA_DATABASE = 'fillin-media-v1';
export const MEDIA_DATABASE_VERSION = 2;
export async function openMediaDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined')
    throw new Error('Recovery storage is unavailable. Nothing has been changed.');
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = () => {
      settled = true;
      clearTimeout(timer);
      reject(new Error('Could not open recovery storage. Close older Fillin tabs and try again.'));
    };
    const timer = setTimeout(fail, 10_000);
    const request = indexedDB.open(MEDIA_DATABASE, MEDIA_DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (settled) {
        request.transaction?.abort();
        return;
      }
      for (const [name, keyPath] of [
        ['assets', 'assetId'],
        ['leases', 'id'],
        ['recovery', 'id'],
      ]) {
        if (!request.result.objectStoreNames.contains(name))
          request.result.createObjectStore(name, { keyPath });
      }
    };
    request.onblocked = request.onerror = fail;
    request.onsuccess = () => {
      clearTimeout(timer);
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}
