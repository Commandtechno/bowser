# bowser

A self-hosted web file browser. Point it at a directory and get a browser UI with thumbnails and previews for images (including camera raw), video, audio, PDFs, and code, plus uploads, trash, share links, and multiple user accounts with roles.

## Run with Docker

The image is published to GitHub Container Registry for `linux/amd64` and `linux/arm64`:

```sh
docker run -d --name bowser \
  -p 8888:8888 \
  -v /path/to/your/files:/files \
  -v bowser-data:/data \
  -v bowser-thumbs:/thumbs \
  -e PUID="$(id -u)" -e PGID="$(id -g)" \
  --restart unless-stopped \
  ghcr.io/commandtechno/bowser:latest
```

Open http://localhost:8888. On first launch bowser redirects to `/setup`, where you create the admin account.

Nothing is required: `docker run -p 8888:8888 ghcr.io/commandtechno/bowser` starts with an empty library, but the database and thumbnails are lost when the container is removed, so mount the volumes above for real use.

### Volumes

| Path in container | Purpose |
| :---------------- | :------ |
| `/files`          | The directory bowser serves. Uploads, moves, and deletes write here. |
| `/data`           | SQLite database: users, sessions, settings, share links, audit log. Keep this. |
| `/thumbs`         | Generated thumbnail cache. Safe to delete; it is rebuilt on demand. |

To serve several drives, mount each one under `/files` (for example `-v /mnt/photos:/files/photos -v /mnt/videos:/files/videos`). Symlinks pointing outside the container's mounts do not resolve.

### Environment variables

| Variable     | Default        | Purpose |
| :----------- | :------------- | :------ |
| `PUID`       | `1000`         | User id the server runs as. Set it to the owner of your files so uploads and deletes work. |
| `PGID`       | `1000`         | Group id the server runs as. |
| `PORT`       | `8888`         | Port the server listens on inside the container. |
| `ROOT_DIR`   | `/files`       | Directory to serve. |
| `THUMBS_DIR` | `/thumbs`      | Thumbnail cache directory. |
| `DB_PATH`    | `/data/app.db` | SQLite database file. |

The container starts as root only long enough to give `PUID:PGID` ownership of the database and thumbnail directories, then drops to that user to run the server. It never changes ownership of your files. You can also run it fully unprivileged with `--user "$(id -u):$(id -g)"`, in which case every mounted directory must already be writable by that user.

### Docker Compose

`docker-compose.yml` runs the published image with bind mounts next to the checkout (`./files`, `./data`, and `./.thumbs` by default). Copy `.env.example` to `.env` to change the host directories or set `APP_PORT`, `PUID`, and `PGID`, then:

```sh
docker compose up -d
```

Use `docker compose up -d --build` to build the image from your checkout instead of pulling it.

### Image tags

- `latest`: the current `main` branch
- `sha-<commit>`: a specific commit on `main`
- `1.2.3`, `1.2`, `1`: release tags (pushed as `v1.2.3`)

### Not available in Docker

"Send with tailscale" (Taildrop) shells out to the host's `tailscale` CLI, which the image does not include, so that menu shows "tailscale unavailable". To reach bowser over your tailnet, run `tailscale serve` on the host against the published port.

## Development

Requires Node.js 22.22+ and pnpm, plus `ffmpeg`, `exiftool`, and `poppler` on `PATH` (see `requirements.txt`).

```sh
cp .env.example .env
pnpm install
pnpm dev
```

| Command          | Action |
| :--------------- | :----- |
| `pnpm dev`       | Start the dev server at http://127.0.0.1:8888 |
| `pnpm build`     | Type-check and build the production server to `./dist/` |
| `pnpm preview`   | Serve the production build |
| `pnpm db:generate` | Generate a Drizzle migration after changing `src/lib/db/schema.ts` |
