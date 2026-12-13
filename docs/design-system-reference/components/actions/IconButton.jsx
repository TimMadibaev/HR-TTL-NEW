import React from 'react';

export function IconButton({ icon, label, variant = 'default', size = 'default', dot = false, className = '', type = 'button', ...rest }) {
  const cls = ['ttl-iconbtn', variant !== 'default' && 'ttl-iconbtn--' + variant, size === 'compact' && 'ttl-iconbtn--compact', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} aria-label={label} title={label} {...rest}>
      <i className={icon} aria-hidden="true"></i>
      {dot ? <span className="ttl-iconbtn__dot" aria-hidden="true"></span> : null}
    </button>
  );
}
