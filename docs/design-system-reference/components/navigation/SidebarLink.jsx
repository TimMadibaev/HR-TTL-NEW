import React from 'react';

export function SidebarLink({ icon, label, href = '#', active = false, count, onClick }) {
  return (
    <a className="ttl-nav-link" href={href} aria-current={active ? 'page' : undefined} onClick={onClick}>
      {icon ? <i className={icon} aria-hidden="true"></i> : null}
      <span>{label}</span>
      {count ? <span className="ttl-count ttl-nav-link__count" aria-label={count + ' новых'}>{count > 99 ? '99+' : count}</span> : null}
    </a>
  );
}
