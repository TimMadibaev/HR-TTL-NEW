import React from 'react';
import { StatusBadge } from '../data/StatusBadge.jsx';

export function VacancyItem({ position, department, count = 1, since, overdue = false, onOpen }) {
  return (
    <a href="#" onClick={onOpen} className="ttl-list-row" style={{ gridTemplateColumns: 'auto minmax(0,1fr) auto', textDecoration: 'none', borderRadius: 12, border: '1px solid var(--border-default)' }}>
      <span className="ttl-metric__icon" aria-hidden="true" style={{ width: 40, height: 40, fontSize: 15, background: 'var(--color-warning-subtle)', color: 'var(--color-warning)' }}><i className="fa-solid fa-user-plus"></i></span>
      <span style={{ minWidth: 0 }}>
        <span className="ttl-person__name" style={{ display: 'block' }}>{position}</span>
        <span className="ttl-person__meta">{department}{since ? ' · открыта с ' + since : ''}</span>
      </span>
      <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        {overdue ? <StatusBadge status="overdue">Более 30 дней</StatusBadge> : null}
        <StatusBadge status="vacant">{count === 1 ? '1 место' : count + (count < 5 ? ' места' : ' мест')}</StatusBadge>
      </span>
    </a>
  );
}
