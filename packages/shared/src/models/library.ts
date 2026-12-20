import { z } from 'zod';
import { snippetSchema, type Snippet } from './snippet.js';

/** Chrome storage may reorder object keys; commit identities must not depend on insertion order. */
export function canonicalLibraryJSON(value: unknown): string {
  return JSON.stringify(value, (_key, current) =>
    current && typeof current === 'object' && !Array.isArray(current)
      ? Object.fromEntries(
          Object.keys(current)
            .sort()
            .map((key) => [key, current[key]])
        )
      : current
  );
}

export const libraryEnvelopeSchema = z
  .object({
    libraryVersion: z.literal(1),
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    lastMutationId: z.string().min(1).max(200),
    snippets: z.array(snippetSchema).max(10_000),
    pins: z.record(z.string(), z.number().finite().nonnegative()),
  })
  .strict()
  .superRefine((state, context) => {
    const ids = new Set<string>(),
      triggers = new Set<string>();
    for (const snippet of state.snippets) {
      if (ids.has(snippet.id) || triggers.has(snippet.trigger))
        context.addIssue({ code: 'custom', message: 'Duplicate snippet identity.' });
      ids.add(snippet.id);
      triggers.add(snippet.trigger);
    }
    if (Object.keys(state.pins).some((id) => !ids.has(id)))
      context.addIssue({ code: 'custom', message: 'Pin references an unavailable snippet.' });
  });
export type LibraryEnvelope = z.infer<typeof libraryEnvelopeSchema>;
export function librarySnippets(value: unknown): unknown {
  if (Array.isArray(value)) return value;
  return libraryEnvelopeSchema.parse(value).snippets;
}
export function initialLibrary(snippets: Snippet[], id: string): LibraryEnvelope {
  return libraryEnvelopeSchema.parse({
    libraryVersion: 1,
    revision: 0,
    lastMutationId: id,
    snippets,
    pins: {},
  });
}

export const RECOVERY_LIMITS = Object.freeze({
  versions: 20,
  days: 30,
  trash: 100,
  metadataBytes: 2 * 1024 * 1024,
  mediaBytes: 50 * 1024 * 1024,
});
export const recoveryEntrySchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(['history', 'trash']),
    reason: z.enum(['edited', 'deleted', 'imported', 'restored']),
    snippet: snippetSchema,
    recordedAt: z.number().finite().nonnegative(),
    expiresAt: z.number().finite().nonnegative(),
    pinnedAt: z.number().finite().nonnegative().optional(),
  })
  .strict()
  .refine((entry) => entry.expiresAt >= entry.recordedAt, 'Invalid recovery retention.');
export type RecoveryEntry = z.infer<typeof recoveryEntrySchema>;

export const recoveryStateSchema = z
  .object({
    id: z.literal('state'),
    version: z.literal(1),
    libraryHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    entries: z.array(recoveryEntrySchema),
    pending: z
      .object({
        id: z.string().min(1),
        beforeHash: z.string().regex(/^[a-f0-9]{64}$/),
        afterHash: z.string().regex(/^[a-f0-9]{64}$/),
        entries: z.array(recoveryEntrySchema),
        assetIds: z.array(z.string().regex(/^[a-f0-9]{64}$/)),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((state, context) => {
    for (const entries of [state.entries, state.pending?.entries ?? []]) {
      if (new Set(entries.map((entry) => entry.id)).size !== entries.length)
        context.addIssue({ code: 'custom', message: 'Duplicate recovery records.' });
    }
  });
export type RecoveryState = z.infer<typeof recoveryStateSchema>;
