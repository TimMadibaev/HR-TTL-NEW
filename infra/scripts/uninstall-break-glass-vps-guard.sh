#!/bin/sh

set -eu
umask 077

state_dir=/var/lib/ttl-hr-break-glass
unit_dir=/etc/systemd/system

if [ "$(id -u)" -ne 0 ]; then
  echo "Run this uninstaller as root on the target VPS." >&2
  exit 1
fi

if find "$unit_dir" -maxdepth 1 -type f -name 'ttl-hr-break-glass-expire-*.timer' -print -quit | grep -q .; then
  echo "Refusing to uninstall while a break-glass expiry timer exists." >&2
  exit 1
fi
if [ -d "$state_dir" ] && find "$state_dir" -mindepth 1 -maxdepth 1 -type f -name '*.env' -print -quit | grep -q .; then
  echo "Refusing to uninstall while activation audit state exists; archive it through the approved procedure first." >&2
  exit 1
fi

rm -f /usr/local/sbin/ttl-hr-break-glass-activate
rm -f /usr/local/sbin/ttl-hr-break-glass-expire
rm -f "$unit_dir/ttl-hr-break-glass-expire@.service"
rmdir "$state_dir" 2>/dev/null || true
systemctl daemon-reload
echo "TTL HR break-glass VPS guard removed; no user account was changed."
