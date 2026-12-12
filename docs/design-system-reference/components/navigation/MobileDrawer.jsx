import React from 'react';

export function MobileDrawer({ open, onClose, children, label = 'Меню' }) {
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    if (ref.current) ref.current.focus();
    const k = (e) => { if (e.key === 'Escape' && onClose) onClose(); };
    document.addEventListener('keydown', k);
    const root = document.documentElement;
    const ov = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); root.style.overflow = ov; if (prev && prev.focus) prev.focus(); };
  }, [open]);
  if (!open) return null;
  return (
    <>
      <div className="ttl-scrim" onClick={onClose} aria-hidden="true"></div>
      <div ref={ref} tabIndex={-1} className="ttl-drawer" role="dialog" aria-modal="true" aria-label={label}>
        <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost" aria-label="Закрыть меню" title="Закрыть меню" onClick={onClose} style={{ position: 'absolute', top: 10, right: 10, zIndex: 1 }}><i className="fa-solid fa-xmark" aria-hidden="true"></i></button>
        {children}
      </div>
    </>
  );
}
