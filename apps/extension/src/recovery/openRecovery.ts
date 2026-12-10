export async function openRecovery(
  id?: string,
  view: 'history' | 'trash' | 'storage' = id ? 'history' : 'trash',
) {
  const path = 'src/recovery/index.html';
  const url = new URL(
    typeof chrome !== 'undefined' && chrome.runtime?.getURL
      ? chrome.runtime.getURL(path)
      : '/' + path,
    location.href,
  );
  url.searchParams.set('view', view);
  if (id) url.searchParams.set('snippet', id);
  if (typeof chrome !== 'undefined' && chrome.tabs?.create)
    await chrome.tabs.create({ url: url.href });
  else {
    const tab = window.open(url.href, '_blank');
    if (!tab) throw new Error('Allow Fillin to open recovery in a new tab.');
    tab.opener = null;
  }
}
