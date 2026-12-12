import React from 'react';
import { Field } from './Field.jsx';

export function Select({ label, hint, error, required = false, id, options = [], placeholder = 'Выберите…', className = '', ...rest }) {
  const auto = 'sel-' + React.useId().replace(/:/g, '');
  const fid = id || auto;
  const db = [hint && fid + '-hint', error && fid + '-error'].filter(Boolean).join(' ') || undefined;
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  return (
    <Field label={label} hint={hint} error={error} required={required} id={fid}>
      <div className="ttl-control">
        <select id={fid} className={('ttl-input ' + className).trim()} aria-invalid={error ? 'true' : undefined} aria-describedby={db} aria-required={required || undefined} defaultValue={rest.value === undefined && rest.defaultValue === undefined ? '' : undefined} {...rest}>
          {placeholder ? <option value="" disabled>{placeholder}</option> : null}
          {opts.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
        </select>
        <i className="ttl-control__chev fa-solid fa-chevron-down" aria-hidden="true"></i>
      </div>
    </Field>
  );
}
