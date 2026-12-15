# Notes
A minimalistic, self-hosted, single-user Markdown notebook that works offline.

Notes are plain `.md` files in a directory you own. No database, no proprietary format. Edit them in the browser, offline or online, or with any other tool.

## Features
- **Plain files.** The mounted directory is the source of truth. Folders are
  optional and nest like a normal filesystem.
- **Live preview editor.** CodeMirror 6 keeps Markdown rendered while you type;
  the active line reveals its syntax.
- **Offline first.** An encrypted copy lives in the browser and syncs when you
  reconnect.
- **No silent data loss.** Saves are atomic and revision-checked. Conflicts keep
  both versions.
- **Small.** One Go binary, one account, one Docker image. Uses around 10 MB of RAM.

## Quick start
```sh
mkdir -p notes
docker run -d -p 8080:8080 \
  --user "$(id -u):$(id -g)" \
  -v "$PWD/notes:/data" \
  -e NOTES_USERNAME=you \
  -e NOTES_PASSWORD='a-long-password' \
  ghcr.io/firu11/notes:latest
```

Images are published for `linux/amd64` and `linux/arm64`: `:latest` and `:1.2.3` for
releases, `:main` for the latest commit. To build locally, run `docker build -t notes .`.

Serve it behind HTTPS: offline storage and service workers require a secure context. 
For plain-HTTP testing on localhost, set `NOTES_SECURE_COOKIE=false`.

The container runs as UID 1000 by default; `--user` makes it write files owned by you.
The mounted directory must be writable by that user.

**Back up the mounted directory.**

### Git backup
If the mounted directory is a git repository with encryption set up, the server commits
all changes every 5 minutes and on shutdown, fast-forwards to `origin`, and pushes the
current branch. There is nothing to configure in the app; set up the repository once:

```sh
cd notes
git init -b main
git remote add origin https://x-access-token:<token>@github.com/you/notes-backup.git
git config user.name notes
git config user.email notes@localhost
chown -R 1000:1000 .git   # the user the container runs as
docker exec -w /data <container> notes git-filter init
cp .git/notes-backup.key ~/somewhere-safe/   # without it the backup cannot be read
```

A fine-grained token needs only *Contents: write* on that repository; it is stored in `.git/config`.

Notes are encrypted line by line, so editing one line stores a small diff. Each line is sealed
with AES-256 in SIV mode (HMAC-SHA256 synthetic IV, CTR encryption), bound to its file path
and the line before it, and padded to 16 bytes. The remote sees file names, commit times,
line counts, and approximate line lengths, but not contents, and repeated lines such as `---`
look different. Commits made before `git-filter init` stay unencrypted, so start with an empty
repository.

The filter is the `notes` binary, so run git commands that read or write files, such as
`status` or `checkout`, inside the container. The server never merges. If the remote and
the server have both changed, the backup stops with a warning in the log until you resolve
it in the repository by hand. Until encryption is set up, each
backup only logs a warning and nothing is committed or pushed.

To restore, put the key into a new repository and check out the backup:

```sh
mkdir restored && cd restored && git init -b main
cp ~/somewhere-safe/notes-backup.key .git/
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/data" -w /data --entrypoint sh \
  ghcr.io/firu11/notes:latest -c 'notes git-filter init &&
  git remote add origin <url> && git fetch origin && git checkout -f -B main origin/main'
```

## Configuration
| Variable              | Default | Description                                   |
| --------------------- | ------- | --------------------------------------------- |
| `NOTES_USERNAME`      | —       | Required                                      |
| `NOTES_PASSWORD`      | —       | Required, at least 12 characters              |
| `NOTES_ADDR`          | `:8080` | Listen address                                |
| `NOTES_DATA_DIR`      | `/data` | Notes directory                               |
| `NOTES_WEB_DIR`       | `/web`  | Built frontend                                |
| `NOTES_SECURE_COOKIE` | `true`  | Set `false` only for local HTTP               |
| `NOTES_PRODUCTION`    | `true`  | JSON logs; `false` switches to text logs      |

## Security
- The browser copy is encrypted with AES-256-GCM in IndexedDB, using a non-extractable Web Crypto key so the device is remembered offline.
- Anyone with access to your browser profile can still read your notes. This does not protect against malicious same-origin scripts or a compromised server.
- Files on the server are **not** encrypted.
- The service worker caches only app assets, never API responses.

Requires a current browser with IndexedDB, Web Crypto, and Web Locks. Private
browsing, storage quotas, or clearing site data can remove offline notes.

## Development
Requires Go 1.27+ and Node 24.

```sh
(cd frontend && npm ci)
export NOTES_USERNAME=you NOTES_PASSWORD=a-long-password
make dev    # Vite on http://localhost:5173, proxying /api to Go on :8080
make types  # regenerate TypeScript wire types after changing backend/internal/api
make test   # type-check, build, and run Go race tests
```

Restart `make dev` after Go changes. Offline caching works only in production builds.

```text
backend/cmd/notes/        server entry point
backend/internal/         api types, config, logging, HTTP server, file store
frontend/src/             Vue 3 + TypeScript UI, CodeMirror editor, offline sync
```

## Acknowledgements
Big thanks to [SilverBullet](https://github.com/silverbulletmd/silverbullet). 
I love how writing feels in it, and this project started because I wanted that same editor. 
But I wanted plain docs, not a wiki: just files and folders. So I built my own.

If you want wiki links, queries, and a notebook you can script, use SilverBullet. It's great.
