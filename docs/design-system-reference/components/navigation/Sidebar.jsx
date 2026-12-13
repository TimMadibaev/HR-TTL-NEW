import React from 'react';
import { SidebarLink } from './SidebarLink.jsx';

export function Sidebar({ brand, groups = [], current, onNavigate, label = 'Основная навигация' }) {
  return (
    <aside className="ttl-sidebar">
      {brand ? <div className="ttl-sidebar__brand">{brand}</div> : null}
      <nav className="ttl-sidebar__nav" aria-label={label}>
        {groups.map((g, gi) => (
          <div key={gi} className={'ttl-nav-group' + (g.admin ? ' ttl-nav-group--admin' : '')}>
            {g.title ? <div className="ttl-nav-group__title">{g.title}</div> : null}
            {g.items.map((it) => (
              <SidebarLink key={it.href} icon={it.icon} label={it.label} href={it.href} count={it.count} active={current === it.href}
                onClick={onNavigate ? (e) => { e.preventDefault(); onNavigate(it.href); } : undefined} />
            ))}
          </div>
        ))}
      </nav>
    </aside>
  );
}
