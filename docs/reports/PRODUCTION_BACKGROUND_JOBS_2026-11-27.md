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
доступно было около 206 MiB, swap отсутствовал; OOM-событий в ядре не найдено.
Production при этом оставался доступным. До следующей полной сборки необходимо
создать контролируемый запас памяти (swap либо увеличение RAM) и повторить
обычный deploy из Coolify.
