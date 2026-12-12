import React from 'react';

const TOAST_ICONS = { success: 'fa-solid fa-check', danger: 'fa-solid fa-exclamation', info: 'fa-solid fa-info', warning: 'fa-solid fa-exclamation' };

export function Toast({ variant = 'success', title, children, action, onClose }) {
  return (
    <div className={'ttl-toast ttl-toast--' + variant} role="status" aria-live="polite">
      <span className="ttl-toast__icon" aria-hidden="true"><i className={TOAST_ICONS[variant]}></i></span>
      <div>
        <div className="ttl-toast__title">{title}</div>
        {children ? <div className="ttl-toast__body">{children}</div> : null}
        {action ? <div style={{ marginTop: 6 }}>{action}</div> : null}
      </div>
      {onClose ? <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost ttl-iconbtn--compact" aria-label="Закрыть уведомление" title="Закрыть уведомление" onClick={onClose}><i className="fa-solid fa-xmark" aria-hidden="true"></i></button> : <span></span>}
    </div>
  );
}

export function ToastStack({ children }) {
  return <div className="ttl-toast-stack">{children}</div>;
}
