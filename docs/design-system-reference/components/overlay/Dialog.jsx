import React from 'react';

export function Dialog({ open, onClose, title, children, footer, size = 'default', closeLabel = 'Закрыть', inline = false }) {
  const panel = React.useRef(null);
  const prev = React.useRef(null);
  const tid = 'dlg-' + React.useId().replace(/:/g, '');
  React.useEffect(() => {
    if (!open || inline) return undefined;
    prev.current = document.activeElement;
    const el = panel.current;
    const first = el.querySelector('input:not(:disabled),select,textarea,.ttl-dialog__foot button:not(:disabled)');
    (first || el).focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); if (onClose) onClose(); return; }
      if (e.key !== 'Tab') return;
      const q = el.querySelectorAll('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]');
      if (!q.length) return;
      const a = q[0], z = q[q.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const root = document.documentElement;
    const ov = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      root.style.overflow = ov;
      if (prev.current && prev.current.focus) prev.current.focus();
    };
  }, [open, inline]);
  if (!open) return null;
  return (
    <div className={'ttl-dialog-layer' + (inline ? ' ttl-dialog-layer--inline' : '')}>
      {inline ? null : <div className="ttl-scrim" onClick={onClose} aria-hidden="true"></div>}
      <div ref={panel} className={'ttl-dialog' + (size !== 'default' ? ' ttl-dialog--' + size : '')} role="dialog" aria-modal={inline ? undefined : 'true'} aria-labelledby={tid} tabIndex={-1}>
        <div className="ttl-dialog__head">
          <h2 className="ttl-dialog__title" id={tid}>{title}</h2>
          <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
            <i className="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>
        <div className="ttl-dialog__body">{children}</div>
        {footer ? <div className="ttl-dialog__foot">{footer}</div> : null}
      </div>
    </div>
  );
}
