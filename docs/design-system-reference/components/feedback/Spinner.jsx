import React from 'react';

export function Spinner({ size = 'default', label = 'Загрузка' }) {
  return (
    <span role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--action-primary)' }}>
      <span className={'ttl-spinner' + (size === 'lg' ? ' ttl-spinner--lg' : '')} aria-hidden="true"></span>
      <span className="ttl-sr">{label}</span>
    </span>
  );
}
