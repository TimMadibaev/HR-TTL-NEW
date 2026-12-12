import React from 'react';

export function RadioGroup({ legend, name, options = [], value, defaultValue, onChange, error, required = false, inline = false }) {
  const auto = 'rg-' + React.useId().replace(/:/g, '');
  const nm = name || auto;
  return (
    <fieldset className="ttl-fieldset" aria-invalid={error ? 'true' : undefined} aria-describedby={error ? nm + '-error' : undefined}>
      {legend ? <legend className="ttl-label">{legend}{required ? <span className="ttl-label__req" aria-hidden="true">*</span> : null}</legend> : null}
      <div style={{ display: 'flex', flexDirection: inline ? 'row' : 'column', flexWrap: 'wrap', columnGap: 24 }}>
        {options.map((o) => (
          <label key={o.value} className={'ttl-check' + (o.disabled ? ' ttl-check--disabled' : '')}>
            <input type="radio" name={nm} value={o.value} disabled={o.disabled} checked={value !== undefined ? value === o.value : undefined} defaultChecked={defaultValue !== undefined ? defaultValue === o.value : undefined} onChange={() => { if (onChange) onChange(o.value); }} />
            <span>{o.label}{o.hint ? <span className="ttl-check__hint">{o.hint}</span> : null}</span>
          </label>
        ))}
      </div>
      {error ? <div className="ttl-error-text" id={nm + '-error'}><i className="fa-solid fa-circle-exclamation" aria-hidden="true"></i><span>{error}</span></div> : null}
    </fieldset>
  );
}
