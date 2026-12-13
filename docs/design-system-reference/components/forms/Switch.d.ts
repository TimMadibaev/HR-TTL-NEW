import * as React from 'react';
export interface SwitchProps {
  label: React.ReactNode;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
}
export function Switch(props: SwitchProps): JSX.Element;
