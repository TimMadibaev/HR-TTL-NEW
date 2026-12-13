import React from 'react';
import { StatusBadge } from '../data/StatusBadge.jsx';
import { Button } from '../actions/Button.jsx';

export function ApprovalCard({ project = {}, role = 'director', onApprove, onReject, onSubmit, onOpen, loading = false }) {
  const s = project.status;
  return (
    <article className="ttl-card ttl-approval">
      <div className="ttl-approval__top">
        <div style={{ minWidth: 0 }}>
          <div className="ttl-approval__kind"><i className={project.kindIcon || 'fa-solid fa-sitemap'} aria-hidden="true"></i>{project.kind}</div>
          <h3 className="ttl-approval__title">{project.title}</h3>
        </div>
        <StatusBadge status={s} />
      </div>
      {project.changes && project.changes.length ? (
        <div className="ttl-diff" role="table" aria-label="Изменения">
          {project.changes.map((c, i) => (
            <React.Fragment key={i}>
              <span className="ttl-diff__field" role="cell">{c.field}</span>
              <span className="ttl-diff__old" role="cell"><span className="ttl-sr">было: </span>{c.from || '—'}</span>
              <i className="fa-solid fa-arrow-right" aria-hidden="true"></i>
              <span className="ttl-diff__new" role="cell"><span className="ttl-sr">станет: </span>{c.to}</span>
            </React.Fragment>
          ))}
        </div>
      ) : null}
      {s === 'rejected' && project.reason ? (
        <div className="ttl-alert ttl-alert--danger" style={{ padding: '10px 14px' }}>
          <i className="ttl-alert__icon fa-solid fa-circle-xmark" aria-hidden="true"></i>
          <div><div className="ttl-alert__title">Причина отклонения</div><div className="ttl-alert__body">{project.reason}</div></div><span></span>
        </div>
      ) : null}
      <div className="ttl-approval__meta">
        {project.author ? <span><i className="fa-regular fa-user" aria-hidden="true"></i> {project.author}</span> : null}
        {project.created ? <span><i className="fa-regular fa-calendar" aria-hidden="true"></i> Создан {project.created}</span> : null}
        {project.effective ? <span><i className="fa-regular fa-calendar-check" aria-hidden="true"></i> Применить с {project.effective}</span> : null}
      </div>
      <div className="ttl-approval__actions">
        {s === 'pending' && role === 'director' ? <>
          <Button icon="fa-solid fa-check" onClick={onApprove} loading={loading}>Утвердить</Button>
          <Button variant="danger-secondary" icon="fa-solid fa-xmark" onClick={onReject} disabled={loading}>Отклонить</Button>
        </> : null}
        {s === 'draft' && role === 'hr' ? <Button icon="fa-solid fa-paper-plane" onClick={onSubmit} loading={loading}>Отправить на согласование</Button> : null}
        {onOpen ? <Button variant="tertiary" onClick={onOpen}>Открыть проект</Button> : null}
      </div>
    </article>
  );
}
