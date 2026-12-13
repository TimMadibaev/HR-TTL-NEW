import * as React from 'react';
export interface AlertProps {
  variant?: 'info' | 'success' | 'warning' | 'danger';
  title?: React.ReactNode;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  onClose?: () => void;
  /** Баннер на всю ширину под topbar: без радиуса, только нижняя граница */
  banner?: boolean;
}
export function Alert(props: AlertProps): JSX.Element;
