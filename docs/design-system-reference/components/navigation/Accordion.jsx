import React from 'react';

export function Accordion({ items, multiple = true, defaultOpen = [] }) {
  const [open, setOpen] = React.useState(defaultOpen);
  const base = 'ac-' + React.useId().replace(/:/g, '');
  const toggle = (id) => setOpen((o) => o.includes(id) ? o.filter((x) => x !== id) : multiple ? o.concat(id) : [id]);
  return (
    <div className="ttl-accordion">
      {items.map((it) => {
        const isOpen = open.includes(it.id);
        return (
          <div key={it.id} className={'ttl-accordion__item' + (isOpen ? ' is-open' : '')}>
            <h3 className="ttl-accordion__h">
              <button type="button" id={base + it.id + '-b'} aria-expanded={isOpen} aria-controls={base + it.id} className="ttl-accordion__btn" onClick={() => toggle(it.id)}>
                {it.icon ? <i className={it.icon + ' fa-fw'} aria-hidden="true" style={{ color: 'var(--text-muted)' }}></i> : null}
                <span style={{ flex: 1 }}>{it.title}</span>
                {it.meta ? <span className="ttl-accordion__meta">{it.meta}</span> : null}
                <i className="fa-solid fa-chevron-down ttl-accordion__chev" aria-hidden="true"></i>
              </button>
            </h3>
            {isOpen ? <div id={base + it.id} role="region" aria-labelledby={base + it.id + '-b'} className="ttl-accordion__panel">{it.content}</div> : null}
          </div>
        );
      })}
    </div>
  );
}
