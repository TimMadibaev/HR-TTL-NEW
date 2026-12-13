# TTL HR InDesign Print Agent

Новый JSX-агент для Adobe InDesign на Windows. Он не использует legacy API,
не хранит API-ключ в коде, не получает список сотрудников и не принимает
произвольные скрипты.

## Что требуется

- Adobe InDesign с утверждённым PDF preset `TTL HR ID PDF`;
- Windows `curl.exe` с поддержкой HTTPS и client certificate;
- локальный каталог `C:\ProgramData\TTL-HR-Print` с ACL только для оператора
  печати и администратора безопасности;
- production API из §8.7 ТЗ: `jobs/next`, `jobs/{id}/rendering` и
  `jobs/{id}/result`;
- approved `.indd` и manifest с рассчитанным SHA-256.
- service account со scope `print.photos.read_once` для одноразового получения
  фото, если сотрудник дал действующее согласие.

## Подготовка нового production-шаблона

`ttl_hr_prepare_template.jsx` создаёт отдельную копию legacy `ID.indd`; исходный
файл никогда не перезаписывается. Скрипт:

- проверяет страницу `180 × 60 мм` и bleed `5 мм`;
- удаляет 15 legacy-placeholder'ов и их печатаемые рамки;
- добавляет слой `TTL HR Dynamic` и 16 уникальных labels контракта;
- переиспользует исходные контейнеры фотографий без печатаемого stroke;
- создаёт QR-контейнеры `13 × 13 мм` внизу обеих языковых панелей;
- создаёт preset `TTL HR ID PDF` на базе `[PDF/X-4:2008]`;
- проверяет тестовые русские и таджикские значения на overset и экспортирует
  контрольный PDF, не сохраняя тестовые персональные данные в `.indd`.

Для интерактивного запуска откройте скрипт в панели Scripts InDesign и выберите
исходный `ID.indd`. Для автоматизированной сборки передайте через
`app.scriptArgs` пути `ttl_source_path`, `ttl_output_path`, `ttl_preview_path`
и, при необходимости, `ttl_result_path`. Существующие выходные файлы скрипт не
перезаписывает.

Сам агент по умолчанию читает
`C:\ProgramData\TTL-HR-Print\agent.config.json`. Для изолированного локального
теста путь можно передать в `app.scriptArgs` как `ttl_config_path`; параметры
`ttl_silent=1` и `ttl_result_path` отключают диалоги и создают краткий журнал
`OK`, `EMPTY` либо `ERROR`. Production-конфигурация при этом не изменяется.

Локальный mTLS-прокси `scripts/local-print-agent-tls-proxy.mjs` предназначен
только для сквозной проверки на `127.0.0.1`. Он принимает лишь маршруты Print
Agent, требует доверенный клиентский сертификат, удаляет входящие служебные
заголовки сертификата и формирует их заново из проверенного TLS-соединения.

## Установка

1. Скопировать `agent.config.example.json` в
   `C:\ProgramData\TTL-HR-Print\agent.config.json`.
2. Установить mTLS-сертификат с закрытым ключом в Windows Certificate Store
   учётной записи оператора. Для штатного Windows `curl.exe` со Schannel
   используйте `client_cert_type: "SCHANNEL"` и ссылку вида
   `CurrentUser\\MY\\<SHA-1 thumbprint>`; отдельный файл ключа не требуется.
   Для curl с OpenSSL допустим `client_cert_type: "PEM"`, путь к сертификату и
   отдельный `client_key_path`. Сертификаты и ключи не коммитятся и не
   размещаются в папке шаблонов.
   `tls_revocation_mode` по умолчанию и в production равен `STRICT`. Значение
   `BEST_EFFORT` разрешено только для локальной проверки или закрытой CA без
   доступного CRL; полное отключение проверки отзыва агент не поддерживает.
   Создать рядом `authorization.header` с единственной строкой
   `Authorization: Bearer <выданный агенту токен>` и ограничить ACL теми же
   учётными записями. Токен не хранится в JSX или JSON-конфигурации.
3. Положить approved `.indd` в `templates`, вычислить SHA-256 через
   `certutil -hashfile template.indd SHA256` и заполнить manifest.
4. Подготовить отдельную production-копию через `ttl_hr_prepare_template.jsx`
   либо вручную создать слой `TTL HR Dynamic`. Для удостоверения из `ID.indd`
   используются разные labels русской и таджикской
   панели: `ttl.ru.employee_code`, `ttl.ru.full_name`, `ttl.ru.department`,
   `ttl.ru.position`, `ttl.ru.issue_date`, `ttl.ru.valid_until` и такие же
   поля с префиксом `ttl.tg`. Для фотографии используются `ttl.ru.photo` и
   `ttl.tg.photo`. Метки `ttl.ru.qr_url` и `ttl.tg.qr_url` ставятся на
   graphic frames: агент сам создаёт внутри них QR-коды same-origin URL.
5. Placeholder'ы старого шаблона (`{{id}}`, `{{last_name}}` и др.) не
   являются интеграционным контрактом: в approved production-копии они
   удаляются либо скрываются под editable динамическим слоем.
6. Открыть JSX в InDesign и запустить. Один запуск забирает ровно одно
   задание, локально проверяет approved шаблон, запрашивает у API финальное
   разрешение на рендеринг, создаёт PDF, проверяет его сигнатуру и возвращает
   результат API. Временная копия шаблона, фото, JSON и PDF удаляются после
   завершения попытки; исходный approved шаблон не изменяется.

## Ограничения безопасности

- Никаких HTTP, query-string API-ключей, Laragon-путей или employee filters.
- Шаблон выбирается только по локальному approved manifest и хешу из задания.
- Агент передаёт данные только по HTTPS/mTLS и только на API origin.
- Фото приходит только по одноразовому десятиминутному header-токену задания;
  секрет не входит в URL. Файл сверяется по SHA-256 и удаляется вместе с
  временным каталогом после попытки.
- Reverse proxy обязан удалять входящие `X-TTL-Client-Cert-*` и формировать их
  заново только из проверенного mTLS-соединения; API принимает эти заголовки
  исключительно от IP доверенного proxy.
- При ошибке PDF не выдаётся: в API возвращается `failed` без персональных
  данных в описании ошибки.
- Физическая печать не запускается автоматически; оператор подтверждает её
  после проверки PDF.
