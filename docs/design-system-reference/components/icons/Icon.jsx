import React from 'react';

export const ICONS = {
  nav: {
    dashboard: 'fa-solid fa-gauge', structure: 'fa-solid fa-sitemap', staffing: 'fa-solid fa-table-list', employees: 'fa-solid fa-users',
    birthdays: 'fa-solid fa-cake-candles', notifications: 'fa-regular fa-bell', approvals: 'fa-solid fa-stamp', reports: 'fa-solid fa-chart-column',
    imports: 'fa-solid fa-file-import', printJobs: 'fa-solid fa-id-card', dictionaries: 'fa-solid fa-book', users: 'fa-solid fa-user-shield',
    operations: 'fa-solid fa-server', breakGlass: 'fa-solid fa-key', menu: 'fa-solid fa-bars'
  },
  action: {
    add: 'fa-solid fa-plus', edit: 'fa-solid fa-pen', delete: 'fa-regular fa-trash-can', search: 'fa-solid fa-magnifying-glass', close: 'fa-solid fa-xmark',
    more: 'fa-solid fa-ellipsis', send: 'fa-solid fa-paper-plane', approve: 'fa-solid fa-check', reject: 'fa-solid fa-xmark', move: 'fa-solid fa-arrow-right-arrow-left',
    drag: 'fa-solid fa-grip-vertical', download: 'fa-solid fa-download', upload: 'fa-solid fa-arrow-up-from-bracket', print: 'fa-solid fa-print',
    export: 'fa-solid fa-file-excel', archive: 'fa-solid fa-box-archive', back: 'fa-solid fa-arrow-left', show: 'fa-regular fa-eye', hide: 'fa-regular fa-eye-slash',
    help: 'fa-regular fa-circle-question', route: 'fa-solid fa-route', openCard: 'fa-regular fa-id-card', language: 'fa-solid fa-language'
  },
  status: {
    active: 'fa-solid fa-circle-check', vacation: 'fa-solid fa-umbrella-beach', dismissed: 'fa-solid fa-user-slash', draft: 'fa-solid fa-pen',
    pending: 'fa-solid fa-hourglass-half', approved: 'fa-solid fa-check', rejected: 'fa-solid fa-xmark', applied: 'fa-solid fa-box-archive',
    vacant: 'fa-solid fa-user-plus', overdue: 'fa-solid fa-clock', sensitive: 'fa-solid fa-shield-halved', forbidden: 'fa-solid fa-lock', invalid: 'fa-solid fa-ban'
  },
  feedback: {
    info: 'fa-solid fa-circle-info', success: 'fa-solid fa-circle-check', warning: 'fa-solid fa-triangle-exclamation', danger: 'fa-solid fa-circle-exclamation',
    empty: 'fa-regular fa-folder-open', notFound: 'fa-regular fa-compass', offline: 'fa-solid fa-wifi', scroll: 'fa-solid fa-arrows-left-right'
  },
  entity: {
    division: 'fa-solid fa-building', department: 'fa-solid fa-sitemap', position: 'fa-solid fa-user-tie', person: 'fa-solid fa-user', personEdit: 'fa-solid fa-user-pen',
    pdf: 'fa-solid fa-file-pdf', doc: 'fa-solid fa-file-word', img: 'fa-solid fa-file-image', csv: 'fa-solid fa-file-csv', calendar: 'fa-regular fa-calendar',
    calendarCheck: 'fa-regular fa-calendar-check', author: 'fa-regular fa-user'
  },
  ui: {
    chevronDown: 'fa-solid fa-chevron-down', chevronLeft: 'fa-solid fa-chevron-left', chevronRight: 'fa-solid fa-chevron-right', arrowRight: 'fa-solid fa-arrow-right',
    sort: 'fa-solid fa-sort', sortUp: 'fa-solid fa-sort-up', sortDown: 'fa-solid fa-sort-down', ellipsis: 'fa-solid fa-ellipsis'
  }
};

export function iconClass(name) {
  if (!name) return '';
  if (name.indexOf('fa-') === 0) return name;
  const parts = name.split('.');
  const group = ICONS[parts[0]];
  return (group && group[parts[1]]) || '';
}

export function Icon({ name, size, color, label, fixedWidth = false, style }) {
  const cls = iconClass(name) + (fixedWidth ? ' fa-fw' : '');
  const st = Object.assign({}, size ? { fontSize: size } : null, color ? { color: color } : null, style || null);
  if (label) return <i className={cls} role="img" aria-label={label} title={label} style={st}></i>;
  return <i className={cls} aria-hidden="true" style={st}></i>;
}

export function PathText({ path, sep = ' › ' }) {
  const parts = String(path || '').split(sep).filter(Boolean);
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6 }}>
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <i className="fa-solid fa-chevron-right" aria-hidden="true" style={{ fontSize: '0.62em', color: 'var(--text-disabled)' }}></i> : null}
          <span>{p}</span>
        </React.Fragment>
      ))}
      <span className="ttl-sr">{parts.join(', ')}</span>
    </span>
  );
}
