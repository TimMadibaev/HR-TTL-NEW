import React from 'react';

export function Topbar({ onMenu, showMenu = false, user, notifications = 0, onNotifications, children }) {
  return (
    <header className="ttl-topbar">
      {showMenu ? <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost" aria-label="Открыть меню" title="Открыть меню" onClick={onMenu}><i className="fa-solid fa-bars" aria-hidden="true"></i></button> : null}
      <div style={{ flex: '0 1 420px', minWidth: 0 }}>{children}</div>
      <div className="ttl-topbar__spacer"></div>
      <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost" aria-label={notifications ? 'Уведомления: ' + notifications + ' новых' : 'Уведомления'} title="Уведомления" onClick={onNotifications}>
        <i className="fa-regular fa-bell" aria-hidden="true"></i>
        {notifications ? <span className="ttl-iconbtn__dot" aria-hidden="true"></span> : null}
      </button>
      {user ? (
        <button type="button" className="ttl-topbar__user" aria-label={'Профиль: ' + user.name}>
          <span className="ttl-avatar" style={{ width: 36, height: 36, fontSize: 13 }} aria-hidden="true">{user.initials}</span>
          <span className="ttl-hide-sm"><span className="ttl-topbar__name">{user.name}</span><span className="ttl-topbar__role">{user.role}</span></span>
        </button>
      ) : null}
    </header>
  );
}
