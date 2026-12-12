import React from 'react';

export function Switch({ label, checked = false, onChange, disabled = false, id }) {
  return (
    <button type="button" id={id} role="switch" aria-checked={checked} className="ttl-switch" disabled={disabled} onClick={() => { if (onChange) onChange(!checked); }}>
      <span className="ttl-switch__track" aria-hidden="true"><span className="ttl-switch__thumb"></span></span>
      <span>{label}</span>
    </button>
  );
}
