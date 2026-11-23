#!/bin/sh

set -eu
umask 077

source_file=${1:-}
target=/srv/ttl-hr/secrets/app/audit_anchor_token

if [ "$(id -u)" -ne 0 ]; then
    echo "Run this script as root on the production VPS." >&2
    exit 1
fi
if [ -z "$source_file" ] || [ ! -f "$source_file" ] || [ -L "$source_file" ]; then
    echo "Pass a regular, non-symlink file issued by the external audit receiver." >&2
    exit 1
fi
if [ -e "$target" ]; then
    echo "Audit anchor token already exists; refusing to overwrite or rotate it." >&2
    exit 1
fi
size=$(wc -c < "$source_file" | tr -d ' ')
if [ "$size" -lt 32 ] || [ "$size" -gt 4096 ] || ! awk 'NR>1 || /\r/ { exit 1 }' "$source_file"; then
    echo "Token must contain one line between 32 and 4096 bytes." >&2
    exit 1
fi

install -d -o 1000 -g 1000 -m 700 "$(dirname "$target")"
install -o 1000 -g 1000 -m 400 "$source_file" "$target"
echo "Audit anchor token installed without printing its value."
