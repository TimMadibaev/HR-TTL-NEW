import React from 'react';
import { Field } from './Field.jsx';

export function MultiSelect({ label, hint, error, required = false, id, options = [], value = [], onChange, placeholder = 'Выберите значения', emptyText = 'Ничего не найдено' }) {
  const auto = 'ms-' + React.useId().replace(/:/g, '');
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
  const list = options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (v) => { if (onChange) onChange(value.includes(v) ? value.filter((x) => x !== v) : value.concat(v)); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAct((a) => Math.min(a + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAct((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && open && list[act]) { e.preventDefault(); toggle(list[act].value); }
    else if (e.key === 'Backspace' && !q && value.length) toggle(value[value.length - 1]);
    else if (e.key === 'Escape') setOpen(false);
  };
  return (
    <Field label={label} hint={hint} error={error} required={required} id={fid}>
      <div className="ttl-combo" ref={wrap}>
        <div className="ttl-combo__box" onClick={() => setOpen(true)} style={error ? { borderColor: 'var(--color-danger)' } : undefined}>
          {value.map((v) => {
            const o = options.find((x) => x.value === v);
            return (
              <span key={v} className="ttl-chip">{o ? o.label : v}
                <button type="button" aria-label={'Убрать ' + (o ? o.label : v)} onClick={(e) => { e.stopPropagation(); toggle(v); }}><i className="fa-solid fa-xmark" aria-hidden="true"></i></button>
              </span>
            );
          })}
          <input id={fid} role="combobox" aria-expanded={open} aria-controls={fid + '-list'} aria-invalid={error ? 'true' : undefined} value={q} placeholder={value.length ? '' : placeholder} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setAct(0); setOpen(true); }} onKeyDown={onKey} />
          <i className="ttl-control__chev fa-solid fa-chevron-down" aria-hidden="true"></i>
        </div>
        {open ? (
          <ul className="ttl-listbox" role="listbox" aria-multiselectable="true" id={fid + '-list'}>
            {list.length ? list.map((o, i) => (
              <li key={o.value} role="option" aria-selected={value.includes(o.value)} className={'ttl-option' + (i === act ? ' ttl-option--active' : '')} onMouseDown={(e) => { e.preventDefault(); toggle(o.value); }} onMouseEnter={() => setAct(i)}>
                <input type="checkbox" readOnly tabIndex={-1} checked={value.includes(o.value)} style={{ width: 16, height: 16, accentColor: 'var(--action-primary)' }} aria-hidden="true" />
                <span>{o.label}</span>
                {o.meta ? <span className="ttl-option__meta">{o.meta}</span> : null}
              </li>
            )) : <li className="ttl-listbox__empty">{emptyText}</li>}
          </ul>
        ) : null}
      </div>
    </Field>
  );
}
