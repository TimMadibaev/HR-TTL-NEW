import React from 'react';

export function OrganizationLogo({ name, shortName, subtitle, logoSrc, onDark = false, size = 36 }) {
  const mark = (shortName || name || '').replace(/[«»"]/g, '').split(/\s+/).filter(Boolean).slice(-1)[0] || '';
  return (
    <span className={'ttl-org' + (onDark ? ' ttl-org--on-dark' : '')}>
      {logoSrc ? <img className="ttl-org__logo" src={logoSrc} alt="" style={{ width: size, height: size }} /> : <span className="ttl-org__mark" aria-hidden="true" style={{ width: size, height: size }}>{mark.slice(0, 3).toUpperCase()}</span>}
      <span style={{ minWidth: 0 }}>
        <span className="ttl-org__name">{name}</span>
        {subtitle ? <span className="ttl-org__sub">{subtitle}</span> : null}
      </span>
    </span>
  );
}
