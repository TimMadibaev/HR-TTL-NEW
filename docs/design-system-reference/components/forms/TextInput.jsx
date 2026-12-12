import React from 'react';
import { Field } from './Field.jsx';

export function TextInput({ label, hint, error, required = false, id, type = 'text', icon, mono = false, className = '', ...rest }) {
  const auto = 'in-' + React.useId().replace(/:/g, '');
  const fid = id || auto;
  const [shown, setShown] = React.useState(false);
  const isPwd = type === 'password';
  const db = [hint && fid + '-hint', error && fid + '-error'].filter(Boolean).join(' ') || undefined;
  const cls = ['ttl-input', icon && 'ttl-input--with-icon', isPwd && 'ttl-input--with-action', mono && 'ttl-input--mono', className].filter(Boolean).join(' ');
  return (
    <Field label={label} hint={hint} error={error} required={required} id={fid}>
      <div className="ttl-control">
        {icon ? <i className={'ttl-control__icon ' + icon} aria-hidden="true"></i> : null}
        <input id={fid} type={isPwd && shown ? 'text' : type} className={cls} aria-invalid={error ? 'true' : undefined} aria-describedby={db} aria-required={required || undefined} {...rest} />
        {isPwd ? (
          <span className="ttl-control__action">
            <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost ttl-iconbtn--compact" aria-label={shown ? 'Скрыть пароль' : 'Показать пароль'} title={shown ? 'Скрыть пароль' : 'Показать пароль'} aria-pressed={shown} onClick={() => setShown((s) => !s)}>
              <i className={shown ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye'} aria-hidden="true"></i>
            </button>
          </span>
        ) : null}
      </div>
    </Field>
  );
}
