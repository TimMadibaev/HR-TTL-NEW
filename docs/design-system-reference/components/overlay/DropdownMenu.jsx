import React from 'react';

export function MenuList({ items = [], onClose, align = 'right', label }) {
  const ref = React.useRef(null);
  React.useEffect(() => {
    const f = ref.current && ref.current.querySelector('button:not(:disabled)');
    if (f) f.focus();
  }, []);
  const onKey = (e) => {
    const btns = Array.from(ref.current.querySelectorAll('button:not(:disabled)'));
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { if (e.key === 'Escape') e.preventDefault(); if (onClose) onClose(); }
  };
  return (
    <div className={'ttl-menu' + (align === 'left' ? ' ttl-menu--left' : '')} role="menu" aria-label={label} ref={ref} onKeyDown={onKey}>
      {items.map((it, i) => it.separator ? <div key={i} className="ttl-menu__sep" role="separator"></div> : (
        <button key={i} type="button" role="menuitem" disabled={it.disabled} className={'ttl-menu__item' + (it.danger ? ' ttl-menu__item--danger' : '')} onClick={() => { if (it.onSelect) it.onSelect(); if (onClose) onClose(); }}>
          {it.icon ? <i className={it.icon} aria-hidden="true"></i> : null}
          <span>{it.label}</span>
        </button>
      ))}
    </div>
  );
}

export function DropdownMenu({ items = [], label = 'Действия', icon, triggerVariant = 'secondary', align = 'right', compact = false }) {
  const [open, setOpen] = React.useState(false);
  const wrap = React.useRef(null);
  const trig = React.useRef(null);
  React.useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const close = () => { setOpen(false); if (trig.current) trig.current.focus(); };
  const isIcon = triggerVariant === 'icon';
  const cls = isIcon ? 'ttl-iconbtn ttl-iconbtn--ghost' + (compact ? ' ttl-iconbtn--compact' : '') : 'ttl-btn ttl-btn--secondary' + (compact ? ' ttl-btn--compact' : '');
  return (
    <div className="ttl-menu-wrap" ref={wrap}>
      <button ref={trig} type="button" className={cls} aria-haspopup="menu" aria-expanded={open} aria-label={isIcon ? label : undefined} title={isIcon ? label : undefined} onClick={() => setOpen((o) => !o)}>
        {isIcon ? <i className={icon || 'fa-solid fa-ellipsis'} aria-hidden="true"></i> : null}
        {!isIcon && icon ? <i className={icon} aria-hidden="true"></i> : null}
        {!isIcon ? <span>{label}</span> : null}
        {!isIcon ? <i className="fa-solid fa-chevron-down" aria-hidden="true" style={{ fontSize: 11 }}></i> : null}
      </button>
      {open ? <MenuList items={items} align={align} label={label} onClose={close} /> : null}
    </div>
  );
}
