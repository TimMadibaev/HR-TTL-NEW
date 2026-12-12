import React from 'react';

export function Tabs({ tabs = [], value, onChange, variant = 'underline', label }) {
  const refs = React.useRef([]);
  const onKey = (e, i) => {
    let n = null;
    if (e.key === 'ArrowRight') n = (i + 1) % tabs.length;
    if (e.key === 'ArrowLeft') n = (i - 1 + tabs.length) % tabs.length;
    if (e.key === 'Home') n = 0;
    if (e.key === 'End') n = tabs.length - 1;
    if (n !== null) { e.preventDefault(); refs.current[n].focus(); if (onChange) onChange(tabs[n].id); }
  };
  return (
    <div className={'ttl-tabs' + (variant === 'pill' ? ' ttl-tabs--pill' : '')} role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button key={t.id} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={'tab-' + t.id} aria-controls={'panel-' + t.id} aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1} className="ttl-tab" onClick={() => { if (onChange) onChange(t.id); }} onKeyDown={(e) => onKey(e, i)}>
          {t.icon ? <i className={t.icon} aria-hidden="true"></i> : null}
          <span>{t.label}</span>
          {t.count !== undefined ? <span className="ttl-count ttl-count--neutral">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
