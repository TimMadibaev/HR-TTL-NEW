function StructureScreen({ notify }) {
  const { PageHeader, Button, Card, OrgTree, Dialog, SearchableSelect, Alert, DropdownMenu } = window.TTL;
  const [tree, setTree] = React.useState(window.TTL_DATA.tree);
  const [sel, setSel] = React.useState('net');
  const [moving, setMoving] = React.useState(null);
  const [parent, setParent] = React.useState('');
  const parents = [];
  tree.forEach((n) => { if (n.type === 'division') parents.push({ value: n.id, label: n.name, path: 'Верхний уровень' }); });
  const confirmMove = () => {
    const node = moving;
    const strip = (list) => list.filter((n) => n.id !== node.id).map((n) => Object.assign({}, n, n.children ? { children: strip(n.children) } : {}));
    const next = strip(tree).map((n) => n.id === parent ? Object.assign({}, n, { children: (n.children || []).concat(Object.assign({}, node, { status: 'pending' })) }) : n);
    setTree(next); setMoving(null); setParent('');
    notify('Перемещение отправлено на согласование', '«' + node.name + '» сохранит текущее место до решения директора.');
  };
  return (
    <div>
      <PageHeader title="Структура компании" description="Подразделения, должности руководства и подчинённость" actions={<DropdownMenu label="Добавить" icon="fa-solid fa-plus" items={[{ label: 'Департамент', icon: 'fa-solid fa-building' }, { label: 'Отдел', icon: 'fa-solid fa-sitemap' }, { label: 'Должность прямого подчинения', icon: 'fa-solid fa-user-tie' }]} />} />
      <div style={{ marginBottom: 16 }}><Alert variant="info">Перетащите отдел за ручку или выберите «Переместить в…» в меню узла. Перемещение вступит в силу после решения генерального директора.</Alert></div>
      <Card flush><div style={{ padding: 12, overflowX: 'auto' }}><div style={{ minWidth: 560 }}><OrgTree nodes={tree} selectedId={sel} onSelect={setSel} onMoveRequest={(n) => setMoving(n)} /></div></div></Card>
      <Dialog open={!!moving} onClose={() => setMoving(null)} title={moving ? 'Переместить «' + moving.name + '»' : ''} footer={<><Button variant="secondary" onClick={() => setMoving(null)}>Отмена</Button><Button disabled={!parent} onClick={confirmMove}>Отправить на согласование</Button></>}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <SearchableSelect label="Новый родитель" required value={parent} onChange={setParent} options={parents} hint="Доступны только департаменты. Отдел нельзя переместить внутрь самого себя." />
          <Alert variant="warning">Вместе с отделом переместятся 12 сотрудников и 6 штатных единиц.</Alert>
        </div>
      </Dialog>
    </div>
  );
}

function StaffingScreen() {
  const { PageHeader, Button, FilterBar, TextInput, Select, StaffingUnitRow, Tabs, VacancyItem } = window.TTL;
  const [tab, setTab] = React.useState('units');
  const [dep, setDep] = React.useState('');
  const units = window.TTL_DATA.staffing.filter((u) => !dep || u.department === dep);
  const deps = Array.from(new Set(window.TTL_DATA.staffing.map((u) => u.department))).sort((a, b) => a.localeCompare(b, 'ru'));
  return (
    <div>
      <PageHeader title="Штат и вакансии" description="Штатные единицы по подразделениям: ставки, занятость, вакансии" actions={<Button icon="fa-solid fa-plus">Новая штатная единица</Button>} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Tabs label="Штат" value={tab} onChange={setTab} tabs={[{ id: 'units', label: 'Штатные единицы', count: 7 }, { id: 'vac', label: 'Вакансии', count: 4 }]} />
        {tab === 'units' ? <>
          <FilterBar chips={dep ? [{ label: 'Подразделение: ' + dep, onRemove: () => setDep('') }] : []} onReset={() => setDep('')}>
            <div className="ttl-filterbar__search"><TextInput icon="fa-solid fa-magnifying-glass" placeholder="Код или должность" aria-label="Поиск штатной единицы" /></div>
            <div className="ttl-filterbar__item" style={{ flexBasis: 260 }}><Select aria-label="Подразделение" placeholder="" value={dep} onChange={(e) => setDep(e.target.value)} options={[{ value: '', label: 'Все подразделения' }].concat(deps.map((d) => ({ value: d, label: d })))} /></div>
          </FilterBar>
          <div className="ttl-table-hint"><i className="fa-solid fa-arrows-left-right" aria-hidden="true"></i>Таблицу можно прокрутить по горизонтали</div>
          <div className="ttl-table-wrap" role="region" aria-label="Штатные единицы" tabIndex={0}>
            <table className="ttl-table" style={{ minWidth: 860 }}>
              <thead><tr><th>Код</th><th>Подразделение</th><th>Должность</th><th className="is-num">Ставок</th><th className="is-num">Занято</th><th className="is-center">Вакантно</th><th className="is-actions"><span className="ttl-sr">Действия</span></th></tr></thead>
              <tbody>{units.map((u) => <StaffingUnitRow key={u.code} unit={u} />)}</tbody>
            </table>
          </div>
        </> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <VacancyItem position="Специалист по закупкам" department="Отдел логистики" count={2} since="02.10.2026" overdue />
            <VacancyItem position="Инженер связи" department="Отдел сетей" count={1} since="14.11.2026" />
            <VacancyItem position="Водитель" department="Хозяйственный отдел" count={1} since="01.12.2026" />
          </div>
        )}
      </div>
    </div>
  );
}

function ApprovalsScreen({ notify }) {
  const { PageHeader, Tabs, ApprovalCard, ConfirmDialog, Textarea, EmptyState } = window.TTL;
  const [items, setItems] = React.useState(window.TTL_DATA.approvals);
  const [tab, setTab] = React.useState('pending');
  const [rejecting, setRejecting] = React.useState(null);
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(null);
  const groups = { pending: ['pending'], draft: ['draft'], history: ['approved', 'rejected', 'applied'] };
  const list = items.filter((a) => groups[tab].includes(a.status));
  const setStatus = (id, status, extra) => setItems((xs) => xs.map((x) => x.id === id ? Object.assign({}, x, { status: status }, extra || {}) : x));
  const approve = (a) => { setBusy(a.id); setTimeout(() => { setBusy(null); setStatus(a.id, 'approved'); notify('Проект утверждён', 'Изменение вступит в силу ' + (a.effective || 'после применения') + '.'); }, 600); };
  return (
    <div>
      <PageHeader title="Согласования" description="Проекты изменений структуры, штата и кадровых данных" />
      <div style={{ marginBottom: 20 }}>
        <Tabs label="Очереди согласования" value={tab} onChange={setTab} tabs={[{ id: 'pending', label: 'Ожидают решения', count: items.filter((a) => a.status === 'pending').length }, { id: 'draft', label: 'Черновики', count: items.filter((a) => a.status === 'draft').length }, { id: 'history', label: 'История' }]} />
      </div>
      {list.length ? (
        <div className="grid-2">
          {list.map((a) => <ApprovalCard key={a.id} project={a} role={a.status === 'draft' ? 'hr' : 'director'} loading={busy === a.id}
            onApprove={() => approve(a)} onReject={() => { setReason(''); setRejecting(a); }}
            onSubmit={() => { setStatus(a.id, 'pending'); notify('Проект отправлен на согласование', 'Генеральный директор получит уведомление.'); }} />)}
        </div>
      ) : <div className="ttl-card"><EmptyState title="Нет проектов в этой очереди" icon="fa-solid fa-stamp">Новые проекты появятся здесь после отправки кадровой службой.</EmptyState></div>}
      <ConfirmDialog open={!!rejecting} tone="warning" title={rejecting ? 'Отклонить «' + rejecting.title + '»?' : ''} confirmLabel="Отклонить проект" onClose={() => setRejecting(null)}
        onConfirm={() => { if (!reason.trim()) return; setStatus(rejecting.id, 'rejected', { reason: reason }); setRejecting(null); notify('Проект отклонён', 'Автор увидит причину в карточке проекта.'); }}>
        <p style={{ margin: '0 0 14px' }}>Проект вернётся автору. Изменения не будут применены.</p>
        <Textarea label="Причина отклонения" required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </ConfirmDialog>
    </div>
  );
}

function BirthdaysScreen() {
  const { PageHeader, Card, BirthdayCalendar, BirthdayItem, Tabs, EmptyState } = window.TTL;
  const t = window.TTL_DATA.today;
  const all = birthdaysSorted();
  const [month, setMonth] = React.useState(t.m);
  const [day, setDay] = React.useState(null);
  const [tab, setTab] = React.useState('near');
  const counts = {};
  all.forEach((p) => { const [d, m] = p.birth.split('.').map(Number); if (m - 1 === month) counts[d] = (counts[d] || 0) + 1; });
  const byDay = day ? all.filter((p) => { const [d, m] = p.birth.split('.').map(Number); return d === day && m - 1 === month; }) : null;
  const near = all.slice(0, 10);
  const rest = all.slice(10);
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const row = (p, up) => <BirthdayItem key={p.id} upcoming={up} daysLeft={p.daysLeft} person={{ name: p.name, position: p.position, birthDate: p.birth }} />;
  return (
    <div>
      <PageHeader title="Дни рождения" description="Календарь и ближайшие даты. Фото показываются только с согласия сотрудника." />
      <div className="grid-bd">
        <Card><BirthdayCalendar year={t.y} month={month} today={month === t.m ? t.d : undefined} counts={counts} selected={day} onSelect={setDay} onPrev={() => { setDay(null); setMonth((m) => (m + 11) % 12); }} onNext={() => { setDay(null); setMonth((m) => (m + 1) % 12); }} /></Card>
        <Card title={byDay ? day + ' ' + MONTHS[month] : null}>
          {byDay ? (byDay.length ? <div style={{ margin: '0 -12px' }}>{byDay.map((p) => row(p, true))}</div> : <EmptyState title="В этот день нет дней рождения" icon="fa-solid fa-cake-candles" />) : <>
            <div style={{ marginBottom: 12 }}><Tabs variant="pill" value={tab} onChange={setTab} tabs={[{ id: 'near', label: 'Ближайшие 10' }, { id: 'rest', label: 'Остальные', count: rest.length }]} /></div>
            {tab === 'near' ? <div style={{ margin: '0 -12px' }}>{near.map((p) => row(p, true))}</div> : <div style={{ maxHeight: 360, overflowY: 'auto', margin: '0 -12px' }} tabIndex={0} role="region" aria-label="Остальные дни рождения">{rest.map((p) => row(p, false))}</div>}
          </>}
        </Card>
      </div>
    </div>
  );
}

function PlaceholderScreen({ title }) {
  const { PageHeader, Card, EmptyState } = window.TTL;
  return (
    <div>
      <PageHeader title={title} />
      <Card><EmptyState icon="fa-regular fa-object-group" title="Экран не воссоздан в UI kit">Исходный код раздела не был доступен. Соберите его из компонентов библиотеки по шаблонам в docs/PATTERNS.md.</EmptyState></Card>
    </div>
  );
}
