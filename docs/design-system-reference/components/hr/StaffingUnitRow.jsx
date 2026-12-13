import React from 'react';
import { StatusBadge } from '../data/StatusBadge.jsx';

export function StaffingUnitRow({ unit = {}, onEdit }) {
  const fmt = (n) => Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  return (
    <tr>
      <td className="is-nowrap"><span className="ttl-code">{unit.code}</span></td>
      <td>
        <div style={{ fontWeight: 500, color: 'var(--text-default)' }}>{unit.department}</div>
        {unit.path ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{unit.path}</div> : null}
      </td>
      <td>{unit.position}</td>
      <td className="is-num">{fmt(unit.rates)}</td>
      <td className="is-num">{fmt(unit.occupied)}</td>
      <td className="is-center">{unit.vacant > 0 ? <StatusBadge status="vacant">{fmt(unit.vacant)}</StatusBadge> : <span style={{ color: 'var(--text-disabled)' }}>0</span>}</td>
      <td className="is-actions"><button type="button" className="ttl-iconbtn ttl-iconbtn--ghost ttl-iconbtn--compact" aria-label={'Изменить ' + unit.code} title="Изменить" onClick={onEdit}><i className="fa-solid fa-pen" aria-hidden="true"></i></button></td>
    </tr>
  );
}
