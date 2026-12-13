import * as React from 'react';
export interface ProgressBarProps {
  value?: number;
  label?: React.ReactNode;
  indeterminate?: boolean;
  variant?: 'default' | 'success' | 'danger';
  showValue?: boolean;
}
export function ProgressBar(props: ProgressBarProps): JSX.Element;
