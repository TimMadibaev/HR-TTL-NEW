#!/bin/sh

set -eu
umask 077

state_dir=${TTL_HR_BREAK_GLASS_STATE_DIR:-/var/lib/ttl-hr-break-glass}
unit_dir=${TTL_HR_BREAK_GLASS_UNIT_DIR:-/etc/systemd/system}
systemctl_bin=${TTL_HR_BREAK_GLASS_SYSTEMCTL:-systemctl}
usermod_bin=${TTL_HR_BREAK_GLASS_USERMOD:-usermod}
loginctl_bin=${TTL_HR_BREAK_GLASS_LOGINCTL:-loginctl}
pkill_bin=${TTL_HR_BREAK_GLASS_PKILL:-pkill}
logger_bin=${TTL_HR_BREAK_GLASS_LOGGER:-logger}

request_id=${1:-}

fail() {
  echo "Break-glass expiry failed: $1" >&2
  exit 1
}

[ "$(id -u)" -eq 0 ] || fail "run as root"
[ "$#" -eq 1 ] || fail "usage: $0 REQUEST_UUID"
printf '%s' "$request_id" | grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' || fail "invalid request UUID"

state_file="$state_dir/$request_id.env"
[ -f "$state_file" ] && [ ! -L "$state_file" ] || fail "activation state not found"
state_security=$(stat -c '%u:%a' "$state_file" 2>/dev/null) || fail "cannot inspect activation state"
[ "$state_security" = 0:600 ] || fail "activation state ownership or mode is unsafe"
state_request_id=$(sed -n 's/^REQUEST_ID=//p' "$state_file")
account=$(sed -n 's/^ACCOUNT=//p' "$state_file")
[ "$state_request_id" = "$request_id" ] || fail "state request mismatch"
printf '%s' "$account" | grep -Eq '^ttlbg-[a-z0-9][a-z0-9-]{0,24}$' || fail "invalid account in state"

$usermod_bin -L -s /usr/sbin/nologin "$account"
if ! $loginctl_bin terminate-user "$account" >/dev/null 2>&1; then
  $pkill_bin -KILL -u "$account" >/dev/null 2>&1 || true
fi

disabled_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
printf 'DISABLED_AT=%s\n' "$disabled_at" >>"$state_file"
chmod 0600 "$state_file"

timer_name="ttl-hr-break-glass-expire-$request_id.timer"
$systemctl_bin disable "$timer_name" >/dev/null 2>&1 || true
rm -f "$unit_dir/$timer_name"
$systemctl_bin daemon-reload >/dev/null 2>&1 || true
$logger_bin -t ttl-hr-break-glass "disabled account=$account request=$request_id at=$disabled_at"
echo "Break-glass account $account disabled for request $request_id."

