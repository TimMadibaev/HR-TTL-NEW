# MASTER — дизайн-система TTL HR

Версия 1.0 · 12.12.2026 · Владелец решения: владелец продукта TTL HR (не назначен — уточнить) · Источник фактов: ТЗ TTL_HR_DESIGN_SYSTEM_FOR_CLAUDE.md, приложения А и Б (снимок apps/web/src/app/globals.css). Репозиторий TimMadibaev/HR-TTL-NEW при подготовке **не был доступен**; всё, что не подтверждено приложениями, помечено как «Предлагаемое» или «Не выяснено».

## 0. Решения на утверждение и неопределённости

| # | Вопрос | Безопасное значение по умолчанию | Статус |
| --- | --- | --- | --- |
| 1 | Доступ к репозиторию для сверки компонентов, классов и брейкпоинтов модулей (430–1150 px) | Использованы только приложения А/Б | Не выяснено |
| 2 | Шкала отступов 0/4/8/12/16/20/24/32/40/48/64 | Только для новых компонентов | Предлагаемое |
| 3 | Шкала радиусов 8/10/12/15/18/26/999 и имена --radius-* | Совпадает с наблюдаемыми значениями | Предлагаемое |
| 4 | Уровни теней --shadow-card/floating/dialog | Собраны из существующих --shadow-color-* | Предлагаемое |
| 5 | Размер compact для кнопок 36 px и пагинации 40 px | Только плотные таблицы/фильтры | Предлагаемое, требует решения (ниже 44 px) |
| 6 | Цвет рамки для warning (в коде нет --color-warning-border) | --color-warning-accent | Предлагаемое |
| 7 | Toast: позиция и время автоскрытия | Справа снизу, 5 с, ошибки не скрываются | Не выяснено |
| 8 | Заголовки групп навигации (текст, регистр) | «Администрирование», обычный регистр | Не выяснено |
| 9 | Шрифтовые файлы Fira Sans в репозитории | Подключено с Google Fonts | Не выяснено |
| 10 | Логотип организации | Текстовый знак «ТТЛ» (fallback) | Нужен файл из профиля организации |
| 11 | Фокус по умолчанию в подтверждении удаления | На «Отмена» | Предлагаемое |

## 1. Принципы
1. Рабочий инструмент: плотность, ясная иерархия, предсказуемые действия.
2. Один источник данных: справочники HR, без дублирования текстов.
3. Сначала смысл действия: черновик ≠ на согласовании ≠ утверждён ≠ применён.
4. Доступность по умолчанию (WCAG 2.2 AA).
5. Адаптивность без потери функций (320–1440+).
6. Стабильная геометрия: scrollbar-gutter: stable, без сдвигов при диалогах и вкладках.
7. Бренд из настроек: логотип без эффектов.

## 2. Структура системы
- `styles.css` — точка входа (только @import).
- `tokens/` — colors, typography, spacing, effects (существующие + предлагаемые), semantic (предлагаемые семантический и компонентный слои), base, fonts.
- `components/` — 59 React-компонентов в 8 группах + `ttl.css`.
- `guidelines/` — карточки основ.
- `ui_kits/web/` — кликабельная реконструкция рабочего пространства.
- `docs/` — этот комплект документов.

## 3. Карта применения по маршрутам
| Маршрут | Шаблон (PATTERNS) | Ключевые компоненты |
| --- | --- | --- |
| /login | 1 Авторизация | TextInput (52 px), Button (auth), OrganizationLogo |
| /dashboard | — сводки | PageHeader, MetricCard, Alert, Card, BirthdayItem |
| /structure | 4 Структура | OrgTree, TreeNode, DragHandle, Dialog + SearchableSelect, Toast |
| /staffing | 6 Штатное расписание | Tabs, FilterBar, StaffingUnitRow, VacancyItem, Dialog |
| /employees | 2 Реестр | FilterBar, DataTable, StatusBadge, Pagination, EmployeeRow/Card |
| /employees/:id | 3 Карточка | BackLink, ProfileHeader, PhotoEditor, Tabs, DefinitionList, DocumentRow, FileUpload |
| /birthdays | 9 Дни рождения | BirthdayCalendar, BirthdayItem, Tabs (pill) |
| /notifications | 2 Реестр (лента) | CountBadge, Alert, EmptyState |
| /approvals | 7 Согласование | Tabs, ApprovalCard, ApprovalTimeline, ConfirmDialog + Textarea |
| /reports | 2 Реестр | FilterBar, DataTable, SplitButton (экспорт) |
| /imports | мастер | FileUpload, ProgressBar, ValidationSummary, Alert |
| /print-jobs | 2 Реестр | DataTable, ProgressBar, StatusBadge |
| /dictionaries | 5 Справочник | Tabs, DataTable, TextInput RU/TG, ConfirmDialog |
| /users, /users?tab=access | 8 Пользователи | Tabs, DataTable, Switch (2FA), MultiSelect (роли) |
| /operations, /break-glass | 10 Служебные | Alert (danger), ConfirmDialog, EmptyState |

## 4. Спорные решения
- Административные пункты навигации — отдельная группа, мельче (40 px / 13 px). Требует подтверждения, что это не ухудшает поиск для администраторов.
- Вкладки: активная — фон --color-primary-subtle + линия 2 px (объединяет «мягкую подсветку» из ТЗ и привычный индикатор).

## 5. Документы
TOKENS.md + tokens.json · TYPOGRAPHY.md · COMPONENTS.md · PATTERNS.md · CONTENT.md · ACCESSIBILITY.md · MIGRATION.md. Figma-библиотека **не создавалась** (нет доступа) — COMPONENTS.md служит Figma-ready спецификацией.
