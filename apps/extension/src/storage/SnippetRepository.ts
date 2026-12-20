import { Snippet } from '@fillin/shared';

export type SaveOptions = { reason?: 'edited' | 'imported' | 'restored'; pins?: Record<string, number> };

export interface SnippetRepository {
  getAll(): Promise<Snippet[]>;
  save(snippets: Snippet[], options?: SaveOptions): Promise<void>;
  recoveryRoots?(): Promise<string[]>;
  getPins?(): Promise<Record<string, number>>;
}
