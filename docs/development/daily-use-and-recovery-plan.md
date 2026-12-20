# Daily use, recovery, managed-editor support and practice

Status: phases 1–3 implemented locally. Phase 4 live Gmail investigation found a native expansion undo failure; a targeted native-editing fix is implemented and passes local browser contracts, with live confirmation still pending. Media persistence/delivery checks remain pending. The user excluded live template and cursor-marker tests. Phases 5–7 remain pending beyond that targeted fix.
Implementation and verification: [Storage and recovery foundation](daily-use-recovery-foundation.md).
Daily-use implementation: [Duplicate, pin and recent snippets](daily-use-phase-2.md).
Recovery controls: [Undo deletion, trash and edit history](daily-use-phase-3.md).
Managed-editor gate: [Gmail feasibility](gmail-feasibility.md).
Prepared November 13, 2026 against release 0.2.0, commit `dd5038f`.

## Outcome and scope

Make the existing library faster to use, make ordinary mistakes recoverable, verify one real managed editor, and give every saved snippet a dependable place to practise. All features remain local, with no AI, accounts, analytics service or cloud sync in this initiative. Existing architectural boundaries remain mandatory.

Four user outcomes:

1. Create a variation, reach important shortcuts, and find genuinely recently inserted snippets without searching the entire library.
2. Recover accidental deletions and earlier saved versions, including original images/GIFs, without overwriting newer work.
3. Use clearly documented capabilities in one managed editor, backed by persistence and delivery evidence rather than a locally visible preview.
4. Create and try a text shortcut, template or visual snippet through the same insertion behaviour used elsewhere, then understand backup and destination limits.

Gmail desktop web is the proposed first managed editor. This is a product assumption, not a claim of support. No live signed-in test or email sending is authorised by writing this plan.

## Findings from the current code

- `SnippetList.tsx` has search, tags and type filters, but no pin, duplicate or recent view. Text edits and media edits use different entry points.
- `SnippetService.deleteSnippet()` removes the active record. There is no persistent trash or historical snapshot. Text updates do not currently carry the media editor's explicit stale-version check.
- Media originals are immutable IndexedDB assets. Cleanup currently retains active references and snapshot leases, with a 24-hour orphan grace period. That is insufficient for longer-lived trash or edit history.
- `ExpansionCoordinator.ts` centralises the three website insertion entry points, but some text calls only pass content options rather than saved identity. Statistics carry lengths, not a snippet ID.
- `FirstUseGuide.tsx` uses a simplified detector/replacement flow and a textarea. It can diverge from actual template/dynamic-value behaviour. Its backup copy still refers exclusively to JSON even when its export handler can produce ZIP.
- Media practice exists separately in the media editor and already handles preview, explicit confirmation and undo. The website media controller and practice controller have different UI shells.
- Backup v1 exports current snippets and referenced originals. Restoring a replacement can change text or media; this must participate in recovery too. It currently assigns fresh IDs to new imported snippets.
- Content scripts read `fillin_snippets` directly and subscribe to changes. A storage-format change must update every reader, not just the popup repository.
- The worktree was clean at the start of planning. No runtime test rerun is needed for this document-only change.

## Product decisions

### Duplicate

- Add **Duplicate** to a labelled row action menu for text, templates, HTML and visual snippets. Retain visible primary editing/pinning access; avoid adding four tiny icons to every row.
- Open an editable draft with all content/options/tags copied. Suggest `/meeting-copy`, then `/meeting-copy-2`, etc., truncating the base to the schema limit. Recheck uniqueness under the write lock at Save.
- Nothing is created until Save. Cancel leaves the source untouched. The new record gets a new ID and timestamps, starts unpinned, and has no recent-use record or inherited history.
- Visual duplicates initially reference the same immutable asset. Caption changes affect only the new metadata; replacing its image creates a new asset reference. Never copy original bytes merely to duplicate a shortcut.
- Capture the source version when opening. If the source changes, warn and offer to reload the duplicate draft or explicitly continue with the captured version. If its original disappears, preserve entered text and require a valid replacement/restore before saving a visual duplicate.

Acceptance: duplicate a fill-in template and a GIF, cancel without mutation, resolve a simultaneous trigger conflict, and replace the duplicate's original while the source remains byte-exact.

### Pin and library ordering

- Pin/unpin applies to any active snippet. Store pin state separately from snippet content, keyed by ID in the versioned library state. Pinning must not change `updatedAt`, create history or invalidate an open media preview/editor.
- Default **All** shows pinned snippets first, then the existing unpinned order. Within pinned items use a deterministic order (most recently pinned, then ID); no drag ordering in this version.
- Add **Pinned** and **Recent** views alongside **All**. These are views, not additional copies. Search, tags and type filters intersect the chosen view. Show clear active filters and **Clear filters**.
- Recent view remains strictly ordered by last confirmed use; a pin badge is visible but does not override recency. Editing/pinning does not move an item into Recent.
- On-page palette/suggestions may use pinned state only as a tie-breaker after their existing match relevance. Do not change trigger detection or select an irrelevant item merely because it is pinned. Defer a visible palette Recent section until the library behaviour is verified.
- Synchronise pin changes across extension windows; failed writes retain the previous state with Retry. A missing/corrupt pin state never becomes a rewrite of the snippet library.

### Recent snippets

- Record only a confirmed website insertion by snippet ID and expected content revision. Cover text, templates, inline-placeholder initial insertion and confirmed media insertion, from hotkey, palette and opt-in suggestions.
- Do not record previewing, copying, downloading, failed attempts, field-value keystrokes, opening an editor, or practising. A media download is not a use for this view.
- Store the last timestamp for at most 50 distinct active IDs. Do not store website URLs, recipients, typed answers or inserted text. The library can display the latest 20 and disclose the limit.
- Add **Clear recent activity**. Deletion hides the item from Recent immediately; restoring it does not manufacture a new use. Duplication/import gets no recent activity. Use an activity generation to prevent delayed pending writes from repopulating an explicitly cleared list.
- A worker-owned validated update serialises concurrent use events. Include a bounded event ID for deduplication and reject stale/deleted references; timestamps come from the worker. Usage state is separate from content/history to avoid rewriting the library per expansion.
- The coordinator must gain an explicit invocation context: saved ID/revision, source (`website` or `practice`), and a single confirmed-result hook. Avoid recording twice where template/media paths resolve asynchronously. Recent persistence failure must never turn an already successful insertion into a failure or trigger a duplicate retry.
- Recent activity is local convenience data, excluded from backups. An unavailable activity read shows a recoverable Recent error while All remains usable.

Acceptance: real insertions from all three entry points update order across tabs; media counts only after confirmation; repeated events deduplicate; practice/copy/failure never appear; clear wins against an in-flight old event.

## Recovery behaviour

### Undo deletion and trash

- Keep the existing confirmation, then move the snippet into **Recently deleted**. Show a 10-second actionable **Undo** notice after success. The notice timeout affects only the shortcut action; persistent trash remains accessible after closing Chrome.
- Retain deleted snippets for 30 days, with their history, pin state and required media references. Show the actual expiration date. Expiration is evaluated on startup/recovery maintenance, not by assuming a timer keeps running while Chrome is closed.
- Restore uses the same ID when available and restores its pin. If its shortcut is now occupied, ask for a different shortcut; never replace the active occupant implicitly. If the ID is occupied through corruption/import, require a reviewed new identity rather than merging unrelated history.
- **Delete permanently** and **Empty trash** explicitly confirm what becomes unrecoverable. They remove references first; physical media deletion still observes active references, leases, recovery records and cleanup rules. A shared original must survive deletion of one reference.
- A restore whose original is missing keeps the trash entry and offers replacement or verified backup repair. Never report a successful restoration of a broken visual reference.

### Edit history

- Record previous saved versions of content, trigger, tags, HTML/template options and media descriptors/caption/description. Save operations, not individual keystrokes, create snapshots.
- Show history in a full-page view with date, reason (**Edited**, **Replaced by import**, **Restored version**) and a safe preview. Render historical HTML inertly; GIF thumbnails start still.
- A snapshot is immutable and refers to original media by content hash. Compare text/metadata changes; show a visual before/after where appropriate. Do not claim pixel-level image diffs.
- **Restore this version** first previews the change, rechecks the active content revision, saves the current version into history, then creates a new current version with monotonic `updatedAt`. Restoration can itself be reversed through history.
- Restoring a historical shortcut that now conflicts requires editing the trigger. Newer work in another window requires reloading/reviewing; never silently overwrite it.
- Initial limits: up to 20 prior versions per snippet, at most 30 days old. A shared 2 MiB recovery-metadata budget can prune the oldest edit versions earlier; make this limit visible. Preserve the latest pre-change snapshot or fail the new mutation if it cannot be retained.
- Unexpired trash is not silently evicted to make room. Limit it to 100 snippets and the same recovery-metadata budget; if it cannot fit after eligible history pruning, stop the deletion and offer **Manage recovery storage** or backup/export. Large individual records may hit the byte limit earlier.
- Active media keeps its existing 50 MiB limit. Propose a further 50 MiB recovery-media allowance, counted by unique original across history/trash and deduplicated with active assets. Actual browser quota remains authoritative. Quota denial blocks the new mutation while preserving current data; never silently drop protected originals. These budgets require measurement in the storage phase before finalising.
- Offer **Clear edit history** with an explicit warning; permanently deleted data is not recoverable from this device. No content appears in history retroactively before the feature is installed.

## Storage and consistency design

### Canonical state and migration

Retain `fillin_snippets` as the canonical commit point, but introduce a validated envelope containing `libraryVersion`, monotonically increasing library revision, `lastMutationId`, active `snippets` and pin state. Pure schemas/parsing stay in shared. Chrome access, IndexedDB, DOM and React stay in the extension.

Read the legacy array without rewriting it on read. Migrate under the existing cross-context library lock on the first explicit mutation, after validating the entire array and preparing recovery state. A failed migration leaves the old value intact. Never treat an unknown envelope or corrupt value as an empty library.

All readers must unwrap and validate the envelope: popup, editor, media transport, capture editor, practice, palette, suggestions, direct content-script bootstrap/change listeners, local development preview and test fixtures. Content-script caches consume active snippets only. Pins can be consumed as metadata; history/trash and usage data must not be included in normal page broadcasts.

An older 0.2.0 binary will not understand the envelope. Do not keep a stale writable legacy mirror. Explain this upgrade boundary before migration; a current-library backup must be available first. An earlier text-only build cannot safely edit the new state, and downgrade is unsupported. Test that old validators reject the envelope rather than resetting it.

### Durable recovery before a destructive change

Do not assume separate Chrome storage keys or Chrome storage plus IndexedDB form one transaction. Keep history/trash in an extension-only IndexedDB recovery store, introduced through a versioned database upgrade alongside existing media assets. Use a write-ahead mutation record:

1. Acquire `fillin-snippets-write`; reconcile any unfinished prior mutation before beginning another.
2. Read and validate current canonical state; enforce the caller's expected snippet revision, trigger uniqueness, retention and quota rules.
3. Stage any new immutable media and durably write a prepared recovery record with operation ID, expected library revision, before/after identities and recovery snapshots. Protect all referenced originals from collection immediately.
4. Write one new canonical envelope containing the active result and matching `lastMutationId`. This acknowledgement is the application commit point.
5. Finalise the recovery record as committed. A finalisation failure after step 4 means the change was saved; show a recovery-maintenance warning rather than falsely claiming Save failed and inviting a repeat mutation.
6. On restart, match the prepared record against the canonical revision and operation ID. Finalise committed work or discard a provably uncommitted preparation. An ambiguous or damaged state blocks further destructive mutations and cleanup and offers recovery; it never resets state.

Before subsequent mutations, resolve the prior prepared operation so a newer commit cannot erase the evidence needed for reconciliation. Bounded journal records must themselves be accounted for; a journal write failure occurs before active data changes. Opening reads and exports remain available where valid current state can be established.

All mutation paths participate: normal text/media editing, deletion/restore, version restore, duplicate Save, starter pack creation and both backup import routes. Add monotonic timestamps and stale-version protection to text edits as well as media edits. Pin changes use the library lock but do not create content history.

Media cleanup roots become active references + retained history + unexpired trash + prepared mutation references + active leases. Snapshot/export and cleanup acquire the same lock. Database upgrade blocking is recoverable, with instructions to close an older extension tab; no destructive database recreation.

### Backup contract

- Extend the full current-library ZIP to a strict new manifest version for pins. Read legacy v1 ZIP and JSON as before; old readers must reject the new format before mutating anything. Preserve the existing original-byte validation and extraction bounds.
- Include active snippets, their unique originals and pin state. Keep local history, trash, recent activity, trial answers and onboarding progress out of the portable library backup in this iteration. Clearly state these exclusions in Export and the recovery view; do not imply that trash/history is backed up.
- Map imported pin IDs to newly assigned snippet IDs. Default conflict handling keeps the existing active snippet and its pin; explicit replacement can apply the imported content/pin after recording the old state in history.
- Imports are reviewed against current state under the same lock/journal protocol. Preserve existing history for replaced records; bulk restore is never an untracked overwrite.
- Backup export must remain usable when recovery storage is full, provided the active library and required originals are valid. A current-library export is not a repair for corrupt history.

The storage phase must prove restart recovery and bounded data growth before any user-facing deletion/history feature ships. If the envelope/journal design proves too invasive, stop for an architecture review; do not fall back to uncoordinated multi-key writes.

## First managed editor: Gmail desktop web

### Feasibility gate

Use a dedicated test account/profile controlled by the user. Inspect new compose, reply and multiple simultaneous compose windows. Prefer an explicit Gmail adapter selected by hostname and verified compose root; leave generic adapters unchanged.

Start with an isolated experiment before enabling direct visual insertion. Determine whether the available user-initiated insertion/paste route causes Gmail to ingest the bytes into its own persisted content. A data/blob URL visible in the draft is insufficient. Synthetic paste/drag events must not be assumed equivalent to a real user action.

No Gmail API/OAuth/backend, private application APIs or new Chrome permissions are part of the proposed first version. If reliable direct image/GIF insertion requires one of these, return with findings and a scope decision before implementation. A verified manual-paste path may be useful, but must be labelled as assisted copying rather than satisfying a direct-insertion claim.

### Capability matrix and acceptance

| Capability | Required evidence before marking supported |
| --- | --- |
| Plain and multiline text | Trigger-only replacement, formatting preservation, caret position, undo and re-opened draft |
| Fill-in fields and final cursor | Confirmed values remain literal; repeated fields answered once; stale compose rejected |
| PNG/JPEG plus caption | Explicit preview, ingestion into persisted draft, correct caption/alt where supported, no duplicate on retry |
| Animated GIF | Original animation survives the tested workflow; otherwise clearly retain original-download fallback |
| Multiple compose windows | Correct bookmark/root and independent previews; no insertion into another draft |
| Cancel, blocked site, removed compose | No mutation, clipboard write or false success |
| Delivery | User-controlled send to a test recipient, inspect received result and attachment/inline behaviour |

Automated fixtures cover adapter contracts and regressions. Live signed-in checks cover actual Gmail behaviour, draft autosave/reopen, reload and a user-sent delivery sample. The user performs sign-in and sending; never send emails through tools without separate explicit instructions. Record date, Chrome version, Gmail mode, format and outcome. Do not retain authentication state, actual inbox content or sensitive screenshots in the repository.

Register only passing capabilities. Known unsupported formats/modes keep honest fallbacks. Do not advertise all Gmail modes, mobile, offline mode or other managed editors based on one passing compose. Re-run the live matrix before a release claiming this support.

## Unified practice and onboarding

### Permanent practice workspace

- Add **Practice** in the popup, text editor and media editor; open/focus one full-page extension workspace. Pass only a snippet ID, never content in the URL.
- Provide **Text field** and **Rich-text field** targets, a snippet picker, shortcut reference, **Try shortcut** button and Reset. Text field shows the explicit media fallback; rich text supports the media confirmation flow.
- Reuse actual detection, adapter, template resolution, cursor/inline editing and media-confirmation logic with explicit `source: practice`. Keep target-specific UI shells where necessary; share behaviour rather than forcing a single oversized component.
- Suppress recent activity and all keystroke statistics for practice through the invocation context. Do not silently resolve a template differently from a website or imply the native practice field simulates Gmail's upload/host acceptance.
- Dynamic values resolve at invocation. HTML is safely handled through the existing supported insertion path. GIF previews start still, respect reduced motion, and retain originals. No automatic clipboard writes.
- Practice content and answers are temporary, cleared on Reset/close, excluded from backups. Picker changes preserve the field unless the user explicitly resets; changing/deleting the selected snippet invalidates an open preview.
- Keyboard-accessible focus, labelled fields, cancellable dialogs, narrow viewport/reflow and native undo remain requirements. On a failed insertion, preserve the trigger/answers and explain the actual result.

### First-use guide

- Present three goals: **Save repeated text**, **Create a fill-in response**, **Reuse an image or GIF**. Each creates a real saved snippet only after explicit Save.
- Follow **Create → Try → Back up**, using the same permanent practice engine. Show an appropriate target and honest destination guidance for the chosen snippet type.
- Keep Skip and replay guidance available. Existing users remain in their library; do not reopen onboarding on upgrade. Migrate current `active`/`done` progress safely to versioned per-path progress keyed to a saved snippet ID.
- If the saved starter was edited/deleted or the file is missing, show a recovery step rather than progressing an invalid example. Avoid creating another starter when resuming a closed guide.
- Correct backup language immediately in this phase: choose JSON or full ZIP based on the actual library; say **download requested**, identify the actual filename/type, and tell users that current-library backups exclude local history/trash.
- Finishing onboarding does not require falsely verifying that a downloaded file was moved to external storage. Let users finish after acknowledging the backup guidance.

## Delivery phases and stop points

Complete only the next explicitly authorised phase, then report evidence and stop for review.

| Phase | Deliverable | Gate |
| --- | --- | --- |
| 0 — This plan | Grounded product/storage/test specification | Review defaults; no runtime change |
| 1 — Storage and recovery foundation | Envelope readers/migration, recovery DB/journal, quotas, reference roots, updated backup format | Failure injection and real-browser restart at every commit boundary; no history loss or media collection |
| 2 — Daily library use | Duplicate drafts, pin/unpin, filtered Recent view, central confirmed-use reporting | Cross-window writes, collision handling, no practice/copy tracking, accessible row menus and unchanged insertion |
| 3 — User-facing recovery | Undo notice, persistent trash, history previews/restore, retention/storage management | Text/template/GIF recovery, conflicts, stale-window protection, shared originals and full-storage behaviour |
| 4 — Gmail feasibility | Isolated signed-in experiment and capability report | User-controlled live validation; decide whether the intended direct path is dependable before enabling it |
| 5 — Gmail integration | Dedicated adapter for proven capabilities, accurate fallbacks and compatibility docs | Automated contracts plus live persistence/received-message evidence; no broad unsupported claim |
| 6 — Practice and onboarding | Reusable full-page workspace and three create/try/backup paths | All snippet types use shared behaviour, no stats/recents/answer persistence, resume/skip and truthful backup copy |
| 7 — Integrated release | Accessibility/performance review, regression, user docs, changelog, new version and staged website ZIP | Package/download checksums agree; GitHub push/deployment only when separately requested |

The requested product order remains daily use → recovery → one managed editor → practice. Storage work precedes it because shipping partial recovery or a later incompatible migration would undermine reliability. Gmail feasibility is a genuine stop gate, not a promised successful experiment. If it blocks, report the limitation and seek a scope decision; other completed features can be released separately without claiming Gmail support.

No calendar deadline is assumed. Estimate each implementation phase after its gate; live-editor access and migration measurements are the main scheduling uncertainties. Proposed release version is 0.3.0 if these ship together, with actual version chosen through the existing release script at preparation time.

## Verification and success criteria

### Mandatory regression

- All current shared/extension unit tests, real native-popup sizing, installed Chromium checks, workspace typechecks and production builds.
- Pure schema tests: legacy arrays, new envelopes, unknown versions, duplicate IDs/triggers, invalid pin/recovery references, ZIP v1/v2 and JSON.
- Crash/failure injection: prepared journal failure, media stage failure, canonical write denial, post-commit finalisation failure, browser restart between every step, corrupt recovery record, blocked IDB upgrade and concurrent writes.
- Retention: oldest/expired history, protected latest snapshot, unexpired trash, boundaries at 20 versions/30 days/100 trash records/metadata/media budgets, low disk quota, deduplication and cleanup with active leases.
- All write paths: text/media edit, duplicate, import replacement, restore version, delete/restore, permanent delete and expired cleanup. No changed source after failed operations; no false failure after an acknowledged commit.
- Daily use: keyboard menus, active filters, pin tie-breakers, 500 mixed records, hidden static thumbnails and one active identity in every view.
- Usage: all insertion entry points, worker restart, event deduplication, concurrent tabs, stale/deleted IDs, in-flight clear, zero URLs/answers in activity, zero practice/copy/download counts.
- Backup round trip: fresh profile restores active originals and pins correctly while honestly excluding local history/trash; rejected archives do not change any library/recovery state.
- Practice/onboarding: legacy progress migration, all three paths, reload/resume, skip, missing/changed example, dynamic values, repeated fields, cursor/inline undo, GIF confirmation and correct backup type.
- Accessibility: targeted axe scans, labels/statuses, focus containment/restoration, Escape, visible focus, reduced motion, 390-pixel viewport and effective 200% layout. Document manual assistive-technology limits.

### User-task validation targets

These are acceptance hypotheses, not existing usage measurements or promises of retention improvement. Test locally with an agreed sample library; do not add remote telemetry:

- Duplicate/edit/save a variation without altering its source.
- Reach a pinned item without entering a search query; find a recent confirmed insertion after reopening the popup.
- Recover a deleted GIF after a full browser restart, with exact original bytes.
- Restore the previous text version, then restore the version replaced by that action.
- Complete each onboarding path with one saved snippet and one real practice result, without duplicate records or usage changes.
- In a 500-item mixed library, measure popup load/search and repeated practice/preview cycles on the same machine against the 0.2.0 baseline. Record results; investigate regressions before setting an evidence-based release budget.

## Open decisions and assumptions

| Item | Proposed default | Owner / when to resolve |
| --- | --- | --- |
| First managed editor | Gmail desktop compose/reply | User may choose another before phase 4 |
| Retention and media allowance | 20 versions, 30 days, 100 trash, 2 MiB metadata, 50 MiB extra recovery originals | Engineering measures phase 1; user reviews any required reduction |
| Portable recovery history | Excluded, prominently disclosed; current snippets/pins/originals included | Product default for this initiative |
| AI and cross-tool memory | Deferred | Requires a separate future request |
| Actual Gmail send/persistence evidence | User-controlled test account and explicit manual send | Required gate for relevant integration claim; no access needed during planning |

## Primary references checked

- [Chrome storage API](https://developer.chrome.com/docs/extensions/reference/api/storage): quota, asynchronous failure handling and storage-change behaviour. The current local quota makes bounded recovery metadata essential; no unlimited-storage permission is proposed.
- [Gmail attachments help](https://support.google.com/mail/answer/6584?co=GENIE.Platform%3DDesktop&hl=en): user attachment/upload workflow. This documents Gmail's UI, not evidence that synthetic insertion uploads or persists media; the live experiment must establish that separately.
