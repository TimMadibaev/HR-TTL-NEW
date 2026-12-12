import React from 'react';

export function Divider({ label, vertical = false, spacing = 16 }) {
  if (vertical) return <span role="separator" aria-orientation="vertical" className="ttl-divider--v" style={{ marginInline: spacing / 2 }}></span>;
  if (label) return <div role="separator" className="ttl-divider ttl-divider--label" style={{ marginBlock: spacing }}><span>{label}</span></div>;
  return <hr className="ttl-divider" style={{ marginBlock: spacing }} />;
}
