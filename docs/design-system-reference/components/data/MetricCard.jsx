import React from 'react';

export function MetricCard({ label, value, icon, meta, metaIcon, href, onClick }) {
  const inner = (
    <div className="ttl-metric">
      {icon ? <span className="ttl-metric__icon" aria-hidden="true"><i className={icon}></i></span> : null}
      <div style={{ minWidth: 0 }}>
        <div className="ttl-metric__label">{label}</div>
        <div className="ttl-metric__value">{value}</div>
        {meta ? <div className="ttl-metric__meta">{metaIcon ? <i className={metaIcon} aria-hidden="true"></i> : null}<span>{meta}</span></div> : null}
      </div>
    </div>
  );
  if (href || onClick) return <a className="ttl-card ttl-card--interactive" href={href || '#'} onClick={onClick} style={{ display: 'block', textDecoration: 'none' }}>{inner}</a>;
  return <div className="ttl-card">{inner}</div>;
}
