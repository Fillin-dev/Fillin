import {
  MEDIA_LIMITS,
  mediaFilename,
  snippetSchema,
  type Snippet,
  type RecoveryEntry,
} from '@fillin/shared';
import { JournaledLibrary } from '../storage/JournaledLibrary';
import type {
  MediaAssetRepository,
  AssetRecord,
} from '../storage/MediaAssetRepository';
import { withSnippetWriteLock } from '../storage/withSnippetWriteLock';
import { mediaHash, prepareMedia } from '../media/prepareMedia';

export type RestoreOptions = {
  trigger: string;
  expectedUpdatedAt?: number;
  newIdentity?: boolean;
  replacement?: File;
  signal?: AbortSignal;
};
export type RecoverySnapshot = Awaited<ReturnType<RecoveryService['snapshot']>>;
const bytes = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value)).length;
const mediaBytes = (snippets: Snippet[]) =>
  new Map(
    snippets
      .filter((snippet) => snippet.kind === 'media')
      .map((snippet) => [snippet.assetId, snippet.byteSize]),
  );

/** Extension pages only. All mutations preserve the canonical journal commit point. */
export class RecoveryService {
  constructor(
    private library: JournaledLibrary,
    private assets: MediaAssetRepository,
    private now = () => Date.now(),
    private prepare = prepareMedia,
  ) {}

  private async snapshot() {
    const state = await this.library.getRecovery();
    const canonical = await this.library.getState();
    const snippets = canonical?.snippets ?? (await this.library.getAll());
    const entries = state.entries.filter(
      (entry) => entry.expiresAt > this.now(),
    );
    const active = mediaBytes(snippets),
      historical = mediaBytes(entries.map((entry) => entry.snippet));
    return {
      snippets,
      pins: canonical?.pins ?? {},
      entries,
      expiredIds: state.entries
        .filter((entry) => entry.expiresAt <= this.now())
        .map((entry) => entry.id),
      metadataBytes: bytes(state.entries),
      recoveryMediaBytes: [...historical].reduce(
        (sum, [id, size]) => sum + (active.has(id) ? 0 : size),
        0,
      ),
      activeMediaBytes: [...active.values()].reduce(
        (sum, size) => sum + size,
        0,
      ),
    };
  }
  async list() {
    return withSnippetWriteLock(() => this.snapshot(), true);
  }

  async restore(entryId: string, options: RestoreOptions): Promise<Snippet> {
    const prepared = options.replacement
      ? await this.prepare(options.replacement, options.signal)
      : undefined;
    return withSnippetWriteLock(async () => {
      if (options.signal?.aborted)
        throw new Error('Restoration was cancelled.');
      const state = await this.snapshot();
      const entry = state.entries.find((entry) => entry.id === entryId);
      if (!entry)
        throw new Error(
          'This recovery record expired or changed in another window. Reload recovery.',
        );
      return this.restoreLocked(state, entry, options, prepared);
    }, true);
  }

  /** The Undo notice identifies the exact deleted revision, never a later deletion. */
  async undoDeletion(id: string, updatedAt: number): Promise<Snippet> {
    return withSnippetWriteLock(async () => {
      const state = await this.snapshot();
      const entry = state.entries.find(
        (entry) =>
          entry.kind === 'trash' &&
          entry.snippet.id === id &&
          entry.snippet.updatedAt === updatedAt,
      );
      if (!entry)
        throw new Error(
          'This deletion is no longer available to undo. Open Recently deleted to review recovery.',
        );
      return this.restoreLocked(state, entry, {
        trigger: entry.snippet.trigger,
      });
    }, true);
  }

  private async restoreLocked(
    state: RecoverySnapshot,
    entry: RecoveryEntry,
    options: RestoreOptions,
    prepared?: Awaited<ReturnType<typeof prepareMedia>>,
  ): Promise<Snippet> {
    const current = state.snippets.find(
      (snippet) => snippet.id === entry.snippet.id,
    );
    if (
      entry.kind === 'history' &&
      (!current ||
        options.expectedUpdatedAt === undefined ||
        current.updatedAt !== options.expectedUpdatedAt)
    )
      throw new Error(
        'The current snippet changed or was removed. Reload and review it before restoring a version.',
      );
    if (entry.kind === 'history' && options.newIdentity)
      throw new Error('Version restoration must keep the active identity.');
    if (entry.kind === 'trash' && current && !options.newIdentity)
      throw new Error(
        'This identity is occupied. Choose Restore as a separate snippet; existing content and history will stay unchanged.',
      );
    const id =
      entry.kind === 'trash' && options.newIdentity
        ? crypto.randomUUID()
        : entry.snippet.id;
    if (
      state.snippets.some(
        (snippet) =>
          snippet.trigger.toLowerCase() === options.trigger.toLowerCase() &&
          (entry.kind === 'trash' || snippet.id !== id),
      )
    )
      throw new Error(
        'This shortcut is already in use. Choose a different shortcut before restoring.',
      );
    const now = this.now(),
      timestamp = Math.max(
        now,
        (current?.updatedAt ?? 0) + 1,
        entry.snippet.updatedAt + 1,
      );
    let restored: Snippet = {
      ...entry.snippet,
      id,
      trigger: options.trigger,
      updatedAt: timestamp,
      createdAt: id !== entry.snippet.id ? now : entry.snippet.createdAt,
    };
    if (restored.kind === 'media') {
      const descriptor = prepared ?? restored;
      let asset: AssetRecord | undefined;
      let unreadable = false;
      try {
        asset = await this.assets.read(descriptor.assetId);
      } catch (error) {
        if (!prepared) throw error;
        unreadable = true;
      }
      const valid =
        !!asset &&
        !(
          ['assetId', 'mime', 'byteSize', 'width', 'height', 'frameCount'].some(
            (key) =>
              asset[key as keyof typeof asset] !==
              descriptor[key as keyof typeof descriptor],
          ) || (await mediaHash(asset.original)) !== descriptor.assetId
        );
      if (prepared && !valid) {
        if (asset || unreadable) {
          if (!this.assets.restore)
            throw new Error(
              'Repair this original from a verified backup or choose a different replacement file.',
            );
          await this.assets.restore({ ...prepared, createdAt: now });
        } else await this.assets.stage({ ...prepared, createdAt: now });
      } else if (!valid)
        throw new Error(
          'The original image is missing or damaged. Choose a replacement file or repair it from a verified full backup. This recovery record is preserved.',
        );
      if (prepared)
        restored = {
          ...restored,
          ...Object.fromEntries(
            [
              'assetId',
              'mime',
              'byteSize',
              'width',
              'height',
              'frameCount',
            ].map((key) => [key, prepared[key as keyof typeof prepared]]),
          ),
          originalFilename: mediaFilename(
            options.replacement!.name,
            prepared.mime,
          ),
        };
    } else if (prepared)
      throw new Error('Only image snippets can use a replacement file.');
    restored = snippetSchema.parse(restored);
    const next =
      entry.kind === 'trash'
        ? [...state.snippets, restored]
        : state.snippets.map((snippet) =>
            snippet.id === id ? restored : snippet,
          );
    if (
      [...mediaBytes(next).values()].reduce((sum, size) => sum + size, 0) >
      MEDIA_LIMITS.libraryBytes
    )
      throw new Error(
        'Restoring would exceed the active 50 MiB media limit. Your library and recovery records are unchanged.',
      );
    const pins = { ...state.pins };
    if (entry.kind === 'trash' && entry.pinnedAt !== undefined) {
      if (id === '__proto__')
        throw new Error(
          'Restore as a separate snippet to preserve this legacy pin.',
        );
      Object.defineProperty(pins, id, {
        value: entry.pinnedAt,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    if (options.signal?.aborted) throw new Error('Restoration was cancelled.');
    await this.library.saveWithRecovery(
      next,
      { reason: 'restored', pins },
      entry.kind === 'trash' ? [entry.id] : [],
    );
    return restored;
  }

  /** IDs are captured when the user reviews the confirmation. Newer records survive. */
  async remove(reviewedIds: string[]): Promise<void> {
    return withSnippetWriteLock(async () => {
      const state = await this.snapshot();
      const available = new Set(state.entries.map((entry) => entry.id));
      if (!reviewedIds.length || reviewedIds.some((id) => !available.has(id)))
        throw new Error(
          'Recovery changed or expired. Reload and review the records again.',
        );
      await this.library.saveWithRecovery(
        state.snippets,
        { pins: state.pins },
        reviewedIds,
      );
    }, true);
  }

  async maintain(): Promise<number> {
    return withSnippetWriteLock(async () => {
      const state = await this.snapshot();
      if (state.expiredIds.length)
        await this.library.saveWithRecovery(
          state.snippets,
          { pins: state.pins },
          state.expiredIds,
        );
      const roots = [
        ...mediaBytes(state.snippets).keys(),
        ...(await this.library.recoveryRoots()),
      ];
      return this.assets.collect(roots, this.now() - 86400_000, this.now());
    }, true);
  }
}
