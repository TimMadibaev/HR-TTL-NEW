import React from 'react';

const ALERT_ICONS = { info: 'fa-solid fa-circle-info', success: 'fa-solid fa-circle-check', warning: 'fa-solid fa-triangle-exclamation', danger: 'fa-solid fa-circle-exclamation' };

export function Alert({ variant = 'info', title, children, actions, onClose, banner = false }) {
  return (
    <div className={'ttl-alert ttl-alert--' + variant + (banner ? ' ttl-alert--banner' : '')} role={variant === 'danger' ? 'alert' : 'status'}>
      <i className={'ttl-alert__icon ' + ALERT_ICONS[variant]} aria-hidden="true"></i>
      <div>
        {title ? <div className="ttl-alert__title">{title}</div> : null}
        {children ? <div className="ttl-alert__body">{children}</div> : null}
        {actions ? <div className="ttl-alert__actions">{actions}</div> : null}
      </div>
      {onClose ? <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost ttl-iconbtn--compact" aria-label="Скрыть сообщение" title="Скрыть сообщение" onClick={onClose} style={{ marginTop: -6, marginRight: -6 }}><i className="fa-solid fa-xmark" aria-hidden="true"></i></button> : <span></span>}
    </div>
  );
}
