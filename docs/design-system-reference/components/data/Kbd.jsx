import React from 'react';

export function Kbd({ keys }) {
  const list = Array.isArray(keys) ? keys : [keys];
  return (
    <span className="ttl-kbd-group">
      {list.map((k, i) => <React.Fragment key={i}>{i > 0 ? <span aria-hidden="true">+</span> : null}<kbd className="ttl-kbd">{k}</kbd></React.Fragment>)}
    </span>
  );
}
