import React from 'react';

export function ColumnSettings({ columns, visible, onChange, onReset, label = 'Столбцы' }) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!open) return;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const k = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open]);
  const toggle = (key) => onChange(visible.includes(key) ? visible.filter((k) => k !== key) : visible.concat(key));
  return (
    <div className="ttl-menu-wrap" ref={ref}>
      <button type="button" className="ttl-btn ttl-btn--secondary ttl-btn--compact" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <i className="fa-solid fa-table-columns" aria-hidden="true"></i><span>{label}</span>
      </button>
      {open ? (
        <div className="ttl-menu" role="group" aria-label="Видимые столбцы" style={{ padding: 8 }}>
          {columns.map((c) => (
            <label key={c.key} className="ttl-check" style={{ minHeight: 36, padding: '0 6px' }}>
              <input type="checkbox" checked={visible.includes(c.key)} disabled={c.required} onChange={() => toggle(c.key)} />
              <span>{c.label}{c.required ? <span style={{ color: 'var(--text-muted)', fontSize: 12 }}> · всегда</span> : null}</span>
            </label>
          ))}
          {onReset ? <div style={{ borderTop: '1px solid var(--border-divider)', marginTop: 6, paddingTop: 6 }}><button type="button" className="ttl-menu__item" onClick={onReset}><i className="fa-solid fa-rotate-left" aria-hidden="true"></i>Вернуть по умолчанию</button></div> : null}
        </div>
      ) : null}
    </div>
  );
}
