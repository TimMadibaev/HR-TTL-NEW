#!/bin/sh

set -eu
umask 077

state_dir=${TTL_HR_BREAK_GLASS_STATE_DIR:-/var/lib/ttl-hr-break-glass}
unit_dir=${TTL_HR_BREAK_GLASS_UNIT_DIR:-/etc/systemd/system}
systemctl_bin=${TTL_HR_BREAK_GLASS_SYSTEMCTL:-systemctl}
usermod_bin=${TTL_HR_BREAK_GLASS_USERMOD:-usermod}
getent_bin=${TTL_HR_BREAK_GLASS_GETENT:-getent}
passwd_bin=${TTL_HR_BREAK_GLASS_PASSWD:-passwd}
expire_command=${TTL_HR_BREAK_GLASS_EXPIRE_COMMAND:-/usr/local/sbin/ttl-hr-break-glass-expire}

request_id=${1:-}
account=${2:-}
approved_until=${3:-}

fail() {
  echo "Break-glass activation refused: $1" >&2
  exit 1
}

[ "$(id -u)" -eq 0 ] || fail "run as root"
[ "$#" -eq 3 ] || fail "usage: $0 REQUEST_UUID ttlbg-ACCOUNT YYYY-MM-DDTHH:MM:SSZ"
printf '%s' "$request_id" | grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' || fail "invalid request UUID"
printf '%s' "$account" | grep -Eq '^ttlbg-[a-z0-9][a-z0-9-]{0,24}$' || fail "account must use the ttlbg- prefix"
printf '%s' "$approved_until" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$' || fail "approved-until must be UTC RFC3339"

approved_epoch=$(date -u -d "$approved_until" +%s 2>/dev/null) || fail "invalid approved-until timestamp"
systemd_calendar=$(date -u -d "$approved_until" '+%Y-%m-%d %H:%M:%S UTC' 2>/dev/null) || fail "cannot convert approved-until timestamp"
now_epoch=$(date -u +%s)
[ "$approved_epoch" -gt "$now_epoch" ] || fail "approved window already expired"
[ "$approved_epoch" -le $((now_epoch + 3660)) ] || fail "approved window exceeds 60 minutes"

passwd_row=$($getent_bin passwd "$account" 2>/dev/null) || fail "dedicated account does not exist"
account_uid=$(printf '%s' "$passwd_row" | cut -d: -f3)
current_shell=$(printf '%s' "$passwd_row" | cut -d: -f7)
printf '%s' "$account_uid" | grep -Eq '^[0-9]+$' || fail "invalid account UID"
[ "$account_uid" -ge 1000 ] || fail "system accounts are forbidden"
case "$current_shell" in
  /usr/sbin/nologin|/sbin/nologin|/bin/false) ;;
  *) fail "account must be disabled before activation" ;;
esac
password_status=$($passwd_bin -S "$account" 2>/dev/null | awk '{print $2}') || fail "cannot read account lock status"
[ "$password_status" = L ] || fail "account password must be locked before activation"

install -d -o root -g root -m 0700 "$state_dir"
install -d -o root -g root -m 0755 "$unit_dir"
state_file="$state_dir/$request_id.env"
timer_name="ttl-hr-break-glass-expire-$request_id.timer"
timer_file="$unit_dir/$timer_name"
[ ! -e "$state_file" ] || fail "request already activated"
[ ! -e "$timer_file" ] || fail "expiry timer already exists"

state_tmp=$(mktemp "$state_dir/.activation.XXXXXX")
timer_tmp=$(mktemp "$unit_dir/.ttl-hr-break-glass.XXXXXX")
cleanup() { rm -f "$state_tmp" "$timer_tmp"; }
trap cleanup EXIT HUP INT TERM

cat >"$state_tmp" <<EOF
REQUEST_ID=$request_id
ACCOUNT=$account
APPROVED_UNTIL=$approved_until
ACTIVATED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
EOF
chmod 0600 "$state_tmp"

cat >"$timer_tmp" <<EOF
[Unit]
Description=Expire TTL HR break-glass request $request_id

[Timer]
OnCalendar=$systemd_calendar
AccuracySec=1s
Persistent=true
Unit=ttl-hr-break-glass-expire@$request_id.service

[Install]
WantedBy=timers.target
EOF
chmod 0644 "$timer_tmp"

mv "$state_tmp" "$state_file"
mv "$timer_tmp" "$timer_file"
trap - EXIT HUP INT TERM

if ! $usermod_bin -U -s /bin/bash "$account" ||
   ! $systemctl_bin daemon-reload ||
   ! $systemctl_bin enable --now "$timer_name"; then
  "$expire_command" "$request_id" >/dev/null 2>&1 || true
  fail "could not enable account and expiry timer"
fi

echo "Break-glass account $account enabled until $approved_until for request $request_id."

