import { describe, expect, it } from 'vitest';
import {
  initialLibrary,
  libraryEnvelopeSchema,
  librarySnippets,
  canonicalLibraryJSON,
} from './library.js';
import { backupManifestSchema } from './backup.js';
const snippet = { id: 'one', trigger: '/one', content: 'Original', createdAt: 1, updatedAt: 1 };
describe('versioned library and portable pins', () => {
  it('keeps legacy reads and validates a strictly versioned envelope', () => {
    expect(librarySnippets([snippet])).toEqual([snippet]);
    const state = initialLibrary([snippet], 'mutation');
    expect(librarySnippets(state)).toEqual([snippet]);
    expect(libraryEnvelopeSchema.safeParse({ ...state, libraryVersion: 2 }).success).toBe(false);
    expect(libraryEnvelopeSchema.safeParse({ ...state, pins: { missing: 1 } }).success).toBe(false);
    expect(
      libraryEnvelopeSchema.safeParse({ ...state, snippets: [snippet, snippet] }).success
    ).toBe(false);
  });
  it('does not fingerprint object property order or change array order', () => {
    expect(canonicalLibraryJSON({ a: 1, b: { c: 3, d: 4 } })).toBe(
      canonicalLibraryJSON({ b: { d: 4, c: 3 }, a: 1 })
    );
    expect(canonicalLibraryJSON([1, 2])).not.toBe(canonicalLibraryJSON([2, 1]));
  });
  it('accepts v1 and v2 backups while rejecting ambiguous versions and missing pin references', () => {
    const old = {
      format: 'fillin-backup',
      formatVersion: 1,
      minReaderVersion: 1,
      exportedAt: 1,
      snippets: [snippet],
      assets: [],
    };
    expect(backupManifestSchema.safeParse(old).success).toBe(true);
    const next = { ...old, formatVersion: 2, minReaderVersion: 2, pins: { one: 1 } };
    expect(backupManifestSchema.safeParse(next).success).toBe(true);
    expect(backupManifestSchema.safeParse({ ...next, pins: { missing: 1 } }).success).toBe(false);
    expect(backupManifestSchema.safeParse({ ...old, pins: {} }).success).toBe(false);
    expect(backupManifestSchema.safeParse({ ...next, minReaderVersion: 1 }).success).toBe(false);
  });
});
