import React from 'react';

export function CountBadge({ count = 0, variant = 'primary', max = 99, label }) {
  if (!count && count !== 0) return null;
  return <span className={'ttl-count' + (variant !== 'primary' ? ' ttl-count--' + variant : '')} aria-label={label}>{count > max ? max + '+' : count}</span>;
}
