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
3. Положить approved `.indd` в `templates`, вычислить SHA-256 через
   `certutil -hashfile template.indd SHA256` и заполнить manifest.
4. Для каждого текстового поля указать Label в InDesign: `ttl.full_name`,
   `ttl.position`, `ttl.department`, `ttl.employee_code`, `ttl.valid_until`,
   `ttl.qr_url`. Для фотографии используется Label `ttl.photo`.
5. Открыть JSX в InDesign и запустить. Один запуск забирает ровно одно
   задание, создаёт PDF, проверяет его сигнатуру и возвращает результат API.

## Ограничения безопасности

- Никаких HTTP, query-string API-ключей, Laragon-путей или employee filters.
- Шаблон выбирается только по локальному approved manifest и хешу из задания.
- Агент передаёт данные только по HTTPS/mTLS и только на API origin.
- При ошибке PDF не выдаётся: в API возвращается `failed` без персональных
  данных в описании ошибки.
- Физическая печать не запускается автоматически; оператор подтверждает её
  после проверки PDF.
