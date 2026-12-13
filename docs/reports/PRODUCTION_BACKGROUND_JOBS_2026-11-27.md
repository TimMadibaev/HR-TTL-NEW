# Протокол включения production background jobs — 27.11.2026

## Объём

На production-контуре `hr.madibaev.online` включены фоновые задачи API и
отдельный worker. Первичное включение выполнено на production-образе commit
`a138d0e3f494ad14ab3371bb651e3d7e94d03ef5`; после восстановления Docker
штатный deploy успешно перевёл контур на commit
`cac1788825cd4ee73403c4ee816e8d18b8731d00`. Прикладной код и схема БД в этих
двух эксплуатационных изменениях не менялись.

## Применение настройки

- В Coolify сохранено `TTL_HR_BACKGROUND_JOBS_ENABLED=true`.
- API и worker точечно пересозданы из существующего образа без сборки и без
  перезапуска PostgreSQL, Redis и web.
- Перед синхронизацией сохранена локальная резервная копия generated `.env` на
  VPS2.
- Runtime-проверка `docker inspect` подтвердила значение `true` отдельно в API
  и worker.

## Результаты

| Проверка | Результат |
|---|---|
| Production-контейнеры | PostgreSQL, Redis, ClamAV, API, worker и web — `healthy` до и после deploy |
| Публичный login | HTTP 200 |
| Публичный health endpoint | HTTP 200, `status=ok` |
| Worker heartbeat | `ready`, возраст 1 с |
| Redis из worker | `redis_ok=true` |
| Worker concurrency | 2 |
| Operational incidents | 0 |
| Outbox messages | 0 |
| Employee export jobs | 0 |

## Эксплуатационное замечание

Полная повторная сборка в Coolify была остановлена после отсутствия прогресса
BuildKit. Во время диагностики VPS2 использовал около 7,5 из 7,7 GiB RAM,
доступно было около 206 MiB, swap отсутствовал. Расширенный аудит ядра обнаружил
OOM 27.11.2026 в 10:39:25: процесс `clamd` был завершён, после чего контейнер
ClamAV автоматически восстановился и вернулся в `healthy`.

На VPS2 создан `/swapfile` размером 4 GiB с mode `0600`, добавлена запись в
`/etc/fstab`, выполнен `systemctl daemon-reload`; unit `swapfile.swap` имеет
`ActiveState=active`. Исходный `fstab` сохранён в
`/etc/fstab.pre-hr-swap-20261127T104945`. Во время повторной сборки swap принял
до 1,6 GiB, новых OOM-событий не возникло, а все production-контейнеры и
публичные проверки оставались healthy/HTTP 200.

Повторный deploy сначала не завершился из-за отдельного сбоя Docker
29.9.3/BuildKit: `session healthcheck failed fatally: only one connection
allowed`. Зависшая сборка была отменена без изменения работающего release.

## Восстановление Docker и итоговый deploy

- 27.11.2026 выполнен контролируемый restart только Docker daemon; VPS2 не
  перезагружался.
- После restart: Docker `active`, 39 контейнеров запущены, `unhealthy=0`,
  `starting=0`; все контейнеры Coolify, HR и почтового контура восстановились.
- Swap активен, после restart использовалось около 16 MiB; новых OOM-событий
  не зарегистрировано.
- Зависшие процессы Buildx исчезли; новые ошибки `only one connection allowed`
  и `session healthcheck failed fatally` не появились.
- Deployment `j8ke1626dkax5gggnugtb4tj` commit
  `cac1788825cd4ee73403c4ee816e8d18b8731d00` завершился со статусом
  `finished`.
- Coolify сообщает `running:healthy`; production-переменная
  `TTL_HR_BACKGROUND_JOBS_ENABLED=true` сохранена.
- После deploy публичные `/login` и `/api/v1/health` вернули HTTP 200;
  health-ответ — `status=ok`.
- Финальный runtime gate подтвердил 39 запущенных контейнеров,
  `unhealthy=0`, `starting=0`; все шесть HR-контейнеров имеют статус `healthy`.
- В runtime API и worker установлено
  `TTL_HR_BACKGROUND_JOBS_ENABLED=true`.
- Монтирования `/run/secrets/*` в API доступны только для чтения, а
  `/data/documents` остаётся доступным для записи; предупреждения Docker
  Compose на этапе создания не повлияли на фактические secret mounts.
