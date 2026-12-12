Состояние «нет данных» и служебные состояния: пусто, ничего не найдено, ошибка, нет доступа, не найдено, офлайн.

```jsx
<EmptyState variant="search" actions={<Button variant="secondary">Сбросить фильтры</Button>} />
```

**Статус:** расширить. Иконка 56 px в круге --color-muted; заголовок 16/600; текст ≤ 420 px.

- Каждое ключевое представление должно описывать loading / empty / error / success / forbidden.
