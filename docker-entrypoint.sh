#!/bin/sh
set -e

if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"

  DATA_DIR="$(dirname "$DB_PATH")"
  mkdir -p "$DATA_DIR"
  if [ "$(stat -c %u:%g "$DATA_DIR")" != "$PUID:$PGID" ]; then
    chown -R "$PUID:$PGID" "$DATA_DIR"
  fi

  if [ -d "$ROOT_DIR" ] && [ "$(stat -c %u "$ROOT_DIR")" = "0" ] && [ -z "$(ls -A "$ROOT_DIR")" ]; then
    chown "$PUID:$PGID" "$ROOT_DIR"
  fi

  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups -- "$@"
fi

exec "$@"
