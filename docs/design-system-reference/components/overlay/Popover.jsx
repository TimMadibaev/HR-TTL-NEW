import React from 'react';

export function Popover({ label, icon, title, children, triggerVariant = 'secondary' }) {
  const [open, setOpen] = React.useState(false);
  const wrap = React.useRef(null);
  const id = 'pop-' + React.useId().replace(/:/g, '');
  React.useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const k = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open]);
  const isIcon = triggerVariant === 'icon';
  return (
    <div className="ttl-menu-wrap" ref={wrap}>
      <button type="button" className={isIcon ? 'ttl-iconbtn ttl-iconbtn--ghost' : 'ttl-btn ttl-btn--secondary'} aria-expanded={open} aria-controls={id} aria-label={isIcon ? label : undefined} title={isIcon ? label : undefined} onClick={() => setOpen((o) => !o)}>
        {icon ? <i className={icon} aria-hidden="true"></i> : null}
        {!isIcon ? <span>{label}</span> : null}
      </button>
      {open ? (
        <div className="ttl-popover" id={id} role="dialog" aria-label={title || label}>
          {title ? <div style={{ fontWeight: 600, color: 'var(--text-default)', marginBottom: 6 }}>{title}</div> : null}
          {children}
        </div>
      ) : null}
    </div>
  );
}
