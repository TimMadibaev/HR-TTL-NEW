/* Синтетические данные UI kit. Все персоны вымышлены. */
window.TTL_DATA = {
  today: { d: 12, m: 11, y: 2026 },
  user: { name: 'Шарипова Мадина', role: 'Кадровый специалист', initials: 'ШМ' },
  employees: [
    { id: 1, tab: '004127', name: 'Каримова Нигина Рустамовна', position: 'Ведущий инженер', department: 'Отдел сетей', path: 'Технический департамент', status: 'active', hired: '01.09.2021', birth: '15.12.1988', phone: '+992 90 000 12 34' },
    { id: 2, tab: '003318', name: 'Рахимов Фарход', position: 'Специалист по закупкам', department: 'Отдел логистики', path: 'Коммерческий департамент', status: 'vacation', hired: '15.03.2019', birth: '03.02.1990' },
    { id: 3, tab: '005502', name: 'Давлатов Сухроб Абдуллоевич', position: 'Юрист', department: 'Юридический отдел', path: 'Аппарат управления', status: 'active', hired: '02.11.2023', birth: '23.12.1993' },
    { id: 4, tab: '002211', name: 'Назарова Зарина', position: 'Бухгалтер', department: 'Бухгалтерия', path: 'Финансовый департамент', status: 'active', hired: '10.01.2018', birth: '12.12.1991' },
    { id: 5, tab: '004890', name: 'Сафаров Бехруз', position: 'Инженер связи', department: 'Отдел сетей', path: 'Технический департамент', status: 'active', hired: '20.06.2022', birth: '15.12.1995' },
    { id: 6, tab: '001907', name: 'Ғаффорова Ҷамила Қодирӣ', position: 'Начальник отдела кадров', department: 'Отдел кадров', path: 'Аппарат управления', status: 'active', hired: '05.04.2015', birth: '28.12.1982' },
    { id: 7, tab: '005730', name: 'Мирзоев Далер', position: 'Водитель', department: 'Хозяйственный отдел', path: 'Аппарат управления', status: 'dismissed', hired: '11.08.2020', birth: '22.01.1979' },
    { id: 8, tab: '004455', name: 'Юсупова Шахло', position: 'Оператор центра мониторинга', department: 'Центр мониторинга', path: 'Технический департамент', status: 'active', hired: '01.02.2024', birth: '03.01.1997' },
    { id: 9, tab: '003020', name: 'Холматов Ҳусейн', position: 'Системный администратор', department: 'Центр мониторинга', path: 'Технический департамент', status: 'vacation', hired: '17.09.2017', birth: '09.03.1986' },
    { id: 10, tab: '002874', name: 'Исмоилова Мадина', position: 'Экономист', department: 'Планово-экономический отдел', path: 'Финансовый департамент', status: 'active', hired: '22.05.2019', birth: '19.12.1990' },
    { id: 11, tab: '005911', name: 'Олимов Фирӯз', position: 'Инженер связи', department: 'Отдел сетей', path: 'Технический департамент', status: 'active', hired: '14.10.2025', birth: '30.12.1998' },
    { id: 12, tab: '003646', name: 'Каримов Шерзод', position: 'Специалист по охране труда', department: 'Хозяйственный отдел', path: 'Аппарат управления', status: 'active', hired: '03.03.2021', birth: '07.01.1984' }
  ],
  tree: [
    { id: 'ceo', name: 'Генеральный директор', type: 'position', locked: true, meta: 'Прямое подчинение' },
    { id: 'cfo-adv', name: 'Советник генерального директора', type: 'position', meta: 'Прямое подчинение · 1 ставка' },
    { id: 'apparat', name: 'Аппарат управления', type: 'division', meta: '22 сотрудника', children: [
      { id: 'hr', name: 'Отдел кадров', meta: '5 сотрудников' },
      { id: 'law', name: 'Юридический отдел', meta: '3 сотрудника' },
      { id: 'house', name: 'Хозяйственный отдел', meta: '9 сотрудников · 1 вакансия' }
    ] },
    { id: 'tech', name: 'Технический департамент', type: 'division', meta: '48 сотрудников', children: [
      { id: 'net', name: 'Отдел сетей', meta: '12 сотрудников · 1 вакансия' },
      { id: 'noc', name: 'Центр мониторинга', meta: '9 сотрудников' }
    ] },
    { id: 'fin', name: 'Финансовый департамент', type: 'division', meta: '14 сотрудников', children: [
      { id: 'acc', name: 'Бухгалтерия', meta: '6 сотрудников' },
      { id: 'plan', name: 'Планово-экономический отдел', meta: '4 сотрудника' }
    ] },
    { id: 'com', name: 'Коммерческий департамент', type: 'division', meta: '31 сотрудник', children: [
      { id: 'log', name: 'Отдел логистики', meta: '7 сотрудников · 2 вакансии' }
    ] }
  ],
  staffing: [
    { code: 'АУ-ОК-001', department: 'Отдел кадров', path: 'Аппарат управления', position: 'Начальник отдела кадров', rates: 1, occupied: 1, vacant: 0 },
    { code: 'АУ-ОК-002', department: 'Отдел кадров', path: 'Аппарат управления', position: 'Кадровый специалист', rates: 3, occupied: 3, vacant: 0 },
    { code: 'АУ-ХО-004', department: 'Хозяйственный отдел', path: 'Аппарат управления', position: 'Водитель', rates: 4, occupied: 3, vacant: 1 },
    { code: 'ТД-ОС-014', department: 'Отдел сетей', path: 'Технический департамент', position: 'Инженер связи', rates: 6, occupied: 5, vacant: 1 },
    { code: 'ТД-ЦМ-002', department: 'Центр мониторинга', path: 'Технический департамент', position: 'Оператор центра мониторинга', rates: 5.5, occupied: 5.5, vacant: 0 },
    { code: 'ФД-Б-003', department: 'Бухгалтерия', path: 'Финансовый департамент', position: 'Бухгалтер', rates: 2.5, occupied: 2.5, vacant: 0 },
    { code: 'КД-ОЛ-007', department: 'Отдел логистики', path: 'Коммерческий департамент', position: 'Специалист по закупкам', rates: 4, occupied: 2, vacant: 2 }
  ],
  approvals: [
    { id: 'p1', kind: 'Перемещение подразделения', kindIcon: 'fa-solid fa-sitemap', title: 'Отдел сетей → Технический департамент', status: 'pending', changes: [{ field: 'Родитель', from: 'Департамент ИТ', to: 'Технический департамент' }], author: 'Шарипова М.', created: '09.12.2026', effective: '01.01.2027' },
    { id: 'p2', kind: 'Изменение штатного расписания', kindIcon: 'fa-solid fa-table-list', title: 'Отдел логистики: +1 ставка «Специалист по закупкам»', status: 'pending', changes: [{ field: 'Ставок', from: '3', to: '4' }], author: 'Ғаффорова Ҷ.', created: '11.12.2026', effective: '15.12.2026' },
    { id: 'p3', kind: 'Перевод сотрудника', kindIcon: 'fa-solid fa-user-pen', title: 'Сафаров Бехруз — Ведущий инженер', status: 'draft', changes: [{ field: 'Должность', from: 'Инженер связи', to: 'Ведущий инженер' }], author: 'Шарипова М.', created: '12.12.2026' },
    { id: 'p4', kind: 'Новая должность', kindIcon: 'fa-solid fa-user-tie', title: 'Советник генерального директора', status: 'approved', author: 'Ғаффорова Ҷ.', created: '01.12.2026', effective: '05.12.2026' },
    { id: 'p5', kind: 'Изменение справочника', kindIcon: 'fa-solid fa-book', title: 'Переименование «Склад» → «Хозяйственный отдел»', status: 'rejected', reason: 'Название должно совпадать с приказом № 41 от 28.11.2026. Уточните формулировку.', author: 'Шарипова М.', created: '29.11.2026' }
  ]
};
