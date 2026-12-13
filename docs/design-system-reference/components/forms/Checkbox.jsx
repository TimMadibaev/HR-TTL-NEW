import React from 'react';

export function Checkbox({ label, hint, checked, defaultChecked, onChange, disabled = false, indeterminate = false, id, ...rest }) {
  const ref = React.useRef(null);
  React.useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
  return (
    <label className={'ttl-check' + (disabled ? ' ttl-check--disabled' : '')} htmlFor={id}>
      <input ref={ref} id={id} type="checkbox" checked={checked} defaultChecked={defaultChecked} onChange={onChange} disabled={disabled} {...rest} />
      <span>{label}{hint ? <span className="ttl-check__hint">{hint}</span> : null}</span>
    </label>
  );
}
