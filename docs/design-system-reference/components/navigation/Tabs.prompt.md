Вкладки внутри страницы (underline) или сегментированный переключатель (pill); не сдвигают layout при переключении.

```jsx
<Tabs label="Разделы пользователей" value={tab} onChange={setTab} tabs={[{ id: 'accounts', label: 'Учётные записи', count: 48 }, { id: 'access', label: 'Права доступа' }]} />
```

**Статус:** существует (пример: /users?tab=access) — нормализовать.

- Активная: --color-primary-subtle + нижняя линия 2 px primary; текст --color-primary-hover.
- Клавиатура: ←/→, Home/End (автоактивация). Панель: role="tabpanel", aria-labelledby="tab-<id>".
- Состояние вкладки отражается в URL (?tab=).
