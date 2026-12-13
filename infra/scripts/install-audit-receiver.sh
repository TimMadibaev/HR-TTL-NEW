#!/bin/sh
set -eu

if [ "$(id -u)" -ne 0 ] || [ "$#" -ne 1 ] || [ ! -f "$1" ]; then
  echo "Usage: sudo $0 /protected/path/receiver-token" >&2
  exit 64
fi

install -d -o 1000 -g 1000 -m 0700 /srv/ttl-audit-receiver/receipts
install -d -o root -g root -m 0700 /srv/ttl-audit-receiver/secrets
install -o 1000 -g 1000 -m 0400 "$1" /srv/ttl-audit-receiver/secrets/token
echo "Audit receiver directories and token file installed."
