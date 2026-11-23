#!/bin/sh

set -eu

if [ ! -f /var/lib/clamav/main.cvd ] \
    && [ ! -f /var/lib/clamav/daily.cvd ] \
    && [ ! -f /var/lib/clamav/daily.cld ]; then
    echo "Updating initial ClamAV database"
    freshclam --foreground --stdout
fi

if [ "${CLAMAV_NO_FRESHCLAMD:-false}" != "true" ]; then
    freshclam \
        --checks="${FRESHCLAM_CHECKS:-1}" \
        --daemon \
        --foreground \
        --stdout \
        --user=clamav &
fi

exec clamd --foreground
