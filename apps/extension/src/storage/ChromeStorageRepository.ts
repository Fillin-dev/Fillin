import { type LibraryEnvelope } from '@fillin/shared';
import { JournaledLibrary } from './JournaledLibrary';
import type { RecoveryStore } from './RecoveryStore';
import { SNIPPET_READ_ERROR, SNIPPET_WRITE_ERROR } from './validateSnippetLibrary';

export class ChromeStorageRepository extends JournaledLibrary {
  constructor(recovery?: RecoveryStore, now?: () => number) {
    super(
      {
        read: () =>
          new Promise((resolve, reject) => {
            if (typeof chrome === 'undefined' || !chrome.storage?.local) {
              reject(new Error(SNIPPET_READ_ERROR));
              return;
            }
            chrome.storage.local.get('fillin_snippets', (result) => {
              if (chrome.runtime.lastError) reject(new Error(SNIPPET_READ_ERROR));
              else resolve(result.fillin_snippets);
            });
          }),
        write: (value: LibraryEnvelope) =>
          new Promise((resolve, reject) => {
            chrome.storage.local.set({ fillin_snippets: value }, () => {
              if (chrome.runtime.lastError) reject(new Error(SNIPPET_WRITE_ERROR));
              else resolve();
            });
          }),
      },
      recovery,
      now
    );
  }
  async getPins() {
    return (await this.getState())?.pins ?? {};
  }
}
