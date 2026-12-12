import React from 'react';

export function Breadcrumb({ items = [] }) {
  return (
    <nav aria-label="Навигационная цепочка">
      <ol className="ttl-breadcrumb">
        {items.map((it, i) => {
          const last = i === items.length - 1;
          return (
            <li key={i} style={{ display: 'contents' }}>
              {last ? <span aria-current="page">{it.label}</span> : <a href={it.href || '#'} onClick={it.onClick}>{it.label}</a>}
              {!last ? <i className="fa-solid fa-chevron-right" aria-hidden="true"></i> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
