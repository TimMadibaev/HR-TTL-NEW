import * as React from 'react';
export interface TextInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  type?: 'text' | 'email' | 'password' | 'number' | 'date' | 'search' | 'tel';
  /** Ведущая иконка Font Awesome, напр. для поиска */
  icon?: string;
  /** Моноширинный — коды, идентификаторы */
  mono?: boolean;
}
export function TextInput(props: TextInputProps): JSX.Element;
