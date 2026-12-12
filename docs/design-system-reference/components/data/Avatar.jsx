import React from 'react';

export function Avatar({ name = '', src, size = 40 }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <span className="ttl-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} role="img" aria-label={name}>
      {src ? <img src={src} alt="" /> : <span aria-hidden="true">{initials}</span>}
    </span>
  );
}
