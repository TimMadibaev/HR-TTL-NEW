# COMPONENTS — спецификация компонентов TTL HR

Версия 1.0 · 12.12.2026 · Владелец решения: владелец продукта TTL HR (уточнить) · Источник фактов: ТЗ TTL_HR_DESIGN_SYSTEM_FOR_CLAUDE.md (приложения А и Б). Исходный код apps/web/src **не был доступен** — ссылки на файлы, кроме globals.css, workspace-navigation.tsx и organization-brand.tsx, не проверены.

Статусы: **существует** — подтверждено ТЗ/снимком CSS; **расширить** — нужны недостающие состояния; **создать** — в коде не подтверждён.
Файлы: `components/<группа>/<Имя>.jsx`, `.d.ts`, `.prompt.md`; классы — `components/ttl.css` (префикс `ttl-`). Figma-ready именование: `<Группа>/<Имя>/<variant>/<state>`.

Общие состояния: default · hover · focus-visible (контур 3 px, смещение 3 px, --color-primary-hover) · active · disabled · loading · error · success. Минимальная цель 44×44 px; исключения отмечены у компонента.

## Действия

### Button

Кнопка действия TTL HR: одно преимущественное (primary) действие в контексте, остальные — secondary/tertiary/link; danger — для необратимых операций.

```jsx
<Button icon="fa-solid fa-paper-plane">Отправить на согласование</Button>
<Button variant="secondary">Отменить</Button>
<Button variant="danger" loading>Удаляем…</Button>
```

**Статус:** существует — расширить. Источник: apps/web/src/app/globals.css (основная min-height 48 px, вторичная 44 px, радиус 12 px).

- Варианты: primary, secondary, tertiary, danger, danger-secondary, link. Размеры: default, compact (36 px — предлагаемое, только таблицы/фильтры).
- Состояния: default, hover (primary → --color-primary-hover + усиленная тень), focus-visible (контур 3 px, смещение 3 px), disabled (серый фон, cursor not-allowed), loading (спиннер, aria-busy, клик блокируется).
- Клавиатура: Enter/Space. Порядок Tab — по DOM.
- Текст: глагол + результат. Запрещено: «ОК», «Понятно», «Да» для значимых последствий.
- Запреты: два primary в одном контексте; цвет danger для обычной отмены; тень на secondary.

<details><summary>Props</summary>

```ts
import * as React from 'react';
/**
 * Кнопка действия. Подпись выражает результат («Сохранить», «Отправить на согласование»).
 * @startingPoint section="Действия" subtitle="Кнопки primary / secondary / danger" viewport="700x260"
 */
export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /** primary — 48px, одно на контекст; secondary — 44px; tertiary/link — без фона */
  variant?: 'primary' | 'secondary' | 'tertiary' | 'danger' | 'danger-secondary' | 'link';
  /** compact — 36px, только в плотных таблицах и панелях фильтров */
  size?: 'default' | 'compact';
  /** Блокирует повторный клик и показывает спиннер */
  loading?: boolean;
  disabled?: boolean;
  /** Класс Font Awesome, напр. "fa-solid fa-plus" */
  icon?: string;
  iconRight?: string;
  block?: boolean;
  type?: 'button' | 'submit' | 'reset';
  children: React.ReactNode;
}
export function Button(props: ButtonProps): JSX.Element;
```
</details>

### IconButton

Кнопка-иконка 44×44 для действий строки, панели и закрытия; всегда имеет доступное имя (label) и подсказку.

```jsx
<IconButton icon="fa-regular fa-bell" label="Уведомления" dot />
<IconButton icon="fa-solid fa-pen" label="Изменить фото" variant="ghost" />
```

**Статус:** существует (globals.css: 44×44 px, радиус 12 px).

- Варианты: default (с рамкой), ghost, primary, danger (красный только на hover). compact 36 px — только внутри полей и строк дерева.
- Доступность: aria-label обязателен; title дублирует подпись. Иконка не единственный носитель статуса.
- Запреты: icon-only для главного действия страницы.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Класс Font Awesome */
  icon: string;
  /** Доступное имя и всплывающая подсказка. Обязательно. */
  label: string;
  variant?: 'default' | 'ghost' | 'primary' | 'danger';
  size?: 'default' | 'compact';
  /** Красная точка — есть непрочитанное */
  dot?: boolean;
}
export function IconButton(props: IconButtonProps): JSX.Element;
```
</details>

### OverflowMenu

Меню «⋯» для действий строки или карточки, когда их больше двух.

```jsx
<OverflowMenu label="Действия: Рахимов Ф." items={[{ label: 'Открыть карточку', icon: 'fa-regular fa-id-card' }, { separator: true }, { label: 'Уволить', icon: 'fa-solid fa-user-slash', danger: true }]} />
```

**Статус:** создать.

- Опасные пункты — последними, после разделителя, красные.
- label должен включать объект действия, чтобы скринридер различал строки.

<details><summary>Props</summary>

```ts
import { MenuItem } from '../overlay/DropdownMenu';
export interface OverflowMenuProps {
  items: MenuItem[];
  /** Доступное имя триггера, напр. «Действия: Каримова Н.» */
  label?: string;
  compact?: boolean;
  align?: 'left' | 'right';
}
export function OverflowMenu(props: OverflowMenuProps): JSX.Element;
```
</details>

### SplitButton

Основное действие с выпадающим списком родственных действий (например, «Экспорт в Excel» + другие форматы).

```jsx
<SplitButton icon="fa-solid fa-file-excel" items={[{ label: 'Экспорт в CSV', icon: 'fa-solid fa-file-csv' }]}>Экспорт в Excel</SplitButton>
```

**Статус:** создать (в коде не подтверждён).

- Клавиатура: Tab на каждую часть; меню — стрелки ↑/↓, Escape закрывает.
- Запреты: прятать в меню обязательное действие; более 6 пунктов.

<details><summary>Props</summary>

```ts
import * as React from 'react';
import { MenuItem } from '../overlay/DropdownMenu';
export interface SplitButtonProps {
  children: React.ReactNode;
  icon?: string;
  onClick?: () => void;
  items: MenuItem[];
  menuLabel?: string;
  disabled?: boolean;
  loading?: boolean;
}
export function SplitButton(props: SplitButtonProps): JSX.Element;
```
</details>

## Поля

### Checkbox

Флажок для независимых опций и согласий; поддерживает неопределённое состояние для «выбрать все».

```jsx
<Checkbox label="Согласие на публикацию фото" hint="Фото будет видно в разделе «Дни рождения»" defaultChecked />
```

**Статус:** расширить. Нативный input 18 px, accent-color --color-primary; кликабельная строка не ниже 44 px.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: React.ReactNode;
  hint?: React.ReactNode;
  indeterminate?: boolean;
}
export function Checkbox(props: CheckboxProps): JSX.Element;
```
</details>

### Field

Обёртка поля формы: label сверху, подсказка и ошибка под полем. Используется всеми полями ввода; для собственных контролов.

```jsx
<Field id="tab" label="Табельный номер" hint="Шесть цифр" required><input id="tab" className="ttl-input" /></Field>
```

**Статус:** расширить. Метка 13 px / 600, --color-text-label; подсказка 12 px; ошибка 12 px / 500, --color-danger-strong с иконкой.

- Подсказка не заменяет label. Ошибка появляется рядом с полем, введённое значение сохраняется.
- Обязательность: звёздочка + aria-required на контроле.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface FieldProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  /** Что произошло и как исправить */
  error?: React.ReactNode;
  required?: boolean;
  /** id контрола — связывает label, hint (id-hint) и error (id-error) */
  id?: string;
  children: React.ReactNode;
  className?: string;
}
export function Field(props: FieldProps): JSX.Element;
```
</details>

### FileUpload

Загрузка файлов перетаскиванием или выбором: документы сотрудника, фото, файл импорта.

```jsx
<FileUpload label="Документы" accept=".pdf,.docx,.jpg" multiple onFiles={upload} />
```

**Статус:** расширить. Пунктирная рамка 1.5 px, радиус 15 px, фон --color-surface-blue; dragover — primary.

- Клавиатура: Enter/Space открывают системный диалог.
- Ошибка файла: что не так (формат/размер) и что сделать.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface FileUploadProps {
  label?: React.ReactNode;
  hint?: string;
  accept?: string;
  multiple?: boolean;
  error?: React.ReactNode;
  onFiles?: (files: File[]) => void;
  title?: string;
  id?: string;
}
export function FileUpload(props: FileUploadProps): JSX.Element;
```
</details>

### MultiSelect

Множественный выбор с поиском и чипами (роли, подразделения в фильтре, получатели уведомления).

```jsx
<MultiSelect label="Роли" value={roles} onChange={setRoles} options={[{ value: 'hr', label: 'Кадровый специалист' }, { value: 'head', label: 'Руководитель подразделения' }]} />
```

**Статус:** создать.

- Чип: --color-primary-subtle, рамка --color-primary-border, крестик с доступным именем «Убрать …».
- Backspace в пустом поле удаляет последний выбор.

<details><summary>Props</summary>

```ts
import * as React from 'react';
import { ComboOption } from './SearchableSelect';
export interface MultiSelectProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  id?: string;
  options: ComboOption[];
  value: string[];
  onChange?: (value: string[]) => void;
  placeholder?: string;
  emptyText?: string;
}
export function MultiSelect(props: MultiSelectProps): JSX.Element;
```
</details>

### RadioGroup

Группа переключателей для одного выбора из 2–5 взаимоисключающих вариантов, с legend.

```jsx
<RadioGroup legend="Язык названия" inline defaultValue="ru" options={[{ value: 'ru', label: 'Русский' }, { value: 'tg', label: 'Тоҷикӣ' }]} />
```

**Статус:** создать. Клавиатура: стрелки внутри группы (нативно).

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface RadioOption { value: string; label: React.ReactNode; hint?: React.ReactNode; disabled?: boolean; }
export interface RadioGroupProps {
  legend?: React.ReactNode;
  name?: string;
  options: RadioOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  error?: React.ReactNode;
  required?: boolean;
  inline?: boolean;
}
export function RadioGroup(props: RadioGroupProps): JSX.Element;
```
</details>

### SearchableSelect

Выбор из длинного справочника с поиском (отделы, должности, города); показывает путь до узла иерархии и количество.

```jsx
<SearchableSelect label="Должность" value={v} onChange={setV} options={[{ value: 'eng', label: 'Инженер связи', path: 'Технический департамент › Отдел сетей', meta: '4 ед.' }]} />
```

**Статус:** расширить (поиск в справочниках — требование ТЗ, реализация не проверена).

- Дублированное наименование должности — одна позиция со связанным количеством штатных единиц (meta).
- Клавиатура: ↓/↑ — выбор, Enter — подтвердить, Escape — закрыть. Роль combobox + listbox.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface ComboOption {
  value: string;
  label: string;
  /** Путь в иерархии: «Департамент ИТ › Отдел сетей» */
  path?: string;
  /** Справа: «3 ед.» — связанное количество штатных единиц */
  meta?: string;
}
export interface SearchableSelectProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  id?: string;
  options: ComboOption[];
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
}
export function SearchableSelect(props: SearchableSelectProps): JSX.Element;
```
</details>

### Select

Нативный выпадающий список для коротких справочников (до ~15 пунктов) из утверждённого источника.

```jsx
<Select label="Семейное положение" options={['Женат / замужем', 'Холост / не замужем', 'Разведён(а)']} />
```

**Статус:** существует — нормализовать.

- Опции сортируются по алфавиту выбранного языка, при равенстве — стабильный вторичный ключ.
- Запрещено: пустой select с единственным фиктивным пунктом. Для длинных списков — SearchableSelect.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface SelectOption { value: string; label: string; disabled?: boolean; }
export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  /** Реальные опции справочника. Пустой список — показывайте причину, а не фиктивный пункт. */
  options: Array<SelectOption | string>;
  placeholder?: string;
}
export function Select(props: SelectProps): JSX.Element;
```
</details>

### Switch

Переключатель немедленно применяемой настройки (включить 2FA, показывать уволенных).

```jsx
<Switch label="Показывать уволенных" checked={v} onChange={setV} />
```

**Статус:** создать.

- Только для мгновенного эффекта. Если изменение требует «Сохранить» или согласования — Checkbox.
- Трек 40×24, вкл — --color-primary; строка 44 px.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface SwitchProps {
  label: React.ReactNode;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
}
export function Switch(props: SwitchProps): JSX.Element;
```
</details>

### TextInput

Однострочное поле: text, email, password (с показом), number, date, search; с иконкой, подсказкой и ошибкой.

```jsx
<TextInput label="Электронная почта" type="email" required placeholder="name@ttl.tj" />
<TextInput label="Пароль" type="password" error="Неверный пароль. Осталось 2 попытки." />
```

**Статус:** существует — нормализовать. Высота 44 px (вход — 52 px), радиус 12 px, шрифт 15 px (вход — 16 px).

- Состояния: default, hover (рамка --color-primary-soft), focus (рамка primary + контур 3/3), error (рамка --color-danger, фон --color-surface-danger-faint), disabled/readonly (фон --color-muted).
- Дата: отображение ДД.ММ.ГГГГ; машинное значение — ISO.
- Запреты: placeholder вместо label; очистка значения при ошибке сервера.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface TextInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  type?: 'text' | 'email' | 'password' | 'number' | 'date' | 'search' | 'tel';
  /** Ведущая иконка Font Awesome, напр. для поиска */
  icon?: string;
  /** Моноширинный — коды, идентификаторы */
  mono?: boolean;
}
export function TextInput(props: TextInputProps): JSX.Element;
```
</details>

### Textarea

Многострочное поле для комментариев, причины отклонения, примечаний; со счётчиком символов при ограничении.

```jsx
<Textarea label="Причина отклонения" required maxLength={500} hint="Кадровик увидит этот текст в карточке проекта" />
```

**Статус:** расширить. Минимальная высота 104 px, растягивается вертикально; фиксированная высота формы запрещена.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: React.ReactNode;
  hint?: string;
  error?: React.ReactNode;
  required?: boolean;
  maxLength?: number;
}
export function Textarea(props: TextareaProps): JSX.Element;
```
</details>

## Обратная связь

### Alert

Встроенное сообщение в потоке страницы (info/success/warning/danger) или баннер на всю ширину над контентом.

```jsx
<Alert variant="warning" title="Проект ожидает решения 3 дня">Генеральный директор получил напоминание 10.12.2026.</Alert>
```

**Статус:** расширить. Цвета: фон *-subtle, рамка *-border, иконка базовый семантический цвет, текст --color-text.

- danger → role="alert"; остальные → role="status".
- Текст: что произошло + что делать. Не «Internal server error».
- Запреты: цветная полоса слева как единственный акцент; градиенты.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface AlertProps {
  variant?: 'info' | 'success' | 'warning' | 'danger';
  title?: React.ReactNode;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  onClose?: () => void;
  /** Баннер на всю ширину под topbar: без радиуса, только нижняя граница */
  banner?: boolean;
}
export function Alert(props: AlertProps): JSX.Element;
```
</details>

### EmptyState

Состояние «нет данных» и служебные состояния: пусто, ничего не найдено, ошибка, нет доступа, не найдено, офлайн.

```jsx
<EmptyState variant="search" actions={<Button variant="secondary">Сбросить фильтры</Button>} />
```

**Статус:** расширить. Иконка 56 px в круге --color-muted; заголовок 16/600; текст ≤ 420 px.

- Каждое ключевое представление должно описывать loading / empty / error / success / forbidden.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface EmptyStateProps {
  variant?: 'empty' | 'search' | 'error' | 'forbidden' | 'notfound' | 'offline';
  icon?: string;
  title?: React.ReactNode;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}
export function EmptyState(props: EmptyStateProps): JSX.Element;
```
</details>

### ProgressBar

Индикатор хода операции: импорт, печать удостоверений, загрузка файла; определённый и неопределённый.

```jsx
<ProgressBar label="Проверка файла импорта" value={64} />
```

**Статус:** существует (--motion-progress 1.2s) — расширить. Высота 6 px, pill.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface ProgressBarProps {
  value?: number;
  label?: React.ReactNode;
  indeterminate?: boolean;
  variant?: 'default' | 'success' | 'danger';
  showValue?: boolean;
}
export function ProgressBar(props: ProgressBarProps): JSX.Element;
```
</details>

### Skeleton

Заглушка формы контента на время загрузки; сохраняет геометрию, чтобы интерфейс не прыгал.

```jsx
<Skeleton circle height={40} /><Skeleton lines={2} width={220} />
```

**Статус:** существует (--motion-shimmer 1.3s). При prefers-reduced-motion мерцание отключается.

- Контейнер загрузки помечайте aria-busy="true"; сам скелет скрыт от скринридеров.

<details><summary>Props</summary>

```ts
export interface SkeletonProps {
  width?: number | string;
  height?: number;
  radius?: number | string;
  circle?: boolean;
  lines?: number;
  gap?: number;
}
export function Skeleton(props: SkeletonProps): JSX.Element;
```
</details>

### Spinner

Компактный индикатор ожидания внутри кнопки, ячейки или блока, когда объём результата неизвестен.

```jsx
<Spinner label="Загружаем сотрудников" />
```

**Статус:** создать. Для таблиц и карточек предпочтителен Skeleton.

<details><summary>Props</summary>

```ts
export interface SpinnerProps { size?: 'default' | 'lg'; label?: string; }
export function Spinner(props: SpinnerProps): JSX.Element;
```
</details>

### Toast

Короткое всплывающее подтверждение результата («Изменения сохранены»); исчезает само, не несёт обязательных действий.

```jsx
<Toast variant="success" title="Проект отправлен на согласование" onClose={close}>Генеральный директор получит уведомление.</Toast>
```

**Статус:** создать (не подтверждён в коде).

- Позиция: правый нижний угол, 24 px; стек gap 12. Автоскрытие 5 с; ошибки не скрываются сами.
- aria-live="polite", без повторного озвучивания.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface ToastProps {
  variant?: 'success' | 'danger' | 'info' | 'warning';
  title: React.ReactNode;
  children?: React.ReactNode;
  /** Необязательное действие, напр. ссылка «Открыть проект» */
  action?: React.ReactNode;
  onClose?: () => void;
}
export function Toast(props: ToastProps): JSX.Element;
export function ToastStack(props: { children: React.ReactNode }): JSX.Element;
```
</details>

### ValidationSummary

Сводка ошибок вверху длинной формы со ссылками на поля; получает фокус после неудачной отправки.

```jsx
<ValidationSummary errors={[{ id: 'birth', label: 'Дата рождения', message: 'укажите в формате ДД.ММ.ГГГГ' }]} />
```

**Статус:** создать. Обязательна для форм длиннее одного экрана; ошибки также показываются у полей.

<details><summary>Props</summary>

```ts
export interface ValidationError { id: string; label: string; message: string; }
export interface ValidationSummaryProps { errors: ValidationError[]; title?: string; }
export function ValidationSummary(props: ValidationSummaryProps): JSX.Element | null;
```
</details>

## Навигация

### BackLink

Ссылка «Назад к списку» над заголовком вложенной страницы.

```jsx
<BackLink href="/employees">К списку сотрудников</BackLink>
```

**Статус:** создать. Подпись называет место назначения, а не просто «Назад».

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface BackLinkProps { href?: string; children?: React.ReactNode; onClick?: (e: React.MouseEvent) => void; }
export function BackLink(props: BackLinkProps): JSX.Element;
```
</details>

### Breadcrumb

Цепочка навигации для вложенных страниц (Сотрудники › Карточка; Структура › Отдел).

```jsx
<Breadcrumb items={[{ label: 'Сотрудники', href: '/employees' }, { label: 'Каримова Нигина' }]} />
```

**Статус:** создать. 13 px, --color-subtle-foreground; текущий — --color-foreground, 500. Длинные названия переносятся.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface BreadcrumbItem { label: React.ReactNode; href?: string; onClick?: (e: React.MouseEvent) => void; }
export function Breadcrumb(props: { items: BreadcrumbItem[] }): JSX.Element;
```
</details>

### MobileDrawer

Выдвижная навигация слева на ширине ≤ 1199 px; содержит тот же Sidebar.

```jsx
<MobileDrawer open={open} onClose={close}><Sidebar groups={groups} current="/dashboard" /></MobileDrawer>
```

**Статус:** существует (мобильная навигация ≤1199 px) — нормализовать. Ширина min(300px, 100vw − 48px).

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface MobileDrawerProps { open: boolean; onClose: () => void; children: React.ReactNode; label?: string; }
export function MobileDrawer(props: MobileDrawerProps): JSX.Element | null;
```
</details>

### PageHeader

Заголовок страницы: H1 27–34 px, пояснение, одно основное действие справа; над ним опционально Breadcrumb/BackLink.

```jsx
<PageHeader title="Сотрудники" description="Действующие сотрудники и кадровые данные" actions={<Button icon="fa-solid fa-plus">Добавить сотрудника</Button>} />
```

**Статус:** существует (заголовок ~27–34 px, 700) — нормализовать. Отступ снизу 28 px.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Одно primary + при необходимости secondary */
  actions?: React.ReactNode;
  /** Breadcrumb или BackLink */
  above?: React.ReactNode;
}
export function PageHeader(props: PageHeaderProps): JSX.Element;
```
</details>

### Pagination

Постраничная навигация реестров со сводкой «Показано 1–20 из 248».

```jsx
<Pagination page={2} pageCount={13} total={248} onChange={setPage} />
```

**Статус:** создать. Кнопки 40×40 (исключение из 44 — плотный ряд, проверить с владельцем).

<details><summary>Props</summary>

```ts
export interface PaginationProps {
  page: number;
  pageCount: number;
  onChange?: (page: number) => void;
  total?: number;
  pageSize?: number;
}
export function Pagination(props: PaginationProps): JSX.Element;
```
</details>

### Sidebar

Боковая навигация 240 px: бренд организации сверху, рабочие разделы, затем визуально приглушённая группа администрирования.

```jsx
<Sidebar brand={<OrganizationLogo name="ЗАО «ТТЛ»" />} current="/employees" groups={[{ items: [{ label: 'Дашборд', href: '/dashboard', icon: 'fa-solid fa-gauge' }] }, { title: 'Администрирование', admin: true, items: [{ label: 'Пользователи и доступ', href: '/users', icon: 'fa-solid fa-user-shield' }] }]} />
```

**Статус:** существует. 240 px, sticky, высота 100dvh. До 1199 px скрывается → MobileDrawer.

- Административные маршруты — отдельной группой, мельче (40 px, 13 px), не равнозначны ежедневным задачам.
- Показ пунктов определяется правами; запрещённые не показываются вовсе.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface NavItem { label: string; href: string; icon?: string; count?: number; }
export interface NavGroup { title?: string; /** Приглушённая административная группа */ admin?: boolean; items: NavItem[]; }
/**
 * Боковая навигация рабочего пространства.
 * @startingPoint section="Навигация" subtitle="Sidebar 240 px с группами" viewport="700x560"
 */
export interface SidebarProps {
  brand?: React.ReactNode;
  groups: NavGroup[];
  /** Текущий маршрут, напр. "/employees" */
  current?: string;
  onNavigate?: (href: string) => void;
  label?: string;
}
export function Sidebar(props: SidebarProps): JSX.Element;
```
</details>

### SidebarLink

Пункт боковой навигации: иконка, подпись, счётчик; активный — мягкая синяя подсветка.

```jsx
<SidebarLink icon="fa-solid fa-users" label="Сотрудники" href="/employees" active />
```

**Статус:** существует. Источник: apps/web/src/components/workspace-navigation.tsx; min-height 46 px, радиус ~10 px (globals.css).

- Активный: фон --color-primary-subtle, текст --color-primary-hover, 600; aria-current="page".

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface SidebarLinkProps {
  icon?: string;
  label: React.ReactNode;
  href?: string;
  active?: boolean;
  count?: number;
  onClick?: (e: React.MouseEvent) => void;
}
export function SidebarLink(props: SidebarLinkProps): JSX.Element;
```
</details>

### Tabs

Вкладки внутри страницы (underline) или сегментированный переключатель (pill); не сдвигают layout при переключении.

```jsx
<Tabs label="Разделы пользователей" value={tab} onChange={setTab} tabs={[{ id: 'accounts', label: 'Учётные записи', count: 48 }, { id: 'access', label: 'Права доступа' }]} />
```

**Статус:** существует (пример: /users?tab=access) — нормализовать.

- Активная: --color-primary-subtle + нижняя линия 2 px primary; текст --color-primary-hover.
- Клавиатура: ←/→, Home/End (автоактивация). Панель: role="tabpanel", aria-labelledby="tab-<id>".
- Состояние вкладки отражается в URL (?tab=).

<details><summary>Props</summary>

```ts
export interface TabItem { id: string; label: string; icon?: string; count?: number; }
export interface TabsProps {
  tabs: TabItem[];
  value: string;
  onChange?: (id: string) => void;
  variant?: 'underline' | 'pill';
  label?: string;
}
export function Tabs(props: TabsProps): JSX.Element;
```
</details>

### Topbar

Верхняя панель 64 px: кнопка меню (≤1199 px), поиск/контекст, уведомления, профиль пользователя.

```jsx
<Topbar user={{ name: 'Шарипова М.', role: 'Кадровый специалист', initials: 'ШМ' }} notifications={3}><TextInput icon="fa-solid fa-magnifying-glass" placeholder="Поиск сотрудника" aria-label="Поиск сотрудника" /></Topbar>
```

**Статус:** существует. 64 px, sticky, фон --color-surface-translucent (без размытия).

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface TopbarUser { name: string; role: string; initials: string; }
export interface TopbarProps {
  onMenu?: () => void;
  /** Показывать кнопку меню — на ширине ≤ 1199 px */
  showMenu?: boolean;
  user?: TopbarUser;
  notifications?: number;
  onNotifications?: () => void;
  /** Слот: глобальный поиск или контекст */
  children?: React.ReactNode;
}
export function Topbar(props: TopbarProps): JSX.Element;
```
</details>

## Данные

### Avatar

Аватар сотрудника: фото или инициалы на светло-синем; 32/40/56/96 px.

```jsx
<Avatar name="Каримова Нигина" size={40} />
```

**Статус:** расширить. Фон --color-primary-subtle-strong, текст --color-primary-deep. Без фильтров и теней.

- Если нет согласия на публичное фото — показываются инициалы.

<details><summary>Props</summary>

```ts
export interface AvatarProps { name: string; src?: string; size?: 32 | 40 | 56 | 96 | number; }
export function Avatar(props: AvatarProps): JSX.Element;
```
</details>

### Card

Белая карточка-контейнер (радиус 15 px, граница 1 px, слабая тень) с необязательной шапкой и действиями.

```jsx
<Card title="Ближайшие дни рождения" actions={<Button variant="tertiary" size="compact">Все</Button>}>…</Card>
```

**Статус:** существует (радиус ~15 px). Тень --shadow-card; заголовок 18/600 --color-text-heading.

- Запрет: тень как признак кликабельности у статичной карточки.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface CardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  /** Без внутренних полей — для таблиц и списков */
  flush?: boolean;
  /** Кликабельная карточка: рамка primary-border на hover. Статичная карточка не имеет hover. */
  interactive?: boolean;
  as?: 'section' | 'article' | 'div';
  onClick?: () => void;
  className?: string;
}
export function Card(props: CardProps): JSX.Element;
```
</details>

### CountBadge

Числовой счётчик: непрочитанные уведомления, проекты на согласовании, количество в вкладке.

```jsx
<CountBadge count={3} label="3 проекта ожидают решения" />
```

**Статус:** существует (в навигации) — нормализовать. 20 px, pill, 11 px / 600.

<details><summary>Props</summary>

```ts
export interface CountBadgeProps { count: number; variant?: 'primary' | 'neutral' | 'danger'; max?: number; /** «3 новых уведомления» */ label?: string; }
export function CountBadge(props: CountBadgeProps): JSX.Element | null;
```
</details>

### DataTable

Реестр данных: заголовки с сортировкой, плотные строки 13–14 px, числа справа, «Вакантно» по центру, локальная горизонтальная прокрутка, загрузка и пустое состояние.

```jsx
<DataTable caption="Штатные единицы" sort={sort} onSort={setSort} columns={[{ key: 'code', label: 'Код', nowrap: true, sortable: true }, { key: 'vacant', label: 'Вакантно', align: 'center' }]} rows={rows} />
```

**Статус:** существует (плотные таблицы ~13–14 px) — нормализовать.

- Заголовок: 12 px / 600, фон --color-surface-raised, sticky. Ячейка: 14 px, поля 12×16, разделитель --color-divider.
- Числа: tabular-nums, вправо; «Вакантно» — по центру. Код, подразделение, должность в реестре не рвутся произвольно.
- Широкая таблица: прокручивается внутри региона (tabIndex 0, видимая подсказка ≤1023 px); страница не переполняется.
- Состояния: loading (5 строк скелетона, aria-busy), empty, hover, selected.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface Column<Row = any> {
  key: string;
  label: React.ReactNode;
  /** right — числа; center — «Вакантно» */
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  /** Не переносить: код штатной единицы, даты */
  nowrap?: boolean;
  /** Колонка действий строки (узкая, справа) */
  actions?: boolean;
  width?: number | string;
  render?: (row: Row) => React.ReactNode;
}
/**
 * Таблица-реестр.
 * @startingPoint section="Данные" subtitle="Реестр с сортировкой и статусами" viewport="700x360"
 */
export interface DataTableProps<Row = any> {
  columns: Column<Row>[];
  rows: Row[];
  rowKey?: string;
  sort?: { key: string; dir: 'asc' | 'desc' };
  onSort?: (sort: { key: string; dir: 'asc' | 'desc' }) => void;
  loading?: boolean;
  empty?: React.ReactNode;
  /** Название таблицы для скринридера и региона прокрутки */
  caption?: string;
  selectedKey?: string | number;
  onRowClick?: (row: Row) => void;
  /** Минимальная ширина таблицы; при меньшем контейнере — локальная прокрутка */
  minWidth?: number;
}
export function DataTable(props: DataTableProps): JSX.Element;
```
</details>

### DefinitionList

Пары «поле — значение» для карточки сотрудника и деталей записи; на мобильном в одну колонку.

```jsx
<DefinitionList items={[{ term: 'Табельный номер', desc: '004127' }, { term: 'Дата приёма', desc: '01.09.2021' }]} />
```

**Статус:** создать. Пустое значение — «Не указано», а не прочерк.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface DefinitionItem { term: React.ReactNode; desc?: React.ReactNode; }
export function DefinitionList(props: { items: DefinitionItem[] }): JSX.Element;
```
</details>

### FilterBar

Панель фильтров реестра: поиск, селекты, активные фильтры чипами и сброс.

```jsx
<FilterBar resultText="Найдено 37" chips={[{ label: 'Отдел: Логистика' }]} onReset={reset}><div className="ttl-filterbar__search"><TextInput icon="fa-solid fa-magnifying-glass" aria-label="Поиск" /></div></FilterBar>
```

**Статус:** существует (фильтры в /staffing) — нормализовать. Gap 12 px; на мобильном поля в столбец.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface FilterChip { label: string; onRemove?: () => void; }
export interface FilterBarProps {
  /** Поля: оберните поиск в div.ttl-filterbar__search, селекты — в div.ttl-filterbar__item */
  children: React.ReactNode;
  chips?: FilterChip[];
  onReset?: () => void;
  resultText?: string;
}
export function FilterBar(props: FilterBarProps): JSX.Element;
```
</details>

### MetricCard

Карточка ключевой метрики на дашборде: подпись, значение, пояснение, ссылка на раздел.

```jsx
<MetricCard icon="fa-solid fa-users" label="Сотрудники" value="412" meta="+6 за месяц" href="/employees" />
```

**Статус:** существует (сводки на /dashboard) — нормализовать. Значение 28 px / 700, tabular-nums.

- Не добавлять метрики без задачи пользователя; ссылка ведёт в раздел с тем же фильтром.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface MetricCardProps {
  label: React.ReactNode;
  value: React.ReactNode;
  icon?: string;
  meta?: React.ReactNode;
  metaIcon?: string;
  href?: string;
  onClick?: (e: React.MouseEvent) => void;
}
export function MetricCard(props: MetricCardProps): JSX.Element;
```
</details>

### SortableHeader

Кнопка сортировки в заголовке таблицы с индикатором направления.

```jsx
<th aria-sort="ascending"><SortableHeader label="ФИО" active direction="asc" /></th>
```

**Статус:** создать. aria-sort ставится на th (ascending/descending/none).

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface SortableHeaderProps { label: React.ReactNode; active?: boolean; direction?: 'asc' | 'desc'; onClick?: () => void; }
export function SortableHeader(props: SortableHeaderProps): JSX.Element;
```
</details>

### StatusBadge

Текстовый статус с семантическим цветом и иконкой: сотрудник, проект согласования, вакансия, доступ.

```jsx
<StatusBadge status="pending" />
<StatusBadge status="vacant">Вакантно: 2</StatusBadge>
```

**Статус:** расширить. Pill, 12 px / 600, рамка 1 px.

- Всегда текст + цвет (+ иконка). Цвет не единственный носитель смысла.
- Черновик никогда не показывается как «ожидает решения».

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface StatusBadgeProps {
  /** Пресет продукта: сотрудник (active/vacation/dismissed), проект (draft/pending/approved/rejected/applied) и др. */
  status?: 'active' | 'vacation' | 'dismissed' | 'draft' | 'pending' | 'approved' | 'rejected' | 'applied' | 'vacant' | 'overdue' | 'sensitive';
  variant?: 'neutral' | 'info' | 'indigo' | 'success' | 'warning' | 'danger' | 'sensitive';
  /** Класс Font Awesome; null — без иконки */
  icon?: string | null;
  /** Переопределить текст пресета */
  children?: React.ReactNode;
}
export function StatusBadge(props: StatusBadgeProps): JSX.Element;
```
</details>

## Кадровые паттерны

### ApprovalCard

Карточка проекта изменения на согласовании: тип, статус, изменения «было → стало», автор, дата применения, действия по роли.

```jsx
<ApprovalCard role="director" project={{ kind: 'Перемещение подразделения', title: 'Отдел сетей → Технический департамент', status: 'pending', changes: [{ field: 'Родитель', from: 'Департамент ИТ', to: 'Технический департамент' }], author: 'Шарипова М.', created: '09.12.2026', effective: '01.01.2027' }} />
```

**Статус:** существует (/approvals) — нормализовать.

- Изменение, требующее решения, визуально отличается от применённого: статус + diff + действия.
- Черновик никогда не отображается как «ожидает решения». Отклонение требует причину (Textarea в ConfirmDialog).

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface ApprovalChange { field: string; from?: string; to: string; }
export interface ApprovalProject {
  kind: string;
  kindIcon?: string;
  title: string;
  status: 'draft' | 'pending' | 'approved' | 'rejected' | 'applied';
  changes?: ApprovalChange[];
  author?: string;
  /** ДД.ММ.ГГГГ */
  created?: string;
  effective?: string;
  reason?: string;
}
/**
 * Проект изменения в очереди согласования.
 * @startingPoint section="Кадровые паттерны" subtitle="Карточка согласования с diff и решением" viewport="700x380"
 */
export interface ApprovalCardProps {
  project: ApprovalProject;
  /** director видит «Утвердить/Отклонить» для pending; hr — «Отправить» для draft */
  role?: 'director' | 'hr' | 'viewer';
  onApprove?: () => void;
  onReject?: () => void;
  onSubmit?: () => void;
  onOpen?: () => void;
  loading?: boolean;
}
export function ApprovalCard(props: ApprovalCardProps): JSX.Element;
```
</details>

### ApprovalTimeline

История и путь решения проекта: создан → отправлен → решение → применён; с комментариями и датами.

```jsx
<ApprovalTimeline steps={[{ state: 'done', title: 'Проект создан', actor: 'Шарипова М.', date: '09.12.2026 10:14' }, { state: 'current', title: 'Ожидает решения генерального директора' }, { state: 'pending', title: 'Применение с 01.01.2027' }]} />
```

**Статус:** расширить. Время — Asia/Dushanbe; при влиянии на решение помечайте «(Душанбе)».

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface TimelineStep {
  state: 'done' | 'current' | 'rejected' | 'info' | 'pending';
  title: React.ReactNode;
  actor?: string;
  /** ДД.ММ.ГГГГ ЧЧ:ММ (Душанбе) */
  date?: string;
  note?: React.ReactNode;
  icon?: string;
}
export function ApprovalTimeline(props: { steps: TimelineStep[] }): JSX.Element;
```
</details>

### BirthdayCalendar

Календарь месяца с отметками дней рождения; синхронизирован со списком (выбор дня фильтрует список).

```jsx
<BirthdayCalendar year={2026} month={11} today={12} counts={{ 12: 1, 15: 2, 23: 1 }} selected={15} onSelect={setDay} />
```

**Статус:** существует (/birthdays, календарь) — нормализовать. Неделя с понедельника; ячейка ≥ 44 px.

- День с ДР: --color-primary-subtle + точки; сегодня — рамка primary; выбранный — заливка primary.

<details><summary>Props</summary>

```ts
export interface CalendarDayProps { day: number; outside?: boolean; today?: boolean; count?: number; selected?: boolean; onClick?: () => void; }
export function CalendarDay(props: CalendarDayProps): JSX.Element;
export interface BirthdayCalendarProps {
  year: number;
  /** 0–11 */
  month: number;
  /** { день: количество дней рождения } */
  counts?: Record<number, number>;
  selected?: number | null;
  onSelect?: (day: number | null) => void;
  /** День месяца «сегодня», если месяц текущий */
  today?: number;
  onPrev?: () => void;
  onNext?: () => void;
}
export function BirthdayCalendar(props: BirthdayCalendarProps): JSX.Element;
```
</details>

### BirthdayItem

Элемент списка дней рождения: плашка дня/месяца, ФИО, должность, полная дата рождения, «сегодня/завтра/через N дн.».

```jsx
<BirthdayItem upcoming daysLeft={0} person={{ name: 'Холматова Мадина', position: 'Юрист', birthDate: '12.12.1991' }} />
```

**Статус:** существует (/birthdays) — нормализовать.

- Ближайшие 10 выделены (upcoming); остальные — во вкладке или списке max-height 360 px с внутренней прокруткой (приложение Б).
- Указываются день, месяц и год рождения.

<details><summary>Props</summary>

```ts
export interface BirthdayPerson { name: string; position?: string; /** ДД.ММ.ГГГГ — день, месяц и год */ birthDate: string; photo?: string; }
export interface BirthdayItemProps {
  person: BirthdayPerson;
  daysLeft?: number;
  /** Входит в ближайшие 10 — выделение */
  upcoming?: boolean;
  /** Фото только при согласии на публикацию */
  showAvatar?: boolean;
}
export function BirthdayItem(props: BirthdayItemProps): JSX.Element;
```
</details>

### DocumentRow

Строка документа сотрудника: тип файла, название, размер и дата, статус, скачать/удалить.

```jsx
<DocumentRow name="Трудовой договор № 127.pdf" size="412 КБ" date="01.09.2021" status="sensitive" statusLabel="Конфиденциально" canDelete />
```

**Статус:** существует (документы в карточке) — нормализовать. Загрузка — FileUpload над списком.

<details><summary>Props</summary>

```ts
export interface DocumentRowProps {
  name: string;
  type?: 'pdf' | 'doc' | 'img';
  size?: string;
  /** ДД.ММ.ГГГГ */
  date?: string;
  status?: 'approved' | 'pending' | 'rejected' | 'sensitive';
  statusLabel?: string;
  onDownload?: () => void;
  onDelete?: () => void;
  canDelete?: boolean;
}
export function DocumentRow(props: DocumentRowProps): JSX.Element;
```
</details>

### DragHandle

Ручка перетаскивания узла дерева или строки; с клавиатуры включает режим перемещения (Space), стрелки — выбор позиции.

```jsx
<DragHandle label="Переместить отдел «Логистика»" />
```

**Статус:** существует (drag and drop в /structure) — добавить клавиатурную альтернативу.

- Клавиатура: Space — взять/отпустить, ↑/↓ — позиция, Escape — отмена. Альтернатива: пункт меню «Переместить в…» с выбором родителя.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface DragHandleProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** «Переместить отдел «Логистика»» */
  label?: string;
  /** Режим перемещения с клавиатуры */
  active?: boolean;
  onToggle?: (active: boolean) => void;
  onKeyMove?: (delta: -1 | 1) => void;
}
export function DragHandle(props: DragHandleProps): JSX.Element;
```
</details>

### EmployeeCard

Компактная карточка сотрудника для сеток и мобильного представления реестра.

```jsx
<EmployeeCard employee={{ name: 'Назарова Зарина', position: 'Бухгалтер', department: 'Финансовый отдел', status: 'active' }} />
```

**Статус:** создать. Вся карточка — одна ссылка; hover меняет только рамку.

<details><summary>Props</summary>

```ts
import * as React from 'react';
import { EmployeeSummary } from './EmployeeRow';
export interface EmployeeCardProps { employee: EmployeeSummary; onOpen?: (e: React.MouseEvent) => void; }
export function EmployeeCard(props: EmployeeCardProps): JSX.Element;
```
</details>

### EmployeeRow

Строка списка сотрудников: аватар, ФИО, должность, подразделение, статус, действия строки.

```jsx
<EmployeeRow employee={{ name: 'Рахимов Фарход', position: 'Специалист по закупкам', department: 'Отдел логистики', status: 'vacation' }} actions={[{ label: 'Открыть карточку' }]} />
```

**Статус:** существует (/employees) — нормализовать. ≤650 px: колонка подразделения скрывается.

<details><summary>Props</summary>

```ts
import * as React from 'react';
import { MenuItem } from '../overlay/DropdownMenu';
export interface EmployeeSummary { name: string; position?: string; department?: string; status?: 'active' | 'vacation' | 'dismissed'; photo?: string; href?: string; }
export interface EmployeeRowProps { employee: EmployeeSummary; onOpen?: (e: React.MouseEvent) => void; actions?: MenuItem[]; }
export function EmployeeRow(props: EmployeeRowProps): JSX.Element;
```
</details>

### OrgTree

Дерево организационной структуры: департаменты, отделы, должности руководства; сворачивание, путь, статус, действия узла, перемещение.

```jsx
<OrgTree selectedId="net" nodes={[{ id: 'ceo', name: 'Генеральный директор', type: 'position', locked: true }, { id: 'tech', name: 'Технический департамент', type: 'division', meta: '48 сотрудников', children: [{ id: 'net', name: 'Отдел сетей', meta: '12 сотрудников · 1 вакансия', status: 'pending' }] }]} />
```

**Статус:** существует (/structure, drag and drop) — расширить: клавиатура, проверка родителя, статус согласования.

- Отступ уровня 24 px + направляющая 1 px --color-divider. Узел 48 px.
- Клавиатура: Tab — к узлу, →/← — развернуть/свернуть, Enter — выбрать; «Переместить в…» — выбор родителя (SearchableSelect с путём).
- Должности прямого подчинения генеральному директору допустимы на верхнем уровне.
- После перемещения: Toast + статус «На согласовании», если требуется решение.

<details><summary>Props</summary>

```ts
export interface OrgNode {
  id: string;
  name: string;
  type?: 'division' | 'department' | 'position';
  /** «12 сотрудников · 3 вакансии» */
  meta?: string;
  status?: 'pending' | 'draft' | 'approved';
  /** Нельзя перетаскивать */
  locked?: boolean;
  children?: OrgNode[];
}
/**
 * Дерево структуры компании.
 * @startingPoint section="Кадровые паттерны" subtitle="Дерево подразделений с действиями" viewport="700x420"
 */
export interface OrgTreeProps {
  nodes: OrgNode[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  /** Клавиатурная альтернатива DnD: открыть выбор нового родителя */
  onMoveRequest?: (node: OrgNode) => void;
  draggable?: boolean;
  label?: string;
  /** Подсветка допустимой цели при перетаскивании */
  dropTargetId?: string;
  /** Подсветка недопустимой цели */
  invalidTargetId?: string;
  defaultCollapsed?: string[];
}
export function OrgTree(props: OrgTreeProps): JSX.Element;
export function TreeNode(props: any): JSX.Element;
```
</details>

### PhotoEditor

Крупное фото сотрудника 3:4 с иконкой редактирования в правом верхнем углу; состояния: нет фото, загрузка, ошибка, нет согласия.

```jsx
<PhotoEditor name="Каримова Нигина" canEdit state="uploading" progress={42} />
```

**Статус:** существует (крупное фото + иконка редактирования справа сверху — ТЗ §7.3) — нормализовать.

- Пропорция 3:4, радиус 15 px, object-fit: cover. Иконка 36 px на белом с тенью для читаемости поверх фото.
- no-consent: фото не показывается в публичных разделах (Дни рождения).

<details><summary>Props</summary>

```ts
export interface PhotoEditorProps {
  src?: string;
  name?: string;
  state?: 'default' | 'uploading' | 'error' | 'no-consent';
  progress?: number;
  /** Иконка редактирования показывается только при наличии прав */
  canEdit?: boolean;
  onEdit?: () => void;
  width?: number;
}
export function PhotoEditor(props: PhotoEditorProps): JSX.Element;
```
</details>

### StaffingUnitRow

Строка таблицы штатного расписания: код (моно, без переноса), подразделение с путём, должность, ставки, занято, вакантно (по центру).

```jsx
<table className="ttl-table"><tbody><StaffingUnitRow unit={{ code: 'ТД-ОС-014', department: 'Отдел сетей', path: 'Технический департамент', position: 'Инженер связи', rates: 4, occupied: 3, vacant: 1 }} /></tbody></table>
```

**Статус:** существует (/staffing) — нормализовать. Числа: ru-RU, до 2 знаков (0,5 ставки).

- «Вакантно» по центру; ненулевое значение — бейдж (не только цвет).

<details><summary>Props</summary>

```ts
export interface StaffingUnit { code: string; department: string; path?: string; position: string; rates: number; occupied: number; vacant: number; }
export interface StaffingUnitRowProps { unit: StaffingUnit; onEdit?: () => void; }
/** Рендерит <tr> — используйте внутри table.ttl-table с колонками: Код, Подразделение, Должность, Ставок, Занято, Вакантно, действия */
export function StaffingUnitRow(props: StaffingUnitRowProps): JSX.Element;
```
</details>

### VacancyItem

Элемент списка вакансий: должность, подразделение, количество мест, дата открытия, статус.

```jsx
<VacancyItem position="Инженер связи" department="Отдел сетей" count={2} since="14.10.2026" overdue />
```

**Статус:** расширить (вакансии в /staffing). Склонение «место/места/мест».

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface VacancyItemProps { position: string; department: string; count?: number; /** ДД.ММ.ГГГГ */ since?: string; overdue?: boolean; onOpen?: (e: React.MouseEvent) => void; }
export function VacancyItem(props: VacancyItemProps): JSX.Element;
```
</details>

## Overlay

### ConfirmDialog

Подтверждение значимого действия: причина и последствия видны до нажатия; для удаления — список зависимостей.

```jsx
<ConfirmDialog open title="Удалить отдел «Логистика»?" confirmLabel="Удалить отдел" onClose={close} onConfirm={remove}>
  В отделе 3 штатные единицы и 2 сотрудника. Сначала переведите их.
</ConfirmDialog>
```

**Статус:** расширить (на базе Dialog).

- Фокус по умолчанию — на «Отмена» для danger (предлагаемое).
- Пока идёт операция, обе кнопки заблокированы, основная показывает спиннер.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  /** Вопрос о действии: «Удалить отдел «Логистика»?» */
  title: React.ReactNode;
  /** Последствия и зависимости */
  children: React.ReactNode;
  /** Результат: «Удалить отдел», а не «Да» */
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'info';
  loading?: boolean;
  inline?: boolean;
}
export function ConfirmDialog(props: ConfirmDialogProps): JSX.Element | null;
```
</details>

### Dialog

Модальное окно (Radix Dialog в продукте): заголовок описывает действие, тело прокручивается, действия внизу; Escape, ловушка и возврат фокуса.

```jsx
<Dialog open={open} onClose={close} title="Новая штатная единица"
  footer={<><Button variant="secondary" onClick={close}>Отмена</Button><Button>Создать</Button></>}>
  …поля…
</Dialog>
```

**Статус:** существует (Radix Dialog) — нормализовать. На узком экране: ширина calc(100vw − 20px), max-height calc(100vh − 20px) (приложение Б).

- Размеры: narrow 440, default 560, wide 800 px (предлагаемое). Радиус 18 px, тень --shadow-dialog, затемнение --shadow-color-scrim.
- Фон не сдвигается: html имеет scrollbar-gutter: stable, при открытии только overflow: hidden.
- Клавиатура: фокус на первое поле, Tab зациклен, Escape закрывает, фокус возвращается на триггер.
- Мобильный: кнопки футера растягиваются, футер всегда виден, тело прокручивается.
- Запреты: закрытие по клику на фон для форм с несохранёнными данными без подтверждения; заголовок «Внимание».

<details><summary>Props</summary>

```ts
import * as React from 'react';
/**
 * Модальное окно.
 * @startingPoint section="Overlay" subtitle="Диалог с формой и действиями" viewport="700x420"
 */
export interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Описывает действие: «Новая штатная единица», «Удалить отдел?» */
  title: React.ReactNode;
  children: React.ReactNode;
  /** Кнопки: вторичная слева, основная справа */
  footer?: React.ReactNode;
  size?: 'narrow' | 'default' | 'wide';
  closeLabel?: string;
  /** Для каталога: рендер в потоке, без затемнения и ловушки фокуса */
  inline?: boolean;
}
export function Dialog(props: DialogProps): JSX.Element | null;
```
</details>

### DropdownMenu

Выпадающее меню действий с кнопкой-триггером; основа для OverflowMenu и SplitButton.

```jsx
<DropdownMenu label="Добавить" icon="fa-solid fa-plus" items={[{ label: 'Отдел', icon: 'fa-solid fa-sitemap' }, { label: 'Должность', icon: 'fa-solid fa-user-tie' }]} />
```

**Статус:** создать (в коде не подтверждён; Radix используется только для Dialog).

- Клавиатура: Enter/Space открывает и переводит фокус на первый пункт; ↑/↓ — перемещение; Escape — закрыть и вернуть фокус на триггер; Tab — закрыть.
- Тень: --shadow-floating; радиус 12 px; пункт 40 px.

<details><summary>Props</summary>

```ts
export interface MenuItem {
  label?: string;
  /** Класс Font Awesome */
  icon?: string;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
}
export interface DropdownMenuProps {
  items: MenuItem[];
  label?: string;
  icon?: string;
  triggerVariant?: 'secondary' | 'icon';
  align?: 'left' | 'right';
  compact?: boolean;
}
export function DropdownMenu(props: DropdownMenuProps): JSX.Element;
export interface MenuListProps { items: MenuItem[]; onClose?: () => void; align?: 'left' | 'right'; label?: string; }
export function MenuList(props: MenuListProps): JSX.Element;
```
</details>

### Popover

Всплывающая карточка с дополнительной информацией или мини-формой, открывается по клику.

```jsx
<Popover label="Кто согласует" icon="fa-solid fa-route" title="Маршрут согласования">Генеральный директор</Popover>
```

**Статус:** создать.

- Escape и клик вне закрывают. Ширина 300 px, --shadow-floating.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface PopoverProps {
  label: string;
  icon?: string;
  title?: string;
  children: React.ReactNode;
  triggerVariant?: 'secondary' | 'icon';
}
export function Popover(props: PopoverProps): JSX.Element;
```
</details>

### SidePanel

Боковая панель справа для просмотра/редактирования записи без ухода со списка (например, быстрый просмотр сотрудника).

```jsx
<SidePanel open title="Каримова Нигина" onClose={close} footer={<Button>Открыть карточку</Button>}>…</SidePanel>
```

**Статус:** создать.

- Ширина min(480px, 100vw); на мобильном — во весь экран.
- Escape закрывает; фокус возвращается на строку-триггер.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  inline?: boolean;
}
export function SidePanel(props: SidePanelProps): JSX.Element | null;
```
</details>

### Tooltip

Короткая подсказка к иконке или усечённому тексту; появляется при наведении и фокусе, не содержит интерактивных элементов.

```jsx
<Tooltip content="Код штатной единицы присваивается автоматически"><IconButton icon="fa-regular fa-circle-question" label="Справка" variant="ghost" /></Tooltip>
```

**Статус:** создать.

- Фон --color-foreground, текст белый 12 px, радиус 8 px. Escape скрывает.
- Запреты: важная информация только в подсказке; ссылки и кнопки внутри — используйте Popover.

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface TooltipProps {
  content: React.ReactNode;
  placement?: 'top' | 'bottom';
  children: React.ReactNode;
}
export function Tooltip(props: TooltipProps): JSX.Element;
```
</details>

## Бренд

### OrganizationLogo

Логотип и название организации из профиля (organization-brand.tsx); при отсутствии файла — текстовый fallback-знак с инициалами.

```jsx
<OrganizationLogo name="ЗАО «ТТЛ»" shortName="ТТЛ" subtitle="Единая кадровая система" />
```

**Статус:** существует. Источник: apps/web/src/components/organization-brand.tsx (динамический бренд).

- Логотип 44×44 px на панели входа; в sidebar 36 px. object-fit: contain.
- Запрещено: CSS-фильтры, blend mode, затемнение, декоративная тень, перерисовка логотипа.

<details><summary>Props</summary>

```ts
export interface OrganizationLogoProps {
  /** Название из профиля организации */
  name: string;
  /** Короткое имя для fallback-знака, напр. «ТТЛ» */
  shortName?: string;
  subtitle?: string;
  /** Загруженный файл логотипа. Без фильтров, затемнения, теней, искажения пропорций. */
  logoSrc?: string;
  /** На тёмной панели входа (#06275b) */
  onDark?: boolean;
  size?: number;
}
export function OrganizationLogo(props: OrganizationLogoProps): JSX.Element;
```
</details>

### ProfileHeader

Шапка карточки сотрудника: крупное фото с иконкой редактирования, ФИО, должность, подразделение, статусы и действия по правам.

```jsx
<ProfileHeader canEdit employee={{ name: 'Каримова Нигина Рустамовна', position: 'Ведущий инженер', department: 'Технический департамент › Отдел сетей', status: 'active' }} actions={<Button variant="secondary" icon="fa-solid fa-pen">Изменить данные</Button>} />
```

**Статус:** расширить. ФИО — размер заголовка страницы, переносится по словам (длинные таджикские ФИО).

<details><summary>Props</summary>

```ts
import * as React from 'react';
export interface ProfileEmployee { name: string; position?: string; department?: string; status?: 'active' | 'vacation' | 'dismissed'; photo?: string; /** Есть изменения, ожидающие решения директора */ pending?: boolean; }
export interface ProfileHeaderProps {
  employee: ProfileEmployee;
  canEdit?: boolean;
  actions?: React.ReactNode;
  photoState?: 'default' | 'uploading' | 'error' | 'no-consent';
  onEditPhoto?: () => void;
}
export function ProfileHeader(props: ProfileHeaderProps): JSX.Element;
```
</details>

## Иконки

### Icon / ICONS / PathText

Иконка Font Awesome по семантическому имени из единой карты ICONS; PathText — путь иерархии с шевронами Font Awesome вместо символа «›».

```jsx
<Icon name="action.edit" />
<Icon name="status.pending" color="var(--color-warning)" label="На согласовании" />
<PathText path="Технический департамент › Отдел сетей" />
```

**Статус:** намеренное дополнение. Font Awesome уже подключён в продукте; карта фиксирует, какая иконка что означает.

- Набор: Font Awesome 6 Free. solid — навигация, действия, статусы; regular — «лёгкие» (колокольчик, календарь, корзина, глаз, вопрос, папка).
- Размеры: 14 px в кнопках, 15 px в навигации (ширина 18), 16 px в alert, 17–18 px в плашках метрик; 10–11 px в бейджах.
- Цвет наследуется от текста; в навигации --color-subtle-foreground, активный пункт — --color-primary.
- Иконка без текста обязана иметь label (или aria-label у кнопки). Иконка не единственный носитель статуса.
- Запрещено: эмодзи, юникод-стрелки и символы вместо иконок, самодельные SVG, другие наборы иконок.

<details><summary>Props</summary>

```ts
/** Семантическая карта иконок Font Awesome 6: группа → имя → класс. */
export declare const ICONS: Record<'nav' | 'action' | 'status' | 'feedback' | 'entity' | 'ui', Record<string, string>>;
/** "action.edit" → "fa-solid fa-pen"; полный класс "fa-solid fa-pen" возвращается как есть */
export function iconClass(name: string): string;
export interface IconProps {
  /** Семантическое имя "группа.имя" (action.edit, status.pending) или класс Font Awesome */
  name: string;
  size?: number | string;
  color?: string;
  /** Доступное имя — только если иконка несёт смысл без текста рядом. Иначе скрыта от скринридера. */
  label?: string;
  fixedWidth?: boolean;
  style?: object;
}
export function Icon(props: IconProps): JSX.Element;
/** Путь иерархии «А › Б › В» с разделителем-иконкой fa-chevron-right */
export function PathText(props: { path: string; sep?: string }): JSX.Element;
```
</details>

## Расширение v1.1

Статус всех компонентов раздела — **создать**.

### DatePicker

Поле даты с маской ДД.ММ.ГГГГ и календарём. Значение — ISO «ГГГГ-ММ-ДД», отображение — по-русски. Неделя начинается с понедельника, выходные помечены. Ввод с клавиатуры всегда доступен.

```jsx
<DatePicker label="Дата приёма" required value={d} onChange={setD} max="2026-12-31" />
```

<details><summary>Props</summary>

```ts
export interface DatePickerProps { label?: string; hint?: string; error?: string; required?: boolean; id?: string;
  /** ISO YYYY-MM-DD */ value?: string; defaultValue?: string; onChange?: (iso: string) => void;
  min?: string; max?: string; today?: string; disabled?: boolean; placeholder?: string; }
export function DatePicker(p: DatePickerProps): JSX.Element;
export function MonthGrid(p: { year: number; month: number; value?: string; rangeFrom?: string; rangeTo?: string; min?: string; max?: string; today?: string; onPick: (iso: string) => void; onMonth: (delta: number) => void }): JSX.Element;
export function toRu(iso: string): string; export function fromRu(ru: string): string | null;
```
</details>

### DateRangePicker

Период для отчётов, журналов и фильтров. Два клика — начало и конец; готовые периоды слева.

```jsx
<DateRangePicker label="Период" from={f} to={t} onChange={(a, b) => { setF(a); setT(b); }} presets={[{ label: "Этот месяц", from: "2026-12-01", to: "2026-12-31" }]} />
```

<details><summary>Props</summary>

```ts
export interface DateRangePickerProps { label?: string; hint?: string; error?: string; required?: boolean; id?: string;
  from?: string; to?: string; onChange?: (from: string, to: string) => void; today?: string;
  presets?: { label: string; from: string; to: string }[]; placeholder?: string; }
export function DateRangePicker(p: DateRangePickerProps): JSX.Element;
```
</details>

### PhoneInput

Телефон с фиксированным кодом страны (+992) и группировкой «00 000 00 00». Хранится 9 цифр; onChange отдаёт и полный номер.

```jsx
<PhoneInput required value={tel} onChange={setTel} />
```

<details><summary>Props</summary>

```ts
export interface PhoneInputProps { label?: string; hint?: string; error?: string; required?: boolean; id?: string;
  value?: string; defaultValue?: string; onChange?: (digits: string, full: string) => void; code?: string; disabled?: boolean; }
export function PhoneInput(p: PhoneInputProps): JSX.Element;
```
</details>

### Stepper

Шаги многошагового процесса: приём сотрудника, импорт, создание проекта. Пройденные шаги кликабельны; ошибка шага видна иконкой и цветом. На мобильном видна подпись только текущего шага.

```jsx
<Stepper current={1} steps={[{ label: "Личные данные" }, { label: "Должность" }, { label: "Документы" }]} />
```

<details><summary>Props</summary>

```ts
export interface StepperStep { label: string; hint?: string; error?: boolean }
export function Stepper(p: { steps: StepperStep[]; current?: number; onStep?: (i: number) => void; orientation?: 'horizontal' | 'vertical' }): JSX.Element;
```
</details>

### Accordion

Сворачиваемые секции: справка, длинные формы, настройки. Заголовок — кнопка внутри h3.

```jsx
<Accordion defaultOpen={["a"]} items={[{ id: "a", title: "Паспортные данные", content: ... }]} />
```

<details><summary>Props</summary>

```ts
export interface AccordionItem { id: string; title: string; meta?: string; icon?: string; content: React.ReactNode }
export function Accordion(p: { items: AccordionItem[]; multiple?: boolean; defaultOpen?: string[] }): JSX.Element;
```
</details>

### TextLink

Ссылка внутри текста. Всегда подчёркнута; внешняя открывается в новой вкладке с иконкой и скрытым пояснением. Для действий — Button variant="link".

```jsx
<TextLink href="/employees/12">Каримова Н.</TextLink>
```

<details><summary>Props</summary>

```ts
export function TextLink(p: { href?: string; children: React.ReactNode; external?: boolean; muted?: boolean; icon?: string } & React.AnchorHTMLAttributes<HTMLAnchorElement>): JSX.Element;
```
</details>

### Tag

Метка категории (не статус — статус = StatusBadge). Три режима: статичная, удаляемая (onRemove), переключаемая (onClick + selected) — быстрые фильтры.

```jsx
<Tag tone="primary" icon="fa-solid fa-language">RU / TG</Tag>
```

<details><summary>Props</summary>

```ts
export function Tag(p: { children: React.ReactNode; tone?: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'outline'; icon?: string; onRemove?: () => void; removeLabel?: string; selected?: boolean; onClick?: () => void }): JSX.Element;
```
</details>

### Divider

Разделитель секций: линия, линия с подписью, вертикальный в тулбарах.

```jsx
<Divider label="или" />
```

<details><summary>Props</summary>

```ts
export function Divider(p: { label?: string; vertical?: boolean; spacing?: number }): JSX.Element;
```
</details>

### Kbd

Клавиша или сочетание клавиш в подсказках.

```jsx
<Kbd keys={["Ctrl", "K"]} />
```

<details><summary>Props</summary>

```ts
export function Kbd(p: { keys: string | string[] }): JSX.Element;
```
</details>

### BulkActionBar

Панель массовых действий над выбранными строками таблицы. Появляется при выборе ≥ 1 строки, над таблицей; счётчик с правильным склонением.

```jsx
<BulkActionBar count={3} onClear={clear} noun={["сотрудник","сотрудника","сотрудников"]}><Button size="compact" variant="secondary">Экспорт</Button></BulkActionBar>
```

<details><summary>Props</summary>

```ts
export function BulkActionBar(p: { count: number; onClear: () => void; children: React.ReactNode; noun?: [string, string, string] }): JSX.Element | null;
```
</details>

### ColumnSettings

Выбор видимых столбцов таблицы. Обязательные столбцы нельзя скрыть. Сохраняйте выбор пользователя.

```jsx
<ColumnSettings columns={cols} visible={vis} onChange={setVis} onReset={reset} />
```

<details><summary>Props</summary>

```ts
export function ColumnSettings(p: { columns: { key: string; label: string; required?: boolean }[]; visible: string[]; onChange: (keys: string[]) => void; onReset?: () => void; label?: string }): JSX.Element;
```
</details>

### BarChart

Простая столбчатая диаграмма для отчётов и дашборда (горизонтальная или вертикальная). Значение всегда подписано числом; данные продублированы скрытой таблицей для скринридера. Для сложной аналитики — библиотека графиков с теми же токенами цвета.

```jsx
<BarChart title="Сотрудники по департаментам" data={[{ label: "Технический", value: 48 }]} />
```

<details><summary>Props</summary>

```ts
export function BarChart(p: { data: { label: string; value: number; tone?: 'primary' | 'success' | 'warning' | 'danger' | 'neutral' }[]; title?: string; unit?: string; max?: number; horizontal?: boolean; format?: (v: number) => string }): JSX.Element;
```
</details>

### NotificationList

Список уведомлений в выпадающей панели колокольчика и на странице /notifications. Непрочитанные — фон и точка; тип — иконка.

```jsx
<NotificationList items={notes} onMarkAll={markAll} />
```

<details><summary>Props</summary>

```ts
export interface NotificationItem { id: string; type?: 'approval' | 'birthday' | 'import' | 'system' | 'warning' | 'document'; title: string; text?: string; time: string; read?: boolean }
export function NotificationList(p: { items: NotificationItem[]; onOpen?: (n: NotificationItem) => void; onMarkAll?: () => void; emptyText?: string }): JSX.Element;
```
</details>

### CommandPalette

Быстрый поиск по системе (Ctrl+K): сотрудники, подразделения, разделы, действия. Группы, ↑/↓, Enter, Esc.

```jsx
<CommandPalette open={open} onClose={close} items={index} onSelect={go} />
```

<details><summary>Props</summary>

```ts
export interface CommandItem { id: string; group: string; label: string; meta?: string; icon?: string }
export function CommandPalette(p: { open: boolean; onClose?: () => void; items: CommandItem[]; onSelect?: (i: CommandItem) => void; placeholder?: string; inline?: boolean }): JSX.Element | null;
```
</details>

### PrintSheet

Печатная форма A4: приказ, справка, выписка. Шапка организации, номер, дата, подписи. @media print скрывает интерфейс (sidebar, кнопки, [data-print="hide"]).

```jsx
<PrintSheet docTitle="Приказ о приёме на работу" number="127-к" date="12.12.2026" signers={[{ role: "Генеральный директор", name: "…" }]}>…</PrintSheet>
```

<details><summary>Props</summary>

```ts
export function PrintSheet(p: { org?: string; docTitle: string; number?: string; date: string; city?: string; children: React.ReactNode; signers?: { role: string; name: string }[]; logo?: React.ReactNode }): JSX.Element;
```
</details>
