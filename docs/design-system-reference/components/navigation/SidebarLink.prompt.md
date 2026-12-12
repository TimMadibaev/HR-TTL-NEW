Пункт боковой навигации: иконка, подпись, счётчик; активный — мягкая синяя подсветка.

```jsx
<SidebarLink icon="fa-solid fa-users" label="Сотрудники" href="/employees" active />
```

**Статус:** существует. Источник: apps/web/src/components/workspace-navigation.tsx; min-height 46 px, радиус ~10 px (globals.css).

- Активный: фон --color-primary-subtle, текст --color-primary-hover, 600; aria-current="page".
