import React from 'react';

export function DragHandle({ label = 'Переместить', active = false, onToggle, onKeyMove, ...rest }) {
  const onKey = (e) => {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (onToggle) onToggle(!active); }
    else if (active && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); if (onKeyMove) onKeyMove(e.key === 'ArrowUp' ? -1 : 1); }
    else if (active && e.key === 'Escape') { if (onToggle) onToggle(false); }
  };
  return (
    <button type="button" className="ttl-drag" aria-label={label} title={label} aria-pressed={active} onKeyDown={onKey} draggable="true" {...rest}>
      <i className="fa-solid fa-grip-vertical" aria-hidden="true"></i>
    </button>
  );
}
