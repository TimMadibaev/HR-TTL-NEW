import React from 'react';

export function PageHeader({ title, description, actions, above }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {above || null}
      <div className="ttl-page-header">
        <div style={{ minWidth: 0, flex: '1 1 320px' }}>
          <h1 className="ttl-page-header__title">{title}</h1>
          {description ? <p className="ttl-page-header__desc">{description}</p> : null}
        </div>
        {actions ? <div className="ttl-page-header__actions">{actions}</div> : null}
      </div>
    </div>
  );
}
