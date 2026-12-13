function daysUntil(birth) {
  const t = window.TTL_DATA.today;
  const [d, m] = birth.split('.').map((x) => parseInt(x, 10));
  const now = new Date(t.y, t.m, t.d);
  let next = new Date(t.y, m - 1, d);
  if (next < now) next = new Date(t.y + 1, m - 1, d);
  return Math.round((next - now) / 86400000);
}
function birthdaysSorted() {
  return window.TTL_DATA.employees.filter((e) => e.status !== 'dismissed').map((e) => Object.assign({}, e, { daysLeft: daysUntil(e.birth) })).sort((a, b) => a.daysLeft - b.daysLeft || a.name.localeCompare(b.name, 'ru'));
}

function DashboardScreen({ onNavigate }) {
  const { PageHeader, MetricCard, Card, Button, BirthdayItem, Alert, StatusBadge } = window.TTL;
  const bdays = birthdaysSorted().slice(0, 4);
  const pending = window.TTL_DATA.approvals.filter((a) => a.status === 'pending');
  return (
    <div>
      <PageHeader title="Дашборд" description="Пятница, 12.12.2026 · сводка по кадровым задачам" actions={<Button icon="fa-solid fa-plus" onClick={() => onNavigate('/employees')}>Добавить сотрудника</Button>} />
      <div className="grid-4" style={{ marginBottom: 24 }}>
        <MetricCard icon="fa-solid fa-users" label="Действующие сотрудники" value="412" meta="+6 за месяц" href="#" onClick={(e) => { e.preventDefault(); onNavigate('/employees'); }} />
        <MetricCard icon="fa-solid fa-user-plus" label="Вакантные ставки" value="17" meta="4 открыты более 30 дней" href="#" onClick={(e) => { e.preventDefault(); onNavigate('/staffing'); }} />
        <MetricCard icon="fa-solid fa-stamp" label="Ожидают решения" value={String(pending.length)} meta="1 дольше 3 дней" href="#" onClick={(e) => { e.preventDefault(); onNavigate('/approvals'); }} />
        <MetricCard icon="fa-solid fa-cake-candles" label="Дни рождения на неделе" value="4" meta="Сегодня — 1" href="#" onClick={(e) => { e.preventDefault(); onNavigate('/birthdays'); }} />
      </div>
      <div style={{ marginBottom: 24 }}>
        <Alert variant="warning" title="Проект «Отдел сетей → Технический департамент» ожидает решения 3 дня" actions={<Button size="compact" variant="secondary" onClick={() => onNavigate('/approvals')}>Открыть согласования</Button>}>Генеральный директор получил напоминание 10.12.2026.</Alert>
      </div>
      <div className="grid-2">
        <Card title="Мои задачи" subtitle="Проекты, где нужно ваше действие" actions={<Button variant="tertiary" size="compact" onClick={() => onNavigate('/approvals')}>Все</Button>}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {window.TTL_DATA.approvals.slice(0, 4).map((a) => (
              <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderBottom: '1px solid var(--border-divider)' }}>
                <span className="ttl-tree-node__icon" aria-hidden="true"><i className={a.kindIcon}></i></span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, color: 'var(--text-default)' }}>{a.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.kind} · {a.created}</div>
                </div>
                <StatusBadge status={a.status} />
              </div>
            ))}
          </div>
        </Card>
        <Card title="Ближайшие дни рождения" actions={<Button variant="tertiary" size="compact" onClick={() => onNavigate('/birthdays')}>Календарь</Button>}>
          <div style={{ margin: '0 -12px' }}>{bdays.map((p) => <BirthdayItem key={p.id} upcoming daysLeft={p.daysLeft} person={{ name: p.name, position: p.position, birthDate: p.birth }} />)}</div>
        </Card>
      </div>
    </div>
  );
}
