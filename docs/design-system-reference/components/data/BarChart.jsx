import React from 'react';

export function BarChart({ data, title, unit = '', max, horizontal = true, format }) {
  const top = max || Math.max.apply(null, data.map((d) => d.value)) || 1;
  const f = format || ((v) => v.toLocaleString('ru-RU') + (unit ? ' ' + unit : ''));
  return (
    <figure className="ttl-chart" style={{ margin: 0 }}>
      {title ? <figcaption className="ttl-chart__title">{title}</figcaption> : null}
      {horizontal ? (
        <div className="ttl-chart__rows">
          {data.map((d) => (
            <div key={d.label} className="ttl-chart__row">
              <span className="ttl-chart__label">{d.label}</span>
              <span className="ttl-chart__track"><span className={'ttl-chart__bar ttl-chart__bar--' + (d.tone || 'primary')} style={{ width: (d.value / top * 100) + '%' }}></span></span>
              <span className="ttl-chart__val">{f(d.value)}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="ttl-chart__cols" style={{ gridTemplateColumns: 'repeat(' + data.length + ', minmax(0, 1fr))' }}>
          {data.map((d) => (
            <div key={d.label} className="ttl-chart__col">
              <span className="ttl-chart__val">{f(d.value)}</span>
              <span className="ttl-chart__vtrack"><span className={'ttl-chart__bar ttl-chart__bar--' + (d.tone || 'primary')} style={{ height: (d.value / top * 100) + '%' }}></span></span>
              <span className="ttl-chart__label">{d.label}</span>
            </div>
          ))}
        </div>
      )}
      <table className="ttl-sr"><tbody>{data.map((d) => <tr key={d.label}><th>{d.label}</th><td>{f(d.value)}</td></tr>)}</tbody></table>
    </figure>
  );
}
