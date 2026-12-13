import React from 'react';
import { Avatar } from '../data/Avatar.jsx';
import { StatusBadge } from '../data/StatusBadge.jsx';
import { OverflowMenu } from '../actions/OverflowMenu.jsx';

export function EmployeeRow({ employee = {}, onOpen, actions = [] }) {
  return (
    <div className="ttl-list-row">
      <div className="ttl-person">
        <Avatar name={employee.name} src={employee.photo} size={40} />
        <div style={{ minWidth: 0 }}>
          <a href={employee.href || '#'} onClick={onOpen} className="ttl-person__name" style={{ textDecoration: 'none', display: 'block' }}>{employee.name}</a>
          <div className="ttl-person__meta">{employee.position}</div>
        </div>
      </div>
      <div style={{ fontSize: 14, color: 'var(--text-body)', minWidth: 0 }}>{employee.department}</div>
      <StatusBadge status={employee.status} />
      {actions.length ? <OverflowMenu label={'Действия: ' + employee.name} items={actions} /> : <span></span>}
    </div>
  );
}
