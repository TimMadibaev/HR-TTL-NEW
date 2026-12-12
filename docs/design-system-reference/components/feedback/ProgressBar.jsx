import React from 'react';

export function ProgressBar({ value = 0, label, indeterminate = false, variant = 'default', showValue = true }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div>
      {label ? <div className="ttl-progress-label"><span>{label}</span>{showValue && !indeterminate ? <span>{v}%</span> : null}</div> : null}
      <div className={'ttl-progress' + (indeterminate ? ' ttl-progress--indeterminate' : '') + (variant !== 'default' ? ' ttl-progress--' + variant : '')} role="progressbar" aria-label={typeof label === 'string' ? label : undefined} aria-valuemin={0} aria-valuemax={100} aria-valuenow={indeterminate ? undefined : v}>
        <div className="ttl-progress__bar" style={indeterminate ? undefined : { width: v + '%' }}></div>
      </div>
    </div>
  );
}
