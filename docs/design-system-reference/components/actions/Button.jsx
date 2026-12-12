import React from 'react';

export function Button({ variant = 'primary', size = 'default', loading = false, disabled = false, icon, iconRight, block = false, type = 'button', className = '', onClick, children, ...rest }) {
  const cls = ['ttl-btn', 'ttl-btn--' + variant, size === 'compact' && 'ttl-btn--compact', block && 'ttl-btn--block', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} disabled={disabled} aria-busy={loading || undefined} onClick={loading ? (e) => e.preventDefault() : onClick} {...rest}>
      {loading ? <span className="ttl-spinner" aria-hidden="true"></span> : icon ? <i className={icon} aria-hidden="true"></i> : null}
      <span>{children}</span>
      {iconRight && !loading ? <i className={iconRight} aria-hidden="true"></i> : null}
    </button>
  );
}
