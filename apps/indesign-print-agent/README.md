# TTL HR InDesign Print Agent

Новый JSX-агент для Adobe InDesign на Windows. Он не использует legacy API,
не хранит API-ключ в коде, не получает список сотрудников и не принимает
произвольные скрипты.

## Что требуется

- Adobe InDesign с утверждённым PDF preset `TTL HR ID PDF`;
- Windows `curl.exe` с поддержкой HTTPS и client certificate;
- локальный каталог `C:\ProgramData\TTL-HR-Print` с ACL только для оператора
  печати и администратора безопасности;
- production API из §8.7 ТЗ: `jobs/next` и `jobs/{id}/result`;
- approved `.indd` и manifest с рассчитанным SHA-256.

## Установка

1. Скопировать `agent.config.example.json` в
   `C:\ProgramData\TTL-HR-Print\agent.config.json`.
2. Указать реальные пути к mTLS-сертификату, ключу и корпоративному CA. Эти
   файлы не коммитятся и не размещаются в папке шаблонов.
   Создать рядом `authorization.header` с единственной строкой
   `Authorization: Bearer <выданный агенту токен>` и ограничить ACL теми же
   учётными записями. Токен не хранится в JSX или JSON-конфигурации.
3. Положить approved `.indd` в `templates`, вычислить SHA-256 через
   `certutil -hashfile template.indd SHA256` и заполнить manifest.
4. Создать отдельный слой `TTL HR Dynamic` поверх исходного дизайна. Для
   удостоверения из `ID.indd` используются разные labels русской и таджикской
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
- Reverse proxy обязан удалять входящие `X-TTL-Client-Cert-*` и формировать их
  заново только из проверенного mTLS-соединения; API принимает эти заголовки
  исключительно от IP доверенного proxy.
- При ошибке PDF не выдаётся: в API возвращается `failed` без персональных
  данных в описании ошибки.
- Физическая печать не запускается автоматически; оператор подтверждает её
  после проверки PDF.
