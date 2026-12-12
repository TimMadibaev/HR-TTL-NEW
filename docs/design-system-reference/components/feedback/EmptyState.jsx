import React from 'react';

const EMPTY_PRESETS = {
  empty: ['fa-regular fa-folder-open', 'Здесь пока пусто', ''],
  search: ['fa-solid fa-magnifying-glass', 'Ничего не найдено', 'Измените запрос или сбросьте фильтры.'],
  error: ['fa-solid fa-triangle-exclamation', 'Не удалось загрузить данные', 'Сервер не ответил. Проверьте соединение и повторите попытку.'],
  forbidden: ['fa-solid fa-lock', 'Нет доступа к разделу', 'Обратитесь к администратору, чтобы получить права.'],
  notfound: ['fa-regular fa-compass', 'Страница не найдена', 'Возможно, запись удалена или ссылка устарела.'],
  offline: ['fa-solid fa-wifi', 'Нет подключения', 'Изменения не потеряны. Повторим, когда связь восстановится.']
};

export function EmptyState({ variant = 'empty', icon, title, children, actions }) {
  const p = EMPTY_PRESETS[variant] || EMPTY_PRESETS.empty;
  const tone = variant === 'error' || variant === 'offline' ? ' ttl-empty--error' : variant === 'forbidden' ? ' ttl-empty--forbidden' : '';
  const text = children !== undefined ? children : p[2];
  return (
    <div className={'ttl-empty' + tone} role={variant === 'error' ? 'alert' : undefined}>
      <span className="ttl-empty__icon" aria-hidden="true"><i className={icon || p[0]}></i></span>
      <h3 className="ttl-empty__title">{title || p[1]}</h3>
      {text ? <p className="ttl-empty__text">{text}</p> : null}
      {actions ? <div className="ttl-empty__actions">{actions}</div> : null}
    </div>
  );
}
