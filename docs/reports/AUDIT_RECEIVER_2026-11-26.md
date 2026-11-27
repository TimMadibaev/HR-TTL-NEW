# Протокол проверки audit receiver — 26.11.2026

## Объём

Проверена reference-реализация отдельного append-only receiver для OPS-05 и совместимость production-отправителя. Production VPS2 и внешние системы не изменялись.

## Результаты

| Проверка | Результат |
|---|---|
| Unit/integration receiver | 3/3 успешно: конкурентная идемпотентность, запреты доступа и подмены |
| TypeScript API | `tsc --noEmit` успешно |
| Audit anchor integration | 1/1 успешно, включая ложный hash и ложную HMAC-подпись |
| Compose validation | `infra/compose/audit-receiver.yml` валиден |
| Docker image | `ttl-hr-audit-receiver:test` собран из `node:22.14.0-bookworm-slim` |
| Runtime isolation | UID/GID `1000:1000`, read-only rootfs, `cap_drop=ALL`, `no-new-privileges=true` |
| Runtime delivery | первый POST — `201`, повтор — `200`, HMAC проверена, квитанция совпала |
| Append-only result | после первого и повторного POST на диске остался ровно один receipt-файл |
| Cleanup | тестовый контейнер и оба тестовых volume удалены |

## Подтверждённые свойства

- Bearer-токен читается только из файла и не включается в URL или Git.
- Принимается только строгий JSON-контракт до 64 КиБ.
- `Idempotency-Key` обязан совпадать с `anchorDate:rootHash`.
- Существующая квитанция не перезаписывается; конфликт получает HTTP 409.
- Исходные байты payload и метаданные защищены HMAC записи.
- Отправитель проверяет SHA-256 и HMAC ответной квитанции до фиксации статуса `delivered`.
- Публичных маршрутов чтения, изменения или удаления квитанций нет.

## Незакрытая внешняя часть

OPS-05 остаётся в статусе 🟡 до размещения receiver в отдельном контуре TTL вне VPS2, включения TLS/мониторинга/host-level защиты файлов, ежедневного запуска в `04:00 Asia/Dushanbe` и сохранения фактических квитанций пробного production-запуска.

## Production-подготовка 27.11.2026

- Coolify production работает в UTC; `04:00 Asia/Dushanbe` соответствует cron
  `0 23 * * *`.
- Имена production-переменных проверены: endpoint и token receiver ещё не
  настроены.
- Создана отключённая контрольная запись расписания UUID
  `ai6ql46oe7cn0kzs925ghinj`; запусков не было.
- Проверка Compose подтвердила: audit token смонтирован только в одноразовый
  `audit-anchor` из `production-operations.yml`, но отсутствует в API.
- Задача оставлена отключённой и явно помечена как ожидающая внешний receiver.
  Выдавать audit token обычному API-контейнеру запрещено; для production нужен
  host timer или отдельный изолированный scheduler-контейнер.
- После изменения настроек публичные `/login` и `/api/v1/health` вернули HTTP
  200, health — `status=ok`.
