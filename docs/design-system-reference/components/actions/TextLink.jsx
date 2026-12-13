import React from 'react';

export function TextLink({ href = '#', children, external = false, muted = false, icon, ...rest }) {
  const cls = 'ttl-link' + (muted ? ' ttl-link--muted' : '');
  return (
    <a href={href} className={cls} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : null)} {...rest}>
      {icon ? <i className={icon} aria-hidden="true"></i> : null}
      <span>{children}</span>
      {external ? <><i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" style={{ fontSize: '0.75em' }}></i><span className="ttl-sr">(откроется в новой вкладке)</span></> : null}
    </a>
  );
}
