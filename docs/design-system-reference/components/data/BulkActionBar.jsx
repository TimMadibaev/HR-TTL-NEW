import React from 'react';

function plural(n, one, few, many) { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; }

export function BulkActionBar({ count, onClear, children, noun = ['запись', 'записи', 'записей'] }) {
  if (!count) return null;
  return (
    <div className="ttl-bulkbar" role="region" aria-label="Действия с выбранными">
      <span className="ttl-bulkbar__count" aria-live="polite">Выбрано {count} {plural(count, noun[0], noun[1], noun[2])}</span>
      <div className="ttl-bulkbar__actions">{children}</div>
      <button type="button" className="ttl-btn ttl-btn--tertiary ttl-btn--compact" onClick={onClear}>Снять выбор</button>
    </div>
  );
}
