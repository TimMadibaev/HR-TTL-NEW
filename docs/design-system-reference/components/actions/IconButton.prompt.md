Кнопка-иконка 44×44 для действий строки, панели и закрытия; всегда имеет доступное имя (label) и подсказку.

```jsx
<IconButton icon="fa-regular fa-bell" label="Уведомления" dot />
<IconButton icon="fa-solid fa-pen" label="Изменить фото" variant="ghost" />
```

**Статус:** существует (globals.css: 44×44 px, радиус 12 px).

- Варианты: default (с рамкой), ghost, primary, danger (красный только на hover). compact 36 px — только внутри полей и строк дерева.
- Доступность: aria-label обязателен; title дублирует подпись. Иконка не единственный носитель статуса.
- Запреты: icon-only для главного действия страницы.
