import React from 'react';

export function SortableHeader({ label, active = false, direction = 'asc', onClick }) {
  const icon = !active ? 'fa-solid fa-sort' : direction === 'asc' ? 'fa-solid fa-sort-up' : 'fa-solid fa-sort-down';
  return (
    <button type="button" className="ttl-sort" data-active={active ? 'true' : undefined} onClick={onClick}>
      <span>{label}</span><i className={icon} aria-hidden="true"></i>
    </button>
  );
}
