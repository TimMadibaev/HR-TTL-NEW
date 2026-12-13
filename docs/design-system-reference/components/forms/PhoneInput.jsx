import React from 'react';
import { Field } from './Field.jsx';

function fmt(d) {
  const s = d.slice(0, 9);
  const p = [s.slice(0, 2), s.slice(2, 5), s.slice(5, 7), s.slice(7, 9)].filter(Boolean);
  return p.join(' ');
}

export function PhoneInput({ label = 'Телефон', hint, error, required = false, id, value, defaultValue = '', onChange, code = '+992', disabled = false }) {
  const auto = 'ph-' + React.useId().replace(/:/g, '');
  const fid = id || auto;
  const [inner, setInner] = React.useState(defaultValue);
  const val = (value !== undefined ? value : inner).replace(/\D/g, '');
  const db = [hint && fid + '-hint', error && fid + '-error'].filter(Boolean).join(' ') || undefined;
  return (
    <Field label={label} hint={hint || 'Девять цифр без кода страны'} error={error} required={required} id={fid}>
      <div className="ttl-control ttl-phone">
        <span className="ttl-phone__code" aria-hidden="true">{code}</span>
        <input id={fid} type="tel" inputMode="tel" autoComplete="tel-national" className="ttl-input ttl-input--mono" placeholder="00 000 00 00" disabled={disabled}
          value={fmt(val)} aria-invalid={error ? 'true' : undefined} aria-describedby={db} aria-required={required || undefined} aria-label={label ? undefined : 'Телефон ' + code}
          onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 9); if (value === undefined) setInner(d); onChange && onChange(d, code + d); }} />
      </div>
    </Field>
  );
}
