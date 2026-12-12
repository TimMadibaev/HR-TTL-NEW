import * as React from 'react';
export interface ToastProps {
  variant?: 'success' | 'danger' | 'info' | 'warning';
  title: React.ReactNode;
  children?: React.ReactNode;
  /** Необязательное действие, напр. ссылка «Открыть проект» */
  action?: React.ReactNode;
  onClose?: () => void;
}
export function Toast(props: ToastProps): JSX.Element;
export function ToastStack(props: { children: React.ReactNode }): JSX.Element;
