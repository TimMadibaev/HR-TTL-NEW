import * as React from 'react';
export interface ApprovalChange { field: string; from?: string; to: string; }
export interface ApprovalProject {
  kind: string;
  kindIcon?: string;
  title: string;
  status: 'draft' | 'pending' | 'approved' | 'rejected' | 'applied';
  changes?: ApprovalChange[];
  author?: string;
  /** ДД.ММ.ГГГГ */
  created?: string;
  effective?: string;
  reason?: string;
}
/**
 * Проект изменения в очереди согласования.
 * @startingPoint section="Кадровые паттерны" subtitle="Карточка согласования с diff и решением" viewport="700x380"
 */
export interface ApprovalCardProps {
  project: ApprovalProject;
  /** director видит «Утвердить/Отклонить» для pending; hr — «Отправить» для draft */
  role?: 'director' | 'hr' | 'viewer';
  onApprove?: () => void;
  onReject?: () => void;
  onSubmit?: () => void;
  onOpen?: () => void;
  loading?: boolean;
}
export function ApprovalCard(props: ApprovalCardProps): JSX.Element;
