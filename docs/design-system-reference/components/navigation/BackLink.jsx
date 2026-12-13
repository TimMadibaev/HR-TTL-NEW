import React from 'react';

export function BackLink({ href = '#', children = 'Назад', onClick }) {
  return (
    <a className="ttl-backlink" href={href} onClick={onClick}>
      <i className="fa-solid fa-arrow-left" aria-hidden="true"></i><span>{children}</span>
    </a>
  );
}
