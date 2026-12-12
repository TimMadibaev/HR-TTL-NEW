# TOKENS — токены

Версия 1.0 · 12.12.2026 · Владелец решения: владелец продукта TTL HR (не назначен — уточнить) · Источник фактов: ТЗ TTL_HR_DESIGN_SYSTEM_FOR_CLAUDE.md, приложения А и Б (снимок apps/web/src/app/globals.css). Репозиторий TimMadibaev/HR-TTL-NEW при подготовке **не был доступен**; всё, что не подтверждено приложениями, помечено как «Предлагаемое» или «Не выяснено».

Машиночитаемая версия: `docs/tokens.json` (каждый токен со статусом existing/proposed). CSS: `tokens/*.css`.

## Слои
1. **Базовые** (существующие): `--color-*` (82 цвета + полупрозрачные), `--font-sans/auth/mono`, `--sidebar-width`, `--topbar-height`, `--motion-*`, `--shadow-color-*`.
2. **Базовые предлагаемые**: `--space-1…16`, `--radius-sm/nav/control/card/panel/shell/pill`, `--font-size-*`, `--font-weight-*`, `--line-height-*`, `--shadow-card/floating/dialog/shell/primary`, `--focus-ring-*`, `--control-height-*`, `--ease-standard`.
3. **Семантические** (предлагаемые): `--text-default/body/muted/label/disabled/link`, `--surface-page/card/raised/muted/selected/hover`, `--border-default/input/divider`, `--action-primary(-hover)`, `--focus-ring-color`, `--status-{success|warning|danger|info|sensitive}-{fg|bg|border}`.
4. **Компонентные** (предлагаемые): `--button-*`, `--field-*`, `--card-*`, `--dialog-*`, `--table-*`, `--sidebar-*`, `--tree-indent`, `--badge-radius`, `--calendar-cell-size`. Ссылаются только на семантические.

## Тема
Только светлая (`color-scheme: light`). Тёмная тема не запрашивалась.

## Контраст ключевых пар (расчёт по WCAG)
| Пара | Отношение | Норма |
| --- | --- | --- |
| --color-foreground на --color-surface | 17.9:1 | AA текст |
| --color-text на --color-surface | 10.4:1 | AA |
| --color-subtle-foreground на --color-surface | 4.76:1 | AA (граница) |
| --color-subtle-foreground на --color-background | 4.55:1 | AA (граница — не использовать мельче 12 px) |
| белый на --color-primary | 5.17:1 | AA |
| белый на --color-primary-hover | 6.70:1 | AA |
| --color-primary-hover на --color-primary-subtle | 6.2:1 | AA |
| --color-success-strong на --color-success-subtle | 7.6:1 | AA |
| --color-warning-strong на --color-warning-subtle | 7.0:1 | AA |
| --color-danger-strong на --color-danger-subtle | 5.9:1 | AA |
| --color-disabled на --color-muted | 2.4:1 | только недоступное состояние (исключение WCAG) |
| --color-border-input-soft на белом (граница поля) | 1.5:1 | **ниже 3:1** — см. MIGRATION, вопрос о рамке полей |
| --color-auth-title на --color-auth-panel | ≈ 8:1 | AA |

## Таблица миграции (текущий → целевой → причина → затронутые)
| Текущий | Целевой | Причина | Компоненты |
| --- | --- | --- | --- |
| радиус 12 px литералом | --radius-control | именованная шкала | Button, IconButton, поля |
| ~10 px | --radius-nav | то же | SidebarLink, Tabs, Pagination |
| ~15 px | --radius-card | то же | Card, DataTable, PhotoEditor |
| 26 px | --radius-shell | то же | экран входа |
| тени литералами | --shadow-card/floating/dialog | уровни | Card, меню, диалоги |
| нет | --color-warning-border → --color-warning-accent | рамка warning | Alert, StatusBadge |
| --color-border-input-soft #cbd5e1 | (вопрос) #94a3b8 для рамки полей | контраст 3:1 | все поля |

## Запреты
- Произвольные hex/px в компонентах без записи причины.
- Удаление/переименование существующих токенов без карты миграции (их проверяет `npm run test:design`).
- Новые акцентные цвета, градиенты, стекло, тяжёлые тени.
