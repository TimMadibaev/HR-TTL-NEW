import React from 'react';
import { Field } from './Field.jsx';

const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const WD = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
function pad(n) { return String(n).padStart(2, '0'); }
export function toRu(iso) { if (!iso) return ''; const [y, m, d] = iso.split('-'); return d + '.' + m + '.' + y; }
export function fromRu(s) { const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s || ''); if (!m) return null; const dt = new Date(+m[3], +m[2] - 1, +m[1]); if (dt.getMonth() !== +m[2] - 1) return null; return m[3] + '-' + m[2] + '-' + m[1]; }
function maskRu(s) { const d = s.replace(/\D/g, '').slice(0, 8); return d.length > 4 ? d.slice(0, 2) + '.' + d.slice(2, 4) + '.' + d.slice(4) : d.length > 2 ? d.slice(0, 2) + '.' + d.slice(2) : d; }

export function MonthGrid({ year, month, value, rangeFrom, rangeTo, min, max, today, onPick, onMonth }) {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(year + '-' + pad(month + 1) + '-' + pad(d));
  return (
    <div className="ttl-monthcal">
      <div className="ttl-monthcal__head">
        <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost ttl-iconbtn--compact" aria-label="Предыдущий месяц" onClick={() => onMonth(-1)}><i className="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
        <span className="ttl-monthcal__title" aria-live="polite">{MONTHS[month]} {year}</span>
        <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost ttl-iconbtn--compact" aria-label="Следующий месяц" onClick={() => onMonth(1)}><i className="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
      </div>
      <div className="ttl-monthcal__grid" role="grid">
        {WD.map((w, i) => <span key={w} className={'ttl-monthcal__wd' + (i > 4 ? ' is-weekend' : '')}>{w}</span>)}
        {cells.map((iso, i) => {
          if (!iso) return <span key={'e' + i}></span>;
          const dis = (min && iso < min) || (max && iso > max);
          const sel = iso === value || iso === rangeFrom || iso === rangeTo;
          const inR = rangeFrom && rangeTo && iso > rangeFrom && iso < rangeTo;
          const cls = ['ttl-monthcal__day', sel && 'is-selected', inR && 'is-in-range', iso === today && 'is-today'].filter(Boolean).join(' ');
          return <button key={iso} type="button" className={cls} disabled={dis} aria-pressed={sel} aria-label={toRu(iso)} onClick={() => onPick(iso)}>{+iso.slice(8)}</button>;
        })}
      </div>
    </div>
  );
}

export function DatePicker({ label, hint, error, required = false, id, value, defaultValue = '', onChange, min, max, today, disabled = false, placeholder = 'ДД.ММ.ГГГГ' }) {
  const auto = 'dp-' + React.useId().replace(/:/g, '');
  const fid = id || auto;
  const [inner, setInner] = React.useState(defaultValue);
  const val = value !== undefined ? value : inner;
  const [text, setText] = React.useState(toRu(val));
  const [open, setOpen] = React.useState(false);
  const base = val || today || new Date().toISOString().slice(0, 10);
  const [ym, setYm] = React.useState([+base.slice(0, 4), +base.slice(5, 7) - 1]);
  const [localErr, setLocalErr] = React.useState('');
  const wrap = React.useRef(null);
  React.useEffect(() => { setText(toRu(val)); }, [val]);
  React.useEffect(() => {
    if (!open) return;
    const h = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const k = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open]);
  const set = (iso) => { if (value === undefined) setInner(iso); onChange && onChange(iso); };
  const commit = () => {
    if (!text) { setLocalErr(''); set(''); return; }
    const iso = fromRu(text);
    if (!iso) { setLocalErr('Введите дату в формате ДД.ММ.ГГГГ'); return; }
    setLocalErr(''); set(iso);
  };
  const err = error || localErr;
  const db = [hint && fid + '-hint', err && fid + '-error'].filter(Boolean).join(' ') || undefined;
  return (
    <Field label={label} hint={hint} error={err} required={required} id={fid}>
      <div className="ttl-control" ref={wrap}>
        <input id={fid} className="ttl-input ttl-input--with-action" inputMode="numeric" placeholder={placeholder} value={text} disabled={disabled}
          aria-invalid={err ? 'true' : undefined} aria-describedby={db} aria-required={required || undefined}
          onChange={(e) => setText(maskRu(e.target.value))} onBlur={commit} />
        <span className="ttl-control__action">
          <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost ttl-iconbtn--compact" aria-label="Открыть календарь" aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)}><i className="fa-regular fa-calendar" aria-hidden="true"></i></button>
        </span>
        {open ? (
          <div className="ttl-popcal" role="dialog" aria-label="Выбор даты">
            <MonthGrid year={ym[0]} month={ym[1]} value={val} min={min} max={max} today={today}
              onMonth={(d) => setYm(([y, m]) => { const n = new Date(y, m + d, 1); return [n.getFullYear(), n.getMonth()]; })}
              onPick={(iso) => { set(iso); setOpen(false); setLocalErr(''); }} />
          </div>
        ) : null}
      </div>
    </Field>
  );
}
