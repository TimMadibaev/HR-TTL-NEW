function EmployeesScreen({ onOpen, notify }) {
  const { PageHeader, Button, FilterBar, TextInput, Select, DataTable, Avatar, StatusBadge, Pagination, OverflowMenu, Dialog, SearchableSelect, EmptyState } = window.TTL;
  const all = window.TTL_DATA.employees;
  const [q, setQ] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [sort, setSort] = React.useState({ key: 'name', dir: 'asc' });
  const [page, setPage] = React.useState(1);
  const [add, setAdd] = React.useState(false);
  const [pos, setPos] = React.useState('');
  const labels = { active: 'Действующий', vacation: 'В отпуске', dismissed: 'Уволен' };
  const rows = all
    .filter((e) => !q || (e.name + ' ' + e.tab).toLowerCase().includes(q.toLowerCase()))
    .filter((e) => !status || e.status === status)
    .slice().sort((a, b) => String(a[sort.key]).localeCompare(String(b[sort.key]), 'ru') * (sort.dir === 'asc' ? 1 : -1));
  const chips = [];
  if (q) chips.push({ label: 'Поиск: ' + q, onRemove: () => setQ('') });
  if (status) chips.push({ label: 'Статус: ' + labels[status], onRemove: () => setStatus('') });
  const posOpts = window.TTL_DATA.staffing.map((s) => ({ value: s.code, label: s.position, path: s.path + ' › ' + s.department, meta: s.vacant ? 'вакантно ' + s.vacant : 'занято' }));
  return (
    <div>
      <PageHeader title="Сотрудники" description="Реестр сотрудников, кадровые данные и документы" actions={<><Button variant="secondary" icon="fa-solid fa-file-excel">Экспорт</Button><Button icon="fa-solid fa-plus" onClick={() => setAdd(true)}>Добавить сотрудника</Button></>} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <FilterBar resultText={'Найдено ' + rows.length} chips={chips} onReset={() => { setQ(''); setStatus(''); }}>
          <div className="ttl-filterbar__search"><TextInput icon="fa-solid fa-magnifying-glass" placeholder="ФИО или табельный номер" aria-label="Поиск сотрудника" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="ttl-filterbar__item"><Select aria-label="Статус" placeholder="" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: '', label: 'Все статусы' }, { value: 'active', label: 'Действующие' }, { value: 'vacation', label: 'В отпуске' }, { value: 'dismissed', label: 'Уволенные' }]} /></div>
        </FilterBar>
        <DataTable caption="Сотрудники" rows={rows} sort={sort} onSort={setSort} onRowClick={(r) => onOpen(r.id)} minWidth={820}
          empty={<EmptyState variant="search" actions={<Button variant="secondary" size="compact" onClick={() => { setQ(''); setStatus(''); }}>Сбросить фильтры</Button>} />}
          columns={[
            { key: 'name', label: 'ФИО', sortable: true, render: (r) => <div className="ttl-person"><Avatar name={r.name} size={36} /><div style={{ minWidth: 0 }}><div className="ttl-person__name">{r.name}</div><div className="ttl-person__meta">{r.position}</div></div></div> },
            { key: 'tab', label: 'Таб. №', nowrap: true, sortable: true, render: (r) => <span className="ttl-code">{r.tab}</span> },
            { key: 'department', label: 'Подразделение', sortable: true, render: (r) => <div><div>{r.department}</div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.path}</div></div> },
            { key: 'hired', label: 'Дата приёма', nowrap: true },
            { key: 'status', label: 'Статус', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'act', label: <span className="ttl-sr">Действия</span>, actions: true, render: (r) => <span onClick={(e) => e.stopPropagation()}><OverflowMenu label={'Действия: ' + r.name} items={[{ label: 'Открыть карточку', icon: 'fa-regular fa-id-card', onSelect: () => onOpen(r.id) }, { label: 'Перевести', icon: 'fa-solid fa-arrow-right-arrow-left' }, { label: 'Печать удостоверения', icon: 'fa-solid fa-print' }, { separator: true }, { label: 'Уволить', icon: 'fa-solid fa-user-slash', danger: true }]} /></span> }
          ]} />
        <Pagination page={page} pageCount={21} total={412} onChange={setPage} />
      </div>
      <Dialog open={add} onClose={() => setAdd(false)} title="Новый сотрудник" footer={<><Button variant="secondary" onClick={() => setAdd(false)}>Отмена</Button><Button onClick={() => { setAdd(false); notify('Черновик сотрудника создан', 'Отправьте его на согласование из раздела «Согласования».'); }}>Создать черновик</Button></>}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
          <TextInput label="Фамилия" required />
          <TextInput label="Имя" required />
          <TextInput label="Отчество" />
          <TextInput label="Дата рождения" type="date" required hint="ДД.ММ.ГГГГ" />
          <div style={{ gridColumn: '1 / -1' }}><SearchableSelect label="Штатная единица" required value={pos} onChange={setPos} options={posOpts} /></div>
        </div>
      </Dialog>
    </div>
  );
}

function EmployeeProfile({ id, onBack, notify }) {
  const { BackLink, ProfileHeader, Button, Tabs, Card, DefinitionList, DocumentRow, FileUpload, ApprovalTimeline } = window.TTL;
  const e = window.TTL_DATA.employees.find((x) => x.id === id) || window.TTL_DATA.employees[0];
  const [tab, setTab] = React.useState('data');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <BackLink href="#" onClick={(ev) => { ev.preventDefault(); onBack(); }}>К списку сотрудников</BackLink>
      <ProfileHeader canEdit employee={{ name: e.name, position: e.position, department: e.path + ' › ' + e.department, status: e.status, pending: e.id === 5 }} onEditPhoto={() => notify('Выберите файл фото', 'JPG или PNG до 5 МБ.')}
        actions={<><Button variant="secondary" icon="fa-solid fa-pen">Изменить данные</Button><Button variant="tertiary" icon="fa-solid fa-print">Удостоверение</Button></>} />
      <Tabs label="Разделы карточки" value={tab} onChange={setTab} tabs={[{ id: 'data', label: 'Кадровые данные' }, { id: 'assign', label: 'Назначения' }, { id: 'docs', label: 'Документы', count: 3 }]} />
      <div role="tabpanel" id={'panel-' + tab} aria-labelledby={'tab-' + tab}>
        {tab === 'data' ? (
          <div className="grid-2">
            <Card title="Основное"><DefinitionList items={[{ term: 'Табельный номер', desc: <span className="ttl-code">{e.tab}</span> }, { term: 'Дата рождения', desc: e.birth }, { term: 'Дата приёма', desc: e.hired }, { term: 'Семейное положение', desc: '' }]} /></Card>
            <Card title="Контакты"><DefinitionList items={[{ term: 'Телефон', desc: e.phone || '' }, { term: 'Корпоративная почта', desc: 'user' + e.tab + '@ttl.tj' }, { term: 'Офис', desc: 'Душанбе, главный офис' }]} /></Card>
          </div>
        ) : null}
        {tab === 'assign' ? (
          <Card title="История назначений"><ApprovalTimeline steps={[{ state: 'done', title: e.position + ' · ' + e.department, actor: 'Приказ № 214', date: 'с ' + e.hired }, { state: 'done', title: 'Приём на работу', actor: 'Приказ № 117', date: e.hired }]} /></Card>
        ) : null}
        {tab === 'docs' ? (
          <Card title="Документы" subtitle="Конфиденциальные файлы видны только кадровой службе">
            <div style={{ marginBottom: 16 }}><FileUpload hint="PDF, DOCX или JPG, до 10 МБ" multiple onFiles={(f) => notify('Загружено файлов: ' + f.length)} /></div>
            <DocumentRow name="Трудовой договор № 127.pdf" size="412 КБ" date={e.hired} status="sensitive" statusLabel="Конфиденциально" canDelete />
            <DocumentRow name="Копия паспорта.jpg" type="img" size="1,2 МБ" date={e.hired} status="sensitive" statusLabel="Конфиденциально" canDelete />
            <DocumentRow name="Приказ о переводе.docx" type="doc" size="88 КБ" date="09.12.2026" status="pending" />
          </Card>
        ) : null}
      </div>
    </div>
  );
}
