import React from 'react';

const TL_STATE = {
  done: ['success', 'fa-solid fa-check'],
  current: ['warning', 'fa-solid fa-hourglass-half'],
  rejected: ['danger', 'fa-solid fa-xmark'],
  info: ['info', 'fa-solid fa-paper-plane'],
  pending: ['pending', 'fa-regular fa-circle']
};

export function ApprovalTimeline({ steps = [] }) {
  return (
    <ol className="ttl-timeline">
      {steps.map((s, i) => {
        const st = TL_STATE[s.state] || TL_STATE.pending;
        return (
          <li key={i} className="ttl-timeline__item" aria-current={s.state === 'current' ? 'step' : undefined}>
            <span className={'ttl-timeline__dot ttl-timeline__dot--' + st[0]} aria-hidden="true"><i className={s.icon || st[1]}></i></span>
            <div style={{ minWidth: 0 }}>
              <div className="ttl-timeline__title">{s.title}</div>
              <div className="ttl-timeline__meta">{[s.actor, s.date].filter(Boolean).join(' · ')}</div>
              {s.note ? <div className="ttl-timeline__note">{s.note}</div> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
