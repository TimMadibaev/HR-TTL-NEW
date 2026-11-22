# UI/UX и accessibility-аудит TTL HR — 22.11.2026

Проверка выполнена на локальном production build в Docker. Production/VPS и
реальные кадровые данные не использовались.

## Объём проверки

- 12 статических web-маршрутов: `/login`, `/dashboard`, `/structure`,
  `/staffing`, `/employees`, `/employees/new`, `/notifications`, `/approvals`,
  `/reports`, `/print-jobs`, `/access`, `/operations`;
- 4 ширины viewport: 360, 768, 1024 и 1440 CSS px;
- итого 48 комбинаций «маршрут × viewport»;
- axe-core 4.14 с правилами WCAG 2 A/AA, WCAG 2.1 A/AA и WCAG 2.2 AA;
- проверка горизонтального переполнения, ошибок browser console, уникального
  `h1`, языка документа и доступных имён кнопок;
- клавиатурная последовательность входа, skip-link и видимый focus;
- `prefers-reduced-motion: reduce`;
- ручная проверка desktop/mobile снимков ключевых экранов.

## Результат

| Gate | Результат |
|---|---:|
| Axe violations | 0 |
| Горизонтальные переполнения | 0 |
| Ошибки browser console | 0 |
| Кнопки без доступного имени | 0 |
| Viewport-проверки | 48/48 |
| Reduced motion | пройден |
| Keyboard/skip-link/focus | пройден |

В ходе проверки исправлены:

1. недостаточный контраст подписи выбранного узла структуры;
2. недостаточный контраст служебной подписи операционного контроля;
3. недостаточный контраст метаданных и сообщения об ошибке экспорта;
4. недопустимый `aria-label` на skeleton дашборда — заменён на корректный
   `role="status"` с screen-reader текстом;
5. отсутствующие визуальные подсказки (`title`) у icon-only controls;
6. HTTP 500 списка экспортов для legacy-заданий с пустым JSON-фильтром —
   API теперь безопасно трактует отсутствующий `employeeStatus` как `all`,
   сценарий закреплён интеграционным тестом.

## Что остаётся отдельным gate

- динамические страницы `/employees/[id]` и `/approvals/[id]` будут включены в
  изолированный Playwright E2E-контур с синтетическими fixture;
- отдельный regression test полного набора таджикских глифов Fira Sans;
- автоматический lint, запрещающий произвольные значения вне design tokens.
