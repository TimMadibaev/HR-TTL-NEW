Выпадающее меню действий с кнопкой-триггером; основа для OverflowMenu и SplitButton.

```jsx
<DropdownMenu label="Добавить" icon="fa-solid fa-plus" items={[{ label: 'Отдел', icon: 'fa-solid fa-sitemap' }, { label: 'Должность', icon: 'fa-solid fa-user-tie' }]} />
```

**Статус:** создать (в коде не подтверждён; Radix используется только для Dialog).

- Клавиатура: Enter/Space открывает и переводит фокус на первый пункт; ↑/↓ — перемещение; Escape — закрыть и вернуть фокус на триггер; Tab — закрыть.
- Тень: --shadow-floating; радиус 12 px; пункт 40 px.
