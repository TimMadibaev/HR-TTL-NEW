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

## Production-кандидат — 21.11.2026

Новый `ttl_hr_prepare_template.jsx` версии `1.2.1` фактически выполнен в Adobe
InDesign `20.1.0.71` на защищённой копии исходника. Получены:

- `ttl-employee-id-production-v1.2.1.indd` — `3 174 400` байт,
  SHA-256 `adc722e446626365df04d330a48c13b4bd1e9501df2ebf3984b94386a59afcfd`;
- `ttl-employee-id-production-v1.2.1-preview.pdf` — `910 118` байт,
  SHA-256 `5a5a7b48fdf1a1cb54708488a721f49ab871cb1f376553a2abcdde961a0d9087`.

Результаты независимой проверки через InDesign COM и `pdfinfo`:

- исходный `ID.indd` не изменился; его SHA-256 остался
  `e12d2f56c56962dde620e8b1582ba706a9daf0dc9cae82478905af8c1e9637ee`;
- одна страница `180 × 60 мм`, bleed `5 мм`, 53 page items и 18 text frames;
- все 16 labels (`ru`/`tg`, включая фото и QR) присутствуют ровно по одному;
- basic preflight пройден: 0 blocking errors; 12 предупреждений относятся к
  пустым динамическим полям production-шаблона и ожидаемы до подстановки данных;
- resource preflight пройден без ошибок и предупреждений;
- preset `TTL HR ID PDF` создан; контрольный PDF имеет одну страницу, PDF 1.6,
  размер с bleed и crop marks `552.236 × 212.079 pt`;
- визуально проверены обе языковые панели, длинные названия подразделений,
  перенос ФИО, даты и два настоящих QR-кода `13 × 13 мм`.

Gate 1–6 выполнены. Gate 7–8 остаются открытыми: требуется реальное локальное
задание `API → claimed → rendering → PDF → operator confirmation`, после чего
генеральный директор утверждает production-кандидат, а администратор
регистрирует его хеш в API и approved manifest.
