#!/bin/sh

set -eu
umask 077

base=/srv/ttl-hr/secrets
postgres_dir="$base/postgres"
app_dir="$base/app"

if [ "$(id -u)" -ne 0 ]; then
    echo "Run this script as root on the production VPS." >&2
    exit 1
fi

if find "$base" -type f -print -quit 2>/dev/null | grep -q .; then
    echo "Secret files already exist; refusing to rotate or overwrite them." >&2
    exit 1
fi

install -d -o 70 -g 70 -m 700 "$postgres_dir"
install -d -o 1000 -g 1000 -m 700 "$app_dir"

database_password="$(openssl rand -base64 48 | tr -d '\n')"
printf '%s' "$database_password" > "$postgres_dir/database_password"
printf '%s' "$database_password" > "$app_dir/database_password"
unset database_password

openssl rand -base64 32 | tr -d '\n' > "$app_dir/mfa_encryption_key"
openssl rand -base64 32 | tr -d '\n' > "$app_dir/pii_encryption_key"
openssl rand -base64 32 | tr -d '\n' > "$app_dir/csrf_secret"

chown 70:70 "$postgres_dir/database_password"
chown 1000:1000 "$app_dir/database_password" "$app_dir/mfa_encryption_key" \
    "$app_dir/pii_encryption_key" "$app_dir/csrf_secret"
chmod 400 "$postgres_dir/database_password" "$app_dir/database_password" \
    "$app_dir/mfa_encryption_key" "$app_dir/pii_encryption_key" "$app_dir/csrf_secret"

echo "Production secret files created with mode 0400; values were not printed."
echo "Back them up through the approved encrypted off-host procedure before deployment."
