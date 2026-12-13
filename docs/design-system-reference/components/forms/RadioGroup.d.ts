import * as React from 'react';
export interface RadioOption { value: string; label: React.ReactNode; hint?: React.ReactNode; disabled?: boolean; }
export interface RadioGroupProps {
  legend?: React.ReactNode;
  name?: string;
  options: RadioOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  error?: React.ReactNode;
  required?: boolean;
  inline?: boolean;
}
export function RadioGroup(props: RadioGroupProps): JSX.Element;
