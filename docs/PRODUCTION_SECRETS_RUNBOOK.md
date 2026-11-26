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
# Coolify runs Compose with the repository as its project directory, so its
# deployment uses repository-root build contexts from this dedicated file.
docker compose --project-directory . -f infra/compose/coolify-production.yml config --quiet
TTL_HR_AUDIT_ANCHOR_ENDPOINT=https://audit.example.invalid/v1/audit-anchors \
  docker compose -f infra/compose/production.yml -f infra/compose/production-operations.yml \
  --profile operations config --quiet
```

Полная проверка владельцев, режимов, совпадения двух копий пароля БД,
закрытого каталога документов, свободного места и основного Compose выполняется
без вывода значений:

```sh
sudo env TTL_HR_APP_ORIGIN=https://hr.madibaev.online \
  TTL_HR_TRUSTED_PROXY_IPS=<literal-traefik-ip> \
  sh infra/scripts/check-production-host.sh
```

Expected owners are UID 70 for the PostgreSQL copy and UID 1000 for application
secrets; every file must have mode `400`. After startup, inspect the containers
and confirm that only variables ending in `_FILE` are present. Secret values
must not appear anywhere in the inspection output.

Основной HR-стек не зависит от ещё не подключённого внешнего audit receiver.
Операционный файл `production-operations.yml` добавляется только после установки
выданного receiver-токена и HTTPS endpoint. Это позволяет развернуть приложение
на VPS2, не выдавая локальный контейнер на том же сервере за независимый контур.

Основные кадровые маршруты по умолчанию fail-closed. После успешных миграций,
health-check, проверки входа и прав доступа установите для API
`TTL_HR_CORE_MODULES_ENABLED=true`. Фоновые применения кадровых решений,
повторные антивирусные проверки и формирование уведомлений включаются отдельным
`TTL_HR_BACKGROUND_JOBS_ENABLED=true` только после проверки идемпотентности и
наблюдаемости. Откат любого флага в `false` не удаляет данные и снова закрывает
соответствующее выполнение.

Перед переключением домена откройте приватный терминал API-контейнера и
выполните `pnpm --filter @ttl-hr/api smoke:auth`. Команда скрыто запросит пароль
и свежий TOTP-код администратора, проверит production cookie, сеанс и чтение
основных модулей, не напечатает содержимое HR-данных и завершит созданную сессию.
К переключению разрешено переходить только после `AUTH_SMOKE_OK`.

Rotation is a separate maintenance operation: take a verified backup, define
the data re-encryption or database-password transition, deploy sequentially,
and retain rollback material until the new version is accepted. Do not rerun
the installation script for rotation.
