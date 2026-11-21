# Проверка исходного шаблона удостоверения — 20.11.2026

## Проверенный источник

- Файл: `C:\Users\Admin\Desktop\ID.indd`.
- SHA-256: `e12d2f56c56962dde620e8b1582ba706a9daf0dc9cae82478905af8c1e9637ee`.
- Рабочая копия проверена в Adobe InDesign `20.1.0.71`; хеш копии совпал с оригиналом.
- Оригинал не изменялся и не добавлялся в Git.

## Результат технической проверки

- Одна страница размером `180 × 60 мм`.
- Bleed: `5 мм`.
- Левая панель предназначена для русского языка, правая — для таджикского.
- В документе 43 page items.
- Basic preflight: блокирующих ошибок overset нет.
- Resource preflight: блокирующих ошибок и предупреждений нет.
- Шрифты `Montserrat Medium` и `Montserrat SemiBold` установлены.
- Связанные ресурсы `сетка.jpg`, `Logo_color_new_BrandBook.ai`, `signature.psd`,
  `Книга1.txt` и `Stamp.eps` доступны; повторения относятся к двум языковым панелям.
- RGB-профиль: `Adobe RGB (1998)`.
- CMYK-профиль: `U.S. Web Coated (SWOP) v2`.

## Почему исходник ещё не является production-шаблоном

- COM-инспекция не обнаружила text frames и постоянные labels контракта `ttl.*`.
- В макете остаются legacy-placeholder'ы `{{id}}`, `{{last_name}}`,
  `{{first_name}}`, `{{department}}`, `{{position}}` и даты.
- Отсутствуют два именованных graphic frame для QR-кодов публичной проверки.
- В установленном InDesign нет утверждённого preset `TTL HR ID PDF`. Доступны
  стандартные presets и локальный `My_prepress`, но ни один из них автоматически
  не считается утверждённым production-профилем.

## Gate для утверждения версии `ttl-employee-id-v1`

1. Создать отдельную копию, не меняя `ID.indd`.
2. Создать слой `TTL HR Dynamic` и добавить все labels из
   `apps/indesign-print-agent/templates/manifest.example.json`.
3. Для `ttl.ru.qr_url` и `ttl.tg.qr_url` использовать graphic frames: агент
   создаёт внутри них QR-коды, URL текстом на карту не выводится.
4. Убрать или закрыть legacy-placeholder'ы, сохранив исходный дизайн.
5. Утвердить точное расположение QR-кодов и фотографий на обеих панелях.
6. Создать и утвердить PDF preset `TTL HR ID PDF` с требованиями типографии.
7. Прогнать реальный тест: API job → `claimed` → `rendering` → PDF → визуальная
   проверка → operator confirmation.
8. Только после этого вычислить новый SHA-256, зарегистрировать шаблон в API и
   отметить его `approved` в локальном manifest.
