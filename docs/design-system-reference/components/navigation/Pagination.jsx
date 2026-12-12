import React from 'react';

export function Pagination({ page = 1, pageCount = 1, onChange, total, pageSize = 20 }) {
  const go = (p) => { if (p >= 1 && p <= pageCount && p !== page && onChange) onChange(p); };
  const pages = [];
  for (let p = 1; p <= pageCount; p++) {
    if (p === 1 || p === pageCount || Math.abs(p - page) <= 1) pages.push(p);
    else if (pages[pages.length - 1] !== '…') pages.push('…');
  }
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total || page * pageSize);
  return (
    <nav className="ttl-pagination" aria-label="Страницы">
      {total !== undefined ? <span className="ttl-pagination__info">Показано {from}–{to} из {total}</span> : null}
      <button type="button" className="ttl-page" aria-label="Предыдущая страница" disabled={page <= 1} onClick={() => go(page - 1)}><i className="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
      {pages.map((p, i) => p === '…' ? <span key={'e' + i} aria-hidden="true" style={{ color: 'var(--text-muted)', padding: '0 4px', fontSize: 12 }}><i className="fa-solid fa-ellipsis"></i></span> : (
        <button key={p} type="button" className="ttl-page" aria-current={p === page ? 'page' : undefined} aria-label={'Страница ' + p} onClick={() => go(p)}>{p}</button>
      ))}
      <button type="button" className="ttl-page" aria-label="Следующая страница" disabled={page >= pageCount} onClick={() => go(page + 1)}><i className="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
    </nav>
  );
}
