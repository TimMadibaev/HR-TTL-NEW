import * as React from 'react';
export interface StatusBadgeProps {
  /** Пресет продукта: сотрудник (active/vacation/dismissed), проект (draft/pending/approved/rejected/applied) и др. */
  status?: 'active' | 'vacation' | 'dismissed' | 'draft' | 'pending' | 'approved' | 'rejected' | 'applied' | 'vacant' | 'overdue' | 'sensitive';
  variant?: 'neutral' | 'info' | 'indigo' | 'success' | 'warning' | 'danger' | 'sensitive';
  /** Класс Font Awesome; null — без иконки */
  icon?: string | null;
  /** Переопределить текст пресета */
  children?: React.ReactNode;
}
export function StatusBadge(props: StatusBadgeProps): JSX.Element;
