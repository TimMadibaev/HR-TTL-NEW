import React from 'react';

export function Card({ title, subtitle, actions, children, flush = false, interactive = false, as = 'section', onClick, className = '' }) {
  const Tag = as;
  return (
    <Tag className={['ttl-card', flush && 'ttl-card--flush', interactive && 'ttl-card--interactive', className].filter(Boolean).join(' ')} onClick={onClick}>
      {title || actions ? (
        <div className="ttl-card__head">
          <div style={{ minWidth: 0 }}>
            {title ? <h2 className="ttl-card__title">{title}</h2> : null}
            {subtitle ? <p className="ttl-card__sub">{subtitle}</p> : null}
          </div>
          {actions ? <div style={{ display: 'flex', gap: 8, flex: 'none' }}>{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </Tag>
  );
}
