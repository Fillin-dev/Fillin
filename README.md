# <img src="apps/landing/frontend/public/logo.png" width="48" height="48" align="top" alt="Fillin Logo" /> Fillin

> **Fill in your own blanks.**  
> Create shortcuts for text, images, and GIFs you reuse. Everything is stored locally.

![TypeScript](https://img.shields.io/badge/TypeScript-5.6-blue?logo=typescript)
![React](https://img.shields.io/badge/React-18-61dafb?logo=react)
![Manifest V3](https://img.shields.io/badge/Chrome_Extension-Manifest_V3-34a853?logo=googlechrome)
![Fastify](https://img.shields.io/badge/Backend-Fastify_4-000000?logo=fastify)
![Turborepo](https://img.shields.io/badge/Monorepo-Turborepo-ef4444?logo=turborepo)

---

## 📥 Download & Install

**👉 [Download the Fillin Extension Here](https://fillin-phi.vercel.app/)**

Follow the simple 3-step guide on the website to install the extension directly into Chrome!

The website's **Color theme** control offers **System**, **Light**, and **Dark** modes, including the installation page. System follows your device setting; an explicit choice is remembered locally and shared between open website tabs. The switch also works for the current visit when browser storage is blocked.

---

##  Overview

**Fillin** is a local-first Chrome extension that turns short triggers into saved text, images, or GIFs with `Ctrl + Space` (Control on Mac too).

Type `/email` to insert your email address, or save a screenshot as `/setup` and confirm the preview to replace that trigger with the image in a supported rich-text field. In plain-text or managed editors, use the preview’s copy or download options instead. Fillin stores snippets and original files locally, with no account or cloud sync.

---

##  Key Features

- **Daily library controls and recovery (0.3.0)**: Duplicate snippets, pin favourites, find recent confirmed insertions, undo deletion, and review local edit history or Recently deleted. Existing libraries require an explicit recovery-storage upgrade; export a backup first. Full backups include current snippets, pins and original media, but exclude history and trash. See [daily use and recovery](docs/product/daily-use-and-recovery.md).
-  **Text Expansion**: Type a text trigger (e.g. `/email`) and hit `Ctrl + Space` to expand it inline.
-  **Visual Snippets (0.2.0)**: Save local PNG, JPEG and GIF files with shortcuts, tags, captions and image descriptions. Try them in practice, preview before inserting into native rich-text fields, or explicitly copy/download for other editors. GIF originals retain animation. See [the visual-snippet guide](docs/product/visual-snippets.md) for supported destinations and limits.
-  **Fill-In Templates (0.1.0)**: Enable **Use template values** for a plain-text snippet such as `Hi {{name}}, thanks for contacting {{company}}.` Expanding asks for each field once, previews the finished message, and inserts it after confirmation. Answers are not saved. Repeated names share one value; `{{date}}`, `{{time}}`, and `{{datetime}}` remain automatic. See [template usage and limits](docs/development/template-fields.md).
-  **Cursor Placement (0.1.0)**: Add one `{{cursor}}` to an enabled plain-text template to choose where typing resumes, including before a signature or newline. Supported native fields and rich-text positions place the cursor after insertion; unsupported editors explain the limitation and offer clean copying. See [cursor placement](docs/development/cursor-placement.md).
-  **Editable Placeholders (0.1.0)**: Enable **Edit fields after insertion** on a template to replace selected `‹name›` labels directly in supported text boxes. Tab/Shift+Tab move between independent occurrences; the last Tab finishes at the cursor marker or snippet end. Escape stops navigation while keeping edits. Other editors retain the fill-in dialog. See [inline editing and undo support](docs/development/inline-placeholders.md).
-  **In-Page Command Palette**: Press `Ctrl + Shift + K` (or `Cmd + Shift + K` / `Cmd + /`) to summon a Raycast-style floating palette over any webpage, search across your entire snippet library, and insert with `Enter`.
-  **Local Gamification (Keystrokes & Time Saved)**: Real-time counter displayed in the popup tracking total keystrokes and minutes saved—calculated and stored 100% locally.
-  **Tags & Category Organization**: Categorize snippets with `#tags` (e.g., `#email`, `#work`, `#dev`) and filter your library with 1 click.
-  **Portable Backups & Starter Pack**: Full ZIP backups include original images, GIFs and snippet metadata. Restore reviews conflicts and preserves existing shortcuts by default. Text-only JSON remains supported, alongside the starter text shortcuts.
-  **Universal DOM & Canvas Adapters**:
  - **Standard Inputs & Textareas**: Full support for `<input>` and `<textarea>` elements.
  - **React-Controlled Fields**: Bypasses React's internal value setter override (`Object.getOwnPropertyDescriptor`) so synthetic events bubble naturally.
  - **Rich-Text & ContentEditable Editors**: Tested native rich-text fields use the generic contenteditable adapter. Managed editors such as Gmail and Notion require separate persistence and undo verification; appearing editable is not a support guarantee. See the [Gmail feasibility work](docs/development/gmail-feasibility.md).
  - **Web Components & Shadow DOM**: Pierces Shadow DOM boundaries (e.g., YouTube search bar) and dispatches composed input/change events across shadow boundaries.
  - **Google Docs Canvas Adapter**: Dedicated adapter with an ephemeral, privacy-first keystroke buffer and clipboard bridge tailored for Google Docs' custom HTML5 canvas rendering engine.
  - **Restricted Inputs**: Automatically handles cursor position calculation for HTML5 input types (`search`, `url`, `tel`).
-  **Site Blacklist & 1-Click Pause Mode**: Instantly disable Fillin on sensitive websites (banking portals, internal tools, code sandboxes) with a single click in the popup, or manage custom blacklisted domains with automatic subdomain matching (`secure.chase.com` matches `chase.com`).
-  **Snippet Duplicate Warning & Conflict Resolution**: Real-time visual conflict detection in the snippet editor that prevents exact duplicate triggers and warns on prefix overlaps (e.g., `/e` vs `/email`), providing clean clickable suggestions (`/email2`, `/myemail`).
-  **Zero Data Collection**: Saved snippet metadata stays in `chrome.storage.local`, media originals in local extension IndexedDB, and pending selections in temporary `chrome.storage.session` drafts. Fillin sends no typing data or keystrokes to a backend. Media explicitly previewed or inserted on a webpage is visible to that page.
-  **Minimal Popup UI**: Sleek, modern monochromatic extension popup to create, edit, search, and manage shortcuts effortlessly.
-  **Decoupled Monorepo Architecture**: Clean separation between the core shared engine, the extension, and the marketing landing app.

---

##  Monorepo Architecture

Fillin is structured as a [Turborepo](https://turbo.build/) monorepo powered by `pnpm` workspaces:

```
Fillin/
├── apps/
│   ├── extension/          # Chrome Extension (React 18, Vite, Manifest V3, TailwindCSS)
│   └── landing/
│       ├── frontend/       # Marketing Landing Page (React 18, Vite, TailwindCSS)
│       └── backend/        # Optional, independently deployable health API (Node.js, Fastify)
├── packages/
│   ├── shared/             # Pure, framework-agnostic core logic & TypeScript models
│   └── config/             # Shared TypeScript and ESLint configurations
├── AGENTS.md               # Monorepo architectural rules & invariants
└── ARCHITECTURE.md         # In-depth technical architecture documentation
```

### System Component Diagram

```mermaid
flowchart TD
    subgraph Browser ["Chrome Browser"]
        ContentScript["Content Script (keyboard listener)"]
        AdapterFactory["AdapterFactory"]
        TextInputAdapter["TextInputAdapter"]
        ContentEditableAdapter["ContentEditableAdapter"]
        PopupUI["Popup UI (React + Tailwind)"]
        ChromeStorage["chrome.storage.local"]
    end

    subgraph SharedPackage ["@fillin/shared (Pure TypeScript Engine)"]
        DetectEngine["detectTrigger()"]
        ReplaceEngine["replaceTrigger()"]
        SchemaValidation["snippetSchema (Zod)"]
    end

    subgraph LandingApp ["Landing Page (Independent)"]
        LandingFrontend["Landing Frontend (React)"]
        LandingBackend["Optional Health API (Fastify)"]
    end

    ContentScript --> AdapterFactory
    AdapterFactory --> TextInputAdapter
    AdapterFactory --> ContentEditableAdapter

    ContentScript --> DetectEngine
    ContentScript --> ReplaceEngine
    PopupUI --> SchemaValidation
    PopupUI --> ChromeStorage
    ContentScript --> ChromeStorage

```

---

##  How It Works Under the Hood

### 1. Trigger Detection Engine ([`packages/shared/src/engine/detector.ts`](file:///Users/samprati/Desktop/Projects/Fillin/Fillin/packages/shared/src/engine/detector.ts))
When `Ctrl + Space` is pressed, Fillin extracts the text preceding the cursor and scans for triggers starting with `/`:
- **Word Boundary Verification**: Ensures the trigger is preceded by whitespace, line start, or punctuation (`[\s.,;:!?()[\]{}"'<>]`), preventing accidental triggers inside URLs (e.g. `https://github.com/email`).
- **Registered Match**: Checks candidate triggers against locally cached shortcuts.

### 2. Universal DOM Adapters ([`apps/extension/src/content/adapters`](file:///Users/samprati/Desktop/Projects/Fillin/Fillin/apps/extension/src/content/adapters))
- **`TextInputAdapter`**: Reads `selectionStart`/`selectionEnd` and mutates the element's value using the native prototype setter (`HTMLInputElement.prototype.value`), dispatching a bubbling `input` event to notify React/Vue/Angular state handlers.
- **`ContentEditableAdapter`**: Interacts directly with `window.getSelection()` and DOM `Text` nodes, updating `node.textContent` and setting `Range` start/end points to maintain precise cursor position.

### 3. Local Storage Persistence ([`apps/extension/src/storage`](file:///Users/samprati/Desktop/Projects/Fillin/Fillin/apps/extension/src/storage))
Uses a repository pattern ([`SnippetRepository`](file:///Users/samprati/Desktop/Projects/Fillin/Fillin/apps/extension/src/storage/SnippetRepository.ts)) with implementations for Chrome Storage API (`chrome.storage.local`), Web `localStorage`, and an `InMemoryRepository` for unit tests.

### 4. Site Blacklist & Privacy Shield ([`apps/extension/src/services/BlacklistService.ts`](file:///Users/samprati/Desktop/Projects/Fillin/Fillin/apps/extension/src/services/BlacklistService.ts))
Provides instant 1-click site pausing and domain blacklisting:
- **Subdomain Matching**: Automatically protects subdomains (e.g. blocking `chase.com` protects `secure.chase.com` and `login.chase.com`).
- **Zero Ingestion**: When paused, the content script stays completely silent, bypassing all keyboard capture and shortcut handling.

### 5. Conflict Resolution & Duplicate Guard ([`apps/extension/src/components/SnippetForm.tsx`](file:///Users/samprati/Desktop/Projects/Fillin/Fillin/apps/extension/src/components/SnippetForm.tsx))
Real-time trigger conflict evaluation as you type:
- **Exact Duplicates**: Blocks creation and suggests numbered/prefixed alternatives (e.g., `/email2`, `/myemail`).
- **Prefix Overlaps**: Flags trigger ambiguities (e.g., `/e` vs `/email`) to ensure longest-match expansion predictability.

---

##  Developer Setup & Usage Guide

### Prerequisites

- **Node.js**: Node 22 LTS, version `22.12.0` or later (`.node-version` selects Node 22).
- **pnpm**: Exactly `12.9.1`, pinned in `package.json`. Use Corepack to select the project version.

---

### Step 1: Clone & Install Dependencies

```bash
git clone https://github.com/vishalsingh-data/Fillin.git
cd Fillin
corepack enable
pnpm --version # Must print 12.9.1
pnpm install --frozen-lockfile
```

If an existing `pnpm` command overrides the Corepack shim, use `corepack pnpm` in place of `pnpm` (for example, `corepack pnpm install --frozen-lockfile`). Do not use a different pnpm major with the existing installation. Scripts now report outdated dependencies instead of automatically reinstalling them; run the install command explicitly after dependency changes.

---

### Step 2: Build the Chrome Extension

To create a production build of the Chrome extension:

```bash
pnpm exec turbo run build --filter=@fillin/extension
```

This compiles the extension assets into `apps/extension/dist`.
The build first compiles the shared package to JavaScript and TypeScript declarations in `packages/shared/dist`.
It also creates `apps/extension/build/fillin-extension.zip` without changing the landing website.

To update the website's extension download, run this separate release command from the repository root:

```bash
pnpm release:extension
```

This builds and packages the extension, stages the website ZIP and release notes, builds the landing frontend, and verifies the download's version, SHA-256, and file contents. It prepares the current release for deployment without publishing it.

For a new version, run `pnpm release:version <version>`, refresh dependencies with `pnpm install --frozen-lockfile`, and add its notes to [CHANGELOG.md](CHANGELOG.md) before preparing the release. See [the release guide](docs/development/releases.md) for the complete process and checksum verification.

---

### Step 3: Load Extension in Google Chrome

1. Open **Google Chrome** and navigate to `chrome://extensions/`.
2. Enable **Developer mode** using the toggle in the top-right corner.
3. Click **Load unpacked** in the top-left menu.
4. Select the build directory: `<path-to-repo>/Fillin/apps/extension/dist`.
5.  **Fillin is ready!**
   - Click the extension icon in Chrome. The first-use guide helps you save one shortcut, try it in a practice field with `Ctrl + Space` (Control on Mac too), and export a backup. Use a full ZIP backup to keep images and GIFs.
   - You can skip the guide. If you close it after saving your first shortcut, it resumes at practice when you reopen Fillin. Existing libraries open as usual.
   - Use **Export** at the top of the library for later backups, or **Import** to restore JSON or full ZIP backups. Libraries containing media export a full ZIP by default. Practice does not add to usage statistics.
   - On a website, type your saved trigger in a text box and press `Ctrl + Space`.

---

### Step 4: Development Commands

You can run individual applications or the full monorepo in development mode:

| Task | Command | Description |
| :--- | :--- | :--- |
| **Full Monorepo** | `pnpm dev` | Runs backend, landing page, and extension simultaneously |
| **Extension Popup UI** | `pnpm exec turbo run dev --filter=@fillin/extension` | Builds shared code, then starts Vite for popup UI development |
| **Landing Frontend** | `pnpm exec turbo run dev --filter=@fillin/landing-frontend` | Builds shared code, then starts the landing page (`http://localhost:5173`) |
| **Landing Backend (optional)** | `pnpm --filter @fillin/landing-backend dev` | Starts the standalone health API (`http://localhost:3000/health`) |

---

### Step 5: Testing & Quality Checks

Run tests and typechecks across all packages in the workspace:

```bash
# Run unit tests across all packages
pnpm test

# Run TypeScript type-checking across all packages
pnpm typecheck

# Format code with Prettier
pnpm format
```

GitHub Actions runs typechecks, tests, and production builds for every pull request and pushes to `main`. The workflow installs the pinned pnpm version and uses `pnpm install --frozen-lockfile` so dependency changes must include an updated lockfile.
It also runs `pnpm verify:release` to reject stale or mismatched website downloads.

It also runs real-browser extension checks in Chromium. To install the browser and run the same checks locally:

```bash
corepack pnpm --filter @fillin/extension test:e2e:install
corepack pnpm test:e2e
```

These load the built extension in an isolated profile and exercise typing, cursor placement, password protection, rich-text insertion, and simultaneous extension windows. See [the development guide](docs/development/README.md) for details.

After a production build, run `corepack pnpm --filter @fillin/landing-frontend test:e2e` for the website theme checks. They cover system changes, saved preferences, startup without a light flash, blocked storage, multiple tabs, text contrast, demos, and both pages at phone, tablet, and desktop widths. GitHub Actions runs these checks too.

---

##  Privacy & Security Model

Fillin is built on a strict **privacy-first design**:

- **Zero Remote Analytics**: Keystroke detection and expansion occur entirely inside your browser tab's content script sandbox.
- **Chrome Permissions**: `"storage"` saves snippets, settings, and statistics locally, and holds temporary selection drafts in session storage. `"clipboardWrite"` supports the Google Docs text fallback and explicitly requested image/caption copying. `"contextMenus"` adds **Save selection to Fillin** to the right-click menu. The content script runs on matching websites (`<all_urls>`, including frames) to expand text and verify selections. No `"tabs"`, `"cookies"`, `"clipboardRead"`, or `"webRequest"` permissions are requested.
- **Save selection to Fillin**: Select text on an ordinary webpage, right-click, and choose **Save selection to Fillin**. A separate editor suggests a shortcut and fills in the selected text; tags are optional. Nothing is added until you save. Password/protected fields and blocked sites are excluded. Drafts are limited to 100,000 characters and five open editors, expire after ten minutes, and are cleared on save, discard, or window close. Browser restarts clear session drafts. Newly captured HTML-like text and template markers remain literal unless you explicitly change their editor options. Reload the unpacked extension and existing webpage tabs to try this local implementation; a release may prompt for the new menu permission.
- **Decoupled Architecture**: The extension codebase makes zero HTTP/REST calls to any backend server.

---

##  Architectural Invariants

Developers contributing to Fillin must adhere to the rules defined in [`AGENTS.md`](file:///Users/samprati/Desktop/Projects/Fillin/Fillin/AGENTS.md) and [`ARCHITECTURE.md`](file:///Users/samprati/Desktop/Projects/Fillin/Fillin/ARCHITECTURE.md):

1. **Shared Package Discipline**: `packages/shared` must remain framework-agnostic. No Chrome APIs, DOM objects (`window`, `document`), React components, or server code inside `@fillin/shared`.
2. **App Decoupling**: Extension must remain independent from the landing page and backend.
3. **Security**: Password fields (`<input type="password">`) are strictly ignored by trigger detection.

---

##  Frequently Asked Questions (FAQ)

**Where does Fillin work?**  
Text shortcuts work in ordinary website inputs and rich-text fields; managed editors may need a clipboard fallback. Visual snippets insert directly in Fillin practice and tested native rich-text fields. Google Docs, Gmail, Notion and chat applications use explicit copy/download/attachment options for media; direct media delivery there is not verified. Password/OTP fields, blocked sites, the address bar and browser settings pages are excluded.

**Is my data secure?**  
Absolutely. Fillin has zero remote analytics and no backend database. Your snippets are stored 100% locally in your browser, and keystrokes are processed entirely within the tab's secure sandbox.

**Is Fillin free?**  
Yes, Fillin is completely free and open-source. There are no premium tiers, no locked features, and no tracking.

---
##  Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/development/README.md](docs/development/README.md) before submitting pull requests.

---

##  License

Distributed under the [GNU General Public License v3.0 (GPL-3.0)](LICENSE).
