# Production secret files

The production containers never receive secret values through environment
variables. Docker Compose mounts regular files below `/run/secrets`; only the
file paths are visible in `docker inspect`.

## First installation

Run once on the VPS from the checked-out release:

```sh
sudo sh infra/scripts/install-production-secrets.sh
```

The script refuses to overwrite existing files. It creates independent
application and PostgreSQL copies of the database password so every file can
be owned by the UID that reads it and remain mode `0400`.

Before deployment, save these files through the approved encrypted off-host
backup process. Loss of the PII or MFA encryption key makes the corresponding
encrypted data unrecoverable. Never print, paste, commit, or place the values
in a shell command, Compose environment, deployment log, or issue tracker.

## Verification

On the VPS, verify metadata without printing file contents:

```sh
sudo find /srv/ttl-hr/secrets -type f -printf '%u:%g %m %p\n'
docker compose -f infra/compose/production.yml config --quiet
```

Expected owners are UID 70 for the PostgreSQL copy and UID 1000 for application
secrets; every file must have mode `400`. After startup, inspect the containers
and confirm that only variables ending in `_FILE` are present. Secret values
must not appear anywhere in the inspection output.

Rotation is a separate maintenance operation: take a verified backup, define
the data re-encryption or database-password transition, deploy sequentially,
and retain rollback material until the new version is accepted. Do not rerun
the installation script for rotation.
