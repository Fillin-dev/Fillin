/** Failed reads never become an empty value. Used for extension-local convenience state. */
export async function readLocalValue(key: string): Promise<unknown> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    return new Promise((resolve, reject) =>
      chrome.storage.local.get(key, (values) => {
        if (chrome.runtime.lastError)
          reject(new Error('Could not read saved activity. Try again.'));
        else resolve(values[key]);
      }),
    );
  }
  const raw = localStorage.getItem(key);
  return raw === null ? undefined : JSON.parse(raw);
}
export async function writeLocalValue(
  key: string,
  value: unknown,
): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await new Promise<void>((resolve, reject) =>
      chrome.storage.local.set({ [key]: value }, () => {
        if (chrome.runtime.lastError)
          reject(new Error('Could not save activity. Try again.'));
        else resolve();
      }),
    );
  } else localStorage.setItem(key, JSON.stringify(value));
  if (typeof window !== 'undefined')
    window.dispatchEvent(new Event('fillin-activity-changed'));
}
