# Phase 4 — Gmail feasibility

Status: December 10 live verification of the 0.3.0 candidate still failed keyboard undo despite passing local browser contracts. A further 0.3.1 candidate routes only an exact most-recent expansion to native browser history before the host keyboard handler; its host-handler reproduction passes locally, but it needs a new live reload/retest. Media persistence and user-sent delivery remain pending. Template and cursor-marker testing were explicitly excluded by the user. No production release is authorised by these test results alone.

Prepared November 20, 2026. The local Gmail text handler changed; manifest permissions, release version and website download remain unchanged.

## Current implementation findings

- `GmailAdapter` now selects only the observed English desktop `Message Body` editor on `mail.google.com`. Subject, recipient and other editor fields are excluded from this handler. Other sites keep their existing adapters.
- Plain text uses the browser's `insertText` editing operation, requires an observed browser input event, verifies resulting characters and retains the selected compose root. It performs no direct text-node mutation or synthetic input dispatch. Local checks cover one-step undo/redo, formatting, multiline text, separate compose roots and an empty-body palette insertion.
- HTML and arbitrary cursor-marker placement are not enabled by this handler. Template cursor placement retains an explicit copy fallback. Other locales and modes are not inferred from the observed English body label.
- The previous generic handler directly mutated the text node and dispatched input; the live failure recorded below belongs to that baseline, before this fix. A command return value or visible DOM alone remains insufficient evidence of Gmail persistence or delivery.
- The 0.3.0 native insertion candidate also failed live undo. The 0.3.1 keyboard-routing candidate keeps one bounded, transient markup pair per live compose, never persists or transmits draft text, checks the exact current markup and target, and clears candidates on site-policy changes. It attempts only browser undo/redo and verifies the result; it never reconstructs the draft using direct DOM writes. Gmail's toolbar history is outside this keyboard-only candidate's verified scope.
- Website media previews explicitly keep `google.com` and its subdomains on manual copy/download fallbacks. Direct Gmail media insertion remains disabled. PNG/JPEG copying and GIF still-copy/original-download choices must be evaluated separately from direct insertion.
- The broad Gmail/Notion promises in the root and product READMEs have been corrected. The new body selector is deliberately limited to the observed English Gmail compose; no direct media capability is registered.

## Local experiment

`apps/extension/e2e/managed-editor-feasibility.html` is a deliberately controlled editor, not a copy or simulation of Gmail's implementation. It saves only browser-generated input events and strips media that did not pass through its own notional ingestion route. These are fixture policies, not discovered Gmail policies. `isTrusted` is not treated as proof of human action or host acceptance.

The installed extension is exercised in a disposable Chromium profile. Candidate insertion commands live only in the Playwright experiment; they are never bundled into the production extension or exported ZIP. No account, mailbox, external image or remote application API is used.

The five checks distinguish:

1. Visible replacement from persisted model: the current generic handler changes what is shown while this fixture's stored model remains unchanged; reload restores its previous model.
2. An `insertText` candidate that retains surrounding text/formatting and saves through this fixture's accepted event path, separately for two compose roots.
3. Native undo restoring both the text and fixture model for that candidate.
4. A dispatched paste event versus an actual browser paste: constructing a clipboard event neither inserts nor uploads its file in this fixture.
5. A displayed data-URL image versus persisted media: the image is visible before reload but absent from the fixture's saved model and reopened field.

Verification: all five local experiments and nine existing installed-extension checks passed (14 total, retries disabled). Extension typechecks and whitespace/diff checks passed. Only test infrastructure and documentation changed in this phase; the production build from phase 3 was used unchanged.

These checks establish useful test conditions and possible approaches. They do not demonstrate Gmail draft autosave, Gmail-managed media ingestion, account-specific behavior or delivery. Browser environment information is attached to the local test report without authentication state or inbox content.

Run the isolated checks with the extension's Playwright command and `managed-editor-feasibility.spec.ts`. The existing production build must already be present. The fixture is served only by the extension's local test server; it does not enter the website or extension build.

## Live test setup and boundaries

The user explicitly chose the current Gmail account for synthetic test drafts and confirmed reloading the current local unpacked build. Only the newly created synthetic draft and a search scoped to its synthetic subject were used; no existing message was opened. No recipient was entered and no email was sent.

Browser automation cannot open Chrome's extension-settings URL in this session. That URL was blocked by the browser policy; no alternate settings surface or workaround will be used. The user needs to confirm that the current local Fillin build is loaded in the selected test profile. The test can then use Gmail's ordinary web UI.

Use only synthetic snippets, images, captions and recipients chosen by the user. The user performs sign-in, any permission prompt, and the test send. Do not store browser authentication state, mailbox content, delivery screenshots or recipient details in the repository. Record only capability outcomes and non-sensitive environment metadata.

## Live sequence

1. Record Chrome version, Gmail mode (desktop compose/reply), date, local extension build and test profile readiness. Create a new disposable draft with a recognisable synthetic subject; leave the recipient empty until the user chooses the delivery target.
2. Test plain and multiline snippets in the middle of text. Inspect prefix/suffix, surrounding formatting and caret. Undo once, redo, wait for Gmail's save indication, close/reopen the draft, then reload Gmail and inspect again.
3. Test a fill-in response with repeated fields, literal braces and a final cursor marker. Confirm values once. Cancel a second preview; edit/remove another compose while a preview is open and verify rejection. Use two compose windows and a reply to establish the actual target boundaries.
4. Test PNG and JPEG through Fillin's explicit manual-copy route, then an actual user paste. Separately test original GIF attachment/inline upload using Gmail's normal controls. Inspect caption placement and animation after autosave, close/reopen and reload. A downloaded file or still PNG does not satisfy an animated-GIF result.
5. Evaluate any direct-insertion candidate only in an isolated, reviewed experiment, without private Gmail APIs, OAuth, additional Chrome permissions or a production capability flag. A Gmail-owned persisted representation and reopened draft are required; a visible blob/data URL is not enough.
6. Test cancellation, blocked Gmail, protected recipient/subject or non-body fields, a removed compose root and multiple windows. Failed/cancelled attempts must not insert into another draft, change the clipboard automatically or report a false success.
7. Once a concrete sample is ready, let the user send to their chosen test recipient. Inspect the received result with their direction: text, line breaks, caption, inline-versus-attachment behavior and GIF animation. No delivery claim without that evidence.

## Live observations — November 20, 2026

Environment: Chrome desktop on macOS, full-page pop-out compose followed by normal reopened compose. Exact Chrome version has not yet been recorded. The user confirmed reloading the latest local build. No account address, draft identifier, authentication state or mailbox screenshot is stored here.

- A harmless existing plain-text shortcut was inspected before use. Typing it between `Before ` and ` after` and expanding with Ctrl+Space produced the correct visible replacement and preserved the surrounding text.
- Typing a temporary marker immediately afterward confirmed the caret was immediately after the inserted text.
- One native undo removed that marker. The next native undo, intended to reverse the expansion, left only `B` rather than restoring `Before /hello after`. This is a failure of the required expansion-undo behavior on this tested path.
- A fresh trigger-only expansion was then performed, without subsequent body typing, and the subject field was focused. A Gmail search limited to the synthetic draft found the expanded text. Closing the original compose tab, reopening that saved draft and reloading Gmail retained `Before Hello there! after`.
- The synthetic draft remains unsent. Other compose modes, repeated template fields, multiline cursor mapping, visual ingestion and delivery have not been established by these observations.

The test-only JSON at `/private/tmp/fillin-gmail-test-snippets.json` contains five uniquely named plain, multiline, fill-in, cursor and inline test snippets tagged `fillin-phase4-test`. It contains only synthetic content. Import must remain add-only after checking for conflicts; it must not replace an existing snippet. It is a temporary local test artifact, not a release backup or production feature.

## Capability matrix

| Capability | Live result | Required before enabling |
| --- | --- | --- |
| Plain text insertion/caret | Passed for one simple flat-text path | Broader compose/reply, formatting and boundary coverage still required |
| Plain text draft reopen/reload | Passed for the synthetic sample | No delivery claim; native undo still fails |
| Native expansion undo | Failed in both baseline and the live 0.3.0 native-insertion candidate: left the first character | 0.3.1 keyboard-routing candidate needs a fresh live test; local contracts alone do not establish Gmail behavior |
| Multiline text | Not tested live | Trigger-only replacement, native undo, formatting and persistence |
| Fill-in fields and cursor | Not tested | Repeated fields once, literal answers, reliable caret and stale-root rejection |
| PNG/JPEG plus caption | Not tested | Gmail-ingested bytes, persisted draft, explicit confirmation and received result |
| Animated GIF | Not tested | Animation survives the actual workflow and received result; otherwise retain original-download fallback |
| Multiple compose windows/reply | Not tested | Independent roots/bookmarks; no mutation in another draft |
| Cancel/blocked/removed compose | Not tested | No mutation, automatic clipboard write or false success |
| Delivery | Not tested | User-sent sample and inspected received result |

## Decision gate

Keep current media fallbacks and make no new Gmail claim while the matrix is incomplete. If dependable direct ingestion needs private APIs, a backend, OAuth or new Chrome permissions, report that finding and request a scope decision before phase 5. Verified assisted paste or attachment may be useful, but must be labelled accurately and cannot be counted as direct insertion.

## Synthetic media verification pack

December 10 live session: the reloaded extension showed the recovery-storage upgrade screen and only the two pre-existing shortcuts; the synthetic pack was not present in the active library. A current full backup download was confirmed on disk before recovery storage was explicitly enabled. Existing records were retained. The automated import could not open its file picker, and a request to open the extension workspace in a browser tab was rejected by the browser URL policy. No alternate navigation or settings workaround was used. The user must finish the import through the popup. No recipient was entered, no private media was selected and no message was sent.

The existing harmless plain-text shortcut expanded between `Before ` and ` after`. Cmd+Z left `B`, and Gmail's Cmd+Y restored the expanded text. These observations belong to 0.3.0, before the keyboard-routing candidate. A synthetic local fixture now reproduces a host keyboard undo handler independently of browser editing history; the 0.3.1 candidate passes that check, including Cmd/Ctrl+Y redo and allowing the host to own undo after further typing.

Local validation: workspace typechecks, the extension production build and 309 extension unit checks passed. The installed-browser regression run passed 141 checks and timed out in the new empty-compose test setup because an open palette intercepted its editor click. Setup now explicitly closes the palette through its input and waits for closure; all four Gmail contracts then passed three consecutive runs (12 checks). The synthetic media pack check also passed. These are disposable-browser results, not signed-in Gmail verification.

November 27 publication preflight: all workspace typechecks and unit suites passed, as did all 142 installed-extension browser checks, all 40 landing browser checks and all 11 release-script tests. The temporary media test pack was recreated and validated. Live Gmail undo, persisted media and received-message checks remain pending. Release verification correctly rejected the stale website ZIP, which still contains 0.2.0; the new extension must receive a fresh version and matching website download before publication. No push or deployment was performed during this preflight.

The disposable-browser fixture builder round-trips five test records through the real ZIP writer and reader: two plain/multiline text records, a PNG, a JPEG converted from the public Fillin icon, and a generated 64 × 64 two-frame blue/yellow GIF. There are no templates, cursor markers, personal images or copied mailbox data in this pack. The unique shortcuts end in `_b72e` and use the tag `fillin-gmail-test`.

The verified local artifact is `/private/tmp/fillin-gmail-media-test.zip`. It is prepared for add-only import, keeping any existing snippet on conflicts. It is not staged as the website download. Running the fixture check with `FILLIN_GMAIL_TEST_PACK=1` recreates this temporary artifact; ordinary test runs attach it only to their disposable test output.

Live scope is assisted PNG/JPEG copying followed by a real Gmail paste, plus the GIF's original attachment/upload route. Current direct Gmail visual insertion remains disabled. Record draft reopen/reload separately from received-message evidence, and distinguish an animated original attachment from inline GIF animation. The user remains responsible for the test send to their chosen recipient.

## Primary references

- [Gmail's supported attachment workflow](https://support.google.com/mail/answer/6584?hl=en) documents normal file selection and dragging images into compose; it does not establish synthetic-event support or persistence for an extension insertion.
- [MDN: `execCommand`](https://developer.mozilla.org/en-US/docs/Web/API/Document/execCommand) describes the deprecated API, its selection-based edits and undo-buffer use cases. A candidate using it still needs host and browser verification.
- [MDN: `Event.isTrusted`](https://developer.mozilla.org/en-US/docs/Web/API/Event/isTrusted) distinguishes user-agent-generated events from `dispatchEvent`. Neither event type alone proves an application accepted or delivered content.
