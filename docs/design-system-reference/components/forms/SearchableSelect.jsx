import React from 'react';
import { Field } from './Field.jsx';
import { PathText } from '../icons/Icon.jsx';

export function SearchableSelect({ label, hint, error, required = false, id, options = [], value, onChange, placeholder = 'Начните вводить название', emptyText = 'Ничего не найдено' }) {
  const auto = 'cb-' + React.useId().replace(/:/g, '');
  const fid = id || auto;
  const [q, setQ] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const [act, setAct] = React.useState(0);
  const wrap = React.useRef(null);
  React.useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const sel = options.find((o) => o.value === value);
  const list = options.filter((o) => (o.label + ' ' + (o.path || '')).toLowerCase().includes(q.trim().toLowerCase()));
  const pick = (o) => { if (onChange) onChange(o.value); setQ(''); setOpen(false); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAct((a) => Math.min(a + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAct((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && open && list[act]) { e.preventDefault(); pick(list[act]); }
    else if (e.key === 'Escape') setOpen(false);
  };
  const db = [hint && fid + '-hint', error && fid + '-error'].filter(Boolean).join(' ') || undefined;
  return (
    <Field label={label} hint={hint} error={error} required={required} id={fid}>
      <div className="ttl-combo" ref={wrap}>
        <div className="ttl-combo__box" style={error ? { borderColor: 'var(--color-danger)', background: 'var(--field-bg-error)' } : undefined}>
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" style={{ color: 'var(--text-muted)', fontSize: 13, marginLeft: 4 }}></i>
          <input id={fid} role="combobox" aria-expanded={open} aria-controls={fid + '-list'} aria-autocomplete="list" aria-activedescendant={open && list[act] ? fid + '-o-' + act : undefined} aria-invalid={error ? 'true' : undefined} aria-describedby={db} value={open ? q : (sel ? sel.label : '')} placeholder={sel ? sel.label : placeholder} onFocus={() => { setOpen(true); setQ(''); }} onChange={(e) => { setQ(e.target.value); setOpen(true); setAct(0); }} onKeyDown={onKey} />
          <i className="ttl-control__chev fa-solid fa-chevron-down" aria-hidden="true"></i>
        </div>
        {open ? (
          <ul className="ttl-listbox" role="listbox" id={fid + '-list'}>
            {list.length ? list.map((o, i) => (
              <li key={o.value} id={fid + '-o-' + i} role="option" aria-selected={o.value === value} className={'ttl-option' + (i === act ? ' ttl-option--active' : '')} onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setAct(i)}>
                <span style={{ minWidth: 0 }}>{o.label}{o.path ? <span className="ttl-option__path"><PathText path={o.path} /></span> : null}</span>
                {o.meta ? <span className="ttl-option__meta">{o.meta}</span> : null}
                {o.value === value ? <i className="fa-solid fa-check" aria-hidden="true" style={{ marginLeft: o.meta ? 8 : 'auto' }}></i> : null}
              </li>
            )) : <li className="ttl-listbox__empty">{emptyText}</li>}
          </ul>
        ) : null}
      </div>
    </Field>
  );
}
