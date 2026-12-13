import React from 'react';

export function SidePanel({ open, onClose, title, children, footer, inline = false }) {
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!open || inline) return undefined;
    const prev = document.activeElement;
    if (ref.current) ref.current.focus();
    const onKey = (e) => { if (e.key === 'Escape' && onClose) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); if (prev && prev.focus) prev.focus(); };
  }, [open, inline]);
  if (!open) return null;
  const panel = (
    <aside ref={ref} tabIndex={-1} className="ttl-panel" role="dialog" aria-modal={inline ? undefined : 'true'} aria-label={typeof title === 'string' ? title : undefined} style={inline ? { position: 'relative', height: '100%', width: '100%', animation: 'none', boxShadow: 'var(--shadow-floating)', borderRadius: 'var(--radius-card)', zIndex: 0 } : undefined}>
      <div className="ttl-dialog__head">
        <h2 className="ttl-dialog__title">{title}</h2>
        <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost" aria-label="Закрыть панель" title="Закрыть панель" onClick={onClose}><i className="fa-solid fa-xmark" aria-hidden="true"></i></button>
      </div>
      <div className="ttl-dialog__body">{children}</div>
      {footer ? <div className="ttl-dialog__foot">{footer}</div> : null}
    </aside>
  );
  if (inline) return panel;
  return <>{<div className="ttl-scrim" onClick={onClose} aria-hidden="true"></div>}{panel}</>;
}
