import React from 'react';
import { Field } from './Field.jsx';

export function Textarea({ label, hint, error, required = false, id, maxLength, value, defaultValue, onChange, rows = 4, ...rest }) {
  const auto = 'ta-' + React.useId().replace(/:/g, '');
  const fid = id || auto;
  const [len, setLen] = React.useState(String(value != null ? value : defaultValue || '').length);
  const db = [hint && fid + '-hint', error && fid + '-error'].filter(Boolean).join(' ') || undefined;
  const counter = maxLength ? len + ' / ' + maxLength : null;
  return (
    <Field label={label} hint={counter ? (hint ? hint + ' · ' + counter : counter) : hint} error={error} required={required} id={fid}>
      <textarea id={fid} className="ttl-input" rows={rows} maxLength={maxLength} value={value} defaultValue={defaultValue} aria-invalid={error ? 'true' : undefined} aria-describedby={db} aria-required={required || undefined} onChange={(e) => { setLen(e.target.value.length); if (onChange) onChange(e); }} {...rest}></textarea>
    </Field>
  );
}
