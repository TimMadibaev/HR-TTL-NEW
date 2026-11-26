#!/bin/sh

set -eu
docker_bin=${DOCKER_BIN:-docker}

if [ "$(id -u)" -ne 0 ]; then
    echo "Run this check as root on the production VPS." >&2
    exit 1
fi
for command_name in grep stat cmp df awk; do
    if ! command -v "$command_name" >/dev/null 2>&1; then
        echo "Required command is missing: $command_name" >&2
        exit 1
    fi
done

: "${TTL_HR_APP_ORIGIN:?Set TTL_HR_APP_ORIGIN to the public HTTPS origin}"
: "${TTL_HR_TRUSTED_PROXY_IPS:?Set TTL_HR_TRUSTED_PROXY_IPS to literal proxy IPs}"

case "$TTL_HR_APP_ORIGIN" in
    https://*) ;;
    *) echo "TTL_HR_APP_ORIGIN must use HTTPS." >&2; exit 1 ;;
esac
if printf '%s' "$TTL_HR_TRUSTED_PROXY_IPS" | grep -Eq '[[:space:]/]'; then
    echo "TTL_HR_TRUSTED_PROXY_IPS must contain comma-separated literal IPs, not CIDR or whitespace." >&2
    exit 1
fi

check_file() {
    path=$1 owner=$2 min_size=$3 max_size=$4
    if [ ! -f "$path" ] || [ -L "$path" ]; then
        echo "Missing regular secret file: $path" >&2
        exit 1
    fi
    metadata=$(stat -c '%u:%g %a %s' "$path")
    set -- $metadata
    if [ "$1" != "$owner" ] || [ "$2" != "400" ] || [ "$3" -lt "$min_size" ] || [ "$3" -gt "$max_size" ]; then
        echo "Invalid owner, mode, or size for $path" >&2
        exit 1
    fi
    echo "OK $path ($1 mode $2, $3 bytes)"
}

check_file /srv/ttl-hr/secrets/postgres/database_password 70:70 32 256
check_file /srv/ttl-hr/secrets/app/database_password 1000:1000 32 256
check_file /srv/ttl-hr/secrets/app/mfa_encryption_key 1000:1000 40 128
check_file /srv/ttl-hr/secrets/app/pii_encryption_key 1000:1000 40 128
check_file /srv/ttl-hr/secrets/app/csrf_secret 1000:1000 40 128

if ! cmp -s /srv/ttl-hr/secrets/postgres/database_password /srv/ttl-hr/secrets/app/database_password; then
    echo "PostgreSQL and application database password copies differ." >&2
    exit 1
fi

documents=/srv/ttl-hr/private/documents
if [ ! -d "$documents" ] || [ -L "$documents" ] ||
   [ "$(stat -c '%u:%g %a' "$documents")" != "1000:1000 700" ]; then
    echo "Private document directory must be a real directory owned by 1000:1000 with mode 0700." >&2
    exit 1
fi

available_kb=$(df -Pk /srv/ttl-hr | awk 'NR==2 {print $4}')
if [ "$available_kb" -lt 5242880 ]; then
    echo "At least 5 GiB free space is required below /srv/ttl-hr." >&2
    exit 1
fi

if ! command -v "$docker_bin" >/dev/null 2>&1; then
    echo "Docker CLI is not available: $docker_bin" >&2
    exit 1
fi
"$docker_bin" compose -f infra/compose/production.yml config --quiet
echo "Production host gate passed without reading or printing secret values."
