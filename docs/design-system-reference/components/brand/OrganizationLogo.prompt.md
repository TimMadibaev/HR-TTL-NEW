Логотип и название организации из профиля (organization-brand.tsx); при отсутствии файла — текстовый fallback-знак с инициалами.

```jsx
<OrganizationLogo name="ЗАО «ТТЛ»" shortName="ТТЛ" subtitle="Единая кадровая система" />
```

**Статус:** существует. Источник: apps/web/src/components/organization-brand.tsx (динамический бренд).

- Логотип 44×44 px на панели входа; в sidebar 36 px. object-fit: contain.
- Запрещено: CSS-фильтры, blend mode, затемнение, декоративная тень, перерисовка логотипа.
