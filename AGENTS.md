# Notitia

A small, single-user, self-hosted Markdown notebook. Go serves a built
Vue 3 + TypeScript frontend. The mounted filesystem is the source of truth:
notes are ordinary Markdown files, not database records.

## Product intentions

- Ship a Docker image; users mount a volume and the app writes `.md` files
  directly into it.
- One username and password, not a multi-user account system.
- List pages in a left sidebar. Directories are optional, just like a filesystem:
  notes can live at the root or inside nested folders.
- Keep an encrypted browser copy for offline access and editing. Use IndexedDB;
  avoid OPFS unless there is a concrete reason to change.
- Remember this device: persist a non-extractable browser encryption key so
  reopening offline does not require a password. Be clear that someone with
  access to the browser profile can still read the notes.
- Never silently overwrite conflicting edits or discard unsynced notes.

## Editor and design

- Match SilverBullet's editing behavior, not its branding or unrelated features.
  CodeMirror 6 is the shared foundation; reuse existing libraries where practical.
- Render formatting immediately, including on the active line. Like
  SilverBullet, inline syntax (emphasis, code, links, images, list and task
  markers) appears only while the cursor touches that element; headings,
  quotes, and rules reveal syntax per line. It never turns off formatting.
- Example: `**bold text**` stays bold while editing, with red asterisks.
  Hide the asterisks when the cursor leaves the bold text.
- Inside a fenced code block, keep both fences and the language label visible
  whenever the cursor is anywhere in that block, including blank lines.
- Heading hashes belong in a fixed gutter. They must never shift heading text
  when the cursor enters or leaves. Match the heading's font size and dim them.
  Leave only one space between the hashes and the heading text.
- Render unordered-list bullets as small, dimmed squares, not circles.
  Dim ordered-list numbers too.
- Task items show raw Markdown while the cursor touches the task marker and a
  styled, clickable checkbox otherwise. Never show both representations together.
  Reserve the same width as the Markdown marker so task text does not shift.
- Default to dark mode. No logo, marketing copy, or decorative chrome.
- Take control styling cues from git-calendar.org: compact neutral surfaces,
  consistent sizing, monospace filenames, and visible keyboard focus. No
  Bootstrap-style chrome or oversized colored primary buttons.
- Buttons move down exactly 1px while pressed and return instantly on release.
  Icon-only buttons must be perfect squares.
- Use Lucide SVG icons, not text glyphs. Icons must be unselectable.
- Inputs have no focus outline or border; use a subtle background change.
- Align sidebar search text with the file tree. The plus button creates
  `new-note` immediately and selects its name in the sidebar for renaming in
  place. Use numbered names when needed; Enter accepts the default name.
- The sidebar context menu offers New page on empty space, Rename and Delete
  on pages, and New page (inside it) and Rename (moving its pages) on folders.
- Center the login panel and its submit button. The submit label is "Sign in".
- Global CSS holds tokens, element defaults, and shared control utilities.
  Component-specific layout and editor styles belong in scoped component CSS,
  with minimal overrides.
- Keep the editor centered with a readable maximum width, not full-screen text.
- Show the filename at the top as an immediately editable field. Editing its
  path also moves the file into a directory. Hide the `.md` extension in this
  field; always preserve it on disk, outside the editable name.
- Keep the left sidebar compact and simple. Preserve keyboard access and a
  usable mobile layout.
- Full SilverBullet parity remains the goal; do not claim unsupported features
  are implemented.

## Code intentions

- KISS. Clean code, no bullshit. Prefer deletion and platform defaults over
  boilerplate, speculative abstractions, dependencies, or configuration.
- Do not spell out default settings. Override defaults only for a concrete
  requirement, security issue, or data-loss risk.
- Use idiomatic Go with `cmd/` and `internal/`. Do not create packages
  or interfaces merely to fill a project template.
- Use `envconfig` in `internal/config` and `tygo` for shared TypeScript types.
- Prefer Go's standard HTTP library. If a framework becomes necessary, use Echo.
- **Use the `/go-code-style` skill for all Go code changes and reviews.**
  Follow its KISS-first guidance, early returns, concrete types, concise comments,
  immediate deferred closes, `gofmt`, and focused tests.
- Frontend code uses Vue Composition API, `<script setup lang="ts">`, typed
  props/events, and small focused components.
- Size CSS with `rem` (relative to the browser's 16px default; do not set a
  root font size). Use `em` only for sizes that should follow the local font,
  such as heading spacing. Keep `px` only for hairlines: 1px borders,
  outlines, and the 1px pressed-button offset.
- Keep filesystem confinement, authentication, encryption, atomic writes, and
  conflict checks. Simplicity is not permission to remove data safety.
- Do not overwrite user notes, `secrets.yaml`, or unrelated user changes.

## Structure

```text
backend/cmd/notitia/       Startup and graceful shutdown
backend/internal/api/      Go wire types; source for tygo
backend/internal/backup/   Encrypted git backup: commit, fast-forward, push, and filter
backend/internal/config/   Environment configuration
backend/internal/logging/  Logger and HTTP access log
backend/internal/server/   HTTP API, authentication, built frontend serving
backend/internal/store/    Confined Markdown filesystem and revision checks
frontend/src/components/   Vue UI and CodeMirror host
frontend/src/editor/       Markdown live-preview decorations
frontend/src/composables/  Workspace state and actions
frontend/src/lib/          Encrypted IndexedDB storage, HTTP, page paths, synchronization
frontend/src/api/          Generated TypeScript wire types; do not edit by hand
```

## Checks

- `make dev` runs Vite with hot reload, proxying `/api` to the Go server.

- `make types` after changing API types.
- `gofmt` after changing Go files.
- `make test` type-checks and builds the app, then runs Go race checks.
- No JavaScript tests. Check UI, editing, and offline behavior in a real browser.
- Check desktop and mobile layouts after changing the design.
