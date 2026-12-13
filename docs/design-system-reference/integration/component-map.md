# Карта компонентов → маршруты → код

Колонка «Файл в коде» подтверждена только для отмеченных ✓. Остальное — догадка: проверьте на этапе 0.

| Компонент (пакет) | Маршруты | Файл в коде | Статус |
| --- | --- | --- | --- |
| Sidebar, SidebarLink, MobileDrawer | все | apps/web/src/components/workspace-navigation.tsx ✓ | существует |
| OrganizationLogo | все, /login | apps/web/src/components/organization-brand.tsx ✓ | существует |
| Токены, Button/IconButton (размеры), фокус, оболочка | все | apps/web/src/app/globals.css ✓ | существует |
| Dialog, ConfirmDialog | все | Radix Dialog (обёртка — найти) | существует, нормализовать |
| Topbar, PageHeader | все | layout рабочего пространства (найти) | существует |
| DataTable, SortableHeader, FilterBar, Pagination | /employees, /staffing, /reports, /print-jobs, /dictionaries, /users | найти | расширить |
| StatusBadge, CountBadge | все | найти | расширить |
| TextInput, Select, SearchableSelect, MultiSelect, Textarea, Checkbox, RadioGroup, Switch, FileUpload, Field | формы | найти | расширить / создать |
| Alert, Toast, ProgressBar, Skeleton, Spinner, EmptyState, ValidationSummary | все | найти | расширить / создать |
| Tabs | /users?tab=access, /employees/:id, /approvals, /staffing | найти | существует, нормализовать |
| EmployeeRow, EmployeeCard, ProfileHeader, PhotoEditor, DocumentRow, DefinitionList | /employees, /employees/:id | найти | существует, нормализовать |
| StaffingUnitRow, VacancyItem | /staffing | найти | существует |
| ApprovalCard, ApprovalTimeline | /approvals, /dashboard | найти | существует, нормализовать |
| OrgTree, TreeNode, DragHandle | /structure | найти | расширить (клавиатура) |
| BirthdayItem, BirthdayCalendar, CalendarDay | /birthdays, /dashboard | найти | существует |
| MetricCard, Card | /dashboard | найти | существует |
| Breadcrumb, BackLink, SidePanel, DropdownMenu, OverflowMenu, SplitButton, Tooltip, Popover | разные | — | создать |
