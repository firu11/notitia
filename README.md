# Notes

A small, single-user notebook. Go serves a Vue 3 + TypeScript app. Notes are
ordinary UTF-8 `.md` files in the mounted directory. No database server.

## Docker

```sh
# choose a username and a unique password of at least 12 characters
NOTES_USERNAME=you NOTES_PASSWORD=your-long-password docker compose up --build -d
```

Open **http://localhost:8080**. The Compose file uses a persistent named volume.
To use a host directory instead, replace `notes:/data` with `./my-notes:/data`.
That directory must be writable by container UID/GID **10001:10001**.

For remote access, put it behind an **HTTPS reverse proxy** and set
`NOTES_SECURE_COOKIE=true`. Offline storage and service workers require HTTPS,
except on localhost. The example deliberately binds only to localhost.

Back up the mounted directory. Browser storage is a cache, not a backup.

## Usage

- Click **+** to create `new-note` immediately. Its name is selected at the top:
  type to rename it, or press Enter to keep it. Existing names get a numeric suffix.
- Edit the filename at the top to rename or move a page. Press Enter or leave
  the field to save; Escape cancels. The `.md` extension is hidden and fixed.
  Directories are created automatically.
- Edits save to encrypted browser storage first, then sync to disk.
- Reconnecting syncs pending edits. Conflicts keep both versions, with your
  changes in a separately named conflict file.
- The **⋯** menu contains Download and Delete. Download exports the current
  editor text, including when offline.
- **Sign out & forget device** removes the local notebook and key. Pending
  edits must be synced first. Sessions also expire when the server restarts;
  cached notes remain available until you forget the device.

The default UI is dark, with a compact sidebar and centered editor. CodeMirror 6
keeps Markdown formatting rendered while editing; the active line reveals red
syntax markers. Heading hashes stay in a fixed gutter at the heading's font
size. Ctrl/Cmd click opens rendered links.

This uses the same editor foundation as SilverBullet, **not its complete editor
implementation**. Full SilverBullet parity, rich table rendering, wiki links,
and its extensions are not implemented.

## Offline security

IndexedDB stores an AES-256-GCM-encrypted notebook, including page paths, with a
fresh nonce per save. A non-extractable Web Crypto key is stored alongside it to
remember this device. Someone who can use your browser profile can still read
the notes. This is **not** protection against malicious same-origin JavaScript,
browser-profile access, or a compromised server.

The service worker caches only application assets, never API responses. External
images are loaded directly and are not cached for offline use. Your server-side
Markdown files are intentionally **not encrypted**.

Use a current browser with IndexedDB, Web Crypto, and Web Locks. Private browsing,
quota limits, or clearing site data can remove offline notes. The app requests
persistent storage, but browsers may refuse.

## Configuration

Environment variables use `github.com/kelseyhightower/envconfig`.

| Variable | Default |
| --- | --- |
| `NOTES_PRODUCTION` | `false`; JSON logs when `true` (set in the Docker image) |
| `NOTES_ADDR` | `:8080` |
| `NOTES_DATA_DIR` | `./data` |
| `NOTES_WEB_DIR` | `../frontend/dist`; built frontend (`/web` in the Docker image) |
| `NOTES_USERNAME` | Required |
| `NOTES_PASSWORD` | Required; at least 12 characters |
| `NOTES_SECURE_COOKIE` | `true`; disable only for local HTTP |

## Development

Requires Go 1.26+ and Node 24 LTS.

```sh
(cd frontend && npm ci)
export NOTES_USERNAME=you NOTES_PASSWORD=your-long-password
make dev
```

`make dev` runs the Go server and Vite with hot reload at
http://localhost:5173, proxying `/api` to port 8080. Restart it after Go
changes. Offline shell caching is production-build only.

```sh
make types                         # tygo: Go wire types → TypeScript
make test                          # type-check, build, Go race checks
```

`backend/` is the Go module: `cmd/notes` starts the server. `internal/config`,
`internal/server`, and `internal/store` own configuration, HTTP/authentication,
and confined filesystem access. `internal/api` contains the shared wire types.
`frontend/` contains the UI; Go serves its build from `NOTES_WEB_DIR`.

## Deliberate limits

One server process, one account, 4 MiB per note. Sync scans the notebook and
encrypts one local snapshot; this is intended for small personal notebooks, not
huge document archives. Saves use revision checks and atomic renames. Edits made
externally are detected on sync, but external tools must not race a server write
between its revision check and rename. Move is a copy followed by a delete;
interrupted sync may temporarily leave both files. Delete has no trash or undo.
