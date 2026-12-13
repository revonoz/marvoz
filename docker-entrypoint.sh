#!/bin/sh
set -eu

DATA_DIR="${MARVOZ_DATA_DIR:-/app/data}"
mkdir -p "$DATA_DIR"

export HOSTNAME="0.0.0.0"

if [ "$(id -u)" = "0" ]; then
  chown -R node:node "$DATA_DIR"
  chmod 700 "$DATA_DIR" || true
  exec gosu node "$@"
fi

exec "$@"
