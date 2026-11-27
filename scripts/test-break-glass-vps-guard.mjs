import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const mount=root.replaceAll('\\','/');
const script=`set -eu
work=/tmp/guard-test
mkdir -p "$work/bin" "$work/state" "$work/units"
log="$work/commands.log"
cat >"$work/bin/getent" <<'EOF'
#!/bin/sh
[ "$1" = passwd ] && [ "$2" = ttlbg-ops ] && echo 'ttlbg-ops:x:1501:1501::/home/ttlbg-ops:/usr/sbin/nologin'
EOF
chmod +x "$work/bin/getent"
cat >"$work/bin/passwd" <<'EOF'
#!/bin/sh
[ "$1" = -S ] && [ "$2" = ttlbg-ops ] && echo "ttlbg-ops \${TTL_HR_TEST_PASSWORD_STATUS:-L} 2026-11-27 0 99999 7 -1"
EOF
chmod +x "$work/bin/passwd"
cat >"$work/bin/fake-command" <<'EOF'
#!/bin/sh
echo "$(basename "$0")" "$@" >>"$TTL_HR_BREAK_GLASS_TEST_LOG"
exit 0
EOF
chmod +x "$work/bin/fake-command"
for command in usermod systemctl loginctl pkill logger; do
  ln -s fake-command "$work/bin/$command"
done
export TTL_HR_BREAK_GLASS_TEST_LOG="$log"
export TTL_HR_BREAK_GLASS_STATE_DIR="$work/state"
export TTL_HR_BREAK_GLASS_UNIT_DIR="$work/units"
export TTL_HR_BREAK_GLASS_GETENT="$work/bin/getent"
export TTL_HR_BREAK_GLASS_PASSWD="$work/bin/passwd"
export TTL_HR_BREAK_GLASS_USERMOD="$work/bin/usermod"
export TTL_HR_BREAK_GLASS_SYSTEMCTL="$work/bin/systemctl"
export TTL_HR_BREAK_GLASS_LOGINCTL="$work/bin/loginctl"
export TTL_HR_BREAK_GLASS_PKILL="$work/bin/pkill"
export TTL_HR_BREAK_GLASS_LOGGER="$work/bin/logger"
export TTL_HR_BREAK_GLASS_EXPIRE_COMMAND=/repo/infra/scripts/expire-break-glass-vps.sh
request=123e4567-e89b-42d3-a456-426614174000
until=$(date -u -d '+15 minutes' +%Y-%m-%dT%H:%M:%SZ)
sh -n /repo/infra/scripts/activate-break-glass-vps.sh
sh -n /repo/infra/scripts/expire-break-glass-vps.sh
sh -n /repo/infra/scripts/install-break-glass-vps-guard.sh
sh -n /repo/infra/scripts/uninstall-break-glass-vps-guard.sh
sh /repo/infra/scripts/activate-break-glass-vps.sh "$request" ttlbg-ops "$until"
test -f "$work/state/$request.env"
test -f "$work/units/ttl-hr-break-glass-expire-$request.timer"
grep -Eq '^OnCalendar=[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2} UTC$' "$work/units/ttl-hr-break-glass-expire-$request.timer"
grep -F 'usermod -U -s /bin/bash ttlbg-ops' "$log"
grep -F "systemctl enable --now ttl-hr-break-glass-expire-$request.timer" "$log"
if sh /repo/infra/scripts/activate-break-glass-vps.sh "$request" root "$until" 2>/dev/null; then exit 91; fi
if sh /repo/infra/scripts/activate-break-glass-vps.sh "$request" ttlbg-ops '2099-01-01T00:00:00Z' 2>/dev/null; then exit 92; fi
TTL_HR_TEST_PASSWORD_STATUS=P
export TTL_HR_TEST_PASSWORD_STATUS
if sh /repo/infra/scripts/activate-break-glass-vps.sh '223e4567-e89b-42d3-a456-426614174000' ttlbg-ops "$until" 2>/dev/null; then exit 93; fi
unset TTL_HR_TEST_PASSWORD_STATUS
chmod 0644 "$work/state/$request.env"
if sh /repo/infra/scripts/expire-break-glass-vps.sh "$request" 2>/dev/null; then exit 94; fi
chmod 0600 "$work/state/$request.env"
sh /repo/infra/scripts/expire-break-glass-vps.sh "$request"
test ! -e "$work/units/ttl-hr-break-glass-expire-$request.timer"
grep -F 'usermod -L -s /usr/sbin/nologin ttlbg-ops' "$log"
grep -F 'DISABLED_AT=' "$work/state/$request.env"
rm -f "$work/state/$request.env"
install_root=/tmp/install-test
mkdir -p "$install_root/bin"
cat >"$install_root/bin/systemctl" <<'EOF'
#!/bin/sh
exit 0
EOF
chmod +x "$install_root/bin/systemctl"
PATH="$install_root/bin:$PATH" sh /repo/infra/scripts/install-break-glass-vps-guard.sh
test -x /usr/local/sbin/ttl-hr-break-glass-activate
test -x /usr/local/sbin/ttl-hr-break-glass-expire
test -f /etc/systemd/system/ttl-hr-break-glass-expire@.service
touch /etc/systemd/system/ttl-hr-break-glass-expire-123e4567-e89b-42d3-a456-426614174000.timer
if PATH="$install_root/bin:$PATH" sh /repo/infra/scripts/uninstall-break-glass-vps-guard.sh 2>/dev/null; then exit 95; fi
rm -f /etc/systemd/system/ttl-hr-break-glass-expire-123e4567-e89b-42d3-a456-426614174000.timer
touch /var/lib/ttl-hr-break-glass/123e4567-e89b-42d3-a456-426614174000.env
if PATH="$install_root/bin:$PATH" sh /repo/infra/scripts/uninstall-break-glass-vps-guard.sh 2>/dev/null; then exit 96; fi
rm -f /var/lib/ttl-hr-break-glass/123e4567-e89b-42d3-a456-426614174000.env
PATH="$install_root/bin:$PATH" sh /repo/infra/scripts/uninstall-break-glass-vps-guard.sh
test ! -e /usr/local/sbin/ttl-hr-break-glass-activate
test ! -e /usr/local/sbin/ttl-hr-break-glass-expire
test ! -e /etc/systemd/system/ttl-hr-break-glass-expire@.service
echo BREAK_GLASS_VPS_GUARD_OK`;

const output=execFileSync('docker',['run','--rm','-v',`${mount}:/repo:ro`,'debian:bookworm-slim','sh','-c',script],{
  cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true
});
process.stdout.write(output);
