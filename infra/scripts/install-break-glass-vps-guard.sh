#!/bin/sh

set -eu
umask 077

repo_root=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
activate_source="$repo_root/infra/scripts/activate-break-glass-vps.sh"
expire_source="$repo_root/infra/scripts/expire-break-glass-vps.sh"

if [ "$(id -u)" -ne 0 ]; then
  echo "Run this installer as root on the target VPS." >&2
  exit 1
fi

install -d -o root -g root -m 0700 /var/lib/ttl-hr-break-glass
install -o root -g root -m 0750 "$activate_source" /usr/local/sbin/ttl-hr-break-glass-activate
install -o root -g root -m 0750 "$expire_source" /usr/local/sbin/ttl-hr-break-glass-expire

unit_tmp=$(mktemp /etc/systemd/system/.ttl-hr-break-glass.XXXXXX)
trap 'rm -f "$unit_tmp"' EXIT HUP INT TERM
cat >"$unit_tmp" <<'EOF'
[Unit]
Description=Disable a TTL HR break-glass VPS account
After=local-fs.target

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/ttl-hr-break-glass-expire %i
User=root
Group=root
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
RestrictAddressFamilies=AF_UNIX
LockPersonality=true
MemoryDenyWriteExecute=true
EOF
chmod 0644 "$unit_tmp"
mv "$unit_tmp" /etc/systemd/system/ttl-hr-break-glass-expire@.service
trap - EXIT HUP INT TERM
systemctl daemon-reload
echo "TTL HR break-glass VPS guard installed. No account or secret was created."

