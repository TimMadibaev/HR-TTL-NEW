import React from 'react';

export function Skeleton({ width = '100%', height = 14, radius, circle = false, lines = 1, gap = 8 }) {
  const one = (i, w) => <span key={i} className="ttl-skeleton" aria-hidden="true" style={{ width: circle ? height : w, height: height, borderRadius: circle ? '50%' : radius }}></span>;
  if (lines <= 1) return one(0, width);
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: gap }} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => one(i, i === lines - 1 ? '60%' : width))}
    </span>
  );
}
