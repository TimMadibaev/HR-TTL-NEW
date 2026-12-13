import React from 'react';

export function Field({ label, hint, error, required = false, id, children, className = '' }) {
  return (
    <div className={('ttl-field ' + className).trim()}>
      {label ? (
        <label className="ttl-label" htmlFor={id}>
          {label}{required ? <span className="ttl-label__req" aria-hidden="true">*</span> : null}
        </label>
      ) : null}
      {children}
      {hint ? <div className="ttl-hint" id={id ? id + '-hint' : undefined}>{hint}</div> : null}
      {error ? (
        <div className="ttl-error-text" id={id ? id + '-error' : undefined}>
          <i className="fa-solid fa-circle-exclamation" aria-hidden="true"></i><span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}
