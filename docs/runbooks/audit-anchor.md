# Суточное закрепление цепочки аудита

## Что уже реализовано

Команда `anchor:audit` полностью пересчитывает глобальную SHA-256 цепочку десяти журналов аудита. В production она дополнительно сверяет каждую исходную запись с защищённой копией в индексе цепочки и останавливается при удалении или изменении. При успехе команда отправляет только дату, корневой хеш, количество записей и десять контрольных ссылок — без содержимого кадровых событий.

Отдельный сервис `apps/audit-receiver` принимает слепок, проверяет его строгую схему и ключ идемпотентности, а затем сохраняет исходные байты в отдельный content-addressed JSON-файл. Сервис никогда не изменяет существующий файл и не предоставляет API чтения или удаления. Повтор того же запроса возвращает исходную квитанцию; другой payload с тем же ключом получает `409 idempotency_conflict`. HMAC защищает и запись на диске, и ответную квитанцию.

Квитанция имеет формат:

```json
{
  "receiptId": "ttl-audit-unique-id",
  "receivedAt": "2026-11-26T04:00:01.000Z",
  "payloadSha256": "64 lowercase hex characters",
  "receiptSignature": "64 lowercase HMAC-SHA256 characters"
}
```

Отправитель обязан проверить SHA-256 принятого тела и HMAC всех трёх полей квитанции. Токен передаётся только в `Authorization: Bearer`, никогда в URL, Git или журналы.

## Граница безопасности

Receiver необходимо развернуть на отдельном сервере или в отдельном контуре TTL, не на production VPS2 с HR-системой. Внешний reverse proxy завершает TLS и передаёт запрос на `127.0.0.1:43100`; сам порт receiver нельзя публиковать в Интернет. Доступ администратора HR-VPS к каталогу квитанций запрещён.

Реализация append-only на уровне приложения означает «создать один раз, не перезаписывать и не удалять». Для защиты от администратора внешнего сервера владелец инфраструктуры дополнительно включает независимые read-only snapshots либо блокировку готовых файлов средствами файловой системы. Эта внешняя мера и фактическое размещение вне VPS являются обязательной частью закрытия OPS-05.

## Развёртывание receiver на отдельном сервере

1. Сгенерировать отдельный случайный токен не короче 32 байт и передать его на оба сервера защищённым каналом. Значение не выводить в терминальный журнал и не отправлять в чат.
2. На внешнем сервере клонировать утверждённый commit и выполнить:

   ```sh
   sudo infra/scripts/install-audit-receiver.sh /protected/path/receiver-token
   docker compose -f infra/compose/audit-receiver.yml up -d --build
   docker compose -f infra/compose/audit-receiver.yml ps
   ```

3. Настроить HTTPS reverse proxy на loopback-порт `43100`. Публичным должен быть только конкретный путь `POST /v1/audit-anchors`; `/health` оставить доступным лишь локальному мониторингу.
4. Проверить контейнер: пользователь `1000:1000`, read-only root filesystem, `cap_drop: ALL`, `no-new-privileges`, один bind mount `/srv/ttl-audit-receiver/receipts` на запись и один secret-файл только для чтения.
5. Сохранить вне HR-сервера резервную копию каталога квитанций и включить оповещение при любом `5xx`, `401`, `409`, перезапуске контейнера или провале healthcheck.

## Подключение production HR

1. На VPS2 установить копию того же токена без вывода значения:

   ```sh
   sudo infra/scripts/install-audit-anchor-token.sh /protected/path/receiver-token
   ```

   Результат хранится в `/srv/ttl-hr/secrets/app/audit_anchor_token`, владелец `1000:1000`, режим `0400`.

2. Задать `TTL_HR_AUDIT_ANCHOR_ENDPOINT=https://<external-receiver>/v1/audit-anchors` в защищённых переменных deployment-платформы.
3. Выполнить пробный запуск из каталога production Compose:

   ```sh
   docker compose -f infra/compose/production.yml -f infra/compose/production-operations.yml \
     --profile operations run --rm audit-anchor
   ```

4. Убедиться, что `audit_anchor_deliveries.status='delivered'`, `receipt_id` заполнен, а на внешнем сервере появился ровно один новый JSON-файл. Повторить команду и убедиться, что новая запись не создаётся и возвращается та же квитанция.
5. Провести отрицательные проверки в изолированном тестовом контуре: неверный токен даёт `401`, тот же ключ с другим телом — `409`, неверная HMAC-подпись переводит доставку в `failed` с `anchor_receipt_signature_mismatch` и создаёт критический инцидент.

## Ежедневный запуск

Запускать production-команду ежедневно в `04:00 Asia/Dushanbe` (`23:00 UTC`
на сервере Coolify). Повтор за ту же дату идемпотентен; локальная попытка и
внешняя квитанция сохраняются независимо.

Обычный API-контейнер намеренно не получает `AUDIT_ANCHOR_TOKEN_FILE`.
Нельзя добавлять этот секрет в долгоживущий API только ради Coolify Scheduled
Tasks. Допустимы два варианта:

1. host-level systemd timer запускает одноразовый сервис `audit-anchor` из
   `production-operations.yml`;
2. отдельный изолированный scheduler-контейнер получает только DB secret и
   audit token, не публикует порты и запускает тот же one-shot процесс.

В Coolify создана отключённая контрольная запись расписания
`DISABLED — audit anchor pending external receiver`, UUID
`ai6ql46oe7cn0kzs925ghinj`, cron `0 23 * * *`. Её нельзя включать в текущем
API-контейнере: без внешнего endpoint/token она завершится fail-closed, а выдача
токена API нарушит изоляцию. После выбора одного из двух вариантов выше запись
следует удалить либо заменить фактическим изолированным scheduler.

При нарушении цепочки создаётся критический инцидент `audit-chain-integrity`. При недоступности внешнего контура, ложной подписи или неверной квитанции создаётся `audit-anchor-delivery`. До расследования нельзя удалять или исправлять записи цепочки вручную. После восстановления следующий успешный запуск автоматически закрывает инцидент доставки.

## Проверки реализации

```sh
node --test apps/audit-receiver/receiver.test.mjs
pnpm --filter @ttl-hr/api build
node --test --test-concurrency=1 apps/api/dist/audit/audit-chain.integration.test.js
docker compose -f infra/compose/audit-receiver.yml config --quiet
```

Локальный протокол reference-реализации: [`../reports/AUDIT_RECEIVER_2026-11-26.md`](../reports/AUDIT_RECEIVER_2026-11-26.md). Он не заменяет акт фактического внешнего развёртывания.
