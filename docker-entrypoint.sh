#!/bin/sh
set -e

if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"

  for dir in "$(dirname "$DB_PATH")" "$THUMBS_DIR"; do
    mkdir -p "$dir"
    if [ "$(stat -c %u:%g "$dir")" != "$PUID:$PGID" ]; then
      chown -R "$PUID:$PGID" "$dir"
    fi
  done

  if [ -d "$ROOT_DIR" ] && [ "$(stat -c %u "$ROOT_DIR")" = "0" ] && [ -z "$(ls -A "$ROOT_DIR")" ]; then
    chown "$PUID:$PGID" "$ROOT_DIR"
  fi

  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups -- "$@"
fi

exec "$@"
