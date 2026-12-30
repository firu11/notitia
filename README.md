# Notitia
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
  -e NOTITIA_USERNAME=you \
  -e NOTITIA_PASSWORD='a-long-password' \
  ghcr.io/firu11/notitia:latest
```

Tags: `:latest`, `:1.2.3`, `:main`, for `linux/amd64` and `linux/arm64`.

Serve it over HTTPS; offline storage needs a secure context. For local plain
HTTP, set `NOTITIA_SECURE_COOKIE=false`. Without `--user`, the container runs as
UID 1000.

| Variable                | Default | Description                      |
| ----------------------- | ------- | -------------------------------- |
| `NOTITIA_USERNAME`      |         | Required                         |
| `NOTITIA_PASSWORD`      |         | Required, at least 12 characters |
| `NOTITIA_ADDR`          | `:8080` | Listen address                   |
| `NOTITIA_DATA_DIR`      | `/data` | Notes directory                  |
| `NOTITIA_WEB_DIR`       | `/web`  | Built frontend                   |
| `NOTITIA_SECURE_COOKIE` | `true`  | `false` for local HTTP           |
| `NOTITIA_PRODUCTION`    | `true`  | `false` for text logs            |

## Git backup
If the notes directory is a git repository with encryption set up, the server
commits every 5 minutes and on shutdown, fast-forwards to `origin`, and pushes.
It never merges: if both sides changed, it logs a warning until you resolve it.

```sh
cd notes
git init -b main
git remote add origin https://x-access-token:<token>@github.com/you/notitia-backup.git
git config user.name notitia
git config user.email notitia@localhost
chown -R 1000:1000 .git
docker exec -w /data <container> notitia git-filter init
cp .git/notitia-backup.key ~/somewhere-safe/
```

The token needs only *Contents: write*. Keep the key; without it the backup is
unreadable. Start with an empty repository, since earlier commits stay
unencrypted.

Each line is encrypted separately (AES-256-SIV, bound to the path and previous
line), so diffs stay small. The remote sees file names, commit times, and line
counts and lengths, but not contents. The filter is the `notitia` binary, so run
git commands that touch files inside the container.

Restore:

```sh
mkdir restored && cd restored && git init -b main
cp ~/somewhere-safe/notitia-backup.key .git/
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/data" -w /data --entrypoint sh \
  ghcr.io/firu11/notitia:latest -c 'notitia git-filter init &&
  git remote add origin <url> && git fetch origin && git checkout -f -B main origin/main'
```

## Security
- The browser copy is encrypted with AES-256-GCM using a non-extractable key,
  so the device stays signed in offline. Anyone with access to the browser
  profile can still read the notes.
- Files on the server are not encrypted.
- Clearing site data or private browsing can remove unsynced offline notes.

## Development
Requires Go 1.27+ and Node 24.

```sh
(cd frontend && npm ci)
export NOTITIA_USERNAME=you NOTITIA_PASSWORD=a-long-password
make dev    # Vite on :5173, proxies /api to Go on :8080
make types  # regenerate TypeScript types from backend/internal/api
make test   # type-check, build, Go race tests
```

## Acknowledgements
Big thanks to [SilverBullet](https://github.com/silverbulletmd/silverbullet). 
I love how writing feels in it, and this project started because I wanted that same editor. 
But I wanted plain docs, not a wiki: just files and folders. So I built my own.

If you want wiki links, queries, and a notebook you can script, use SilverBullet. It's great.
