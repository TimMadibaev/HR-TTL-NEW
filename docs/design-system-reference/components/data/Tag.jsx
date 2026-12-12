import React from 'react';

export function Tag({ children, tone = 'neutral', icon, onRemove, removeLabel, selected, onClick }) {
  const cls = 'ttl-tag ttl-tag--' + tone + (onClick ? ' ttl-tag--action' : '') + (selected ? ' is-selected' : '');
  if (onClick) {
    return (
      <button type="button" className={cls} aria-pressed={!!selected} onClick={onClick}>
        {selected ? <i className="fa-solid fa-check" aria-hidden="true"></i> : icon ? <i className={icon} aria-hidden="true"></i> : null}
        <span>{children}</span>
      </button>
    );
  }
  return (
    <span className={cls}>
      {icon ? <i className={icon} aria-hidden="true"></i> : null}
      <span>{children}</span>
      {onRemove ? <button type="button" className="ttl-tag__x" aria-label={removeLabel || 'Убрать: ' + (typeof children === 'string' ? children : '')} onClick={onRemove}><i className="fa-solid fa-xmark" aria-hidden="true"></i></button> : null}
    </span>
  );
}
