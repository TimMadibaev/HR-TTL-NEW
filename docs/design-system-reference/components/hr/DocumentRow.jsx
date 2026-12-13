import React from 'react';
import { StatusBadge } from '../data/StatusBadge.jsx';

export function DocumentRow({ name, type = 'pdf', size, date, status, statusLabel, onDownload, onDelete, canDelete = false }) {
  const icon = type === 'pdf' ? 'fa-solid fa-file-pdf' : type === 'img' ? 'fa-solid fa-file-image' : 'fa-solid fa-file-word';
  return (
    <div className="ttl-doc">
      <span className={'ttl-doc__icon' + (type !== 'pdf' ? ' ttl-doc__icon--' + type : '')} aria-hidden="true"><i className={icon}></i></span>
      <div style={{ minWidth: 0 }}>
        <div className="ttl-doc__name">{name}</div>
        <div className="ttl-doc__meta">{[type.toUpperCase(), size, date].filter(Boolean).join(' · ')}</div>
      </div>
      {status ? <StatusBadge status={status}>{statusLabel}</StatusBadge> : <span></span>}
      <div className="ttl-doc__actions">
        <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost" aria-label={'Скачать ' + name} title="Скачать" onClick={onDownload}><i className="fa-solid fa-download" aria-hidden="true"></i></button>
        {canDelete ? <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost ttl-iconbtn--danger" aria-label={'Удалить ' + name} title="Удалить" onClick={onDelete}><i className="fa-regular fa-trash-can" aria-hidden="true"></i></button> : null}
      </div>
    </div>
  );
}
