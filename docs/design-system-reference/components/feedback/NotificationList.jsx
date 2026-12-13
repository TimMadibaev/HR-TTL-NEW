import React from 'react';

const ICON = { approval: 'fa-solid fa-stamp', birthday: 'fa-solid fa-cake-candles', import: 'fa-solid fa-file-import', system: 'fa-solid fa-circle-info', warning: 'fa-solid fa-triangle-exclamation', document: 'fa-regular fa-file-lines' };

export function NotificationList({ items, onOpen, onMarkAll, emptyText = 'Новых уведомлений нет' }) {
  const unread = items.filter((i) => !i.read).length;
  return (
    <div className="ttl-notes">
      <div className="ttl-notes__head">
        <span className="ttl-notes__title">Уведомления{unread ? <span className="ttl-count" style={{ marginLeft: 8 }}>{unread}</span> : null}</span>
        {onMarkAll && unread ? <button type="button" className="ttl-btn ttl-btn--link" onClick={onMarkAll}>Отметить все прочитанными</button> : null}
      </div>
      {items.length === 0 ? <div className="ttl-notes__empty"><i className="fa-regular fa-bell" aria-hidden="true"></i>{emptyText}</div> : (
        <ul className="ttl-notes__list">
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" className={'ttl-notes__item' + (n.read ? '' : ' is-unread')} onClick={() => onOpen && onOpen(n)}>
                <span className={'ttl-notes__icon ttl-notes__icon--' + (n.type || 'system')}><i className={ICON[n.type] || ICON.system} aria-hidden="true"></i></span>
                <span className="ttl-notes__body">
                  <span className="ttl-notes__text">{n.title}</span>
                  {n.text ? <span className="ttl-notes__sub">{n.text}</span> : null}
                  <span className="ttl-notes__time">{n.time}</span>
                </span>
                {!n.read ? <span className="ttl-notes__dot"><span className="ttl-sr">Не прочитано</span></span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
