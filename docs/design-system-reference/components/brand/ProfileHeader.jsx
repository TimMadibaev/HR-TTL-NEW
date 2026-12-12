import React from 'react';
import { PhotoEditor } from '../hr/PhotoEditor.jsx';
import { StatusBadge } from '../data/StatusBadge.jsx';
import { PathText } from '../icons/Icon.jsx';

export function ProfileHeader({ employee = {}, canEdit = false, actions, photoState = 'default', onEditPhoto }) {
  return (
    <div className="ttl-profile">
      <PhotoEditor src={employee.photo} name={employee.name} state={photoState} canEdit={canEdit} onEdit={onEditPhoto} />
      <div className="ttl-profile__body">
        <h1 className="ttl-profile__name">{employee.name}</h1>
        <div className="ttl-profile__role">{employee.position}</div>
        {employee.department ? <div style={{ fontSize: 14, color: 'var(--text-muted)' }}><PathText path={employee.department} /></div> : null}
        <div className="ttl-profile__badges">
          {employee.status ? <StatusBadge status={employee.status} /> : null}
          {employee.pending ? <StatusBadge status="pending">Изменения на согласовании</StatusBadge> : null}
        </div>
        {actions ? <div className="ttl-profile__actions">{actions}</div> : null}
      </div>
    </div>
  );
}
