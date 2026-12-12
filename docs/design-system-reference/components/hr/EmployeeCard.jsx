import React from 'react';
import { Avatar } from '../data/Avatar.jsx';
import { StatusBadge } from '../data/StatusBadge.jsx';

export function EmployeeCard({ employee = {}, onOpen }) {
  return (
    <a href={employee.href || '#'} onClick={onOpen} className="ttl-card ttl-card--interactive" style={{ display: 'flex', flexDirection: 'column', gap: 12, textDecoration: 'none', padding: 20 }}>
      <div className="ttl-person">
        <Avatar name={employee.name} src={employee.photo} size={56} />
        <div style={{ minWidth: 0 }}>
          <div className="ttl-person__name">{employee.name}</div>
          <div className="ttl-person__meta">{employee.position}</div>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{employee.department}</span>
        <StatusBadge status={employee.status} />
      </div>
    </a>
  );
}
