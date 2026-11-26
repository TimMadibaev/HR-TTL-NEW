#!/bin/sh

set -eu
umask 077

base=/srv/ttl-hr/secrets
postgres_dir="$base/postgres"
app_dir="$base/app"
documents_dir=/srv/ttl-hr/private/documents

if [ "$(id -u)" -ne 0 ]; then
    echo "Run this script as root on the production VPS." >&2
    exit 1
fi
for command_name in install mktemp dd base64 tr wc cmp find grep; do
    if ! command -v "$command_name" >/dev/null 2>&1; then
        echo "Required command is missing: $command_name" >&2
        exit 1
    fi
done
if [ ! -c /dev/urandom ]; then
    echo "/dev/urandom is not available." >&2
    exit 1
fi

if find "$base" -type f -print -quit 2>/dev/null | grep -q .; then
    echo "Secret files already exist; refusing to rotate or overwrite them." >&2
    exit 1
fi

install -d -o 70 -g 70 -m 700 "$postgres_dir"
install -d -o 1000 -g 1000 -m 700 "$app_dir"
install -d -o 1000 -g 1000 -m 700 "$documents_dir"

raw_file=$(mktemp "$base/.random.XXXXXX")
encoded_file=$(mktemp "$base/.encoded.XXXXXX")
trap 'rm -f "$raw_file" "$encoded_file"' 0 1 2 15

generate_encoded() {
    bytes=$1 expected_min=$2
    dd if=/dev/urandom of="$raw_file" bs="$bytes" count=1 status=none
    base64 "$raw_file" | tr -d '\n' > "$encoded_file"
    size=$(wc -c < "$encoded_file" | tr -d ' ')
    if [ "$size" -lt "$expected_min" ]; then
        echo "Secure secret generation returned too few bytes." >&2
        exit 1
    fi
}

generate_encoded 48 64
install -o 70 -g 70 -m 400 "$encoded_file" "$postgres_dir/database_password"
install -o 1000 -g 1000 -m 400 "$encoded_file" "$app_dir/database_password"

for secret_name in mfa_encryption_key pii_encryption_key csrf_secret; do
    generate_encoded 32 40
    install -o 1000 -g 1000 -m 400 "$encoded_file" "$app_dir/$secret_name"
done

if ! cmp -s "$postgres_dir/database_password" "$app_dir/database_password"; then
    echo "Database password copies differ after installation." >&2
    exit 1
fi

rm -f "$raw_file" "$encoded_file"
trap - 0 1 2 15

echo "Production secret files created with mode 0400; values were not printed."
echo "Private document directory created for UID 1000 with mode 0700."
echo "Back them up through the approved encrypted off-host procedure before deployment."
