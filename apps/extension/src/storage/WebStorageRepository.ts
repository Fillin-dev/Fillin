import { JournaledLibrary } from './JournaledLibrary';
import type { RecoveryStore } from './RecoveryStore';
import {
  SNIPPET_READ_ERROR,
  SNIPPET_DATA_ERROR,
  SNIPPET_WRITE_ERROR,
} from './validateSnippetLibrary';

export class WebStorageRepository extends JournaledLibrary {
  constructor(recovery?: RecoveryStore) {
    super(
      {
        read: async () => {
          let raw;
          try {
            raw = localStorage.getItem('fillin_snippets');
          } catch {
            throw new Error(SNIPPET_READ_ERROR);
          }
          if (raw === null) return undefined;
          try {
            return JSON.parse(raw);
          } catch {
            throw new Error(SNIPPET_DATA_ERROR);
          }
        },
        write: async (value) => {
          try {
            localStorage.setItem('fillin_snippets', JSON.stringify(value));
          } catch {
            throw new Error(SNIPPET_WRITE_ERROR);
          }
        },
      },
      recovery
    );
  }
  async getPins() {
    return (await this.getState())?.pins ?? {};
  }
}
