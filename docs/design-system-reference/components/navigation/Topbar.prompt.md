Верхняя панель 64 px: кнопка меню (≤1199 px), поиск/контекст, уведомления, профиль пользователя.

```jsx
<Topbar user={{ name: 'Шарипова М.', role: 'Кадровый специалист', initials: 'ШМ' }} notifications={3}><TextInput icon="fa-solid fa-magnifying-glass" placeholder="Поиск сотрудника" aria-label="Поиск сотрудника" /></Topbar>
```

**Статус:** существует. 64 px, sticky, фон --color-surface-translucent (без размытия).
