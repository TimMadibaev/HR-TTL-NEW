import React from 'react';

export function FilterBar({ children, chips = [], onReset, resultText }) {
  return (
    <div className="ttl-filterbar" role="search">
      {children}
      {chips.length || resultText ? (
        <div className="ttl-filterbar__chips">
          {resultText ? <span style={{ fontSize: 13, color: 'var(--text-muted)', marginRight: 4 }}>{resultText}</span> : null}
          {chips.map((c, i) => (
            <span key={i} className="ttl-chip">{c.label}
              <button type="button" aria-label={'Убрать фильтр ' + c.label} onClick={c.onRemove}><i className="fa-solid fa-xmark" aria-hidden="true"></i></button>
            </span>
          ))}
          {chips.length && onReset ? <button type="button" className="ttl-btn ttl-btn--link" onClick={onReset} style={{ fontSize: 13 }}>Сбросить все</button> : null}
        </div>
      ) : null}
    </div>
  );
}
