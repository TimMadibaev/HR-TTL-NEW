FROM clamav/clamav:1.5.4-debian13-slim

USER root

COPY infra/docker/clamav/non-root-entrypoint.sh /usr/local/bin/ttl-clamav-entrypoint.sh

RUN install -d -o clamav -g clamav -m 775 /run/clamav /run/lock \
    && chown -R clamav:clamav /var/lib/clamav /var/log/clamav \
    && chmod 755 /usr/local/bin/ttl-clamav-entrypoint.sh

USER clamav

ENTRYPOINT ["/usr/local/bin/ttl-clamav-entrypoint.sh"]
