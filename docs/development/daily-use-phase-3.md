# Phase 3 — Undo deletion, trash and edit history

Implemented locally November 20, 2026 on top of phases 1 and 2. Stop for review before phase 4 (the managed-editor feasibility experiment).

## User flows

- Deleting still requires confirmation, with corrected copy explaining 30-day Recently deleted retention. A 10-second Undo deletion notice restores the exact deleted revision, original identity and pin. Its timeout affects the notice only; Recently deleted remains available after closing the popup or restarting Chrome. A failed Undo leaves an error and a route to persistent recovery.
- History and recovery opens a separate full-page extension view from the popup header or a snippet's Edit history action. Text and media editors also provide access without discarding their drafts. No snippet content is placed in the page URL.
- Recently deleted shows saved content, deletion time and actual expiration date. Restore previews content and allows changing the shortcut when it is occupied. An occupied saved identity requires an explicit separate copy with a fresh ID; it never merges unrelated history or replaces an active occupant. Restoring under the original ID retains its earlier history and saved pin.
- Edit history shows immutable saved versions and reasons (Edited, Replaced by import, Restored version). Review compares current and historical text, template settings, tags and image metadata. Saved HTML is shown inertly, with optional source text; GIF thumbnails start still. A newer active revision requires an explicit fresh review. Restoring a version advances its revision and records the version it replaced, so the restoration can itself be reversed.
- Delete permanently, Empty trash and Clear edit history require a confirmation describing the reviewed records. Removing a deleted snippet also removes its associated history when that identity is not occupied by an active snippet. Records created after the confirmation opened are excluded. Current content remains unchanged.
- Storage shows metadata usage, active and historical original-byte usage, trash count and expired records. Maintenance removes expired metadata and collects eligible unused originals. Shared active references, retained recovery roots, export/preview leases and the existing orphan grace period remain authoritative.

## Safety and consistency

`RecoveryService` runs reads, restores, permanent removal and maintenance under the shared library lock. `JournaledLibrary.saveWithRecovery` removes reviewed recovery IDs through the same prepared-journal / canonical-envelope / finalisation protocol used by ordinary changes. Permanent removal therefore has an explicit commit identity even when active content is unchanged.

Before the canonical commit, quota, validation or journal failures preserve the current library and recovery entries. A finalisation failure after the commit reports success and leaves recoverable maintenance evidence. Reopening reconciles that evidence without resurrecting removed records. Recovery-read failures disable restoration and permanent-removal controls until Retry succeeds; current-library export remains independent.

Missing or damaged media blocks restoration without consuming its recovery record. The user can select a validated replacement file or repair originals through a verified full backup. Restoration verifies the original hash and descriptor; explicit replacement can repair a damaged matching original. New active references must fit the 50 MiB active budget; the existing recovery metadata/media budgets still apply. A failed metadata commit can leave a staged orphan, which remains subject to normal collection safeguards.

Retention remains 20 prior versions per snippet, up to 30 days, within a shared 2 MiB metadata allowance; older eligible edit versions can be pruned earlier. Up to 100 unexpired deleted records are retained without silent eviction. Recovery originals have a separate 50 MiB allowance counted by unique asset. Expiration is evaluated when recovery is read and on maintenance, including after browser restart.

History, trash and recent activity remain excluded from current-library backups. This is disclosed in the confirmation, recovery introduction and export notice. No AI, account, backend dependency or new Chrome permission was added.

## Verification

- Extension unit tests: 309 passed, including 18 recovery-service cases.
- Shared tests: 78 passed, one environment-dependent DST case skipped.
- Installed Chromium: 132 unique checks passed across the regression run (124) and the final recovery suite (8). The first regression attempt exposed a newly added test registered inside a setup hook; the test registration was corrected, all eight recovery cases were rerun, and test discovery confirms 132 cases. Retries remain disabled.
- Workspace typechecks and shared/extension/frontend/backend production builds passed. Existing nonfatal Vite/Zod warnings remain.
- The targeted accessibility check passes at a 390-pixel recovery-page width, with keyboard focus return and Escape tested. This does not claim manual screen-reader certification.

Service tests cover undo with pins/history, trigger and identity conflicts, stale edits/deletion, reversible version restore, expiration, reviewed-ID removal, canonical/journal failures, interrupted finalisation, original hashes, replacement cancellation/repair, active and metadata budgets, shared originals and export leases.

Installed-browser checks cover the actual popup Undo timeout, full-page restore and comparison, cross-window re-review, HTML safety, narrow reflow and targeted axe checks, cancellation/permanent removal, newer-history preservation, missing-GIF replacement and expiration maintenance. A separate full-browser restart check restores a retained GIF, its pin and history with the original checksum intact.

Release version and the staged website download remain unchanged. This phase is local development work; release preparation remains phase 7. Nothing was committed, pushed or deployed.
