import { Snippet } from '@fillin/shared';
import { SnippetRepository, SaveOptions } from './SnippetRepository';

export class InMemoryRepository implements SnippetRepository {
  private snippets: Snippet[] = [];
  private pins: Record<string, number> = {};
  public shouldFail = false;

  async getAll(): Promise<Snippet[]> {
    if (this.shouldFail) throw new Error('Simulated storage read failure');
    return [...this.snippets];
  }

  async getPins() { if (this.shouldFail) throw new Error('Simulated storage read failure'); return { ...this.pins }; }

  async save(snippets: Snippet[], options: SaveOptions = {}): Promise<void> {
    if (this.shouldFail) throw new Error('Simulated storage write failure');
    this.snippets = [...snippets];
    this.pins = Object.fromEntries(Object.entries(options.pins ?? this.pins).filter(([id]) => snippets.some(snippet => snippet.id === id)));
  }
}
