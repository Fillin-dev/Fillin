# Phase 2 — Duplicate, pin and recent snippets

Implemented locally November 20, 2026 on top of the recovery foundation. User-facing recovery controls remain phase 3; managed-editor work and unified practice remain later phases.

## Daily use

- **Duplicate** lives in each row's labelled More actions disclosure. It opens an editable draft for text, HTML, templates or visual snippets. Cancel creates no record. The suggested shortcut ends in `-copy`, then `-copy-2`, etc.; suggestions are capped at 128 characters without changing the existing trigger schema. Save rechecks uniqueness under the library lock and assigns fresh identity/timestamps. Pins, activity and history are not inherited.
- A source changed in another window requires an explicit choice: reload/reset the draft or keep the captured draft as a separate snippet. Text fields and answers are preserved until the choice. A removed visual source requires restoration or a valid replacement file; originals are validated before commit. Duplicates initially share immutable media bytes; replacing the copy's file leaves the source unchanged.
- **Pin** is visible beside Edit. All snippets puts pinned items first, most recently pinned first with ID as tie-breaker; unpinned items retain their previous order. Pin state uses the canonical envelope and its write lock. Pinning does not change content revisions, create history or invalidate content previews. Failed reads disable pin changes; failed writes retain prior saved state and show an error.
- **All snippets**, **Pinned** and **Recent** intersect search, tags and the text/media filter. Clear filters returns to All. View/filter changes reset the list's scroll position. Native disclosure actions support normal Tab/Enter navigation, Escape and outside dismissal.

## Confirmed activity

The insertion coordinator accepts saved identity/revision plus an explicit website/practice source. Hotkey, palette and suggestion paths all use its single confirmed-result hook. Text, completed templates, initial inline insertion and explicitly confirmed media insertion enter Recent. Previews, copies, downloads, cancelled/failed attempts and practice do not. Practice also suppresses statistics through this context. Existing separate media/onboarding practice paths remain untracked.

The content script reads the activity generation before insertion, then verifies that text/caret eligibility did not change during that read. Activity read/write failures do not turn an otherwise successful insertion into failure or prompt duplicate insertion. Only a small messaging client is bundled into content scripts; the library writer and recovery database stay in extension pages/the worker.

`fillin_recent_activity` is validated independently of the snippet library. It retains the latest timestamp/revision for at most 50 identities and up to 200 event IDs for bounded replay deduplication. Recent displays the latest 20 active identities, ordered by confirmed use regardless of pins. Deleted IDs disappear from the view immediately and are pruned on the next activity update. The worker supplies monotonically ordered timestamps and rechecks active identity/revision under the same lock used by library mutations. Concurrent website events cannot replace each other.

Clear recent activity writes a fresh generation under that lock. An insertion whose dialog started before clearing cannot repopulate the cleared list. Activity stores no website URLs, recipients, inserted content or template answers and is excluded from backups. Pin state remains included in full version-2 backups from phase 1. Corrupt/future activity shows a recoverable Recent error while All and normal insertion remain available; it is not silently reset.

## Verification and limits

Final checks: 291 extension unit tests passed; 78 shared tests passed with one environment-dependent DST case skipped. All 123 installed Chromium checks passed with retries disabled. After the final compatibility changes, the daily-use and native-popup checks were rerun against the rebuilt extension. Workspace typechecks and shared/extension/frontend/backend production builds passed. Existing nonfatal Vite/Zod build warnings remain.

Tests cover source-change choices, concurrent duplicate trigger conflicts, failed pin writes, cross-window pin synchronization, active filters, all three website insertion entry points, inline/media confirmation, clear during a dialog, replay deduplication, corrupt activity, original GIF checksums and full browser restart. A 500-item library check records search-and-pin wall time as a Playwright attachment; it is a local observation including automation overhead, not a performance guarantee or comparison against a measured 0.2.0 baseline.

The popup retains its tested intrinsic 400 × 600 document sizing. Checks cover overflow at that native width, keyboard actions and a targeted axe scan. This is not manual screen-reader certification or a claim of reflow below the native popup width.

For legacy libraries containing the special identity `__proto__`, Pin reports a recoverable error and suggests duplicating the snippet to obtain a fresh identity. The canonical record validator excludes that object key; silently reporting a successful pin would be inaccurate. Saved content remains unchanged. Activity event IDs also work in page contexts without `crypto.randomUUID`.

Release version, staged website ZIP and Chrome permissions are unchanged. Nothing was committed, pushed or deployed in this phase. Reload the locally unpacked extension from `apps/extension/dist` to review the new controls. Stop here for review before phase 3.
