import {
  initialLibrary,
  libraryEnvelopeSchema,
  canonicalLibraryJSON,
  RECOVERY_LIMITS,
  type LibraryEnvelope,
  type RecoveryEntry,
  type RecoveryState,
  type Snippet,
} from '@fillin/shared';
import type { SnippetRepository, SaveOptions } from './SnippetRepository';
import { validateSnippetLibrary } from './validateSnippetLibrary';
import { IndexedDbRecoveryStore, type RecoveryStore } from './RecoveryStore';
import { withSnippetWriteLock } from './withSnippetWriteLock';

export interface LibraryIO {
  read(): Promise<unknown>;
  write(value: LibraryEnvelope): Promise<void>;
}
const json = (value: unknown) => JSON.stringify(value);
async function hash(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalLibraryJSON(value));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
const size = (value: unknown) => new TextEncoder().encode(json(value)).length;
const media = (snippets: Snippet[]) => snippets.filter((snippet) => snippet.kind === 'media');
const empty = () => ({ id: 'state' as const, version: 1 as const, entries: [] });

/** Call mutations under the shared library lock. Reads never migrate data. */
export class JournaledLibrary implements SnippetRepository {
  private warning = '';
  private notify() {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('fillin-recovery-status'));
  }
  constructor(
    private io: LibraryIO,
    private recovery: RecoveryStore = new IndexedDbRecoveryStore(),
    private now = () => Date.now()
  ) {}
  private async raw(): Promise<unknown> {
    const value = await this.io.read();
    return value === undefined ? [] : value;
  }
  async getAll(): Promise<Snippet[]> {
    return validateSnippetLibrary(await this.raw());
  }
  async getState(): Promise<LibraryEnvelope | null> {
    const raw = await this.raw();
    validateSnippetLibrary(raw);
    return Array.isArray(raw) ? null : libraryEnvelopeSchema.parse(raw);
  }
  async getRecoveryStatus(): Promise<{ legacy: boolean; warning: string }> {
    return withSnippetWriteLock(async () => {
      const raw = await this.raw();
      validateSnippetLibrary(raw);
      let warning = this.warning;
      if (!Array.isArray(raw)) {
        try {
          let state = await this.recovery.read();
          if (state.pending) {
            // The storage event can arrive before a different window finishes
            // finalisation. Join the same lock before deciding it needs attention.
            state = await this.reconcile(raw);
            warning = '';
          } else if (state.libraryHash !== (await hash(raw)))
            warning =
              'Recovery checkpoint is missing or does not match your library. Changes and cleanup are paused; you can still export current snippets.';
          else warning = '';
        } catch (error) {
          warning = error instanceof Error ? error.message : 'Could not check recovery storage.';
        }
      }
      return { legacy: Array.isArray(raw) && raw.length > 0, warning };
    }, true);
  }
  /** Explicit opt-in for existing libraries; the UI offers a backup first. */
  async migrate(): Promise<void> {
    await withSnippetWriteLock(async () => {
      const raw = await this.raw();
      validateSnippetLibrary(raw);
      if (!Array.isArray(raw)) {
        await this.reconcile(raw);
        return;
      }
      await this.commit(validateSnippetLibrary(raw), {}, true);
    }, true);
  }
  private async reconcile(raw: unknown): Promise<RecoveryState> {
    const state = await this.recovery.read();
    if (!state.pending) {
      if (
        (Array.isArray(raw) && state.libraryHash) ||
        (!Array.isArray(raw) && state.libraryHash !== (await hash(raw)))
      )
        throw new Error(
          'The recovery checkpoint is missing or does not match this library. Changes and cleanup are paused; your current library can still be exported.'
        );
      return state;
    }
    const digest = await hash(raw);
    if (
      digest === state.pending.afterHash &&
      !Array.isArray(raw) &&
      libraryEnvelopeSchema.parse(raw).lastMutationId === state.pending.id
    ) {
      const final = {
        ...empty(),
        entries: state.pending.entries,
        libraryHash: state.pending.afterHash,
      };
      await this.recovery.write(final);
      this.warning = '';
      return final;
    }
    if (digest === state.pending.beforeHash) {
      const final = {
        ...empty(),
        entries: state.entries,
        ...(state.libraryHash ? { libraryHash: state.libraryHash } : {}),
      };
      await this.recovery.write(final);
      this.warning = '';
      return final;
    }
    throw new Error(
      'The library and its recovery journal do not match. Changes and cleanup are paused; export your current library before recovery.'
    );
  }
  async retryRecovery(): Promise<void> {
    await withSnippetWriteLock(async () => {
      const raw = await this.raw();
      validateSnippetLibrary(raw);
      await this.reconcile(raw);
      this.warning = '';
    }, true);
  }
  async recoveryRoots(): Promise<string[]> {
    const raw = await this.raw();
    validateSnippetLibrary(raw);
    const state = await this.reconcile(raw);
    return [
      ...new Set(
        media(
          state.entries
            .filter((entry) => entry.expiresAt > this.now())
            .map((entry) => entry.snippet)
        ).map((snippet) => snippet.assetId)
      ),
    ];
  }
  async save(snippets: Snippet[], options: SaveOptions = {}): Promise<void> {
    await this.commit(snippets, options, false);
  }
  /** Recovery services call these under the same library write lock. */
  async getRecovery(): Promise<RecoveryState> {
    const raw = await this.raw();
    validateSnippetLibrary(raw);
    return this.reconcile(raw);
  }
  async saveWithRecovery(snippets: Snippet[], options: SaveOptions, removeIds: string[]): Promise<void> {
    await this.commit(snippets, options, false, new Set(removeIds));
  }
  private async commit(
    snippets: Snippet[],
    options: SaveOptions,
    migration: boolean,
    removeIds: Set<string> = new Set()
  ): Promise<void> {
    const next = validateSnippetLibrary(snippets),
      raw = await this.raw(),
      previous = validateSnippetLibrary(raw);
    if (Array.isArray(raw) && raw.length && !migration)
      throw new Error(
        'Enable recovery storage from the Fillin popup before saving. Export a backup first; older Fillin versions cannot edit the upgraded library.'
      );
    const base = Array.isArray(raw)
      ? initialLibrary(previous, 'legacy')
      : libraryEnvelopeSchema.parse(raw);
    const state = await this.reconcile(raw),
      now = this.now(),
      id = crypto.randomUUID();
    const active = new Map(next.map((snippet) => [snippet.id, snippet]));
    const pins =
      options.pins ??
      Object.fromEntries(Object.entries(base.pins).filter(([key]) => active.has(key)));
    const envelope = libraryEnvelopeSchema.parse({
      ...base,
      snippets: next,
      pins,
      revision: base.revision + 1,
      lastMutationId: id,
    });
    const added: RecoveryEntry[] = [];
    for (const old of previous) {
      const current = active.get(old.id);
      if (current && json({ ...current, updatedAt: 0 }) === json({ ...old, updatedAt: 0 }))
        continue;
      added.push({
        id: crypto.randomUUID(),
        kind: current ? 'history' : 'trash',
        reason: current ? (options.reason ?? 'edited') : 'deleted',
        snippet: old,
        recordedAt: now,
        expiresAt: now + RECOVERY_LIMITS.days * 86400_000,
        ...(Object.hasOwn(base.pins, old.id) ? { pinnedAt: base.pins[old.id] } : {}),
      });
    }
    const deleted = new Set(
      added.filter((entry) => entry.kind === 'trash').map((entry) => entry.snippet.id)
    );
    let entries = [
      ...state.entries
        .filter((entry) => entry.expiresAt > now && !removeIds.has(entry.id))
        .map((entry) =>
          deleted.has(entry.snippet.id)
            ? { ...entry, expiresAt: now + RECOVERY_LIMITS.days * 86400_000 }
            : entry
        ),
      ...added,
    ];
    const protectedIds = new Set(added.map((entry) => entry.id));
    for (const snippetId of new Set(
      entries.filter((entry) => entry.kind === 'history').map((entry) => entry.snippet.id)
    )) {
      const history = entries
        .filter((entry) => entry.kind === 'history' && entry.snippet.id === snippetId)
        .reverse()
        .sort((a, b) => b.recordedAt - a.recordedAt);
      const remove = new Set(
        history
          .slice(RECOVERY_LIMITS.versions)
          .filter((entry) => !protectedIds.has(entry.id))
          .map((entry) => entry.id)
      );
      entries = entries.filter((entry) => !remove.has(entry.id));
    }
    while (size(entries) > RECOVERY_LIMITS.metadataBytes) {
      const oldest = entries
        .filter((entry) => entry.kind === 'history' && !protectedIds.has(entry.id))
        .sort((a, b) => a.recordedAt - b.recordedAt)[0];
      if (!oldest)
        throw new Error(
          'Recovery storage is full. Your current library is unchanged. Export a backup and manage recovery storage before retrying.'
        );
      entries = entries.filter((entry) => entry.id !== oldest.id);
    }
    if (entries.filter((entry) => entry.kind === 'trash').length > RECOVERY_LIMITS.trash)
      throw new Error('Recently deleted is full. Your current library is unchanged.');
    const activeAssets = new Set(media(next).map((snippet) => snippet.assetId));
    const recoveryAssets = new Map(
      media(entries.map((entry) => entry.snippet))
        .filter((snippet) => !activeAssets.has(snippet.assetId))
        .map((snippet) => [snippet.assetId, snippet.byteSize])
    );
    if ([...recoveryAssets.values()].reduce((a, b) => a + b, 0) > RECOVERY_LIMITS.mediaBytes)
      throw new Error('Recovery images exceed 50 MiB. Your current library is unchanged.');
    const assetIds = [
      ...new Set(
        [...media(previous), ...media(next), ...media(entries.map((entry) => entry.snippet))].map(
          (snippet) => snippet.assetId
        )
      ),
    ];
    const prepared: RecoveryState = {
      ...state,
      pending: {
        id,
        beforeHash: await hash(raw),
        afterHash: await hash(envelope),
        entries,
        assetIds,
      },
    };
    await this.recovery.write(prepared);
    // No fallible operation after this acknowledgement may report Save failed.
    try {
      await this.io.write(envelope);
    } catch (error) {
      // An interrupted acknowledgement must not invite a second mutation if
      // the exact intended state is already visible in canonical storage.
      if ((await hash(await this.raw())) !== prepared.pending!.afterHash) throw error;
    }
    try {
      await this.recovery.write({ ...empty(), entries, libraryHash: prepared.pending!.afterHash });
      this.warning = '';
    } catch {
      this.warning =
        'Your change was saved. Recovery maintenance needs attention; retry it before making another change.';
    }
    this.notify();
  }
}
