import React from 'react';

export function DefinitionList({ items = [] }) {
  return (
    <dl className="ttl-dl">
      {items.map((it, i) => (
        <React.Fragment key={i}>
          <dt>{it.term}</dt>
          <dd>{it.desc === undefined || it.desc === null || it.desc === '' ? <span style={{ color: 'var(--text-disabled)', fontWeight: 400 }}>Не указано</span> : it.desc}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
