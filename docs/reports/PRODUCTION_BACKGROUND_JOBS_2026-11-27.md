# Протокол включения production background jobs — 27.11.2026

## Объём

На production-контуре `hr.madibaev.online` включены фоновые задачи API и
отдельный worker. Использован уже принятый production-образ commit
`a138d0e3f494ad14ab3371bb651e3d7e94d03ef5`; прикладной код и схема БД не
изменялись.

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
| Production-контейнеры | PostgreSQL, Redis, ClamAV, API, worker и web — `healthy` |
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

Повторный deploy не завершился из-за отдельного сбоя Docker 29.9.3/BuildKit:
`session healthcheck failed fatally: only one connection allowed`. Зависшая
сборка отменена без изменения работающего release. Перед следующим полным
deploy нужен контролируемый restart Docker daemon и повторная проверка всех
контейнеров VPS2.
