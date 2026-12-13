Выдвижная навигация слева на ширине ≤ 1199 px; содержит тот же Sidebar.

```jsx
<MobileDrawer open={open} onClose={close}><Sidebar groups={groups} current="/dashboard" /></MobileDrawer>
```

**Статус:** существует (мобильная навигация ≤1199 px) — нормализовать. Ширина min(300px, 100vw − 48px).
