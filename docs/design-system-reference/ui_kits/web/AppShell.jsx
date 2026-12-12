const NAV_GROUPS = [
  { items: [
    { label: 'Дашборд', href: '/dashboard', icon: 'fa-solid fa-gauge' },
    { label: 'Структура компании', href: '/structure', icon: 'fa-solid fa-sitemap' },
    { label: 'Штат и вакансии', href: '/staffing', icon: 'fa-solid fa-table-list' },
    { label: 'Сотрудники', href: '/employees', icon: 'fa-solid fa-users' },
    { label: 'Дни рождения', href: '/birthdays', icon: 'fa-solid fa-cake-candles' },
    { label: 'Уведомления', href: '/notifications', icon: 'fa-regular fa-bell', count: 3 },
    { label: 'Согласования', href: '/approvals', icon: 'fa-solid fa-stamp', count: 2 },
    { label: 'Отчёты и экспорт', href: '/reports', icon: 'fa-solid fa-chart-column' },
    { label: 'Импорт данных', href: '/imports', icon: 'fa-solid fa-file-import' },
    { label: 'Печать удостоверений', href: '/print-jobs', icon: 'fa-solid fa-id-card' }
  ] },
  { title: 'Администрирование', admin: true, items: [
    { label: 'Справочники HR', href: '/dictionaries', icon: 'fa-solid fa-book' },
    { label: 'Пользователи и доступ', href: '/users', icon: 'fa-solid fa-user-shield' },
    { label: 'Контроль системы', href: '/operations', icon: 'fa-solid fa-server' },
    { label: 'Аварийный доступ', href: '/break-glass', icon: 'fa-solid fa-key' }
  ] }
];

function useNarrow(q) {
  const [m, setM] = React.useState(() => window.matchMedia(q).matches);
  React.useEffect(() => {
    const mq = window.matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [q]);
  return m;
}

function AppShell({ route, onNavigate, children }) {
  const { Sidebar, Topbar, MobileDrawer, OrganizationLogo, TextInput } = window.TTL;
  const narrow = useNarrow('(max-width: 1199px)');
  const [drawer, setDrawer] = React.useState(false);
  const base = '/' + route.split('/')[1];
  const brand = <OrganizationLogo name="ЗАО «ТТЛ»" shortName="ТТЛ" subtitle="Кадровая система" />;
  const nav = (href) => { setDrawer(false); onNavigate(href); };
  return (
    <div className="app">
      {!narrow ? <Sidebar brand={brand} groups={NAV_GROUPS} current={base} onNavigate={nav} /> : null}
      <div className="app-main">
        <Topbar showMenu={narrow} onMenu={() => setDrawer(true)} user={window.TTL_DATA.user} notifications={3} onNotifications={() => nav('/notifications')}>
          <div className="ttl-hide-sm"><TextInput icon="fa-solid fa-magnifying-glass" placeholder="Поиск сотрудника" aria-label="Поиск сотрудника" /></div>
        </Topbar>
        <main className="app-content">{children}</main>
      </div>
      <MobileDrawer open={drawer} onClose={() => setDrawer(false)}>
        <Sidebar brand={brand} groups={NAV_GROUPS} current={base} onNavigate={nav} />
      </MobileDrawer>
    </div>
  );
}
