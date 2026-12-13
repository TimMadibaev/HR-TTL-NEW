import React from 'react';
import { Button } from './Button.jsx';
import { MenuList } from '../overlay/DropdownMenu.jsx';

export function SplitButton({ children, icon, onClick, items = [], menuLabel = 'Другие варианты', disabled = false, loading = false }) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <div className="ttl-split" ref={ref}>
      <Button icon={icon} onClick={onClick} disabled={disabled} loading={loading}>{children}</Button>
      <button type="button" className="ttl-btn ttl-btn--primary" aria-label={menuLabel} title={menuLabel} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)}>
        <i className="fa-solid fa-chevron-down" aria-hidden="true"></i>
      </button>
      {open ? <MenuList items={items} label={menuLabel} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}
