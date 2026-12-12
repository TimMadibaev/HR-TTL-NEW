import React from 'react';

const STATUS_PRESETS = {
  active: ['success', 'fa-solid fa-circle-check', 'Действующий'],
  vacation: ['info', 'fa-solid fa-umbrella-beach', 'В отпуске'],
  dismissed: ['neutral', 'fa-solid fa-user-slash', 'Уволен'],
  draft: ['neutral', 'fa-solid fa-pen', 'Черновик'],
  pending: ['warning', 'fa-solid fa-hourglass-half', 'На согласовании'],
  approved: ['success', 'fa-solid fa-check', 'Утверждён'],
  rejected: ['danger', 'fa-solid fa-xmark', 'Отклонён'],
  applied: ['indigo', 'fa-solid fa-box-archive', 'Применён'],
  vacant: ['warning', 'fa-solid fa-user-plus', 'Вакантно'],
  overdue: ['danger', 'fa-solid fa-clock', 'Просрочено'],
  sensitive: ['sensitive', 'fa-solid fa-shield-halved', 'Чувствительные данные']
};

export function StatusBadge({ status, variant, icon, children }) {
  const p = STATUS_PRESETS[status] || ['neutral', null, ''];
  const v = variant || p[0];
  const ic = icon === null ? null : icon || p[1];
  return (
    <span className={'ttl-badge ttl-badge--' + v}>
      {ic ? <i className={ic} aria-hidden="true"></i> : null}
      <span>{children || p[2]}</span>
    </span>
  );
}
