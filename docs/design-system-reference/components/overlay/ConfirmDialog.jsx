import React from 'react';
import { Dialog } from './Dialog.jsx';
import { Button } from '../actions/Button.jsx';

export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel, cancelLabel = 'Отмена', tone = 'danger', loading = false, inline = false }) {
  const icons = { danger: 'fa-solid fa-trash-can', warning: 'fa-solid fa-triangle-exclamation', info: 'fa-solid fa-circle-question' };
  return (
    <Dialog open={open} onClose={onClose} title={title} size="narrow" inline={inline}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={loading}>{cancelLabel}</Button>
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
      </>}>
      <div className={'ttl-confirm__icon' + (tone !== 'danger' ? ' ttl-confirm__icon--' + tone : '')} aria-hidden="true"><i className={icons[tone]}></i></div>
      {children}
    </Dialog>
  );
}
