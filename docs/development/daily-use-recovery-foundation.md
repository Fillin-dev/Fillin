# Phase 1 — Storage and recovery foundation

Implemented locally November 20, 2026, against release 0.2.0. This is the foundation for the approved daily-use and recovery plan. Visible duplicate, pin, recent, trash and history controls belong to later phases.

## Upgrade and compatibility

Existing nonempty libraries remain readable without rewriting their legacy array. The popup offers a current-library backup and explains the compatibility boundary before the user explicitly enables recovery storage. New empty libraries initialise on their first save.

The canonical `fillin_snippets` value becomes a validated `libraryVersion: 1` envelope containing snippets, pins, revision and last mutation ID. Every production reader accepts this envelope. Unknown or malformed data blocks writes rather than becoming an empty library. Older 0.2.0 binaries cannot edit this format; downgrade after migration is unsupported. No writable legacy mirror is kept.

The media IndexedDB database upgrades from version 1 to 2, adding recovery records while retaining assets and leases. Blocked upgrades offer a recoverable error; close older Fillin windows and retry. Shared code contains schemas and pure helpers only. Browser storage and migration remain in the extension.

## Commit and recovery protocol

Library mutations share the existing cross-window write lock. A durable prepared record stores before/after hashes, operation identity, recovery snapshots and media roots before the canonical write. That single canonical write is the commit point; a subsequent IndexedDB finalisation failure is reported as saved with a maintenance warning, avoiding duplicate retries.

On recovery, matching the old hash discards an uncommitted preparation. Matching the new hash and mutation identity finalises committed work. Hash input sorts object keys recursively because Chrome storage can reorder them. Missing, corrupt or ambiguous checkpoint evidence blocks further changes and media cleanup while retaining current-library reads and exports. Status checks join the same lock to avoid racing another window's finalisation.

Text editing and deletion carry the captured content revision, so a stale window cannot silently replace newer work. Content timestamps advance monotonically. Pin-only changes neither create history nor invalidate an open content preview.

## Retention and budgets

- Keep up to 20 prior content versions per snippet for at most 30 days, subject to the shared 2 MiB recovery-metadata budget. Old eligible history may be pruned; the new operation's required snapshots are protected.
- Retain up to 100 deleted snippets for 30 days, including their pin state. Deletion extends retained history to the trash expiration. Unexpired trash is not silently evicted; a full budget blocks the mutation.
- Active originals retain the existing 50 MiB budget. Unique historical originals receive a separate 50 MiB allowance, excluding originals already active. Browser quota errors still take precedence.
- Cleanup includes unexpired recovery references alongside active records and existing leases. Shared originals survive until all required references expire. Ambiguous recovery prevents cleanup.

These are storage foundations, not yet a user-facing undo or restore workflow. Such controls and recovery-storage management are phase 3.

## Portable backups

Full ZIP exports now write backup version 2 with minimum reader version 2, including active snippets, referenced originals and pins. Version 1 ZIPs and legacy text JSON remain readable. Import maps pins to the new imported identities; replacement imports record earlier content in recovery.

Current-library backups exclude local history, trash and recent activity. Text JSON additionally excludes visual originals and pins. The migration screen and backup options disclose these limits. Export remains available before migration and when recovery maintenance is unavailable, provided the active library and its originals are valid.

## Verification

- Extension unit suite: 266 passed, including journal failure injection, lost acknowledgements, corrupt persisted records, same-tick retention, budgets and pin handling.
- Shared suite: 78 passed, one environment-dependent DST case skipped; the template suite also passed all 15 tests separately in `America/New_York`.
- Installed Chromium suite: all 112 tests passed with retries disabled. Includes real browser restart across prepared/uncommitted and committed/unfinalised boundaries, preserved GIF hashes, database upgrade blocking, cross-window stale edits and backup-before-upgrade consent.
- After the final status-warning adjustment, rechecked the 13 foundation and upgrade browser tests against the rebuilt extension.
- Workspace typechecks and production builds for shared, extension, landing frontend and backend passed. Existing nonfatal Vite/Zod build warnings remain.

No release version was changed. The website's staged 0.2.0 download remains unchanged; the ignored local extension package is a development build. Release packaging, published-download checksum verification and deployment belong to phase 7. Nothing was pushed or deployed during phase 1.

Stop point: review this phase before implementing phase 2 (duplicate drafts, pin/unpin and confirmed-use recents).
