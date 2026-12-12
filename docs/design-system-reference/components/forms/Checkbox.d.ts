import * as React from 'react';
export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: React.ReactNode;
  hint?: React.ReactNode;
  indeterminate?: boolean;
}
export function Checkbox(props: CheckboxProps): JSX.Element;
