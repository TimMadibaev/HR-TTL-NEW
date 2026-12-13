import React from 'react';
import { Field } from './Field.jsx';
import { MonthGrid, toRu } from './DatePicker.jsx';

export function DateRangePicker({ label, hint, error, required = false, id, from = '', to = '', onChange, today, presets, placeholder = 'Выберите период' }) {
  const auto = 'dr-' + React.useId().replace(/:/g, '');
  const fid = id || auto;
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState([from, to]);
  const base = from || today || new Date().toISOString().slice(0, 10);
  const [ym, setYm] = React.useState([+base.slice(0, 4), +base.slice(5, 7) - 1]);
  const wrap = React.useRef(null);
  React.useEffect(() => { setDraft([from, to]); }, [from, to]);
  React.useEffect(() => {
    if (!open) return;
    const h = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const k = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open]);
  const pick = (iso) => {
    const [a, b] = draft;
    if (!a || b) { setDraft([iso, '']); return; }
    const next = iso < a ? [iso, a] : [a, iso];
    setDraft(next); onChange && onChange(next[0], next[1]); setOpen(false);
  };
  const text = from && to ? toRu(from) + ' – ' + toRu(to) : '';
  return (
    <Field label={label} hint={hint} error={error} required={required} id={fid}>
      <div className="ttl-control" ref={wrap}>
        <button id={fid} type="button" className="ttl-input ttl-input--with-icon ttl-select-btn" aria-expanded={open} aria-invalid={error ? 'true' : undefined} onClick={() => setOpen((o) => !o)}>
          <span style={{ color: text ? 'var(--text-default)' : 'var(--text-muted)' }}>{text || placeholder}</span>
        </button>
        <i className="ttl-control__icon fa-regular fa-calendar" aria-hidden="true"></i>
        <i className="ttl-control__chev fa-solid fa-chevron-down" aria-hidden="true"></i>
        {open ? (
          <div className="ttl-popcal ttl-popcal--range" role="dialog" aria-label="Выбор периода">
            {presets && presets.length ? (
              <div className="ttl-popcal__presets">
                {presets.map((p) => <button key={p.label} type="button" className="ttl-menu__item" onClick={() => { onChange && onChange(p.from, p.to); setOpen(false); }}>{p.label}</button>)}
              </div>
            ) : null}
            <div>
              <MonthGrid year={ym[0]} month={ym[1]} rangeFrom={draft[0]} rangeTo={draft[1]} today={today}
                onMonth={(d) => setYm(([y, m]) => { const n = new Date(y, m + d, 1); return [n.getFullYear(), n.getMonth()]; })} onPick={pick} />
              <div className="ttl-popcal__foot">{draft[0] && !draft[1] ? 'Выберите конечную дату' : 'Выберите начальную дату'}</div>
            </div>
          </div>
        ) : null}
      </div>
    </Field>
  );
}
