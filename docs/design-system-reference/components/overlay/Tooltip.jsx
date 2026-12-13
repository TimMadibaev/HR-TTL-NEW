import React from 'react';

export function Tooltip({ content, placement = 'top', children }) {
  const [show, setShow] = React.useState(false);
  const id = 'tip-' + React.useId().replace(/:/g, '');
  return (
    <span className="ttl-tip-wrap" onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)} onFocus={() => setShow(true)} onBlur={() => setShow(false)} onKeyDown={(e) => { if (e.key === 'Escape') setShow(false); }} aria-describedby={show ? id : undefined}>
      {children}
      {show ? <span role="tooltip" id={id} className={'ttl-tip' + (placement === 'bottom' ? ' ttl-tip--bottom' : '')}>{content}</span> : null}
    </span>
  );
}
