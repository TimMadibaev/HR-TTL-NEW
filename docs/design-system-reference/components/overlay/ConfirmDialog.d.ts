import * as React from 'react';
export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  /** Вопрос о действии: «Удалить отдел «Логистика»?» */
  title: React.ReactNode;
  /** Последствия и зависимости */
  children: React.ReactNode;
  /** Результат: «Удалить отдел», а не «Да» */
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'info';
  loading?: boolean;
  inline?: boolean;
}
export function ConfirmDialog(props: ConfirmDialogProps): JSX.Element | null;
