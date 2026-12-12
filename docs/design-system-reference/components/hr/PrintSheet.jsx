import React from 'react';

export function PrintSheet({ org = 'ЗАО «ТТЛ»', docTitle, number, date, city = 'г. Душанбе', children, signers = [], logo }) {
  return (
    <article className="ttl-print">
      <header className="ttl-print__head">
        <div className="ttl-print__org">{logo || null}<span>{org}</span></div>
        <div className="ttl-print__meta">{city}<br />{date}</div>
      </header>
      <h1 className="ttl-print__title">{docTitle}{number ? <span> № {number}</span> : null}</h1>
      <div className="ttl-print__body">{children}</div>
      {signers.length ? (
        <div className="ttl-print__signs">
          {signers.map((s) => (
            <div key={s.role} className="ttl-print__sign">
              <span>{s.role}</span><span className="ttl-print__line"></span><span>{s.name}</span>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}
