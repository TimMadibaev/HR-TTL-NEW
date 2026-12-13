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
