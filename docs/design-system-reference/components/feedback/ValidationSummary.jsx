import React from 'react';

export function ValidationSummary({ errors = [], title }) {
  const ref = React.useRef(null);
  React.useEffect(() => { if (errors.length && ref.current) ref.current.focus(); }, [errors.length]);
  if (!errors.length) return null;
  const n = errors.length;
  const word = n === 1 ? 'поле' : n < 5 ? 'поля' : 'полей';
  return (
    <div ref={ref} tabIndex={-1} className="ttl-alert ttl-alert--danger" role="alert">
      <i className="ttl-alert__icon fa-solid fa-circle-exclamation" aria-hidden="true"></i>
      <div>
        <div className="ttl-alert__title">{title || 'Проверьте ' + n + ' ' + word}</div>
        <ul>
          {errors.map((e) => <li key={e.id}><a href={'#' + e.id} onClick={(ev) => { const el = document.getElementById(e.id); if (el) { ev.preventDefault(); el.focus(); } }}>{e.label}</a>: {e.message}</li>)}
        </ul>
      </div>
      <span></span>
    </div>
  );
}
