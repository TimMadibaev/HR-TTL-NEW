Множественный выбор с поиском и чипами (роли, подразделения в фильтре, получатели уведомления).

```jsx
<MultiSelect label="Роли" value={roles} onChange={setRoles} options={[{ value: 'hr', label: 'Кадровый специалист' }, { value: 'head', label: 'Руководитель подразделения' }]} />
```

**Статус:** создать.

- Чип: --color-primary-subtle, рамка --color-primary-border, крестик с доступным именем «Убрать …».
- Backspace в пустом поле удаляет последний выбор.
